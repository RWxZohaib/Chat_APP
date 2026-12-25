'use strict';

/**
 * Chat server: Express + Socket.IO
 *  - Rooms (group or 1:1 chat) with text, image, audio, voice-note and video messages
 *  - Media upload over HTTP (multipart), delivered to rooms over Socket.IO
 *  - 1:1 audio/video calls using WebRTC; this server performs signaling only
 *  - Typing indicators and online presence
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { Server } = require('socket.io');

// ---------- Configuration ----------
const PORT = Number(process.env.PORT) || 3000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const MAX_UPLOAD_BYTES = (Number(process.env.MAX_UPLOAD_MB) || 100) * 1024 * 1024;
const MAX_TEXT_LENGTH = 4000;
const HISTORY_LIMIT = 500;          // messages kept per room in memory
const RING_TIMEOUT_MS = 30_000;     // unanswered calls end after 30s
const UPLOAD_DIR = path.join(__dirname, 'uploads');

const ALLOWED_MIME = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav',
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
]);

// Message type -> required media category (text has none)
const MESSAGE_TYPES = {
  text: null,
  image: 'image',
  audio: 'audio',
  voice: 'audio',   // voice note = audio recorded in the app
  video: 'video',
};

// ---------- Helpers ----------
const baseMime = (m = '') => String(m).split(';')[0].trim().toLowerCase();
const isValidRoom = (room) => typeof room === 'string' && /^[\w:-]{1,64}$/.test(room);

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// In-memory state (replace with Redis/PostgreSQL/MongoDB for production)
const rooms = new Map();        // roomId -> [message]
const onlineUsers = new Map();  // username -> socket.id
const calls = new Map();        // callId -> call
const userCall = new Map();     // username -> callId (a user can be in one call)
const userPeers = new Map();    // username -> Set of peers with a direct chat (kept in memory)

// Stable, server-computed id for a direct chat between two users (valid room name)
function dmRoomId(a, b) {
  const key = [a, b].sort().join('|');
  return `dm-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 24)}`;
}

function addPeer(user, peer) {
  if (!userPeers.has(user)) userPeers.set(user, new Set());
  userPeers.get(user).add(peer);
}

function storeMessage(room, message) {
  const list = rooms.get(room) || [];
  list.push(message);
  if (list.length > HISTORY_LIMIT) list.shift();
  rooms.set(room, list);
}

function notify(username, event, payload) {
  const socketId = onlineUsers.get(username);
  if (socketId) io.to(socketId).emit(event, payload);
}

// ---------- Express app ----------
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json());
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1d' }));

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = baseMime(file.mimetype);
    if (!ALLOWED_MIME.has(mime)) {
      return cb(httpError(415, `Unsupported media type: ${mime}`));
    }
    cb(null, true);
  },
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), online: onlineUsers.size });
});

// ICE servers for WebRTC (STUN always; TURN if configured)
app.get('/api/ice-servers', (_req, res) => {
  const iceServers = [{ urls: process.env.STUN_URL || 'stun:stun.l.google.com:19302' }];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  res.json({ iceServers });
});

// Upload a single media file. Returns a URL to reference in a socket message.
app.post('/api/upload', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) return next(err);
    if (!req.file) return res.status(400).json({ error: 'Send the file in a multipart field named "file"' });
    const mime = baseMime(req.file.mimetype);
    res.status(201).json({
      url: `/uploads/${req.file.filename}`,
      mimetype: mime,
      category: mime.split('/')[0],
      size: req.file.size,
      name: req.file.originalname,
    });
  });
});

// Recent history for a room (REST alternative to the socket ack)
app.get('/api/rooms/:room/messages', (req, res) => {
  if (!isValidRoom(req.params.room)) return res.status(400).json({ error: 'Invalid room' });
  const limit = Math.min(Number(req.query.limit) || 50, HISTORY_LIMIT);
  res.json((rooms.get(req.params.room) || []).slice(-limit));
});

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File too large' });
  }
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Server error' });
});

// ---------- Socket.IO ----------
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CLIENT_ORIGIN },
  maxHttpBufferSize: 1e6, // control payloads only; media goes through /api/upload
});

// Authentication: a simple username in the handshake. Replace with JWT in production.
io.use((socket, next) => {
  const username = String(socket.handshake.auth?.username || '').trim();
  if (!/^[\w.-]{2,32}$/.test(username)) return next(new Error('Invalid username'));
  socket.data.username = username;
  next();
});

// Validates and builds a message. Returns { message } or { error }.
function buildMessage(sender, payload) {
  const { room, type = 'text', text, url, mimetype, size, duration, clientId } = payload;

  if (!isValidRoom(room)) return { error: 'Invalid room' };
  if (!Object.prototype.hasOwnProperty.call(MESSAGE_TYPES, type)) {
    return { error: `Unknown message type: ${type}` };
  }

  const message = {
    id: crypto.randomUUID(),
    clientId: clientId ?? null,   // lets the sender match its optimistic message
    room,
    type,
    sender,
    createdAt: new Date().toISOString(),
  };

  if (type === 'text') {
    const body = String(text ?? '').trim();
    if (!body) return { error: 'Message text is empty' };
    if (body.length > MAX_TEXT_LENGTH) return { error: `Text exceeds ${MAX_TEXT_LENGTH} characters` };
    message.text = body;
    return { message };
  }

  // Media messages: validate the uploaded file reference
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return { error: 'Invalid media url' };
  const fileName = path.basename(url);
  if (!fs.existsSync(path.join(UPLOAD_DIR, fileName))) return { error: 'Media file not found' };

  const mime = baseMime(mimetype);
  if (!ALLOWED_MIME.has(mime) || mime.split('/')[0] !== MESSAGE_TYPES[type]) {
    return { error: `Mimetype "${mime}" does not match message type "${type}"` };
  }

  Object.assign(message, {
    url,
    mimetype: mime,
    size: Number(size) || 0,
    duration: Number(duration) || null,   // seconds, optional (useful for voice notes)
    caption: typeof text === 'string' ? text.trim().slice(0, 500) : undefined,
  });
  return { message };
}

function getCallFor(callId, username) {
  const call = calls.get(callId);
  return call && (call.caller === username || call.callee === username) ? call : null;
}

function endCall(callId, reason, by = null) {
  const call = calls.get(callId);
  if (!call) return;
  clearTimeout(call.timer);
  calls.delete(callId);
  userCall.delete(call.caller);
  userCall.delete(call.callee);
  for (const user of [call.caller, call.callee]) {
    notify(user, 'call:ended', { callId, reason, by });
  }
}

io.on('connection', (socket) => {
  const me = socket.data.username;
  onlineUsers.set(me, socket.id);

  // Rejoin all direct-chat rooms this user already has, then send the client its chat list
  const chatList = [...(userPeers.get(me) || [])].map((peer) => ({ peer, room: dmRoomId(me, peer) }));
  chatList.forEach(({ room }) => socket.join(room));
  socket.emit('chat:list', chatList);

  io.emit('presence:update', [...onlineUsers.keys()]);

  // ----- Rooms -----
  socket.on('room:join', ({ room } = {}, ack) => {
    if (!isValidRoom(room)) return ack?.({ ok: false, error: 'Invalid room' });
    socket.join(room);
    socket.to(room).emit('room:member-joined', { room, username: me });
    ack?.({ ok: true, history: (rooms.get(room) || []).slice(-50) });
  });

  socket.on('room:leave', ({ room } = {}, ack) => {
    if (isValidRoom(room)) socket.leave(room);
    ack?.({ ok: true });
  });

  // ----- Direct chats -----
  // Opens (or re-opens) a 1:1 chat. Both users are subscribed to the room, so messages reach
  // the peer even if they never joined it themselves.
  socket.on('chat:open', ({ peer } = {}, ack) => {
    if (typeof peer !== 'string' || !/^[\w.-]{2,32}$/.test(peer) || peer === me) {
      return ack?.({ ok: false, error: 'Invalid peer' });
    }
    const room = dmRoomId(me, peer);
    addPeer(me, peer);
    addPeer(peer, me);
    socket.join(room);

    const peerSocketId = onlineUsers.get(peer);
    if (peerSocketId) {
      io.in(peerSocketId).socketsJoin(room);
      io.to(peerSocketId).emit('chat:added', { peer: me, room });
    }
    ack?.({ ok: true, room, peerOnline: Boolean(peerSocketId) });
  });

  // ----- Messages -----
  socket.on('message:send', (payload = {}, ack) => {
    const { error, message } = buildMessage(me, payload);
    if (error) return ack?.({ ok: false, error });
    if (!socket.rooms.has(message.room)) return ack?.({ ok: false, error: 'Join the room first' });

    storeMessage(message.room, message);
    io.to(message.room).emit('message:new', message);
    ack?.({ ok: true, message });
  });

  socket.on('typing', ({ room, isTyping } = {}) => {
    if (socket.rooms.has(room)) {
      socket.to(room).emit('typing', { room, username: me, isTyping: Boolean(isTyping) });
    }
  });

  socket.on('presence:list', (_payload, ack) => ack?.([...onlineUsers.keys()]));

  // ----- Calls (1:1 WebRTC signaling) -----
  socket.on('call:invite', ({ to, media = 'audio' } = {}, ack) => {
    if (!['audio', 'video'].includes(media)) return ack?.({ ok: false, error: 'media must be "audio" or "video"' });
    if (!to || to === me) return ack?.({ ok: false, error: 'Invalid callee' });
    if (!onlineUsers.has(to)) return ack?.({ ok: false, error: 'User is offline' });
    if (userCall.has(me) || userCall.has(to)) return ack?.({ ok: false, error: 'User is busy' });

    const callId = crypto.randomUUID();
    const call = { id: callId, caller: me, callee: to, media, status: 'ringing', timer: null };
    calls.set(callId, call);
    userCall.set(me, callId);
    userCall.set(to, callId);

    notify(to, 'call:incoming', { callId, from: me, media });
    call.timer = setTimeout(() => endCall(callId, 'no-answer'), RING_TIMEOUT_MS);
    ack?.({ ok: true, callId });
  });

  socket.on('call:accept', ({ callId } = {}) => {
    const call = getCallFor(callId, me);
    if (!call || call.callee !== me || call.status !== 'ringing') return;
    call.status = 'active';
    clearTimeout(call.timer);
    notify(call.caller, 'call:accepted', { callId, from: me });
  });

  socket.on('call:reject', ({ callId } = {}) => {
    const call = getCallFor(callId, me);
    if (!call || call.callee !== me) return;
    endCall(callId, 'rejected', me);
  });

  socket.on('call:end', ({ callId } = {}) => {
    if (getCallFor(callId, me)) endCall(callId, 'ended', me);
  });

  // Relays SDP offers/answers and ICE candidates between the two participants.
  // The server never inspects media; it only forwards the signaling payload.
  socket.on('call:signal', ({ callId, data } = {}) => {
    const call = getCallFor(callId, me);
    if (!call || call.status !== 'active') return;
    const peer = call.caller === me ? call.callee : call.caller;
    notify(peer, 'call:signal', { callId, from: me, data });
  });

  // ----- Disconnect -----
  socket.on('disconnect', () => {
    if (onlineUsers.get(me) === socket.id) onlineUsers.delete(me);
    const callId = userCall.get(me);
    if (callId) endCall(callId, 'disconnected', me);
    io.emit('presence:update', [...onlineUsers.keys()]);
  });
});

server.listen(PORT, () => {
  console.log(`Chat server listening on http://localhost:${PORT}`);
  console.log(`Accepting browser origin: ${CLIENT_ORIGIN}`);
});