import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../utils.js';

export default function Composer({ onSend, onSendFile, onSendVoice, onTyping }) {
  const [text, setText] = useState('');
  const [attachOpen, setAttachOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const fileRef = useRef(null);
  const typingTimer = useRef(null);
  const recRef = useRef(null); // { recorder, cancelled, timer }

  // Stop everything if the chat is closed mid-recording
  useEffect(() => () => {
    clearTimeout(typingTimer.current);
    if (recRef.current) {
      recRef.current.cancelled = true;
      recRef.current.recorder.stop();
    }
  }, []);

  const handleChange = (e) => {
    setText(e.target.value);
    onTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => onTyping(false), 1500);
  };

  const submit = (e) => {
    e?.preventDefault?.();
    const value = text.trim();
    if (!value) return;
    onSend(value);
    setText('');
    clearTimeout(typingTimer.current);
    onTyping(false);
  };

  const pickFile = (accept) => {
    fileRef.current.accept = accept;
    fileRef.current.click();
    setAttachOpen(false);
  };

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (file) onSendFile(file);
    e.target.value = '';
  };

  const startRecording = async () => {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return alert('Microphone permission is needed to record voice notes.');
    }
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    const startedAt = Date.now();
    const session = { recorder, cancelled: false, timer: null };

    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(session.timer);
      stream.getTracks().forEach((t) => t.stop());
      recRef.current = null;
      setRecording(false);
      if (session.cancelled || chunks.length === 0) return;
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      onSendVoice(blob, (Date.now() - startedAt) / 1000);
    };

    recorder.start();
    session.timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    recRef.current = session;
    setSeconds(0);
    setRecording(true);
  };

  const stopRecording = () => recRef.current?.recorder.stop();
  const cancelRecording = () => {
    if (!recRef.current) return;
    recRef.current.cancelled = true;
    recRef.current.recorder.stop();
  };

  if (recording) {
    return (
      <footer className="composer recording">
        <button className="icon-btn danger" onClick={cancelRecording} title="Cancel">🗑</button>
        <div className="rec-indicator">
          <span className="rec-dot" />
          {formatDuration(seconds)}
        </div>
        <button className="send-btn" onClick={stopRecording} title="Send voice note">➤</button>
      </footer>
    );
  }

  return (
    <footer className="composer">
      <div className="attach">
        <button type="button" className="icon-btn" onClick={() => setAttachOpen((o) => !o)} title="Attach">📎</button>
        {attachOpen && (
          <div className="attach-menu">
            <button type="button" onClick={() => pickFile('image/*')}>🖼 Photo</button>
            <button type="button" onClick={() => pickFile('video/*')}>🎬 Video</button>
            <button type="button" onClick={() => pickFile('audio/*')}>🎵 Audio file</button>
          </div>
        )}
        <input ref={fileRef} type="file" hidden onChange={handleFile} />
      </div>

      <form onSubmit={submit}>
        <input
          value={text}
          onChange={handleChange}
          placeholder="Type a message"
          aria-label="Message"
        />
      </form>

      {text.trim() ? (
        <button type="button" className="send-btn" onClick={submit} title="Send">➤</button>
      ) : (
        <button type="button" className="send-btn" onClick={startRecording} title="Record voice note">🎤</button>
      )}
    </footer>
  );
}
