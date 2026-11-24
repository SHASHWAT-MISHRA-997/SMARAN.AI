/**
 * Real-time streaming voice session.
 *
 * Microphone audio is streamed continuously to the backend as 16 kHz PCM while
 * the model's reply streams back as 24 kHz PCM and starts playing immediately.
 * Because both directions are open at once, the user can talk over the
 * assistant and it stops mid-sentence.
 *
 * This deliberately avoids the browser SpeechRecognition API, which is absent
 * in the packaged desktop window and made spoken input silently do nothing.
 */

import { companionHeaders } from './companionAuth.js';
import { openMicrophone } from './voiceSettings.js';

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

const toBase64 = (bytes) => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

const fromBase64 = (value) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

/** Float samples in [-1, 1] to little-endian signed 16-bit PCM. */
const floatToPcm16 = (input) => {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, input[i]));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(output.buffer);
};

export class LiveVoiceSession {
  /**
   * @param {object} handlers - onStateChange, onError, onLevel, onText
   */
  constructor(handlers = {}) {
    this.handlers = handlers;
    // 'gemini' or 'local'. Remembered so a reconnect does not silently
    // switch which engine is answering.
    this.engine = handlers.engine || 'gemini';
    this.socket = null;
    this.micStream = null;
    this.inputContext = null;
    this.outputContext = null;
    this.outputBus = null;
    this.processor = null;
    this.sourceNode = null;
    this.analyser = null;
    this.levelTimer = null;
    this.playbackCursor = 0;
    this.scheduled = [];
    // Pending "she has stopped speaking", fired when the queued audio runs out
    // rather than when the server stops sending.
    this.endOfSpeechTimer = null;
    this.visionStream = null;
    this.visionVideo = null;
    this.visionTimer = null;
    this.muted = false;
    this.closed = false;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      this.micStream?.getAudioTracks().forEach((track) => {
        track.enabled = !this.muted;
      });
    } catch { /* ignore track state errors */ }
  }

  getVisionStream() {
    return this.visionStream;
  }

  _emit(state) {
    this.handlers.onStateChange?.(state);
  }

  async start({ apiBase = '', language = 'en', voice, gender = 'female', persona = 'myra' } = {}) {
    this.closed = false;
    this._emit('connecting');

    // 1. Microphone first: without it there is nothing to stream.
    try {
      this.micStream = await openMicrophone({
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
    } catch (error) {
      this.handlers.onError?.(
        error?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow microphone access to talk.'
          : `Microphone unavailable: ${error?.message || 'no input device'}`,
      );
      this._emit('error');
      return false;
    }

    // 2. Open the bridge to the backend.
    const base = new URL(apiBase || window.location.origin, window.location.origin);
    const scheme = base.protocol === 'https:' ? 'wss:' : 'ws:';
    try {
      // Two engines, one protocol. `local` is faster-whisper, a model in
      // Ollama and Kokoro, all on this machine and needing no key; `live`
      // is Gemini, which is the only one of the two that can see a screen
      // or a camera. The messages either sends are identical, so the only
      // difference here is the path.
      const path = this.engine === 'local' ? '/ws/voice/local' : '/ws/voice/live';
      // A paired phone proves itself with its pairing token; a browser cannot
      // put headers on a WebSocket, so it rides in the query.
      const paired = companionHeaders()['X-Companion-Token'];
      const query = paired ? `?companion_token=${encodeURIComponent(paired)}` : '';
      this.socket = new WebSocket(`${scheme}//${base.host}${path}${query}`);
    } catch  {
      this.handlers.onError?.('Could not open the real-time voice channel.');
      this._emit('error');
      return false;
    }

    this.socket.onopen = () => {
      // gender, not just voice. The local engine speaks through Kokoro, which
      // has its own voices and has never heard of 'Aoede' or 'Puck' - those
      // are Gemini's names. It reads `gender`, and the page was not sending
      // one, so every local call fell back to the default no matter which
      // character was on screen.
      // The model picked in the chat header. The local call answered only
      // through Ollama, so with no Ollama it failed every turn and hung up
      // even with Gemini chosen; the server now answers with this one.
      let model = '';
      // Natural voice (Gemini's native-audio model, no acted persona) unless
      // it has been switched off in Settings -> Voice.
      let natural = true;
      try {
        model = localStorage.getItem('sm_selected_model') || '';
        natural = localStorage.getItem('sm_voice_natural') !== 'false';
      } catch { /* storage off */ }
      this.socket.send(JSON.stringify({ type: 'start', language, voice, gender, persona, model, natural }));
    };
    this.socket.onmessage = (event) => this._handleServerMessage(event);
    this.socket.onerror = () => {
      if (!this.closed) this.handlers.onError?.('The real-time voice connection failed.');
    };
    this.socket.onclose = () => {
      if (!this.closed) this._emit('closed');
    };

    this._startCapture();
    return true;
  }

  _handleServerMessage(event) {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }

    switch (payload.type) {
      case 'ready':
        this._emit('listening');
        break;
      case 'thinking':
        this._emit('thinking');
        break;
      case 'audio':
        // More audio arrived, so any pending "she has finished" is wrong.
        this._cancelEndOfSpeech();
        this._playChunk(payload.data);
        this._emit('speaking');
        break;
      case 'text':
      case 'assistant_transcript':
        if (payload.role === 'user') {
          this.handlers.onUserTranscript?.(payload.text);
        } else {
          this.handlers.onText?.(payload.text);
        }
        break;
      case 'user_transcript':
        this.handlers.onUserTranscript?.(payload.text);
        break;
      // Gemini asked SMARAN to do something (backend do_on_computer /
      // smaran_control): one of the app's own controls, or a step of a task
      // being done on the computer.
      case 'ui_action':
        this.handlers.onUiAction?.(payload);
        break;
      case 'action_step':
        this.handlers.onActionStep?.(payload);
        break;
      case 'interrupted':
        // The user started talking: drop whatever is still queued.
        this._cancelEndOfSpeech();
        this._stopPlayback();
        this._emit('listening');
        break;
      case 'turn_complete':
        // turn_complete means the server has finished *sending*, not that she
        // has finished *speaking*. Chunks are queued back to back and are
        // still playing when it arrives. Switching to 'listening' here is why
        // the character said one line and then stood still while the voice
        // carried on: the animation follows this state, and the state had
        // already moved on.
        this.handlers.onTurnComplete?.();
        this._emitWhenPlaybackEnds();
        break;
      case 'error':
        this.handlers.onError?.(payload.message || 'Real-time voice error.');
        this._emit('error');
        break;
      default:
        break;
    }
  }

  _startCapture() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    this.inputContext = new AudioContextClass({ sampleRate: INPUT_SAMPLE_RATE });
    this.sourceNode = this.inputContext.createMediaStreamSource(this.micStream);

    this.analyser = this.inputContext.createAnalyser();
    this.analyser.fftSize = 512;
    this.sourceNode.connect(this.analyser);

    // 1024 samples (~64 ms at 16 kHz) streams words promptly instead of buffering 256 ms chunks.
    this.processor = this.inputContext.createScriptProcessor(1024, 1, 1);
    this.processor.onaudioprocess = (event) => {
      if (this.closed || this.muted || this.socket?.readyState !== WebSocket.OPEN) return;
      const samples = event.inputBuffer.getChannelData(0);
      this.socket.send(JSON.stringify({ type: 'audio', data: toBase64(floatToPcm16(samples)) }));
    };
    this.sourceNode.connect(this.processor);
    this.processor.connect(this.inputContext.destination);

    const samples = new Float32Array(this.analyser.fftSize);
    this.levelTimer = window.setInterval(() => {
      if (!this.analyser) return;
      if (this.muted) {
        this.handlers.onLevel?.(0);
        return;
      }
      this.analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (let i = 0; i < samples.length; i += 1) energy += samples[i] * samples[i];
      const db = 10 * Math.log10(energy / Math.max(1, samples.length) + 1e-12);
      const level = Math.max(0, Math.min(100, Math.round((db + 65) * 1.9)));
      this.handlers.onLevel?.(level);
    }, 50);
  }

  _cancelEndOfSpeech() {
    if (this.endOfSpeechTimer) {
      clearTimeout(this.endOfSpeechTimer);
      this.endOfSpeechTimer = null;
    }
  }

  /** Report that she has stopped speaking when the sound actually stops. */
  _emitWhenPlaybackEnds() {
    this._cancelEndOfSpeech();

    const context = this.outputContext;
    if (!context) {
      this._emit('listening');
      return;
    }

    // playbackCursor is where the queued audio runs out, on the audio clock.
    const remaining = (this.playbackCursor || 0) - context.currentTime;
    if (remaining <= 0.05) {
      this._emit('listening');
      return;
    }

    this.endOfSpeechTimer = setTimeout(() => {
      this.endOfSpeechTimer = null;
      if (!this.closed) this._emit('listening');
    }, remaining * 1000 + 80);
  }

  _playChunk(base64Audio) {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!this.outputContext) {
        this.outputContext = new AudioContextClass({ sampleRate: OUTPUT_SAMPLE_RATE });
        // Everything the assistant says passes through this node, giving the
        // avatar a signal to derive mouth shapes from.
        this.outputBus = this.outputContext.createGain();
        this.outputBus.connect(this.outputContext.destination);
        this.handlers.onSpeechBus?.(this.outputBus, this.outputContext);
      }
      const bytes = fromBase64(base64Audio);
      const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
      const buffer = this.outputContext.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) channel[i] = samples[i] / 32768;

      const source = this.outputContext.createBufferSource();
      source.buffer = buffer;
      source.connect(this.outputBus || this.outputContext.destination);

      // Queue chunks back to back so speech comes out continuous.
      const now = this.outputContext.currentTime;
      const startAt = Math.max(now, this.playbackCursor);
      source.start(startAt);
      this.playbackCursor = startAt + buffer.duration;

      this.scheduled.push(source);
      source.onended = () => {
        this.scheduled = this.scheduled.filter((item) => item !== source);
      };
    } catch (error) {
      this.handlers.onError?.(`Audio playback failed: ${error?.message || 'unknown error'}`);
    }
  }

  _stopPlayback() {
    // Whatever was waiting to say "she has finished" is about to be wrong in
    // the other direction: the sound is being cut short, not left to run out.
    this._cancelEndOfSpeech();
    this.scheduled.forEach((source) => {
      try { source.stop(); } catch { /* already finished */ }
    });
    this.scheduled = [];
    this.playbackCursor = 0;
  }

  /**
   * Share what is on screen (or the camera) with the assistant.
   *
   * Frames are sent a couple of times a second as small JPEGs — enough for the
   * model to follow along without flooding the connection.
   */
  async startVision(mode = 'screen') {
    await this.stopVision();
    try {
      this.visionStream = mode === 'camera'
        ? await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720, facingMode: { ideal: 'environment' } } })
        : await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    } catch (error) {
      this.handlers.onError?.(
        error?.name === 'NotAllowedError'
          ? (mode === 'camera' ? 'Camera permission was declined.' : 'Screen sharing was cancelled.')
          : `Could not capture ${mode}: ${error?.message || 'unavailable'}`,
      );
      return false;
    }

    // Stop cleanly if the user ends sharing from the browser's own control.
    this.visionStream.getVideoTracks()[0]?.addEventListener('ended', () => this.stopVision());

    const video = document.createElement('video');
    video.srcObject = this.visionStream;
    video.muted = true;
    video.playsInline = true;
    await video.play().catch(() => {});
    this.visionVideo = video;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');

    this.visionTimer = window.setInterval(() => {
      if (this.closed || this.socket?.readyState !== WebSocket.OPEN) return;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return;
      // Downscale: the model reads these fine and it keeps the stream light.
      const scale = Math.min(1, 1024 / width);
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.6);
      this.socket.send(JSON.stringify({
        type: 'image',
        mime: 'image/jpeg',
        data: dataUrl.split(',')[1],
      }));
    }, 500);

    this.handlers.onVisionChange?.(mode);
    return true;
  }

  async stopVision() {
    if (this.visionTimer) window.clearInterval(this.visionTimer);
    this.visionTimer = null;
    try { this.visionStream?.getTracks().forEach((t) => t.stop()); } catch { /* already stopped */ }
    this.visionStream = null;
    if (this.visionVideo) {
      try { this.visionVideo.pause(); } catch { /* fine */ }
      this.visionVideo.srcObject = null;
      this.visionVideo = null;
    }
    this.handlers.onVisionChange?.('off');
  }

  sendText(text) {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'text', text }));
    }
  }

  async stop() {
    this.closed = true;
    await this.stopVision();
    this._stopPlayback();
    if (this.levelTimer) window.clearInterval(this.levelTimer);
    try { this.socket?.send(JSON.stringify({ type: 'close' })); } catch { /* closing anyway */ }
    try { this.socket?.close(); } catch { /* already closed */ }
    try { this.processor?.disconnect(); } catch { /* not connected */ }
    try { this.sourceNode?.disconnect(); } catch { /* not connected */ }
    try { this.micStream?.getTracks().forEach((track) => track.stop()); } catch { /* gone */ }
    try { await this.inputContext?.close(); } catch { /* already closed */ }
    try { await this.outputContext?.close(); } catch { /* already closed */ }
    this.inputContext = null;
    this.outputContext = null;
    this._emit('idle');
  }
}
