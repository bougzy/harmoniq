'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { pianoSynth } from '@/lib/instruments/pianoSynth';
import { useStore } from '@/store/useStore';
import { useViewport } from '@/lib/hooks/useViewport';
import {
  getSolfege,
  buildScale,
  NOTE_NAMES,
  detectKey,
} from '@/lib/theory/musicTheory';
import type { NoteName, DetectedKey } from '@/types/music';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface PianoKeyData {
  note: string;
  octave: number;
  midi: number;
  isBlack: boolean;
  label: string;
}

type LabelMode = 'Notes' | 'Solfege' | 'Off';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const ALL_NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

const SOLFEGE_FALLBACK: Record<string, string> = {
  C: 'Do', 'C#': 'Di', D: 'Re', 'D#': 'Ri', E: 'Mi',
  F: 'Fa', 'F#': 'Fi', G: 'Sol', 'G#': 'Si', A: 'La',
  'A#': 'Li', B: 'Ti',
};

const BLACK_KEY_OFFSETS: Record<number, number> = {
  0: 0.65,
  1: 1.75,
  3: 3.6,
  4: 4.65,
  5: 5.75,
};

const KEY_MAP: Record<string, { semitone: number; octaveOffset: number }> = {
  a: { semitone: 0, octaveOffset: 0 },
  w: { semitone: 1, octaveOffset: 0 },
  s: { semitone: 2, octaveOffset: 0 },
  e: { semitone: 3, octaveOffset: 0 },
  d: { semitone: 4, octaveOffset: 0 },
  f: { semitone: 5, octaveOffset: 0 },
  t: { semitone: 6, octaveOffset: 0 },
  g: { semitone: 7, octaveOffset: 0 },
  y: { semitone: 8, octaveOffset: 0 },
  h: { semitone: 9, octaveOffset: 0 },
  u: { semitone: 10, octaveOffset: 0 },
  j: { semitone: 11, octaveOffset: 0 },
  k: { semitone: 0, octaveOffset: 1 },
  o: { semitone: 1, octaveOffset: 1 },
  l: { semitone: 2, octaveOffset: 1 },
  p: { semitone: 3, octaveOffset: 1 },
  ';': { semitone: 4, octaveOffset: 1 },
};

// Minimum comfortable key width for touch targets (px)
const MIN_KEY_W = 32;
const FULL_START_OCTAVE = 3;
const FULL_END_OCTAVE = 6;

const AUTO_KEY_MIN_NOTES = 4;
const AUTO_KEY_MIN_CONFIDENCE = 0.4;

// ---------------------------------------------------------------------------
// Theme colours
// ---------------------------------------------------------------------------

const THEME = {
  void: '#080810',
  surface: '#0f0f1a',
  panel: '#151525',
  border: '#1e1e35',
  accent: '#7c3aed',
  accentBright: '#a855f7',
  textPrimary: '#f0f0ff',
  textMuted: '#9090b0',
  textDim: '#6b7280',
  gold: '#f59e0b',
  cyan: '#06b6d4',
  red: '#ef4444',
} as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function midiNumber(note: string, octave: number): number {
  const semitone = ALL_NOTES.indexOf(note as (typeof ALL_NOTES)[number]);
  return (octave + 1) * 12 + semitone;
}

function noteId(note: string, octave: number): string {
  return `${note}${octave}`;
}

function buildKeyboard(startOctave: number, endOctave: number): PianoKeyData[] {
  const keys: PianoKeyData[] = [];
  for (let oct = startOctave; oct <= endOctave; oct++) {
    const notes = oct === endOctave ? ['C'] : [...ALL_NOTES];
    for (const n of notes) {
      const isBlack = n.includes('#');
      keys.push({
        note: n,
        octave: oct,
        midi: midiNumber(n, oct),
        isBlack,
        label: `${n}${oct}`,
      });
    }
  }
  return keys;
}

function getBlackKeyLeft(key: PianoKeyData, startOctave: number, keyWidth: number, blackKeyWidth: number): number {
  const octaveWhiteStart = (key.octave - startOctave) * 7;
  const noteIndex = ALL_NOTES.indexOf(key.note as (typeof ALL_NOTES)[number]);
  const whiteKeyBefore = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][noteIndex];
  const offset = BLACK_KEY_OFFSETS[whiteKeyBefore];
  if (offset === undefined) return 0;
  return (octaveWhiteStart + offset) * keyWidth - blackKeyWidth / 2;
}

