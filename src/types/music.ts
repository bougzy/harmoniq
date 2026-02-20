export type NoteName = 'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B';

export type Solfege = 'Do' | 'Re' | 'Mi' | 'Fa' | 'Sol' | 'La' | 'Si';

export type ScaleType =
  | 'major'
  | 'minor'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'harmonic_minor'
  | 'melodic_minor';

export type VoiceType = 'bass' | 'tenor' | 'alto' | 'soprano';

export type StemType = 'vocals' | 'drums' | 'bass' | 'other';

export type TabName = 'analyzer' | 'stems' | 'piano' | 'drums' | 'eartraining' | 'library';

export type EarTrainingMode = 'pitch' | 'intervals' | 'chords' | 'scales' | 'solfege';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface DetectedNote {
  frequency: number;
  noteName: NoteName;
  octave: number;
  cents: number;
  solfege: Solfege;
  midi: number;
  rms: number;
  timestamp: number;
}

export interface DetectedKey {
  root: NoteName;
  type: 'major' | 'minor';
  confidence: number;
  scale: NoteName[];
  relativeKey: string;
}

export interface Modulation {
  timestamp: number;
  fromKey: string;
  toKey: string;
}

export interface StemData {
  type: StemType;
  buffer: AudioBuffer;
  label: string;
  color: string;
  voiceType?: VoiceType;
  muted: boolean;
  solo: boolean;
  volume: number;
}

export interface Beat {
  id: string;
  name: string;
  bpm: number;
  steps: boolean[][];
  trackNames: string[];
  createdAt: number;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  beats: string[];
  recordings: string[];
}

export interface RecordingMeta {
  id: string;
  name: string;
  duration: number;
  createdAt: number;
  size: number;
  blob?: Blob;
  source?: string;
}

export interface ChromaVector {
  values: number[];
}

export interface ChordInfo {
  root: NoteName;
  type: string;
  notes: NoteName[];
  timestamp?: number;
}
