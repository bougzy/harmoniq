// drumSynth.ts - Complete drum synthesizer using Web Audio API
// All sounds are synthesized from OscillatorNodes and noise buffers. No samples.

import { getAudioContext } from '@/lib/audio/audioEngine';
export { getAudioContext };

// ---------------------------------------------------------------------------
// Drum voice metadata
// ---------------------------------------------------------------------------

export const DRUM_VOICES: Array<{ name: string; color: string }> = [
  // Classic kit
  { name: 'kick', color: '#ef4444' },
  { name: 'snare', color: '#f59e0b' },
  { name: 'hihat', color: '#22d3ee' },
  { name: 'openhat', color: '#06b6d4' },
  { name: 'clap', color: '#a855f7' },
  { name: 'rim', color: '#10b981' },
  { name: 'tom', color: '#fbbf24' },
  { name: 'crash', color: '#c084fc' },
  // African percussion & melodic hits
  { name: 'conga', color: '#e67e22' },
  { name: 'bongo', color: '#d4a574' },
  { name: 'shaker', color: '#8bc34a' },
  { name: 'cowbell', color: '#ffd700' },
  { name: 'agogo', color: '#ff6b9d' },
  { name: 'talkdrum', color: '#9b59b6' },
  { name: 'trumpet', color: '#e74c3c' },
  { name: 'bass', color: '#3498db' },
  { name: 'bassguitar', color: '#1abc9c' },
];

// ---------------------------------------------------------------------------
// Cached noise buffers - avoids GC pressure from creating buffers on every hit
// ---------------------------------------------------------------------------

const noiseCache = new Map<string, AudioBuffer>();

function getCachedNoiseBuffer(ctx: AudioContext, duration: number): AudioBuffer {
  const key = `${ctx.sampleRate}-${duration}`;
  const cached = noiseCache.get(key);
  if (cached) return cached;

  const sampleRate = ctx.sampleRate;
  const length = Math.ceil(sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseCache.set(key, buffer);
  return buffer;
}

// Pre-warm common durations on first use
let prewarmed = false;
function prewarmNoiseBuffers(ctx: AudioContext): void {
  if (prewarmed) return;
  prewarmed = true;
  // Pre-generate noise buffers for all drum durations
  const durations = [0.1, 0.15, 0.2, 0.3, 0.5, 2.0];
  for (const d of durations) {
    getCachedNoiseBuffer(ctx, d);
  }
}

// Cached waveshaper curve for kick
let kickCurve: Float32Array | null = null;
function getKickCurve(): Float32Array {
  if (kickCurve) return kickCurve;
  const curveLength = 4096;
  kickCurve = new Float32Array(curveLength);
  for (let i = 0; i < curveLength; i++) {
    const x = (i * 2) / curveLength - 1;
    kickCurve[i] = Math.tanh(x * 3);
  }
  return kickCurve;
}

// ---------------------------------------------------------------------------
// 1. Kick - pitched oscillator sweep with distortion
// ---------------------------------------------------------------------------

function synthKick(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;
  prewarmNoiseBuffers(ctx);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, time);
  osc.frequency.exponentialRampToValueAtTime(40, time + 0.1);

  const waveshaper = ctx.createWaveShaper();
  waveshaper.curve = getKickCurve() as Float32Array<ArrayBuffer>;
  waveshaper.oversample = '4x';

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(velocity, time + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.001 + 0.4);

  osc.connect(waveshaper);
  waveshaper.connect(gain);
  gain.connect(destination);

  osc.start(time);
  osc.stop(time + 0.5);
}

// ---------------------------------------------------------------------------
// 2. Snare - two body oscillators + bandpass-filtered white noise
// ---------------------------------------------------------------------------

function synthSnare(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;

  const freqs = [180, 330];
  for (const freq of freqs) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, time);

    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(velocity * 0.5, time);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);

    osc.connect(bodyGain);
    bodyGain.connect(destination);

    osc.start(time);
    osc.stop(time + 0.15);
  }

  const noiseBuffer = getCachedNoiseBuffer(ctx, 0.3);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(3000, time);
  bandpass.Q.setValueAtTime(1, time);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(velocity, time);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);

  noiseSrc.connect(bandpass);
  bandpass.connect(noiseGain);
  noiseGain.connect(destination);

  noiseSrc.start(time);
  noiseSrc.stop(time + 0.3);
}

// ---------------------------------------------------------------------------
// 3. Hi-hat (closed) - highpass + bandpass filtered noise, short decay
// ---------------------------------------------------------------------------