// ---------------------------------------------------------------------------
// Memoized Key Components
// ---------------------------------------------------------------------------

interface WhiteKeyProps {
  keyData: PianoKeyData;
  idx: number;
  keyWidth: number;
  isActive: boolean;
  inScale: boolean;
  isLocked: boolean;
  showLabel: boolean;
  labelText: string;
  onDown: (id: string, midi: number) => void;
  onUp: (id: string, midi: number) => void;
  activeNotesRef: React.RefObject<Set<string>>;
  compact: boolean;
}

const WhiteKey = React.memo(function WhiteKey({
  keyData,
  idx,
  keyWidth,
  isActive,
  inScale,
  isLocked,
  showLabel,
  labelText,
  onDown,
  onUp,
  activeNotesRef,
  compact,
}: WhiteKeyProps) {
  const id = noteId(keyData.note, keyData.octave);

  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        if (!isLocked) onDown(id, keyData.midi);
      }}
      onPointerUp={() => onUp(id, keyData.midi)}
      onPointerLeave={() => {
        if (activeNotesRef.current?.has(id)) {
          onUp(id, keyData.midi);
        }
      }}
      onPointerCancel={() => {
        if (activeNotesRef.current?.has(id)) {
          onUp(id, keyData.midi);
        }
      }}
      className="absolute top-0 flex flex-col items-center justify-end rounded-b-lg transition-all duration-75"
      style={{
        width: `${keyWidth}px`,
        height: '100%',
        left: `${idx * keyWidth}px`,
        touchAction: 'none',
        background: isActive
          ? `linear-gradient(180deg, ${THEME.accentBright} 0%, ${THEME.accent} 100%)`
          : isLocked
            ? 'linear-gradient(180deg, #d0d0d5 0%, #b8b8c0 100%)'
            : inScale
              ? 'linear-gradient(180deg, #eae8f8 0%, #d8d5f0 100%)'
              : 'linear-gradient(180deg, #f8f8fa 0%, #e8e8ec 100%)',
        borderRight: '1px solid #c8c8d0',
        borderBottom: isActive
          ? `2px solid ${THEME.accent}`
          : '2px solid #d0d0d8',
        transform: isActive ? 'translateY(2px)' : 'translateY(0)',
        boxShadow: isActive
          ? `0 0 24px rgba(124, 58, 237, 0.5), 0 0 8px rgba(168, 85, 247, 0.3), inset 0 -2px 6px rgba(124, 58, 237, 0.3)`
          : inScale
            ? 'inset 0 -4px 8px rgba(124, 58, 237, 0.08), 0 2px 4px rgba(0,0,0,0.06)'
            : 'inset 0 -4px 8px rgba(0, 0, 0, 0.06), 0 2px 4px rgba(0,0,0,0.04)',
        zIndex: 1,
        cursor: isLocked ? 'not-allowed' : 'pointer',
        outline: 'none',
        opacity: isLocked ? 0.5 : 1,
      }}
    >
      {inScale && !isActive && !isLocked && (
        <div
          className="absolute top-2 h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: THEME.accent, opacity: 0.5 }}
        />
      )}
      {keyData.note === 'C' && !compact && (
        <span
          className="absolute top-0.5 font-mono font-bold"
          style={{
            fontSize: Math.max(7, Math.min(9, keyWidth * 0.18)) + 'px',
            color: isActive ? 'rgba(240,240,255,0.7)' : 'rgba(100,100,120,0.5)',
          }}
        >
          C{keyData.octave}
        </span>
      )}
      {showLabel && (
        <span
          className="mb-1 font-display font-semibold select-none leading-none"
          style={{
            fontSize: Math.max(8, Math.min(11, keyWidth * 0.22)) + 'px',
            color: isActive ? THEME.textPrimary : isLocked ? '#aaa' : THEME.textDim,
          }}
        >
          {labelText}
        </span>
      )}
    </button>
  );
});

interface BlackKeyProps {
  keyData: PianoKeyData;
  isActive: boolean;
  isLocked: boolean;
  leftPx: number;
  blackKeyWidth: number;
  showLabel: boolean;
  labelText: string;
  onDown: (id: string, midi: number) => void;
  onUp: (id: string, midi: number) => void;
  activeNotesRef: React.RefObject<Set<string>>;
}

