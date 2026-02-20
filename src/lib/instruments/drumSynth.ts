// drumSynth.ts - Complete drum synthesizer using Web Audio API
// All sounds are synthesized from OscillatorNodes and noise buffers. No samples.

import { getAudioContext } from '@/lib/audio/audioEngine';
export { getAudioContext };

// ---------------------------------------------------------------------------
// Drum voice metadata
// ---------------------------------------------------------------------------

export const DRUM_VOICES: Array<{ name: string; color: string }> = [
  { name: 'kick', color: '#ef4444' },
  { name: 'snare', color: '#f59e0b' },
  { name: 'hihat', color: '#22d3ee' },
  { name: 'openhat', color: '#06b6d4' },
  { name: 'clap', color: '#a855f7' },
  { name: 'rim', color: '#10b981' },
  { name: 'tom', color: '#fbbf24' },
  { name: 'crash', color: '#c084fc' },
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
  const durations = [0.1, 0.2, 0.3, 0.5, 2.0];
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
