import { io } from 'socket.io-client';
import { API_URL } from './api.js';

// The username goes in the handshake; the server rejects invalid usernames.
export function createSocket(username) {
  return io(API_URL, {
    auth: { username },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
  });
}