const BlackKey = React.memo(function BlackKey({
  keyData,
  isActive,
  isLocked,
  leftPx,
  blackKeyWidth,
  showLabel,
  labelText,
  onDown,
  onUp,
  activeNotesRef,
}: BlackKeyProps) {
  const id = noteId(keyData.note, keyData.octave);

  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        if (!isLocked) onDown(id, keyData.midi);
      }}
      onPointerUp={() => onUp(id, keyData.midi)}
      onPointerLeave={() => {
        if (activeNotesRef.current?.has(id)) {
          onUp(id, keyData.midi);
        }
      }}
      onPointerCancel={() => {
        if (activeNotesRef.current?.has(id)) {
          onUp(id, keyData.midi);
        }
      }}
      className="absolute top-0 flex flex-col items-center justify-end rounded-b-md transition-all duration-75"
      style={{
        width: `${blackKeyWidth}px`,
        height: '63%',
        left: `${leftPx}px`,
        zIndex: 10,
        touchAction: 'none',
        background: isActive
          ? `linear-gradient(180deg, ${THEME.accentBright} 0%, #7e22ce 100%)`
          : isLocked
            ? 'linear-gradient(180deg, #1a1a25 0%, #0e0e15 80%)'
            : 'linear-gradient(180deg, #2a2a3a 0%, #141420 80%, #0e0e18 100%)',
        boxShadow: isActive
          ? `0 0 20px rgba(168, 85, 247, 0.6), 0 0 8px rgba(124, 58, 237, 0.4)`
          : '0 4px 8px rgba(0, 0, 0, 0.5), inset 0 -2px 4px rgba(0, 0, 0, 0.3)',
        transform: isActive ? 'translateY(1px)' : 'translateY(0)',
        borderBottom: isActive
          ? `2px solid ${THEME.accentBright}`
          : '2px solid #0a0a14',
        cursor: isLocked ? 'not-allowed' : 'pointer',
        outline: 'none',
        opacity: isLocked ? 0.35 : 1,
      }}
    >
      {showLabel && !isLocked && (
        <span
          className="mb-1 font-display font-semibold select-none leading-none"
          style={{
            fontSize: Math.max(7, Math.min(10, blackKeyWidth * 0.28)) + 'px',
            color: isActive ? THEME.textPrimary : '#8a8aa0',
          }}
        >
          {labelText}
        </span>
      )}
    </button>
  );
});

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export default function PianoPanel() {
  // -- Store --
  const currentKey = useStore((s) => s.currentKey);
  const setCurrentKey = useStore((s) => s.setCurrentKey);
  const { isMobile, isMobileLandscape } = useViewport();

  // -- Local state --
  const [activeNotes, setActiveNotes] = useState<Set<string>>(new Set());
  const [baseOctave, setBaseOctave] = useState(4);
  const [velocity, setVelocity] = useState(0.7);
  const [sustain, setSustain] = useState(false);
  const [labelMode, setLabelMode] = useState<LabelMode>('Notes');
  const [audioReady, setAudioReady] = useState(false);
  const [autoDetect, setAutoDetect] = useState(true);
  const [manualKey, setManualKey] = useState<string>('');
  const [keyLock, setKeyLock] = useState(false);

  // Container sizing
  const keyboardContainerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  // Refs for event handlers
  const sustainRef = useRef(sustain);
  const velocityRef = useRef(velocity);
  const baseOctaveRef = useRef(baseOctave);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const sustainedNotesRef = useRef<Set<string>>(new Set());
  const activeNotesRef = useRef<Set<string>>(activeNotes);
  const midiToIdRef = useRef<Map<number, string>>(new Map());

  // Auto-key detection
  const chromaAccumRef = useRef<number[]>(new Array(12).fill(0));
  const noteCountRef = useRef(0);
  const autoDetectRef = useRef(autoDetect);

  // Key-lock refs
  const keyLockRef = useRef(keyLock);
  const scaleNotesRef = useRef<Set<string>>(new Set());

  useEffect(() => { sustainRef.current = sustain; }, [sustain]);
  useEffect(() => { velocityRef.current = velocity; }, [velocity]);
  useEffect(() => { baseOctaveRef.current = baseOctave; }, [baseOctave]);
  useEffect(() => { activeNotesRef.current = activeNotes; }, [activeNotes]);
  useEffect(() => { autoDetectRef.current = autoDetect; }, [autoDetect]);
  useEffect(() => { keyLockRef.current = keyLock; }, [keyLock]);

  // ---------------------------------------------------------------------------
  // ResizeObserver for dynamic key sizing
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const el = keyboardContainerRef.current;
    if (!el) return;

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) setContainerWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------------------
  // Compute visible octave range and key sizes
  // ---------------------------------------------------------------------------

  const { visibleKeys, whiteKeys, blackKeys, whiteKeyWidth, blackKeyWidth, visStartOctave } = useMemo(() => {
    if (containerWidth === 0) {
      // Render nothing until measured
      return {
        visibleKeys: [] as PianoKeyData[],
        whiteKeys: [] as PianoKeyData[],
        blackKeys: [] as PianoKeyData[],
        whiteKeyWidth: 40,
        blackKeyWidth: 26,
        visStartOctave: FULL_START_OCTAVE,
      };
    }

    // Full range
    const fullWhiteCount = (FULL_END_OCTAVE - FULL_START_OCTAVE) * 7 + 1; // 22

    // How many white keys fit at minimum width?
    const maxFitting = Math.floor(containerWidth / MIN_KEY_W);

    let numOctaves: number;
    let startOct: number;
    let endOct: number;

    if (maxFitting >= fullWhiteCount) {
      // Show full range
      numOctaves = FULL_END_OCTAVE - FULL_START_OCTAVE;
      startOct = FULL_START_OCTAVE;
      endOct = FULL_END_OCTAVE;
    } else {
      // Show fewer octaves, centered on baseOctave
      numOctaves = Math.max(1, Math.floor((maxFitting - 1) / 7));
      // Try to center on baseOctave
      startOct = Math.max(1, Math.min(7 - numOctaves, baseOctave - Math.floor(numOctaves / 2)));
      endOct = startOct + numOctaves;
      // Clamp
      if (endOct > 8) {
        endOct = 8;
        startOct = endOct - numOctaves;
      }
    }

    const keys = buildKeyboard(startOct, endOct);
    const whites = keys.filter((k) => !k.isBlack);
    const blacks = keys.filter((k) => k.isBlack);

    const wkw = containerWidth / whites.length;
    const bkw = wkw * 0.65;

    return {
      visibleKeys: keys,
      whiteKeys: whites,
      blackKeys: blacks,
      whiteKeyWidth: wkw,
      blackKeyWidth: bkw,
      visStartOctave: startOct,
    };
  }, [containerWidth, baseOctave]);

  // ---------------------------------------------------------------------------
  // Derived data
  // ---------------------------------------------------------------------------

  const effectiveKey = useMemo<DetectedKey | null>(() => {
    if (manualKey && manualKey !== '') {
      const parts = manualKey.split(' ');
      if (parts.length === 2) {
        const root = parts[0] as NoteName;
        const type = parts[1] as 'major' | 'minor';
        const scale = buildScale(root, type);
        return {
          root,
          type,
          confidence: 1,
          scale,
          relativeKey: type === 'major'
            ? `${NOTE_NAMES[(NOTE_NAMES.indexOf(root) + 9) % 12]} minor`
            : `${NOTE_NAMES[(NOTE_NAMES.indexOf(root) + 3) % 12]} major`,
        };
      }
    }
    return currentKey;
  }, [manualKey, currentKey]);

  const scaleNotes = useMemo<Set<string>>(() => {
    if (!effectiveKey) return new Set<string>();
    try {
      const scale = buildScale(effectiveKey.root, effectiveKey.type);
      return new Set(scale.map((n: string) => n.replace(/\d/g, '')));
    } catch {
      return new Set<string>();
    }
  }, [effectiveKey]);

  useEffect(() => { scaleNotesRef.current = scaleNotes; }, [scaleNotes]);

  const blackKeyPositions = useMemo(
    () => blackKeys.map((k) => getBlackKeyLeft(k, visStartOctave, whiteKeyWidth, blackKeyWidth)),
    [blackKeys, visStartOctave, whiteKeyWidth, blackKeyWidth],
  );

  // ---------------------------------------------------------------------------
  // AudioContext resume
  // ---------------------------------------------------------------------------

  const ensureAudio = useCallback(() => {
    if (!audioReady) {
      const ctx = pianoSynth.getContext();
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      setAudioReady(true);
    }
  }, [audioReady]);

  // ---------------------------------------------------------------------------
  // Auto-key detection
  // ---------------------------------------------------------------------------

  const updateAutoKey = useCallback(() => {
    if (!autoDetectRef.current) return;
    if (noteCountRef.current < AUTO_KEY_MIN_NOTES) return;
    const chroma = [...chromaAccumRef.current];
    const detected = detectKey(chroma);
    if (detected.confidence >= AUTO_KEY_MIN_CONFIDENCE) {
      setCurrentKey(detected);
    }
  }, [setCurrentKey]);

  const resetAutoKey = useCallback(() => {
    chromaAccumRef.current = new Array(12).fill(0);
    noteCountRef.current = 0;
  }, []);

  // ---------------------------------------------------------------------------
  // Key-lock helpers
  // ---------------------------------------------------------------------------

  const isNoteAllowed = useCallback((note: string): boolean => {
    if (!keyLockRef.current) return true;
    if (scaleNotesRef.current.size === 0) return true;
    const cleanNote = note.replace(/\d/g, '');
    return scaleNotesRef.current.has(cleanNote);
  }, []);

  // ---------------------------------------------------------------------------
  // Note trigger helpers
  // ---------------------------------------------------------------------------

  const triggerNoteOn = useCallback((id: string, midi: number) => {
    const noteName = ALL_NOTES[midi % 12];
    if (!isNoteAllowed(noteName)) return;
    ensureAudio();
    pianoSynth.noteOn(midi, velocityRef.current);
    midiToIdRef.current.set(midi, id);
    setActiveNotes((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    if (sustainRef.current) {
      sustainedNotesRef.current.add(id);
    }
    const pc = midi % 12;
    chromaAccumRef.current[pc] += 1;
    noteCountRef.current += 1;
    if (noteCountRef.current >= AUTO_KEY_MIN_NOTES && noteCountRef.current % 2 === 0) {
      updateAutoKey();
    }
  }, [ensureAudio, updateAutoKey, isNoteAllowed]);

  const triggerNoteOff = useCallback((id: string, midi: number) => {
    if (sustainRef.current) {
      sustainedNotesRef.current.add(id);
      return;
    }
    pianoSynth.noteOff(midi);
    midiToIdRef.current.delete(midi);
    setActiveNotes((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const panicStopAll = useCallback(() => {
    pianoSynth.allNotesOff();
    setActiveNotes(new Set());
    sustainedNotesRef.current.clear();
    heldKeysRef.current.clear();
    midiToIdRef.current.clear();
    setSustain(false);
  }, []);

  const releaseAllNotes = useCallback(() => {
    pianoSynth.allNotesOff();
    setActiveNotes(new Set());
    sustainedNotesRef.current.clear();
    midiToIdRef.current.clear();
  }, []);

  // ---------------------------------------------------------------------------
  // Global safety handlers
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const handleBlur = () => {
      pianoSynth.allNotesOff();
      setActiveNotes(new Set());
      sustainedNotesRef.current.clear();
      heldKeysRef.current.clear();
      midiToIdRef.current.clear();
    };
    const handleGlobalPointerUp = () => {
      if (activeNotesRef.current.size > 0 && !sustainRef.current) {
        pianoSynth.allNotesOff();
        setActiveNotes(new Set());
        midiToIdRef.current.clear();
      }
    };
    const handleVisibilityChange = () => {
      if (document.hidden) handleBlur();
    };

    window.addEventListener('blur', handleBlur);
    window.addEventListener('pointerup', handleGlobalPointerUp);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Sustain
  // ---------------------------------------------------------------------------

  const handleSustainToggle = useCallback(() => {
    setSustain((prev) => {
      const next = !prev;
      pianoSynth.setSustain(next);
      if (!next) releaseAllNotes();
      return next;
    });
  }, [releaseAllNotes]);

  // ---------------------------------------------------------------------------
  // Label mode
  // ---------------------------------------------------------------------------

  const cycleLabelMode = useCallback(() => {
    setLabelMode((prev) => {
      if (prev === 'Notes') return 'Solfege';
      if (prev === 'Solfege') return 'Off';
      return 'Notes';
    });
  }, []);

  // ---------------------------------------------------------------------------
  // Keyboard mapping
  // ---------------------------------------------------------------------------

  const resolveKeyboardNote = useCallback(
    (key: string): { id: string; midi: number } | null => {
      const lower = key.toLowerCase();
      const mapping = KEY_MAP[lower === ';' ? ';' : lower];
      if (!mapping) return null;
      const oct = baseOctaveRef.current + mapping.octaveOffset;
      const note = ALL_NOTES[mapping.semitone];
      return { id: noteId(note, oct), midi: midiNumber(note, oct) };
    },
    [],
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const key = e.key.toLowerCase();
      if (key === 'escape') { panicStopAll(); return; }
      if (key === 'z') { setBaseOctave((prev) => Math.max(1, prev - 1)); return; }
      if (key === 'x') { setBaseOctave((prev) => Math.min(7, prev + 1)); return; }
      const resolved = resolveKeyboardNote(e.key);
      if (!resolved) return;
      if (heldKeysRef.current.has(key)) return;
      heldKeysRef.current.add(key);
      triggerNoteOn(resolved.id, resolved.midi);
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!heldKeysRef.current.has(key)) return;
      heldKeysRef.current.delete(key);
      const resolved = resolveKeyboardNote(e.key);
      if (!resolved) return;
      triggerNoteOff(resolved.id, resolved.midi);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [resolveKeyboardNote, triggerNoteOn, triggerNoteOff, panicStopAll]);

  // ---------------------------------------------------------------------------
  // Label helpers
  // ---------------------------------------------------------------------------

  const getLabel = useCallback(
    (key: PianoKeyData): string => {
      if (labelMode === 'Off') return '';
      if (labelMode === 'Notes') return key.note;
      try {
        if (!effectiveKey) return SOLFEGE_FALLBACK[key.note] ?? key.note;
        const solfege = getSolfege(key.note as NoteName, effectiveKey.root);
        return solfege ?? (SOLFEGE_FALLBACK[key.note] ?? key.note);
      } catch {
        return SOLFEGE_FALLBACK[key.note] ?? key.note;
      }
    },
    [labelMode, effectiveKey],
  );

  // ---------------------------------------------------------------------------
  // Manual key selection
  // ---------------------------------------------------------------------------

  const handleManualKeyChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const value = e.target.value;
      setManualKey(value);
      if (value === '') {
        resetAutoKey();
        setKeyLock(false);
      }
    },
    [resetAutoKey],
  );

  const keyOptions = useMemo(() => {
    const options: { value: string; label: string }[] = [
      { value: '', label: 'Chromatic' },
    ];
    for (const root of NOTE_NAMES) {
      options.push({ value: `${root} major`, label: `${root} Maj` });
      options.push({ value: `${root} minor`, label: `${root} Min` });
    }
    return options;
  }, []);

  // ---------------------------------------------------------------------------
  // Scale helpers
  // ---------------------------------------------------------------------------

  const isInScale = useCallback(
    (note: string): boolean => {
      if (scaleNotes.size === 0) return false;
      return scaleNotes.has(note.replace(/\d/g, ''));
    },
    [scaleNotes],
  );

  const isNoteLocked = useCallback(
    (note: string): boolean => {
      if (!keyLock) return false;
      if (scaleNotes.size === 0) return false;
      return !scaleNotes.has(note.replace(/\d/g, ''));
    },
    [keyLock, scaleNotes],
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const showLabels = labelMode !== 'Off' && whiteKeyWidth > 24;
  const compact = isMobileLandscape;
  const keyboardWidth = whiteKeys.length * whiteKeyWidth;

  // Button style helper
  const btnCls = (active: boolean, color?: string) =>
    `flex items-center gap-1 rounded-md font-body font-semibold uppercase tracking-wider transition-all duration-150 flex-shrink-0 ${
      compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
    }`;

  const btnStyle = (active: boolean, activeColor: string, activeBorder: string) => ({
    backgroundColor: active ? activeColor : THEME.surface,
    color: active ? (activeColor === THEME.gold ? '#000' : THEME.textPrimary) : THEME.textMuted,
    border: `1px solid ${active ? activeBorder : THEME.border}`,
    boxShadow: active ? `0 0 10px ${activeBorder}40` : 'none',
  });

  return (
    <div className="panel-fill" style={{ gap: compact ? '2px' : '6px' }}>
      {/* ================================================================== */}
      {/*  Controls Bar (single scrollable row)                              */}
      {/* ================================================================== */}
      <div
        className="controls-scroll"
        style={{
          padding: compact ? '2px 4px' : '4px 8px',
          backgroundColor: THEME.panel,
          border: `1px solid ${THEME.border}`,
          borderRadius: '8px',
        }}
      >
        {/* Octave */}
        <div className="flex items-center gap-1 flex-shrink-0">
          <span className={`font-body uppercase tracking-wider ${compact ? 'text-[9px]' : 'text-[10px]'}`} style={{ color: THEME.textMuted }}>Oct</span>
          <button
            onClick={() => setBaseOctave((prev) => Math.max(1, prev - 1))}
            className={`rounded font-mono font-semibold ${compact ? 'px-1 py-0 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'}`}
            style={{ backgroundColor: THEME.border, color: THEME.textMuted }}
          >
            -
          </button>
          <span className={`min-w-[1rem] text-center font-mono font-bold ${compact ? 'text-xs' : 'text-sm'}`} style={{ color: THEME.textPrimary }}>{baseOctave}</span>
          <button
            onClick={() => setBaseOctave((prev) => Math.min(7, prev + 1))}
            className={`rounded font-mono font-semibold ${compact ? 'px-1 py-0 text-[9px]' : 'px-1.5 py-0.5 text-[10px]'}`}
            style={{ backgroundColor: THEME.border, color: THEME.textMuted }}
          >
            +
          </button>
        </div>

        {/* Divider */}
        <div className="w-px h-4 flex-shrink-0" style={{ backgroundColor: THEME.border }} />

        {/* Velocity - hide in landscape mobile */}
        {!compact && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-[10px] font-body uppercase tracking-wider" style={{ color: THEME.textMuted }}>Vel</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={velocity}
              onChange={(e) => setVelocity(parseFloat(e.target.value))}
              className="h-1 w-16 cursor-pointer appearance-none rounded-full"
              style={{ background: `linear-gradient(to right, ${THEME.accent} ${velocity * 100}%, ${THEME.border} ${velocity * 100}%)` }}
            />
            <span className="min-w-[1.5rem] font-mono text-[10px]" style={{ color: THEME.textPrimary }}>{velocity.toFixed(2)}</span>
          </div>
        )}

        {/* Sustain */}
        <button onClick={handleSustainToggle} className={btnCls(sustain)} style={btnStyle(sustain, THEME.accent, THEME.accentBright)}>
          {compact ? 'Sus' : 'Sustain'}
        </button>

        {/* Label mode */}
        <button onClick={cycleLabelMode} className={btnCls(labelMode !== 'Off')} style={btnStyle(labelMode !== 'Off', THEME.surface, THEME.cyan)}>
          {labelMode === 'Notes' ? (compact ? 'Not' : 'Notes') : labelMode === 'Solfege' ? (compact ? 'Sol' : 'Solfege') : 'Off'}
        </button>

        <div className="w-px h-4 flex-shrink-0" style={{ backgroundColor: THEME.border }} />

        {/* Key selector */}
        <select
          value={manualKey}
          onChange={handleManualKeyChange}
          className={`rounded-md font-body font-semibold outline-none cursor-pointer flex-shrink-0 ${compact ? 'h-6 px-1 text-[10px]' : 'h-7 px-2 text-xs'}`}
          style={{ backgroundColor: THEME.surface, color: THEME.textPrimary, border: `1px solid ${THEME.border}` }}
        >
          {keyOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>

        {/* Key Lock */}
        <button
          onClick={() => { if (scaleNotes.size > 0 || manualKey) setKeyLock((prev) => !prev); }}
          className={btnCls(keyLock)}
          style={{
            ...btnStyle(keyLock, THEME.gold, THEME.gold),
            opacity: scaleNotes.size > 0 || manualKey ? 1 : 0.5,
          }}
        >
          <svg width={compact ? 10 : 12} height={compact ? 10 : 12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            {keyLock ? (
              <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>
            ) : (
              <><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" /></>
            )}
          </svg>
          {compact ? (keyLock ? 'Lk' : 'Lk') : keyLock ? 'Locked' : 'Lock'}
        </button>

        {/* Reset */}
        {(manualKey || keyLock) && (
          <button
            onClick={() => {
              setManualKey('');
              setKeyLock(false);
              setCurrentKey(null);
              resetAutoKey();
              panicStopAll();
            }}
            className={btnCls(false)}
            style={{ backgroundColor: THEME.surface, color: THEME.textMuted, border: `1px solid ${THEME.border}` }}
          >
            <svg width={compact ? 10 : 12} height={compact ? 10 : 12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" />
            </svg>
            Reset
          </button>
        )}

        {/* Auto-detect */}
        {!manualKey && !compact && (
          <button
            onClick={() => { setAutoDetect((prev) => !prev); if (!autoDetect) resetAutoKey(); }}
            className={btnCls(autoDetect)}
            style={btnStyle(autoDetect, THEME.accent, THEME.accentBright)}
          >
            Auto
          </button>
        )}

        {/* Divider */}
        <div className="w-px h-4 flex-shrink-0" style={{ backgroundColor: THEME.border }} />

        {/* Stop / Panic */}
        <button
          onClick={panicStopAll}
          className={btnCls(false)}
          style={{ backgroundColor: THEME.surface, color: THEME.red, border: `1px solid ${THEME.red}40` }}
          title="Stop all sounds (ESC)"
        >
          <svg width={compact ? 10 : 12} height={compact ? 10 : 12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="6" y="6" width="12" height="12" rx="1" />
          </svg>
          Stop
        </button>

        {/* Key indicator */}
        {effectiveKey && (
          <div
            className={`flex items-center gap-1 rounded-md flex-shrink-0 ${compact ? 'px-2 py-0.5' : 'px-2.5 py-1'}`}
            style={{ backgroundColor: THEME.surface, border: `1px solid ${THEME.border}` }}
          >
            <span className={`font-display font-bold ${compact ? 'text-xs' : 'text-sm'}`} style={{ color: THEME.gold }}>
              {effectiveKey.root} {effectiveKey.type === 'major' ? 'Maj' : 'Min'}
            </span>
            {keyLock && (
              <span className="text-[9px] font-mono" style={{ color: THEME.gold }}>LOCK</span>
            )}
          </div>
        )}
      </div>

      {/* ================================================================== */}
      {/*  Piano Keyboard - fills remaining vertical space                   */}
      {/* ================================================================== */}
      <div
        ref={keyboardContainerRef}
        className="flex-1 min-h-0 overflow-hidden rounded-lg touch-none"
        style={{ backgroundColor: THEME.void }}
      >
        {containerWidth > 0 && whiteKeys.length > 0 && (
          <div
            className="relative select-none h-full"
            style={{
              width: `${keyboardWidth}px`,
              maxWidth: '100%',
              touchAction: 'none',
            }}
          >
            {/* White keys */}
            {whiteKeys.map((key, idx) => {
              const id = noteId(key.note, key.octave);
              return (
                <WhiteKey
                  key={id}
                  keyData={key}
                  idx={idx}
                  keyWidth={whiteKeyWidth}
                  isActive={activeNotes.has(id)}
                  inScale={isInScale(key.note)}
                  isLocked={isNoteLocked(key.note)}
                  showLabel={showLabels}
                  labelText={getLabel(key)}
                  onDown={triggerNoteOn}
                  onUp={triggerNoteOff}
                  activeNotesRef={activeNotesRef}
                  compact={compact}
                />
              );
            })}

            {/* Black keys */}
            {blackKeys.map((key, idx) => {
              const id = noteId(key.note, key.octave);
              return (
                <BlackKey
                  key={id}
                  keyData={key}
                  isActive={activeNotes.has(id)}
                  isLocked={isNoteLocked(key.note)}
                  leftPx={blackKeyPositions[idx]}
                  blackKeyWidth={blackKeyWidth}
                  showLabel={showLabels}
                  labelText={getLabel(key)}
                  onDown={triggerNoteOn}
                  onUp={triggerNoteOff}
                  activeNotesRef={activeNotesRef}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* ================================================================== */}
      {/*  Keyboard Hints (hidden on mobile)                                 */}
      {/* ================================================================== */}
      {!isMobile && (
        <div className="flex items-center justify-between gap-2 flex-shrink-0 px-1">
          <span
            className="text-[10px] font-mono uppercase tracking-widest"
            style={{ color: THEME.textMuted, opacity: 0.5 }}
          >
            A S D F G H J K L ; = white &middot; W E T Y U O P = black &middot; Z/X = octave &middot; ESC = stop
          </span>
          <span
            className="text-[10px] font-mono uppercase tracking-widest"
            style={{ color: THEME.textMuted, opacity: 0.35 }}
          >
            {whiteKeys.length} keys
          </span>
        </div>
      )}
    </div>
  );
}
