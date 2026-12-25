import { useState } from 'react';

export default function Login({ onLogin }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const submit = (e) => {
    e.preventDefault();
    const value = name.trim();
    if (!/^[\w.-]{2,32}$/.test(value)) {
      return setError('Use 2 to 32 letters, numbers, dots, dashes or underscores.');
    }
    onLogin(value);
  };

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="logo">💬</div>
        <h1>Chat</h1>
        <p className="muted">Pick a username to start chatting</p>
        <input
          autoFocus
          value={name}
          placeholder="Username"
          onChange={(e) => { setName(e.target.value); setError(''); }}
        />
        {error && <div className="error">{error}</div>}
        <button type="submit">Continue</button>
      </form>
    </div>
  );
}
