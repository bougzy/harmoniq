'use strict';

import type {
  NoteName,
  Solfege,
  ScaleType,
  VoiceType,
  DetectedNote,
  DetectedKey,
  Modulation,
  ChordInfo,
} from '@/types/music';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const NOTE_NAMES: readonly NoteName[] = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
] as const;

export const SCALE_INTERVALS: Readonly<Record<ScaleType, readonly number[]>> = {
  major:          [0, 2, 4, 5, 7, 9, 11],
  minor:          [0, 2, 3, 5, 7, 8, 10],
  dorian:         [0, 2, 3, 5, 7, 9, 10],
  phrygian:       [0, 1, 3, 5, 7, 8, 10],
  lydian:         [0, 2, 4, 6, 7, 9, 11],
  mixolydian:     [0, 2, 4, 5, 7, 9, 10],
  harmonic_minor: [0, 2, 3, 5, 7, 8, 11],
  melodic_minor:  [0, 2, 3, 5, 7, 9, 11],
} as const;

/** Krumhansl-Kessler major key profile */
export const MAJOR_PROFILE: readonly number[] = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
] as const;

/** Krumhansl-Kessler minor key profile */
export const MINOR_PROFILE: readonly number[] = [
  6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
] as const;

// ---------------------------------------------------------------------------
// Solfege lookup
// ---------------------------------------------------------------------------

const SOLFEGE_MAP: ReadonlyMap<number, Solfege> = new Map<number, Solfege>([
  [0, 'Do'],
  [2, 'Re'],
  [4, 'Mi'],
  [5, 'Fa'],
  [7, 'Sol'],
  [9, 'La'],
  [11, 'Si'],
]);

// ---------------------------------------------------------------------------
// Interval name lookup
// ---------------------------------------------------------------------------

const INTERVAL_NAMES: readonly string[] = [
  'Unison',
  'minor 2nd',
  'Major 2nd',
  'minor 3rd',
  'Major 3rd',
  'Perfect 4th',
  'Tritone',
  'Perfect 5th',
  'minor 6th',
  'Major 6th',
  'minor 7th',
  'Major 7th',
  'Octave',
] as const;

// ---------------------------------------------------------------------------
// Chord templates: [name, intervals[]]
// ---------------------------------------------------------------------------

const CHORD_TEMPLATES: ReadonlyArray<readonly [string, readonly number[]]> = [
  ['major',  [0, 4, 7]],
  ['minor',  [0, 3, 7]],
  ['dim',    [0, 3, 6]],
  ['aug',    [0, 4, 8]],
  ['dom7',   [0, 4, 7, 10]],
  ['maj7',   [0, 4, 7, 11]],
  ['min7',   [0, 3, 7, 10]],
] as const;

// ---------------------------------------------------------------------------
// Helper: Pearson correlation coefficient
// ---------------------------------------------------------------------------

function pearsonCorrelation(x: readonly number[], y: readonly number[]): number {
  const n = x.length;
  if (n === 0) return 0;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  let sumY2 = 0;

  for (let i = 0; i < n; i++) {
    const xi = x[i];
    const yi = y[i];
    sumX += xi;
    sumY += yi;
    sumXY += xi * yi;
    sumX2 += xi * xi;
    sumY2 += yi * yi;
  }

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt(
    (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY),
  );

  if (denominator === 0) return 0;
  return numerator / denominator;
}

// ---------------------------------------------------------------------------
// Exported functions
// ---------------------------------------------------------------------------

/**
 * Convert a frequency in Hz to a (possibly fractional) MIDI note number.
 */
export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

/**
 * Convert a MIDI note number to a frequency in Hz.
 */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Convert a MIDI note number to a note name and octave.
 */
export function midiToNote(midi: number): { noteName: NoteName; octave: number } {
  const rounded = Math.round(midi);
  const noteIndex = ((rounded % 12) + 12) % 12; // handle negatives safely
  const noteName: NoteName = NOTE_NAMES[noteIndex];
  const octave = Math.floor(rounded / 12) - 1;
  return { noteName, octave };
}

/**
 * Calculate the cents deviation between two frequencies.
 */
export function getCents(freq: number, refFreq: number): number {
  return 1200 * Math.log2(freq / refFreq);
}

/**
 * Map a semitone distance from the key root to a solfege syllable (major scale).
 * For intervals not exactly in the major scale, picks the closest match.
 */
