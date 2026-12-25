import { formatDuration, formatTime } from '../utils.js';
import { mediaUrl } from '../api.js';

function Content({ msg }) {
  const src = mediaUrl(msg.url);
  const caption = msg.caption ? <p className="text">{msg.caption}</p> : null;
  switch (msg.type) {
    case 'text':
      return <p className="text">{msg.text}</p>;
    case 'image':
      return (
        <>
          <img className="media-img" src={src} alt="Shared" />
          {caption}
        </>
      );
    case 'video':
      return (
        <>
          <video className="media-video" src={src} controls playsInline preload="metadata" />
          {caption}
        </>
      );
    case 'voice':
      return (
        <div className="voice">
          <span title="Voice note">🎤</span>
          <audio controls src={src} preload="metadata" />
          {msg.duration != null && <small>{formatDuration(msg.duration)}</small>}
        </div>
      );
    case 'audio':
      return (
        <div className="audio">
          <span>🎵</span>
          <audio controls src={src} preload="metadata" />
        </div>
      );
    default:
      return null;
  }
}

export default function MessageBubble({ msg, own }) {
  const isMedia = msg.type !== 'text';
  return (
    <div className={`bubble-row ${own ? 'own' : ''}`}>
      <div className={`bubble ${isMedia ? 'media' : ''}`}>
        {!own && <div className="sender">{msg.sender}</div>}
        <Content msg={msg} />
        <div className="meta">
          <span>{formatTime(msg.createdAt)}</span>
          {own && <span className="ticks">✓✓</span>}
        </div>
      </div>
    </div>
  );
}