function synthHihat(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;
  const duration = 0.1;
  const noiseBuffer = getCachedNoiseBuffer(ctx, duration);

  const noiseSrc1 = ctx.createBufferSource();
  noiseSrc1.buffer = noiseBuffer;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(7000, time);

  const gain1 = ctx.createGain();
  gain1.gain.setValueAtTime(velocity * 0.6, time);
  gain1.gain.exponentialRampToValueAtTime(0.001, time + 0.05);

  noiseSrc1.connect(highpass);
  highpass.connect(gain1);
  gain1.connect(destination);

  noiseSrc1.start(time);
  noiseSrc1.stop(time + duration);

  const noiseSrc2 = ctx.createBufferSource();
  noiseSrc2.buffer = noiseBuffer;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(10000, time);

  const gain2 = ctx.createGain();
  gain2.gain.setValueAtTime(velocity * 0.6, time);
  gain2.gain.exponentialRampToValueAtTime(0.001, time + 0.05);

  noiseSrc2.connect(bandpass);
  bandpass.connect(gain2);
  gain2.connect(destination);

  noiseSrc2.start(time);
  noiseSrc2.stop(time + duration);
}

// ---------------------------------------------------------------------------
// 4. Open hi-hat - same as closed but with longer decay 0.3s
// ---------------------------------------------------------------------------

function synthOpenHat(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;
  const duration = 0.5;
  const noiseBuffer = getCachedNoiseBuffer(ctx, duration);

  const noiseSrc1 = ctx.createBufferSource();
  noiseSrc1.buffer = noiseBuffer;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(7000, time);

  const gain1 = ctx.createGain();
  gain1.gain.setValueAtTime(velocity * 0.6, time);
  gain1.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

  noiseSrc1.connect(highpass);
  highpass.connect(gain1);
  gain1.connect(destination);

  noiseSrc1.start(time);
  noiseSrc1.stop(time + duration);

  const noiseSrc2 = ctx.createBufferSource();
  noiseSrc2.buffer = noiseBuffer;

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(10000, time);

  const gain2 = ctx.createGain();
  gain2.gain.setValueAtTime(velocity * 0.6, time);
  gain2.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

  noiseSrc2.connect(bandpass);
  bandpass.connect(gain2);
  gain2.connect(destination);

  noiseSrc2.start(time);
  noiseSrc2.stop(time + duration);
}

// ---------------------------------------------------------------------------
// 5. Clap - four offset noise bursts through bandpass at 1200 Hz
// ---------------------------------------------------------------------------

function synthClap(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;
  const noiseBuffer = getCachedNoiseBuffer(ctx, 0.3);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(1200, time);
  bandpass.connect(destination);

  const offsets = [0, 0.01, 0.02, 0.03];

  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[i];
    const isLast = i === offsets.length - 1;
    const decay = isLast ? 0.1 : 0.01;

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;

    const burstGain = ctx.createGain();
    burstGain.gain.setValueAtTime(0, time + offset);
    burstGain.gain.linearRampToValueAtTime(velocity, time + offset + 0.001);
    burstGain.gain.exponentialRampToValueAtTime(
      0.001,
      time + offset + 0.001 + decay
    );

    noiseSrc.connect(burstGain);
    burstGain.connect(bandpass);

    const burstDuration = decay + 0.05;
    noiseSrc.start(time + offset);
    noiseSrc.stop(time + offset + burstDuration);
  }
}

// ---------------------------------------------------------------------------
// 6. Rim - square wave at 800 Hz through highpass, very short decay
// ---------------------------------------------------------------------------