export function getSolfege(note: NoteName, keyRoot: NoteName): Solfege {
  const noteIndex = NOTE_NAMES.indexOf(note);
  const rootIndex = NOTE_NAMES.indexOf(keyRoot);
  const semitones = ((noteIndex - rootIndex) + 12) % 12;

  // Exact match
  const exact = SOLFEGE_MAP.get(semitones);
  if (exact !== undefined) return exact;

  // Find closest major-scale degree
  const majorDegrees = [0, 2, 4, 5, 7, 9, 11];
  let closestDegree = 0;
  let minDistance = 12;

  for (const degree of majorDegrees) {
    const distance = Math.min(
      Math.abs(semitones - degree),
      12 - Math.abs(semitones - degree),
    );
    if (distance < minDistance) {
      minDistance = distance;
      closestDegree = degree;
    }
  }

  return SOLFEGE_MAP.get(closestDegree) ?? 'Do';
}

/**
 * Build a full DetectedNote from a raw frequency and RMS value.
 */
export function buildDetectedNote(
  frequency: number,
  rms: number,
  keyRoot?: NoteName,
): DetectedNote {
  const midi = freqToMidi(frequency);
  const { noteName, octave } = midiToNote(midi);
  const idealFreq = midiToFreq(Math.round(midi));
  const cents = getCents(frequency, idealFreq);
  const solfege: Solfege = keyRoot !== undefined
    ? getSolfege(noteName, keyRoot)
    : 'Do';

  return {
    frequency,
    noteName,
    octave,
    cents,
    solfege,
    midi: Math.round(midi),
    rms,
    timestamp: Date.now(),
  };
}

/**
 * Compute a 12-bin chromagram from raw audio samples using direct DFT.
 * Sums energy across octaves 2-7 for each pitch class.
 * Returns a normalized 12-element array.
 */
export function computeChroma(samples: Float32Array, sampleRate: number): number[] {
  const chroma: number[] = new Array<number>(12).fill(0);
  const N = samples.length;

  // For each of the 12 pitch classes
  for (let pc = 0; pc < 12; pc++) {
    // Sum energy across octaves 2 through 7
    for (let octave = 2; octave <= 7; octave++) {
      const midiNote = 12 * (octave + 1) + pc; // C2 = MIDI 36, etc.
      const freq = midiToFreq(midiNote);

      // Direct DFT at this specific frequency
      const k = freq / sampleRate * N;
      const angularFreq = (2 * Math.PI * k) / N;

      let real = 0;
      let imag = 0;

      for (let n = 0; n < N; n++) {
        const sample = samples[n];
        real += sample * Math.cos(angularFreq * n);
        imag -= sample * Math.sin(angularFreq * n);
      }

      // Sum squared magnitude (energy)
      chroma[pc] += real * real + imag * imag;
    }
  }

  // Normalize
  let maxVal = 0;
  for (let i = 0; i < 12; i++) {
    if (chroma[i] > maxVal) maxVal = chroma[i];
  }

  if (maxVal > 0) {
    for (let i = 0; i < 12; i++) {
      chroma[i] /= maxVal;
    }
  }

  return chroma;
}

/**
 * Krumhansl-Schmuckler key detection algorithm.
 * Rotates the chroma vector against major and minor profiles, returning the
 * key with the highest Pearson correlation.
 */
export function detectKey(chroma: number[]): DetectedKey {
  let bestRoot = 0;
  let bestType: 'major' | 'minor' = 'major';
  let bestCorrelation = -Infinity;

  for (let rotation = 0; rotation < 12; rotation++) {
    // Rotate the chroma so index 0 corresponds to the candidate root
    const rotated: number[] = new Array<number>(12);
    for (let i = 0; i < 12; i++) {
      rotated[i] = chroma[(i + rotation) % 12];
    }

    // Correlate with major profile
    const majorCorr = pearsonCorrelation(rotated, MAJOR_PROFILE);
    if (majorCorr > bestCorrelation) {
      bestCorrelation = majorCorr;
      bestRoot = rotation;
      bestType = 'major';
    }

    // Correlate with minor profile
    const minorCorr = pearsonCorrelation(rotated, MINOR_PROFILE);
    if (minorCorr > bestCorrelation) {
      bestCorrelation = minorCorr;
      bestRoot = rotation;
      bestType = 'minor';
    }
  }

  const root: NoteName = NOTE_NAMES[bestRoot];
  const scale = buildScale(root, bestType);

  // Compute relative key
  let relativeKey: string;
  if (bestType === 'major') {
    // Relative minor is 9 semitones up (or 3 down)
    const relIndex = (bestRoot + 9) % 12;
    relativeKey = `${NOTE_NAMES[relIndex]} minor`;
  } else {
    // Relative major is 3 semitones up
    const relIndex = (bestRoot + 3) % 12;
    relativeKey = `${NOTE_NAMES[relIndex]} major`;
  }

  return {
    root,
    type: bestType,
    confidence: bestCorrelation,
    scale,
    relativeKey,
  };
}

