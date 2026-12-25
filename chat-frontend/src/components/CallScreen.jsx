import { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar.jsx';
import { formatDuration } from '../utils.js';

function StreamVideo({ stream, muted = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream || null;
  }, [stream]);
  // Remote audio plays through this element too, so it is never muted.
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

export default function CallScreen({ state }) {
  const {
    call, localStream, remoteStream, muted, cameraOff, accept, reject, hangup, toggleMic, toggleCam,
  } = state;
  const [seconds, setSeconds] = useState(0);
  const isVideo = call.media === 'video';
  const incoming = call.direction === 'in' && call.status === 'ringing';
  const active = call.status === 'active';

  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [active]);

  const statusText = incoming
    ? `Incoming ${isVideo ? 'video' : 'voice'} call…`
    : call.status === 'ringing'
    ? 'Calling…'
    : call.status === 'connecting'
    ? 'Connecting…'
    : formatDuration(seconds);

  const showRemoteVideo = Boolean(isVideo && remoteStream);

  return (
    <div className="call-screen">
      <StreamVideo stream={remoteStream} className={`remote ${showRemoteVideo ? '' : 'hidden'}`} />
      {!showRemoteVideo && (
        <div className="call-avatar">
          <Avatar name={call.peer} />
          <h2>{call.peer}</h2>
          <p className="muted">{statusText}</p>
        </div>
      )}

      {showRemoteVideo && (
        <div className="call-top">
          <h3>{call.peer}</h3>
          <p>{statusText}</p>
        </div>
      )}

      {isVideo && localStream && (
        <StreamVideo stream={localStream} muted className="local" />
      )}

      <div className="call-controls">
        {incoming ? (
          <>
            <button className="call-btn decline" onClick={reject} title="Decline">✖</button>
            <button className="call-btn accept" onClick={accept} title="Accept">✔</button>
          </>
        ) : (
          <>
            <button className={`call-btn ${muted ? 'off' : ''}`} onClick={toggleMic} title="Mute">
              {muted ? '🔇' : '🎙️'}
            </button>
            {isVideo && (
              <button className={`call-btn ${cameraOff ? 'off' : ''}`} onClick={toggleCam} title="Camera">
                {cameraOff ? '🚫' : '📷'}
              </button>
            )}
            <button className="call-btn decline" onClick={hangup} title="End call">📵</button>
          </>
        )}
      </div>
    </div>
  );
}
