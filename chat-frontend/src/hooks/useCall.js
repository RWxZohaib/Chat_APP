import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchIceServers } from '../api.js';

/**
 * 1:1 audio/video calls over WebRTC.
 * The backend only relays signaling (call:invite, call:accept, call:signal, call:end, ...).
 *
 * Call flow
 *   Caller: call:invite -> (callee accepts) call:accepted -> createOffer -> call:signal(sdp)
 *   Callee: call:incoming -> accept(): create peer, then call:accept -> receives offer -> answer
 *   Both:   exchange ICE candidates through call:signal
 */
export function useCall(socket, onNotice) {
  const [call, setCallState] = useState(null);       // { callId, peer, media, direction, status }
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);

  const callRef = useRef(null);        // latest call value, readable from socket handlers
  const pcRef = useRef(null);          // RTCPeerConnection
  const localRef = useRef(null);       // local MediaStream
  const pendingIce = useRef([]);       // ICE candidates that arrived before the remote description
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;

  const setCall = useCallback((value) => {
    callRef.current = value;
    setCallState(value);
  }, []);

  const patchCall = useCallback((patch) => {
    if (!callRef.current) return;
    setCall({ ...callRef.current, ...patch });
  }, [setCall]);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    pendingIce.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOff(false);
    setCall(null);
  }, [setCall]);

  const ensureLocalStream = useCallback(async (media) => {
    if (localRef.current) return localRef.current;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: media === 'video',
    });
    localRef.current = stream;
    setLocalStream(stream);
    return stream;
  }, []);

  const createPeer = useCallback(async (callId, media) => {
    const { iceServers } = await fetchIceServers();
    const pc = new RTCPeerConnection({ iceServers });
    pcRef.current = pc;

    const stream = await ensureLocalStream(media);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.ontrack = (event) => setRemoteStream(event.streams[0]);
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit('call:signal', { callId, data: { candidate: event.candidate } });
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') patchCall({ status: 'active' });
      if (pc.connectionState === 'failed') {
        socket.emit('call:end', { callId });
        noticeRef.current?.('Call failed. The network may block direct connections.');
        cleanup();
      }
    };
    return pc;
  }, [socket, ensureLocalStream, patchCall, cleanup]);

  // ----- Actions -----
  const startCall = useCallback(async (peer, media) => {
    if (callRef.current) return noticeRef.current?.('You are already in a call');
    try {
      await ensureLocalStream(media); // ask for camera/mic before ringing
    } catch {
      return noticeRef.current?.('Camera or microphone permission denied');
    }
    const res = await socket.emitWithAck('call:invite', { to: peer, media });
    if (!res.ok) {
      cleanup();
      return noticeRef.current?.(res.error);
    }
    setCall({ callId: res.callId, peer, media, direction: 'out', status: 'ringing' });
  }, [socket, ensureLocalStream, cleanup, setCall]);

  const accept = useCallback(async () => {
    const c = callRef.current;
    if (!c || c.direction !== 'in') return;
    try {
      // Create the peer first so it can receive the caller's offer as soon as it arrives
      await createPeer(c.callId, c.media);
      patchCall({ status: 'connecting' });
      socket.emit('call:accept', { callId: c.callId });
    } catch {
      socket.emit('call:reject', { callId: c.callId });
      noticeRef.current?.('Could not access camera or microphone');
      cleanup();
    }
  }, [socket, createPeer, patchCall, cleanup]);

  const reject = useCallback(() => {
    const c = callRef.current;
    if (!c) return;
    socket.emit('call:reject', { callId: c.callId });
    cleanup();
  }, [socket, cleanup]);

  const hangup = useCallback(() => {
    const c = callRef.current;
    if (c) socket.emit('call:end', { callId: c.callId });
    cleanup();
  }, [socket, cleanup]);

  const toggleMic = useCallback(() => {
    localRef.current?.getAudioTracks().forEach((t) => { t.enabled = muted; });
    setMuted(!muted);
  }, [muted]);

  const toggleCam = useCallback(() => {
    localRef.current?.getVideoTracks().forEach((t) => { t.enabled = cameraOff; });
    setCameraOff(!cameraOff);
  }, [cameraOff]);

  // ----- Socket events -----
  useEffect(() => {
    if (!socket) return undefined;

    const onIncoming = ({ callId, from, media }) => {
      if (callRef.current) return socket.emit('call:reject', { callId }); // already busy
      setCall({ callId, peer: from, media, direction: 'in', status: 'ringing' });
    };

    const onAccepted = async ({ callId }) => {
      const c = callRef.current;
      if (!c || c.callId !== callId || c.direction !== 'out') return;
      try {
        patchCall({ status: 'connecting' });
        const pc = await createPeer(callId, c.media);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('call:signal', { callId, data: { sdp: pc.localDescription } });
      } catch (err) {
        console.error(err);
        noticeRef.current?.('Could not start the call');
        hangup();
      }
    };

    const onSignal = async ({ callId, data }) => {
      const pc = pcRef.current;
      const c = callRef.current;
      if (!pc || !c || c.callId !== callId) return;
      try {
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          for (const candidate of pendingIce.current.splice(0)) {
            await pc.addIceCandidate(candidate);
          }
          if (data.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            socket.emit('call:signal', { callId, data: { sdp: pc.localDescription } });
          }
        } else if (data.candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
          else pendingIce.current.push(data.candidate);
        }
      } catch (err) {
        console.error('Signaling error', err);
      }
    };

    const onEnded = ({ reason }) => {
      if (!callRef.current) return; // we already ended it locally
      const messages = {
        rejected: 'Call declined',
        'no-answer': 'No answer',
        disconnected: 'The other person disconnected',
        ended: 'Call ended',
      };
      cleanup();
      noticeRef.current?.(messages[reason] || 'Call ended');
    };

    socket.on('call:incoming', onIncoming);
    socket.on('call:accepted', onAccepted);
    socket.on('call:signal', onSignal);
    socket.on('call:ended', onEnded);
    return () => {
      socket.off('call:incoming', onIncoming);
      socket.off('call:accepted', onAccepted);
      socket.off('call:signal', onSignal);
      socket.off('call:ended', onEnded);
    };
  }, [socket, createPeer, patchCall, setCall, cleanup, hangup]);

  return {
    call,
    localStream,
    remoteStream,
    muted,
    cameraOff,
    startCall,
    accept,
    reject,
    hangup,
    toggleMic,
    toggleCam,
  };
}