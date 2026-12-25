// Central place for the backend URL and HTTP calls
export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export async function uploadFile(file) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_URL}/api/upload`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Upload failed');
  return data; // { url, mimetype, category, size, name }
}

export async function fetchIceServers() {
  const res = await fetch(`${API_URL}/api/ice-servers`);
  if (!res.ok) throw new Error('Could not load ICE servers');
  return res.json(); // { iceServers: [...] }
}

export function mediaUrl(path) {
  return path?.startsWith('http') ? path : `${API_URL}${path}`;
}
