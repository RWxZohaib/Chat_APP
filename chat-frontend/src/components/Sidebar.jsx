import { useState } from 'react';
import Avatar from './Avatar.jsx';
import { formatTime, previewOf } from '../utils.js';

export default function Sidebar({ me, connected, chats, online, activeRoom, onSelect, onLogout }) {
  const [search, setSearch] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [target, setTarget] = useState('');

  const filtered = chats.filter((c) => c.peer?.toLowerCase().includes(search.toLowerCase()));
  const onlineOthers = online.filter((u) => u !== me);

  const startNew = (peer) => {
    onSelect(peer);
    setNewChatOpen(false);
    setTarget('');
  };

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <Avatar name={me} />
        <div className="grow">
          <strong>{me}</strong>
          <span className={`status ${connected ? 'ok' : 'bad'}`}>
            {connected ? 'Online' : 'Connecting…'}
          </span>
        </div>
        <button className="icon-btn" title="New chat" onClick={() => setNewChatOpen((o) => !o)}>＋</button>
        <button className="icon-btn" title="Log out" onClick={onLogout}>⎋</button>
      </header>

      {newChatOpen && (
        <div className="new-chat">
          <form onSubmit={(e) => {
            e.preventDefault();
            const t = target.trim();
            if (t && t !== me) startNew(t);
          }}>
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Type a username and press Enter"
            />
          </form>
          <div className="section-title">Online now</div>
          {onlineOthers.length === 0 && <div className="muted">No one else is online</div>}
          {onlineOthers.map((u) => (
            <button key={u} className="list-item" onClick={() => startNew(u)}>
              <Avatar name={u} online />
              <span>{u}</span>
            </button>
          ))}
        </div>
      )}

      <div className="search">
        <input
          placeholder="Search chats"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="chat-list">
        {filtered.map((c) => {
          const last = c.messages[c.messages.length - 1];
          return (
            <button
              key={c.room}
              className={`list-item ${c.room === activeRoom ? 'active' : ''}`}
              onClick={() => onSelect(c.peer)}
            >
              <Avatar name={c.peer} online={online.includes(c.peer)} />
              <div className="grow">
                <div className="row">
                  <strong>{c.peer}</strong>
                  {last && <small>{formatTime(last.createdAt)}</small>}
                </div>
                <div className="row">
                  <span className="preview">
                    {last ? `${last.sender === me ? 'You: ' : ''}${previewOf(last)}` : 'No messages yet'}
                  </span>
                  {c.unread > 0 && <span className="badge">{c.unread}</span>}
                </div>
              </div>
            </button>
          );
        })}
        {filtered.length === 0 && (
          <div className="muted pad">No chats yet. Press ＋ to start one.</div>
        )}
      </div>
    </aside>
  );
}
