export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export function formatTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDuration(seconds = 0) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function previewOf(msg) {
  switch (msg.type) {
    case 'image': return '📷 Photo';
    case 'video': return '🎥 Video';
    case 'audio': return '🎵 Audio';
    case 'voice': return '🎤 Voice message';
    default: return msg.text;
  }
}

export function lastActivity(chat) {
  const last = chat.messages[chat.messages.length - 1];
  return last ? new Date(last.createdAt).getTime() : 0;
}
