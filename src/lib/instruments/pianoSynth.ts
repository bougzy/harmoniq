/**
 * Piano synthesizer using Web Audio API additive synthesis.
 *
 * Optimized for low latency with safety mechanisms to prevent stuck notes.
 */

import { getAudioContext as getSharedAudioContext } from '@/lib/audio/audioEngine';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ADSREnvelope {
  readonly attack: number;
  readonly decay: number;
  readonly sustain: number;
  readonly release: number;
}

interface ActiveNote {
  oscillators: OscillatorNode[];
  harmonicGains: GainNode[];
  gainNode: GainNode;
  filter: BiquadFilterNode;
  sustained: boolean;
  releasing: boolean;
  startTime: number; // track when note started for auto-release
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const HARMONIC_COUNT = 6;
const ADSR: ADSREnvelope = {
  attack: 0.005,
  decay: 0.12,
  sustain: 0.6,
  release: 0.25,
};

const DEFAULT_VELOCITY = 0.7;
const DEFAULT_SEQUENCE_DURATION = 0.3;
const DETUNE_RANGE_CENTS = 2;
const IMPULSE_DURATION = 1.5;
const REVERB_WET = 0.2;

// Safety: auto-release notes after this many seconds to prevent stuck notes
const MAX_NOTE_DURATION = 30;

const HARMONIC_AMPLITUDES: readonly number[] = [
  1.0, 0.5, 0.33, 0.25, 0.18, 0.12,
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function cutoffForMidi(midi: number): number {
  const normalized = (midi - 21) / (108 - 21);
  const minCutoff = 800;
  const maxCutoff = 12000;
  return minCutoff + normalized * normalized * (maxCutoff - minCutoff);
}

function generateImpulseResponse(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * IMPULSE_DURATION);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const decay = Math.exp(-t / (IMPULSE_DURATION / 3));
      data[i] = (Math.random() * 2 - 1) * decay;
    }
  }

  return buffer;
}

function randomDetune(): number {
  return (Math.random() * 2 - 1) * DETUNE_RANGE_CENTS;
}

// ---------------------------------------------------------------------------
// PianoSynth class
// ---------------------------------------------------------------------------