/**
 * Build a scale from a root note and scale type using SCALE_INTERVALS.
 */
export function buildScale(root: NoteName, type: ScaleType): NoteName[] {
  const rootIndex = NOTE_NAMES.indexOf(root);
  const intervals = SCALE_INTERVALS[type];

  return intervals.map((interval) => {
    const noteIndex = (rootIndex + interval) % 12;
    return NOTE_NAMES[noteIndex];
  });
}

/**
 * Detect a chord from a set of note names.
 * Tries each note as a potential root against known chord templates.
 * Returns ChordInfo or null if no match found.
 */
export function detectChord(notes: NoteName[]): ChordInfo | null {
  if (notes.length < 3) return null;

  // Convert notes to pitch class indices and deduplicate
  const pitchClasses: number[] = [];
  const seen = new Set<number>();

  for (const note of notes) {
    const idx = NOTE_NAMES.indexOf(note);
    if (!seen.has(idx)) {
      seen.add(idx);
      pitchClasses.push(idx);
    }
  }

  // Try each pitch class as root
  for (const rootPc of pitchClasses) {
    // Compute intervals relative to this root
    const intervals: number[] = pitchClasses.map(
      (pc) => ((pc - rootPc) + 12) % 12,
    );
    intervals.sort((a, b) => a - b);

    // Check against each chord template
    for (const [chordType, template] of CHORD_TEMPLATES) {
      if (intervals.length < template.length) continue;

      // Check if all template intervals exist in the computed intervals
      const hasAllIntervals = template.every((t) => intervals.includes(t));

      if (hasAllIntervals) {
        const root: NoteName = NOTE_NAMES[rootPc];
        const chordNotes: NoteName[] = template.map(
          (interval) => NOTE_NAMES[(rootPc + interval) % 12],
        );

        return {
          root,
          type: chordType,
          notes: chordNotes,
        };
      }
    }
  }

  return null;
}

/**
 * Classify a voice range based on min and max frequencies.
 */
export function classifyVoice(minFreq: number, maxFreq: number): VoiceType {
  const avgFreq = (minFreq + maxFreq) / 2;

  if (avgFreq < 330) return 'bass';
  if (avgFreq < 500) return 'tenor';
  if (avgFreq < 700) return 'alto';
  return 'soprano';
}

/**
 * Get the name of a musical interval given a number of semitones (0-12).
 */
export function getIntervalName(semitones: number): string {
  const normalized = ((semitones % 13) + 13) % 13;
  return INTERVAL_NAMES[normalized] ?? 'Unknown';
}

/**
 * Detect key modulations over a series of chroma frames using a sliding window.
 */
export function detectModulations(
  chromaFrames: number[][],
  frameRate: number,
  windowSize: number = 10,
): Modulation[] {
  const modulations: Modulation[] = [];
  const numFrames = chromaFrames.length;

  if (numFrames < windowSize) return modulations;

  let previousKeyStr = '';

  for (let i = 0; i <= numFrames - windowSize; i++) {
    // Average the chromas in the current window
    const avgChroma: number[] = new Array<number>(12).fill(0);

    for (let j = i; j < i + windowSize; j++) {
      const frame = chromaFrames[j];
      for (let k = 0; k < 12; k++) {
        avgChroma[k] += frame[k];
      }
    }

    for (let k = 0; k < 12; k++) {
      avgChroma[k] /= windowSize;
    }

    const detectedKey = detectKey(avgChroma);
    const currentKeyStr = `${detectedKey.root} ${detectedKey.type}`;

    if (previousKeyStr !== '' && currentKeyStr !== previousKeyStr) {
      modulations.push({
        timestamp: i / frameRate,
        fromKey: previousKeyStr,
        toKey: currentKeyStr,
      });
    }

    previousKeyStr = currentKeyStr;
  }

  return modulations;
}
