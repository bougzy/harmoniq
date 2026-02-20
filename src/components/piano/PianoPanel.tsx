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

const WHITE_KEY_W = 48;
const BLACK_KEY_W = 32;
const START_OCTAVE = 3;
const END_OCTAVE = 6;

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

function buildKeyboard(): PianoKeyData[] {
  const keys: PianoKeyData[] = [];
  for (let oct = START_OCTAVE; oct <= END_OCTAVE; oct++) {
    const notes = oct === END_OCTAVE ? ['C'] : [...ALL_NOTES];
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

function getBlackKeyLeftStatic(key: PianoKeyData): number {
  const octaveWhiteStart = (key.octave - START_OCTAVE) * 7;
  const noteIndex = ALL_NOTES.indexOf(key.note as (typeof ALL_NOTES)[number]);
  const whiteKeyBefore = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][noteIndex];
  const offset = BLACK_KEY_OFFSETS[whiteKeyBefore];
  if (offset === undefined) return 0;
  return (octaveWhiteStart + offset) * WHITE_KEY_W - BLACK_KEY_W / 2;
}

// ---------------------------------------------------------------------------
// Memoized Key Components
// ---------------------------------------------------------------------------

interface WhiteKeyProps {
  keyData: PianoKeyData;
  idx: number;
  isActive: boolean;
  inScale: boolean;
  isLocked: boolean; // true if key-lock is on and this note is NOT in scale
  labelMode: LabelMode;
  labelText: string;
  onDown: (id: string, midi: number) => void;
  onUp: (id: string, midi: number) => void;
  activeNotesRef: React.RefObject<Set<string>>;
}

const WhiteKey = React.memo(function WhiteKey({
  keyData,
  idx,
  isActive,
  inScale,
  isLocked,
  labelMode,
  labelText,
  onDown,
  onUp,
  activeNotesRef,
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
        width: `${WHITE_KEY_W}px`,
        height: '100%',
        left: `${idx * WHITE_KEY_W}px`,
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
          className="absolute top-2.5 h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: THEME.accent, opacity: 0.5 }}
        />
      )}
      {keyData.note === 'C' && (
        <span
          className="absolute top-1 font-mono text-[8px] font-bold"
          style={{
            color: isActive ? 'rgba(240,240,255,0.7)' : 'rgba(100,100,120,0.5)',
          }}
        >
          C{keyData.octave}
        </span>
      )}
      {labelMode !== 'Off' && (
        <span
          className="mb-2 font-display text-[10px] font-semibold select-none leading-none"
          style={{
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
  labelMode: LabelMode;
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
  labelMode,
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
        width: `${BLACK_KEY_W}px`,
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
      {labelMode !== 'Off' && !isLocked && (
        <span
          className="mb-1.5 font-display text-[9px] font-semibold select-none leading-none"
          style={{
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

  // -- Local state --
  const [activeNotes, setActiveNotes] = useState<Set<string>>(new Set());
  const [baseOctave, setBaseOctave] = useState(4);
  const [velocity, setVelocity] = useState(0.7);
  const [sustain, setSustain] = useState(false);
  const [labelMode, setLabelMode] = useState<LabelMode>('Notes');
  const [audioReady, setAudioReady] = useState(false);
  const [autoDetect, setAutoDetect] = useState(true);
  const [manualKey, setManualKey] = useState<string>('');
  const [keyLock, setKeyLock] = useState(false); // when true, only scale notes play

  // Refs for event handlers
  const sustainRef = useRef(sustain);
  const velocityRef = useRef(velocity);
  const baseOctaveRef = useRef(baseOctave);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const sustainedNotesRef = useRef<Set<string>>(new Set());
  const activeNotesRef = useRef<Set<string>>(activeNotes);

  // Track midi->id mapping for cleanup
  const midiToIdRef = useRef<Map<number, string>>(new Map());

  // Auto-key detection: chroma accumulator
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

  // -- Derived data --
  const allKeys = useMemo(() => buildKeyboard(), []);

  // Determine the effective key (manual selection overrides auto-detect)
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

  // Keep scaleNotesRef in sync
  useEffect(() => { scaleNotesRef.current = scaleNotes; }, [scaleNotes]);

  const whiteKeys = useMemo(() => allKeys.filter((k) => !k.isBlack), [allKeys]);
  const blackKeys = useMemo(() => allKeys.filter((k) => k.isBlack), [allKeys]);

  const blackKeyPositions = useMemo(
    () => blackKeys.map((k) => getBlackKeyLeftStatic(k)),
    [blackKeys],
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
  // Auto-key detection from played notes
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
  // Check if a note is allowed (for key-lock mode)
  // ---------------------------------------------------------------------------

  const isNoteAllowed = useCallback((note: string): boolean => {
    if (!keyLockRef.current) return true;
    if (scaleNotesRef.current.size === 0) return true; // no key set, allow all
    const cleanNote = note.replace(/\d/g, '');
    return scaleNotesRef.current.has(cleanNote);
  }, []);

  // ---------------------------------------------------------------------------
  // Note trigger helpers
  // ---------------------------------------------------------------------------

  const triggerNoteOn = useCallback((id: string, midi: number) => {
    // Check key-lock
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

    // Accumulate for auto-key detection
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

  // Panic: stop ALL sound immediately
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
  // Global safety handlers - prevent stuck notes
  // ---------------------------------------------------------------------------

  useEffect(() => {
    // When window loses focus, release everything
    const handleBlur = () => {
      pianoSynth.allNotesOff();
      setActiveNotes(new Set());
      sustainedNotesRef.current.clear();
      heldKeysRef.current.clear();
      midiToIdRef.current.clear();
    };

    // Catch any pointer release that happens outside key elements
    const handleGlobalPointerUp = () => {
      // Release any notes that are still visually active
      if (activeNotesRef.current.size > 0 && !sustainRef.current) {
        pianoSynth.allNotesOff();
        setActiveNotes(new Set());
        midiToIdRef.current.clear();
      }
    };

    // Visibility change (tab switch, minimize, etc.)
    const handleVisibilityChange = () => {
      if (document.hidden) {
        handleBlur();
      }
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
  // Sustain toggle
  // ---------------------------------------------------------------------------

  const handleSustainToggle = useCallback(() => {
    setSustain((prev) => {
      const next = !prev;
      pianoSynth.setSustain(next);
      if (!next) {
        releaseAllNotes();
      }
      return next;
    });
  }, [releaseAllNotes]);

  // ---------------------------------------------------------------------------
  // Label mode cycle
  // ---------------------------------------------------------------------------

  const cycleLabelMode = useCallback(() => {
    setLabelMode((prev) => {
      if (prev === 'Notes') return 'Solfege';
      if (prev === 'Solfege') return 'Off';
      return 'Notes';
    });
  }, []);

  // ---------------------------------------------------------------------------
  // Keyboard mapping for computer keys
  // ---------------------------------------------------------------------------

  const resolveKeyboardNote = useCallback(
    (key: string): { id: string; midi: number } | null => {
      const lower = key.toLowerCase();
      const mapping = KEY_MAP[lower === ';' ? ';' : lower];
      if (!mapping) return null;

      const oct = baseOctaveRef.current + mapping.octaveOffset;
      const note = ALL_NOTES[mapping.semitone];
      return {
        id: noteId(note, oct),
        midi: midiNumber(note, oct),
      };
    },
    [],
  );

  // ---------------------------------------------------------------------------
  // Keyboard event listeners
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const key = e.key.toLowerCase();

      // Escape = panic stop
      if (key === 'escape') {
        panicStopAll();
        return;
      }

      if (key === 'z') {
        setBaseOctave((prev) => Math.max(1, prev - 1));
        return;
      }
      if (key === 'x') {
        setBaseOctave((prev) => Math.min(7, prev + 1));
        return;
      }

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
  // Render label for a key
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

  // Build key options
  const keyOptions = useMemo(() => {
    const options: { value: string; label: string }[] = [
      { value: '', label: 'All Keys (Chromatic)' },
    ];
    for (const root of NOTE_NAMES) {
      options.push({ value: `${root} major`, label: `${root} Major` });
      options.push({ value: `${root} minor`, label: `${root} Minor` });
    }
    return options;
  }, []);

  // ---------------------------------------------------------------------------
  // Check if a note is in the current scale (for highlighting)
  // ---------------------------------------------------------------------------

  const isInScale = useCallback(
    (note: string): boolean => {
      if (scaleNotes.size === 0) return false;
      return scaleNotes.has(note.replace(/\d/g, ''));
    },
    [scaleNotes],
  );

  // Check if a note should be locked (key-lock on + note NOT in scale)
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

  const totalWhiteKeys = whiteKeys.length;
  const keyboardWidth = totalWhiteKeys * WHITE_KEY_W;

  return (
    <div
      className="flex flex-col gap-4 rounded-xl p-4"
      style={{
        backgroundColor: THEME.panel,
        border: `1px solid ${THEME.border}`,
      }}
    >
      {/* ================================================================== */}
      {/*  Controls Bar                                                      */}
      {/* ================================================================== */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Octave display */}
        <div className="flex items-center gap-2">
          <span
            className="text-xs font-body uppercase tracking-wider"
            style={{ color: THEME.textMuted }}
          >
            Octave
          </span>
          <div
            className="flex items-center gap-1 rounded-lg px-3 py-1.5"
            style={{ backgroundColor: THEME.surface, border: `1px solid ${THEME.border}` }}
          >
            <button
              onClick={() => setBaseOctave((prev) => Math.max(1, prev - 1))}
              className="rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold transition-colors hover:opacity-80"
              style={{ backgroundColor: THEME.border, color: THEME.textMuted }}
              aria-label="Octave down"
            >
              Z
            </button>
            <span
              className="mx-1 min-w-[1.5rem] text-center font-mono text-sm font-bold"
              style={{ color: THEME.textPrimary }}
            >
              {baseOctave}
            </span>
            <button
              onClick={() => setBaseOctave((prev) => Math.min(7, prev + 1))}
              className="rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold transition-colors hover:opacity-80"
              style={{ backgroundColor: THEME.border, color: THEME.textMuted }}
              aria-label="Octave up"
            >
              X
            </button>
          </div>
        </div>

        {/* Velocity slider */}
        <div className="flex items-center gap-2">
          <span
            className="text-xs font-body uppercase tracking-wider"
            style={{ color: THEME.textMuted }}
          >
            Velocity
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={velocity}
            onChange={(e) => setVelocity(parseFloat(e.target.value))}
            className="h-1.5 w-24 cursor-pointer appearance-none rounded-full"
            style={{
              background: `linear-gradient(to right, ${THEME.accent} ${velocity * 100}%, ${THEME.border} ${velocity * 100}%)`,
            }}
          />
          <span
            className="min-w-[2rem] font-mono text-xs"
            style={{ color: THEME.textPrimary }}
          >
            {velocity.toFixed(2)}
          </span>
        </div>

        {/* Sustain toggle */}
        <button
          onClick={handleSustainToggle}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-body font-semibold uppercase tracking-wider transition-all duration-150"
          style={{
            backgroundColor: sustain ? THEME.accent : THEME.surface,
            color: sustain ? THEME.textPrimary : THEME.textMuted,
            border: `1px solid ${sustain ? THEME.accentBright : THEME.border}`,
            boxShadow: sustain ? `0 0 12px rgba(124, 58, 237, 0.3)` : 'none',
          }}
        >
          Sustain
        </button>

        {/* Label mode toggle */}
        <button
          onClick={cycleLabelMode}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-body font-semibold uppercase tracking-wider transition-all duration-150"
          style={{
            backgroundColor: THEME.surface,
            color: labelMode !== 'Off' ? THEME.cyan : THEME.textMuted,
            border: `1px solid ${labelMode !== 'Off' ? THEME.cyan : THEME.border}`,
          }}
        >
          {labelMode === 'Notes' && 'Notes'}
          {labelMode === 'Solfege' && 'Solfege'}
          {labelMode === 'Off' && 'Labels Off'}
        </button>

        {/* PANIC / Stop All Sounds button */}
        <button
          onClick={panicStopAll}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-body font-semibold uppercase tracking-wider transition-all duration-150"
          style={{
            backgroundColor: THEME.surface,
            color: THEME.red,
            border: `1px solid ${THEME.red}40`,
          }}
          title="Stop all sounds (ESC)"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="6" y="6" width="12" height="12" rx="1" />
          </svg>
          Stop
        </button>
      </div>

      {/* ================================================================== */}
      {/*  Key Selection Row                                                  */}
      {/* ================================================================== */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Key Selector */}
        <div className="flex items-center gap-2">
          <span
            className="text-xs font-body uppercase tracking-wider"
            style={{ color: THEME.textMuted }}
          >
            Key
          </span>
          <select
            value={manualKey}
            onChange={handleManualKeyChange}
            className="h-8 rounded-lg px-2 text-xs font-body font-semibold outline-none transition-colors cursor-pointer"
            style={{
              backgroundColor: THEME.surface,
              color: THEME.textPrimary,
              border: `1px solid ${THEME.border}`,
            }}
          >
            {keyOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Key Lock toggle - only play notes in the selected key */}
        <button
          onClick={() => {
            if (scaleNotes.size > 0 || manualKey) {
              setKeyLock((prev) => !prev);
            }
          }}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-body font-semibold uppercase tracking-wider transition-all duration-150"
          style={{
            backgroundColor: keyLock ? THEME.gold : THEME.surface,
            color: keyLock ? '#000' : THEME.textMuted,
            border: `1px solid ${keyLock ? THEME.gold : THEME.border}`,
            boxShadow: keyLock ? `0 0 12px rgba(245, 158, 11, 0.3)` : 'none',
            opacity: scaleNotes.size > 0 || manualKey ? 1 : 0.5,
          }}
          title={keyLock ? 'Unlock: allow all notes' : 'Lock: only play notes in the selected key'}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {keyLock ? (
              <>
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </>
            ) : (
              <>
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 9.9-1" />
              </>
            )}
          </svg>
          {keyLock ? 'Key Locked' : 'Key Lock'}
        </button>

        {/* Reset button - go back to chromatic */}
        {(manualKey || keyLock) && (
          <button
            onClick={() => {
              setManualKey('');
              setKeyLock(false);
              setCurrentKey(null);
              resetAutoKey();
              panicStopAll();
            }}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-body font-semibold uppercase tracking-wider transition-all duration-150"
            style={{
              backgroundColor: THEME.surface,
              color: THEME.textMuted,
              border: `1px solid ${THEME.border}`,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
            Reset
          </button>
        )}

        {/* Auto-detect toggle */}
        {!manualKey && (
          <button
            onClick={() => {
              setAutoDetect((prev) => !prev);
              if (!autoDetect) {
                resetAutoKey();
              }
            }}
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-body font-semibold uppercase tracking-wider transition-all duration-150"
            style={{
              backgroundColor: autoDetect ? THEME.accent : THEME.surface,
              color: autoDetect ? THEME.textPrimary : THEME.textMuted,
              border: `1px solid ${autoDetect ? THEME.accentBright : THEME.border}`,
              boxShadow: autoDetect ? `0 0 12px rgba(124, 58, 237, 0.3)` : 'none',
            }}
          >
            Auto Detect
          </button>
        )}

        {/* Current key indicator */}
        {effectiveKey && (
          <div
            className="ml-auto flex items-center gap-1.5 rounded-lg px-3 py-1.5"
            style={{ backgroundColor: THEME.surface, border: `1px solid ${THEME.border}` }}
          >
            <span className="font-display text-sm font-bold" style={{ color: THEME.gold }}>
              {effectiveKey.root} {effectiveKey.type}
            </span>
            {keyLock && (
              <span className="text-[10px] font-mono" style={{ color: THEME.gold }}>
                LOCKED
              </span>
            )}
          </div>
        )}
      </div>

      {/* ================================================================== */}
      {/*  Piano Keyboard                                                    */}
      {/* ================================================================== */}
      <div
        className="overflow-x-auto rounded-lg pb-2 scrollbar-thin scrollbar-track-transparent"
        style={{
          backgroundColor: THEME.void,
          scrollbarColor: `${THEME.border} transparent`,
        }}
      >
        <div
          className="relative select-none"
          style={{
            width: `${keyboardWidth}px`,
            height: '10rem',
            minWidth: '100%',
          }}
        >
          {/* ---- White keys layer ---- */}
          {whiteKeys.map((key, idx) => {
            const id = noteId(key.note, key.octave);
            return (
              <WhiteKey
                key={id}
                keyData={key}
                idx={idx}
                isActive={activeNotes.has(id)}
                inScale={isInScale(key.note)}
                isLocked={isNoteLocked(key.note)}
                labelMode={labelMode}
                labelText={getLabel(key)}
                onDown={triggerNoteOn}
                onUp={triggerNoteOff}
                activeNotesRef={activeNotesRef}
              />
            );
          })}

          {/* ---- Black keys layer ---- */}
          {blackKeys.map((key, idx) => {
            const id = noteId(key.note, key.octave);
            return (
              <BlackKey
                key={id}
                keyData={key}
                isActive={activeNotes.has(id)}
                isLocked={isNoteLocked(key.note)}
                leftPx={blackKeyPositions[idx]}
                labelMode={labelMode}
                labelText={getLabel(key)}
                onDown={triggerNoteOn}
                onUp={triggerNoteOff}
                activeNotesRef={activeNotesRef}
              />
            );
          })}
        </div>
      </div>

      {/* ================================================================== */}
      {/*  Keyboard Hint                                                     */}
      {/* ================================================================== */}
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-[10px] font-mono uppercase tracking-widest"
          style={{ color: THEME.textMuted, opacity: 0.5 }}
        >
          A S D F G H J K L ; = white &middot; W E T Y U O P = black &middot; Z/X = octave &middot; ESC = stop all
        </span>
        <span
          className="text-[10px] font-mono uppercase tracking-widest"
          style={{ color: THEME.textMuted, opacity: 0.35 }}
        >
          {totalWhiteKeys} keys &middot; C{START_OCTAVE}-C{END_OCTAVE}
        </span>
      </div>
    </div>
  );
}