export class PianoSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private sustainPedal = false;
  private activeNotes: Map<number, ActiveNote> = new Map();
  private autoReleaseTimer: ReturnType<typeof setInterval> | null = null;

  // -----------------------------------------------------------------------
  // Lazy initialisation
  // -----------------------------------------------------------------------

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;

    this.ctx = getSharedAudioContext();

    // Master gain
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.8;
    this.masterGain.connect(this.ctx.destination);

    // Convolution reverb
    this.convolver = this.ctx.createConvolver();
    this.convolver.buffer = generateImpulseResponse(this.ctx);

    this.reverbGain = this.ctx.createGain();
    this.reverbGain.gain.value = REVERB_WET;

    this.convolver.connect(this.reverbGain);
    this.reverbGain.connect(this.masterGain);

    // Start auto-release checker to prevent stuck notes
    this.startAutoReleaseChecker();

    return this.ctx;
  }

  // -----------------------------------------------------------------------
  // Auto-release checker - prevents stuck notes
  // -----------------------------------------------------------------------

  private startAutoReleaseChecker(): void {
    if (this.autoReleaseTimer) return;

    this.autoReleaseTimer = setInterval(() => {
      if (!this.ctx) return;
      const now = this.ctx.currentTime;

      for (const [midi, note] of Array.from(this.activeNotes.entries())) {
        if (!note.releasing && now - note.startTime > MAX_NOTE_DURATION) {
          this.releaseNote(midi);
        }
      }
    }, 5000); // check every 5 seconds
  }

  // -----------------------------------------------------------------------
  // Public API
  // -----------------------------------------------------------------------

  noteOn(midi: number, velocity: number = DEFAULT_VELOCITY, sustain = false): void {
    const ctx = this.ensureContext();
    const now = ctx.currentTime;

    // If this note is already playing, release it first.
    if (this.activeNotes.has(midi)) {
      this.releaseNote(midi);
    }

    const freq = midiToFreq(midi);

    // Per-note filter
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffForMidi(midi), now);
    filter.Q.value = 1;

    // Note gain (ADSR envelope)
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(velocity, now + ADSR.attack);
    gainNode.gain.linearRampToValueAtTime(
      velocity * ADSR.sustain,
      now + ADSR.attack + ADSR.decay,
    );

    // Routing
    filter.connect(gainNode);
    gainNode.connect(this.masterGain!);
    gainNode.connect(this.convolver!);

    // Oscillators (additive synthesis)
    const oscillators: OscillatorNode[] = [];
    const harmonicGains: GainNode[] = [];

    for (let h = 0; h < HARMONIC_COUNT; h++) {
      const osc = ctx.createOscillator();
      osc.type = h === 0 ? 'triangle' : 'sine';
      osc.frequency.value = freq * (h + 1);
      osc.detune.value = h === 0 ? 0 : randomDetune();

      const hGain = ctx.createGain();
      hGain.gain.value = HARMONIC_AMPLITUDES[h];

      osc.connect(hGain);
      hGain.connect(filter);

      osc.start(now);
      oscillators.push(osc);
      harmonicGains.push(hGain);
    }

    this.activeNotes.set(midi, {
      oscillators,
      harmonicGains,
      gainNode,
      filter,
      sustained: sustain || this.sustainPedal,
      releasing: false,
      startTime: now,
    });
  }

  noteOff(midi: number): void {
    const note = this.activeNotes.get(midi);
    if (!note) return;

    if (this.sustainPedal) {
      note.sustained = true;
      return;
    }

    this.releaseNote(midi);
  }

  /** Immediately kill every active note - the "panic" button. */
  allNotesOff(): void {
    // Force sustain off first
    this.sustainPedal = false;

    for (const midi of Array.from(this.activeNotes.keys())) {
      this.forceKillNote(midi);
    }
  }

  setSustain(on: boolean): void {
    this.sustainPedal = on;

    if (!on) {
      for (const [midi, note] of Array.from(this.activeNotes.entries())) {
        if (note.sustained && !note.releasing) {
          this.releaseNote(midi);
        }
      }
    }
  }

  playSequence(notes: number[], duration: number = DEFAULT_SEQUENCE_DURATION): void {
    const ctx = this.ensureContext();
    const startTime = ctx.currentTime;

    notes.forEach((midi, index) => {
      const onTime = startTime + index * duration;
      const offTime = onTime + duration * 0.9;

      const onDelay = Math.max(0, (onTime - ctx.currentTime) * 1000);
      const offDelay = Math.max(0, (offTime - ctx.currentTime) * 1000);

      setTimeout(() => {
        this.noteOn(midi);
      }, onDelay);

      setTimeout(() => {
        this.noteOff(midi);
      }, offDelay);
    });
  }

  playChord(notes: number[], velocity: number = DEFAULT_VELOCITY): void {
    for (const midi of notes) {
      this.noteOn(midi, velocity);
    }
  }

  setVolume(vol: number): void {
    this.ensureContext();
    if (this.masterGain) {
      this.masterGain.gain.setValueAtTime(
        Math.max(0, Math.min(1, vol)),
        this.ctx!.currentTime,
      );
    }
  }

  getContext(): AudioContext {
    return this.ensureContext();
  }

  getDestination(): AudioNode {
    this.ensureContext();
    return this.masterGain!;
  }

  /** Returns count of currently active (sounding) notes */
  getActiveNoteCount(): number {
    return this.activeNotes.size;
  }

  // -----------------------------------------------------------------------
  // Internal helpers
  // -----------------------------------------------------------------------

  /** Graceful release with ADSR envelope */
  private releaseNote(midi: number): void {
    const note = this.activeNotes.get(midi);
    if (!note || note.releasing) return;

    note.releasing = true;

    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Release envelope
    note.gainNode.gain.cancelScheduledValues(now);
    note.gainNode.gain.setValueAtTime(note.gainNode.gain.value, now);
    note.gainNode.gain.linearRampToValueAtTime(0, now + ADSR.release);

    // Schedule oscillator stop
    const stopTime = now + ADSR.release + 0.05;
    for (const osc of note.oscillators) {
      try { osc.stop(stopTime); } catch { /* already stopped */ }
    }

    // Cleanup after release
    setTimeout(() => {
      this.disconnectNote(note);
      this.activeNotes.delete(midi);
    }, (ADSR.release + 0.1) * 1000);
  }

  /** Immediate hard-kill - no fade, instant silence */
  private forceKillNote(midi: number): void {
    const note = this.activeNotes.get(midi);
    if (!note) return;

    const ctx = this.ctx!;
    const now = ctx.currentTime;

    // Instantly zero out gain
    note.gainNode.gain.cancelScheduledValues(now);
    note.gainNode.gain.setValueAtTime(0, now);

    // Stop oscillators immediately
    for (const osc of note.oscillators) {
      try { osc.stop(now); } catch { /* already stopped */ }
    }

    // Disconnect right away
    this.disconnectNote(note);
    this.activeNotes.delete(midi);
  }

  /** Disconnect all nodes for a note */
  private disconnectNote(note: ActiveNote): void {
    for (const osc of note.oscillators) {
      try { osc.disconnect(); } catch { /* ok */ }
    }
    for (const hg of note.harmonicGains) {
      try { hg.disconnect(); } catch { /* ok */ }
    }
    try { note.gainNode.disconnect(); } catch { /* ok */ }
    try { note.filter.disconnect(); } catch { /* ok */ }
  }
}

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

export const pianoSynth = new PianoSynth();
export default pianoSynth;