function synthRim(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;

  const osc = ctx.createOscillator();
  osc.type = 'square';
  osc.frequency.setValueAtTime(800, time);

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(2000, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(velocity, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.03);

  osc.connect(highpass);
  highpass.connect(gain);
  gain.connect(destination);

  osc.start(time);
  osc.stop(time + 0.05);
}

// ---------------------------------------------------------------------------
// 7. Tom - sine wave sweep 200 Hz -> 80 Hz, decay 0.3s
// ---------------------------------------------------------------------------

function synthTom(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(200, time);
  osc.frequency.exponentialRampToValueAtTime(80, time + 0.15);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(velocity, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

  osc.connect(gain);
  gain.connect(destination);

  osc.start(time);
  osc.stop(time + 0.4);
}

// ---------------------------------------------------------------------------
// 8. Crash - highpass filtered noise (1.5s decay) + sine at 300 Hz (0.5s)
// ---------------------------------------------------------------------------

function synthCrash(
  time: number,
  destination: AudioNode,
  velocity: number
): void {
  const ctx = destination.context as AudioContext;

  const noiseBuffer = getCachedNoiseBuffer(ctx, 2.0);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.setValueAtTime(4000, time);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(velocity, time);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, time + 1.5);

  noiseSrc.connect(highpass);
  highpass.connect(noiseGain);
  noiseGain.connect(destination);

  noiseSrc.start(time);
  noiseSrc.stop(time + 2.0);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(300, time);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(velocity * 0.4, time);
  oscGain.gain.exponentialRampToValueAtTime(0.001, time + 0.5);

  osc.connect(oscGain);
  oscGain.connect(destination);

  osc.start(time);
  osc.stop(time + 0.6);
}

// ---------------------------------------------------------------------------
// 9. Conga - pitched body drum with slap transient
// ---------------------------------------------------------------------------

function synthConga(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(280, time);
  osc.frequency.exponentialRampToValueAtTime(180, time + 0.08);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0, time);
  bodyGain.gain.linearRampToValueAtTime(velocity * 0.9, time + 0.002);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.35);

  osc.connect(bodyGain);
  bodyGain.connect(destination);
  osc.start(time);
  osc.stop(time + 0.45);

  // Slap transient
  const noiseBuffer = getCachedNoiseBuffer(ctx, 0.1);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1800, time);
  bp.Q.setValueAtTime(2.0, time);

  const slapGain = ctx.createGain();
  slapGain.gain.setValueAtTime(velocity * 0.3, time);
  slapGain.gain.exponentialRampToValueAtTime(0.001, time + 0.04);

  noiseSrc.connect(bp);
  bp.connect(slapGain);
  slapGain.connect(destination);
  noiseSrc.start(time);
  noiseSrc.stop(time + 0.1);
}

// ---------------------------------------------------------------------------
// 10. Bongo - higher pitched hand drum with click transient
// ---------------------------------------------------------------------------

function synthBongo(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(420, time);
  osc.frequency.exponentialRampToValueAtTime(280, time + 0.05);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0, time);
  bodyGain.gain.linearRampToValueAtTime(velocity * 0.85, time + 0.001);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);

  osc.connect(bodyGain);
  bodyGain.connect(destination);
  osc.start(time);
  osc.stop(time + 0.3);

  // Click transient
  const noiseBuffer = getCachedNoiseBuffer(ctx, 0.1);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(3000, time);

  const clickGain = ctx.createGain();
  clickGain.gain.setValueAtTime(velocity * 0.2, time);
  clickGain.gain.exponentialRampToValueAtTime(0.001, time + 0.025);

  noiseSrc.connect(hp);
  hp.connect(clickGain);
  clickGain.connect(destination);
  noiseSrc.start(time);
  noiseSrc.stop(time + 0.1);
}

// ---------------------------------------------------------------------------
// 11. Shaker - dual bandpass filtered noise (sekere/cabasa)
// ---------------------------------------------------------------------------

function synthShaker(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;
  const duration = 0.15;
  const noiseBuffer = getCachedNoiseBuffer(ctx, duration);

  // Low band
  const ns1 = ctx.createBufferSource();
  ns1.buffer = noiseBuffer;
  const bp1 = ctx.createBiquadFilter();
  bp1.type = 'bandpass';
  bp1.frequency.setValueAtTime(8000, time);
  bp1.Q.setValueAtTime(1.5, time);
  const g1 = ctx.createGain();
  g1.gain.setValueAtTime(velocity * 0.4, time);
  g1.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
  ns1.connect(bp1);
  bp1.connect(g1);
  g1.connect(destination);
  ns1.start(time);
  ns1.stop(time + duration);

  // High band
  const ns2 = ctx.createBufferSource();
  ns2.buffer = noiseBuffer;
  const bp2 = ctx.createBiquadFilter();
  bp2.type = 'bandpass';
  bp2.frequency.setValueAtTime(12000, time);
  bp2.Q.setValueAtTime(1.0, time);
  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(velocity * 0.3, time);
  g2.gain.exponentialRampToValueAtTime(0.001, time + 0.06);
  ns2.connect(bp2);
  bp2.connect(g2);
  g2.connect(destination);
  ns2.start(time);
  ns2.stop(time + duration);
}

// ---------------------------------------------------------------------------
// 12. Cowbell - two detuned square waves through bandpass (808-style)
// ---------------------------------------------------------------------------

