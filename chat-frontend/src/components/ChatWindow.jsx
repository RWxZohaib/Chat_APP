import { useEffect, useRef } from 'react';
import Avatar from './Avatar.jsx';
import MessageBubble from './MessageBubble.jsx';
import Composer from './Composer.jsx';

export default function ChatWindow({
  me, chat, peerOnline, typingUsers, onBack, onSend, onSendFile, onSendVoice, onTyping, onCall,
}) {
  const listRef = useRef(null);

  // Keep the newest message in view
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length, chat.room]);

  const someoneTyping = typingUsers.some((u) => u !== me);
  const status = someoneTyping ? 'typing…' : peerOnline ? 'online' : 'offline';

  return (
    <section className="chat">
      <header className="chat-header">
        <button className="icon-btn back-btn" onClick={onBack} title="Back">‹</button>
        <Avatar name={chat.peer} online={peerOnline} />
        <div className="grow">
          <strong>{chat.peer}</strong>
          <small className={someoneTyping ? 'typing' : ''}>{status}</small>
        </div>
        <button className="icon-btn" title="Voice call" onClick={() => onCall('audio')}>📞</button>
        <button className="icon-btn" title="Video call" onClick={() => onCall('video')}>🎥</button>
      </header>

      <div className="messages" ref={listRef}>
        {chat.messages.length === 0 && (
          <div className="muted center">Say hello to {chat.peer} 👋</div>
        )}
        {chat.messages.map((m) => (
          <MessageBubble key={m.id} msg={m} own={m.sender === me} />
        ))}
      </div>

      <Composer
        onSend={onSend}
        onSendFile={onSendFile}
        onSendVoice={onSendVoice}
        onTyping={onTyping}
      />
    </section>
  );
}
