import { useCallback, useEffect, useRef, useState } from 'react';
import Login from './components/Login.jsx';
import Sidebar from './components/Sidebar.jsx';
import ChatWindow from './components/ChatWindow.jsx';
import CallScreen from './components/CallScreen.jsx';
import { createSocket } from './socket.js';
import { uploadFile } from './api.js';
import { useCall } from './hooks/useCall.js';
import { lastActivity, uid } from './utils.js';

const STORAGE_KEY = 'chat-username';

// Merge message lists (history + live), de-duplicated by id and sorted by time
function mergeMessages(...lists) {
  const byId = new Map();
  lists.flat().forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

export default function App() {
  const [username, setUsername] = useState(() => localStorage.getItem(STORAGE_KEY) || '');
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState([]);
  const [chats, setChats] = useState({});      // room -> { room, peer, messages, unread }
  const [activeRoom, setActiveRoom] = useState(null);
  const [typing, setTyping] = useState({});    // room -> [usernames currently typing]
  const [toast, setToast] = useState('');

  const activeRoomRef = useRef(null);
  useEffect(() => { activeRoomRef.current = activeRoom; }, [activeRoom]);

  const showToast = useCallback((message) => {
    setToast(message);
    setTimeout(() => setToast(''), 3000);
  }, []);

  const rtc = useCall(socket, showToast);

  // Create a socket for the logged-in user
  useEffect(() => {
    if (!username) return undefined;
    const s = createSocket(username);
    setSocket(s);
    return () => s.disconnect();
  }, [username]);

  // Wire server events to app state
  useEffect(() => {
    if (!socket) return undefined;

    const ensureChat = (room, peer) => {
      setChats((prev) => (prev[room] ? prev : { ...prev, [room]: { room, peer, messages: [], unread: 0 } }));
    };

    const onMessage = (msg) => {
      setChats((prev) => {
        const chat = prev[msg.room] || { room: msg.room, peer: msg.sender, messages: [], unread: 0 };
        if (chat.messages.some((m) => m.id === msg.id)) return prev;
        const mine = msg.sender === username;
        const isOpen = msg.room === activeRoomRef.current;
        return {
          ...prev,
          [msg.room]: {
            ...chat,
            peer: mine ? chat.peer : msg.sender,
            messages: [...chat.messages, msg],
            unread: mine || isOpen ? 0 : chat.unread + 1,
          },
        };
      });
    };

    const onTyping = ({ room, username: who, isTyping }) => {
      setTyping((prev) => {
        const set = new Set(prev[room] || []);
        if (isTyping) set.add(who); else set.delete(who);
        return { ...prev, [room]: [...set] };
      });
    };

    const handlers = {
      connect: () => setConnected(true),
      disconnect: () => setConnected(false),
      connect_error: (err) => showToast(`Cannot reach server: ${err.message}`),
      'presence:update': (list) => setOnline(list),
      'chat:list': (list) => list.forEach(({ room, peer }) => ensureChat(room, peer)),
      'chat:added': ({ room, peer }) => ensureChat(room, peer),
      'message:new': onMessage,
      typing: onTyping,
    };

    Object.entries(handlers).forEach(([event, fn]) => socket.on(event, fn));
    return () => Object.entries(handlers).forEach(([event, fn]) => socket.off(event, fn));
  }, [socket, username, showToast]);

  // ----- Actions -----
  const openChat = useCallback(async (peer) => {
    if (!socket) return;
    const res = await socket.emitWithAck('chat:open', { peer });
    if (!res.ok) return showToast(res.error);

    const { room } = res;
    setChats((prev) => ({
      ...prev,
      [room]: { messages: [], ...prev[room], room, peer, unread: 0 },
    }));
    setActiveRoom(room);

    // Load history (and make sure this socket is in the room)
    const joined = await socket.emitWithAck('room:join', { room });
    if (joined.ok) {
      setChats((prev) => ({
        ...prev,
        [room]: { ...prev[room], messages: mergeMessages(joined.history, prev[room]?.messages || []) },
      }));
    }
  }, [socket, showToast]);

  const sendPayload = useCallback(async (room, payload) => {
    const res = await socket.emitWithAck('message:send', { room, clientId: uid(), ...payload });
    if (!res.ok) showToast(res.error);
  }, [socket, showToast]);

  const emitTyping = useCallback((room, isTyping) => {
    if (room) socket?.emit('typing', { room, isTyping });
  }, [socket]);

  const sendFile = async (room, file) => {
    const type = file.type.startsWith('image/') ? 'image'
      : file.type.startsWith('video/') ? 'video'
      : 'audio';
    try {
      const up = await uploadFile(file);
      await sendPayload(room, { type, url: up.url, mimetype: up.mimetype, size: up.size });
    } catch (err) {
      showToast(err.message);
    }
  };

  const sendVoice = async (room, blob, duration) => {
    try {
      const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
      const up = await uploadFile(file);
      await sendPayload(room, { type: 'voice', url: up.url, mimetype: up.mimetype, size: up.size, duration });
    } catch (err) {
      showToast(err.message);
    }
  };

  const login = (name) => {
    localStorage.setItem(STORAGE_KEY, name);
    setUsername(name);
  };

  const logout = () => {
    socket?.disconnect();
    setSocket(null);
    localStorage.removeItem(STORAGE_KEY);
    setUsername('');
    setChats({});
    setOnline([]);
    setActiveRoom(null);
    setConnected(false);
  };

  // ----- Render -----
  if (!username) return <Login onLogin={login} />;

  const chatList = Object.values(chats).sort((a, b) => lastActivity(b) - lastActivity(a));
  const active = activeRoom ? chats[activeRoom] : null;

  return (
    <div className={`app ${active ? 'has-chat' : ''}`}>
      <Sidebar
        me={username}
        connected={connected}
        chats={chatList}
        online={online}
        activeRoom={activeRoom}
        onSelect={openChat}
        onLogout={logout}
      />

      {active ? (
        <ChatWindow
          me={username}
          chat={active}
          peerOnline={online.includes(active.peer)}
          typingUsers={typing[active.room] || []}
          onBack={() => setActiveRoom(null)}
          onSend={(text) => {
            emitTyping(active.room, false);
            sendPayload(active.room, { type: 'text', text });
          }}
          onSendFile={(file) => sendFile(active.room, file)}
          onSendVoice={(blob, duration) => sendVoice(active.room, blob, duration)}
          onTyping={(isTyping) => emitTyping(active.room, isTyping)}
          onCall={(media) => rtc.startCall(active.peer, media)}
        />
      ) : (
        <div className="empty">
          <div>
            <div className="logo-big">💬</div>
            <h2>Chat with your friends</h2>
            <p className="muted">Select a chat, or press ＋ to start a new one.<br />Text, voice notes, photos, video and calls.</p>
          </div>
        </div>
      )}

      {rtc.call && <CallScreen key={rtc.call.callId} state={rtc} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}