function synthCowbell(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(2000, time);
  bp.Q.setValueAtTime(3.0, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(velocity * 0.5, time + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.4);

  bp.connect(gain);
  gain.connect(destination);

  for (const freq of [560, 845]) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);
    osc.connect(bp);
    osc.start(time);
    osc.stop(time + 0.5);
  }
}

// ---------------------------------------------------------------------------
// 13. Agogo bell - Yoruba double bell
// ---------------------------------------------------------------------------

function synthAgogo(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(900, time);
  bp.Q.setValueAtTime(2.0, time);
  bp.connect(destination);

  // Low bell
  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(690, time);
  const g1 = ctx.createGain();
  g1.gain.setValueAtTime(velocity * 0.45, time);
  g1.gain.exponentialRampToValueAtTime(0.001, time + 0.5);
  osc1.connect(g1);
  g1.connect(bp);
  osc1.start(time);
  osc1.stop(time + 0.6);

  // High bell
  const osc2 = ctx.createOscillator();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(1040, time);
  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(velocity * 0.35, time);
  g2.gain.exponentialRampToValueAtTime(0.001, time + 0.35);
  osc2.connect(g2);
  g2.connect(bp);
  osc2.start(time);
  osc2.stop(time + 0.45);
}

// ---------------------------------------------------------------------------
// 14. Talking drum (dundun) - characteristic rise-fall pitch sweep
// ---------------------------------------------------------------------------

function synthTalkingDrum(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  // Body with pitch rise-fall (the "talking" effect)
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, time);
  osc.frequency.exponentialRampToValueAtTime(400, time + 0.08);
  osc.frequency.exponentialRampToValueAtTime(120, time + 0.4);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0, time);
  bodyGain.gain.linearRampToValueAtTime(velocity * 0.9, time + 0.003);
  bodyGain.gain.setValueAtTime(velocity * 0.85, time + 0.1);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.5);

  osc.connect(bodyGain);
  bodyGain.connect(destination);
  osc.start(time);
  osc.stop(time + 0.6);

  // Strike transient
  const noiseBuffer = getCachedNoiseBuffer(ctx, 0.1);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1500, time);
  bp.Q.setValueAtTime(1.5, time);

  const strikeGain = ctx.createGain();
  strikeGain.gain.setValueAtTime(velocity * 0.25, time);
  strikeGain.gain.exponentialRampToValueAtTime(0.001, time + 0.03);

  noiseSrc.connect(bp);
  bp.connect(strikeGain);
  strikeGain.connect(destination);
  noiseSrc.start(time);
  noiseSrc.stop(time + 0.1);
}

// ---------------------------------------------------------------------------
// 15. Trumpet stab - sawtooth through dual formant filters
// ---------------------------------------------------------------------------

function synthTrumpetStab(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(440, time);

  // Formant 1 (~800 Hz, "ah" vowel)
  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass';
  f1.frequency.setValueAtTime(800, time);
  f1.Q.setValueAtTime(5.0, time);
  const fg1 = ctx.createGain();
  fg1.gain.setValueAtTime(0.5, time);

  // Formant 2 (~2800 Hz, brightness)
  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass';
  f2.frequency.setValueAtTime(2800, time);
  f2.Q.setValueAtTime(5.0, time);
  const fg2 = ctx.createGain();
  fg2.gain.setValueAtTime(0.5, time);

  // Output envelope
  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(0, time);
  outGain.gain.linearRampToValueAtTime(velocity * 0.6, time + 0.005);
  outGain.gain.setValueAtTime(velocity * 0.5, time + 0.08);
  outGain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);

  osc.connect(f1);
  osc.connect(f2);
  f1.connect(fg1);
  f2.connect(fg2);
  fg1.connect(outGain);
  fg2.connect(outGain);
  outGain.connect(destination);

  osc.start(time);
  osc.stop(time + 0.25);
}

// ---------------------------------------------------------------------------
// 16. Bass hit - low sine + sub-octave with light waveshaping
// ---------------------------------------------------------------------------

function synthBassHit(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  // Main oscillator with pitch drop
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(80, time);
  osc.frequency.exponentialRampToValueAtTime(55, time + 0.15);

  const waveshaper = ctx.createWaveShaper();
  waveshaper.curve = getKickCurve() as Float32Array<ArrayBuffer>;
  waveshaper.oversample = '2x';

  const mainGain = ctx.createGain();
  mainGain.gain.setValueAtTime(0, time);
  mainGain.gain.linearRampToValueAtTime(velocity * 0.8, time + 0.003);
  mainGain.gain.exponentialRampToValueAtTime(0.001, time + 0.4);

  osc.connect(waveshaper);
  waveshaper.connect(mainGain);
  mainGain.connect(destination);
  osc.start(time);
  osc.stop(time + 0.5);

  // Sub-oscillator one octave below
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(40, time);
  sub.frequency.exponentialRampToValueAtTime(27.5, time + 0.15);

  const subGain = ctx.createGain();
  subGain.gain.setValueAtTime(velocity * 0.4, time);
  subGain.gain.exponentialRampToValueAtTime(0.001, time + 0.35);

  sub.connect(subGain);
  subGain.connect(destination);
  sub.start(time);
  sub.stop(time + 0.45);
}

// ---------------------------------------------------------------------------
// 17. Bass guitar - plucked electric bass with harmonics and lowpass filter
// ---------------------------------------------------------------------------

function synthBassGuitar(time: number, destination: AudioNode, velocity: number): void {
  const ctx = destination.context as AudioContext;

  // Fundamental - sawtooth for rich harmonics (E2 = ~82 Hz)
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(82.41, time);

  // Second oscillator - slight detune for thickness
  const osc2 = ctx.createOscillator();
  osc2.type = 'square';
  osc2.frequency.setValueAtTime(82.41, time);
  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(velocity * 0.15, time);
  osc2Gain.gain.exponentialRampToValueAtTime(0.001, time + 0.3);

  // Lowpass filter with quick sweep down (pluck character)
  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(1800, time);
  lpf.frequency.exponentialRampToValueAtTime(300, time + 0.12);
  lpf.Q.setValueAtTime(2.5, time);
  lpf.Q.linearRampToValueAtTime(0.5, time + 0.1);

  // Pluck transient - noise burst for finger/pick attack
  const noiseBuffer = getCachedNoiseBuffer(ctx, 0.1);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuffer;
  const pluckBP = ctx.createBiquadFilter();
  pluckBP.type = 'bandpass';
  pluckBP.frequency.setValueAtTime(2200, time);
  pluckBP.Q.setValueAtTime(3.0, time);
  const pluckGain = ctx.createGain();
  pluckGain.gain.setValueAtTime(velocity * 0.2, time);
  pluckGain.gain.exponentialRampToValueAtTime(0.001, time + 0.02);

  noiseSrc.connect(pluckBP);
  pluckBP.connect(pluckGain);
  pluckGain.connect(destination);
  noiseSrc.start(time);
  noiseSrc.stop(time + 0.1);

  // Amplitude envelope - quick attack, moderate sustain, natural release
  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(0, time);
  outGain.gain.linearRampToValueAtTime(velocity * 0.7, time + 0.003);
  outGain.gain.setValueAtTime(velocity * 0.6, time + 0.05);
  outGain.gain.exponentialRampToValueAtTime(0.001, time + 0.6);

  osc.connect(lpf);
  osc2.connect(osc2Gain);
  osc2Gain.connect(lpf);
  lpf.connect(outGain);
  outGain.connect(destination);

  osc.start(time);
  osc.stop(time + 0.7);
  osc2.start(time);
  osc2.stop(time + 0.4);
}

// ---------------------------------------------------------------------------
// Voice dispatch map
// ---------------------------------------------------------------------------

type DrumSynthFn = (
  time: number,
  destination: AudioNode,
  velocity: number
) => void;

const voiceMap: Record<string, DrumSynthFn> = {
  kick: synthKick,
  snare: synthSnare,
  hihat: synthHihat,
  openhat: synthOpenHat,
  clap: synthClap,
  rim: synthRim,
  tom: synthTom,
  crash: synthCrash,
  conga: synthConga,
  bongo: synthBongo,
  shaker: synthShaker,
  cowbell: synthCowbell,
  agogo: synthAgogo,
  talkdrum: synthTalkingDrum,
  trumpet: synthTrumpetStab,
  bass: synthBassHit,
  bassguitar: synthBassGuitar,
};

// ---------------------------------------------------------------------------
// Main export: triggerDrum
// ---------------------------------------------------------------------------

export function triggerDrum(
  voice: string,
  time: number,
  destination: AudioNode,
  velocity: number = 0.8
): void {
  const synthFn = voiceMap[voice];
  if (!synthFn) {
    console.warn(`[drumSynth] Unknown voice: "${voice}"`);
    return;
  }
  synthFn(time, destination, velocity);
}

export default triggerDrum;
