'use client';

import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
} from 'react';
import {
  Play,
  Square,
  Circle,
  Save,
  Trash2,
  Download,
  Plus,
  Minus,
} from 'lucide-react';
import {
  triggerDrum,
  DRUM_VOICES,
  getAudioContext,
} from '@/lib/instruments/drumSynth';
import {
  saveBeat as saveBeatIDB,
  loadBeats as loadBeatsIDB,
  deleteBeat as deleteBeatIDB,
  saveRecording,
  generateId,
} from '@/lib/db/storage';
import { useStore } from '@/store/useStore';
import { useViewport } from '@/lib/hooks/useViewport';
import type { Beat, RecordingMeta } from '@/types/music';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const NUM_VOICES = 17;
const NUM_STEPS = 16;
const BEAT_POSITIONS = [0, 4, 8, 12] as const;
const SCHEDULE_AHEAD_TIME = 0.1;
const SCHEDULER_INTERVAL = 25;
const TAP_HISTORY_SIZE = 4;
const MIN_BPM = 30;
const MAX_BPM = 300;

const VOICE_LABELS: string[] = [
  'Kick', 'Snare', 'Hi-Hat', 'Open Hat', 'Clap', 'Rim', 'Tom', 'Crash',
  'Conga', 'Bongo', 'Shaker', 'Cowbell', 'Agogo', 'Talk Drum', 'Trumpet', 'Bass',
  'Bass Gtr',
];

const VOICE_SHORT: string[] = [
  'Ki', 'Sn', 'HH', 'OH', 'Cl', 'Ri', 'Tm', 'Cr',
  'Cg', 'Bg', 'Sh', 'Cb', 'Ag', 'TD', 'Tp', 'Bs',
  'BG',
];

const VOICE_COLORS: string[] = [
  '#ef4444', '#f59e0b', '#22d3ee', '#06b6d4',
  '#a855f7', '#10b981', '#fbbf24', '#c084fc',
  '#e67e22', '#d4a574', '#8bc34a', '#ffd700',
  '#ff6b9d', '#9b59b6', '#e74c3c', '#3498db',
  '#1abc9c',
];

// ---------------------------------------------------------------------------
// Preset Patterns
// ---------------------------------------------------------------------------

interface PresetPattern {
  name: string;
  short: string;
  steps: boolean[][];
}

function emptyGrid(): boolean[][] {
  return Array.from({ length: NUM_VOICES }, () =>
    Array.from({ length: NUM_STEPS }, () => false),
  );
}

function applyPattern(hits: Record<number, number[]>): boolean[][] {
  const grid = emptyGrid();
  for (const [voiceIdx, stepsList] of Object.entries(hits)) {
    const vi = Number(voiceIdx);
    for (const s of stepsList) {
      if (vi >= 0 && vi < NUM_VOICES && s >= 0 && s < NUM_STEPS) {
        grid[vi][s] = true;
      }
    }
  }
  return grid;
}

const PRESETS: PresetPattern[] = [
  {
    name: 'Four on Floor',
    short: '4/4',
    steps: applyPattern({ 0: [0, 4, 8, 12], 1: [4, 12], 2: [0, 2, 4, 6, 8, 10, 12, 14] }),
  },
  {
    name: 'Hip-Hop',
    short: 'HH',
    steps: applyPattern({ 0: [0, 5, 8, 13], 1: [4, 12], 2: [0, 2, 4, 6, 8, 10, 12, 14], 4: [4, 12] }),
  },
  {
    name: 'Trap',
    short: 'Trp',
    steps: applyPattern({ 0: [0, 7, 14], 1: [4, 12], 2: [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], 3: [6, 14], 4: [4, 12] }),
  },
  {
    name: 'Rock',
    short: 'Rk',
    steps: applyPattern({ 0: [0, 8], 1: [4, 12], 2: [0, 2, 4, 6, 8, 10, 12, 14], 7: [0] }),
  },
  {
    name: 'Funk',
    short: 'Fnk',
    steps: applyPattern({ 0: [0, 3, 8, 11], 1: [4, 10, 12], 2: [0, 2, 4, 6, 8, 10, 12, 14], 4: [2, 6, 14], 5: [1, 5, 9, 13] }),
  },
  {
    name: 'Reggae',
    short: 'Reg',
    steps: applyPattern({ 0: [0], 1: [6, 14], 2: [0, 4, 6, 10, 12], 4: [4, 12] }),
  },
  {
    name: 'Bossa Nova',
    short: 'Bos',
    steps: applyPattern({ 0: [0, 9], 1: [4, 12], 2: [0, 2, 4, 6, 8, 10, 12, 14], 5: [3, 6, 9, 12] }),
  },
  {
    name: 'Drum & Bass',
    short: 'DnB',
    steps: applyPattern({ 0: [0, 10], 1: [4, 12], 2: [0, 2, 4, 6, 8, 10, 12, 14], 3: [6, 14] }),
  },
  // --- African / Gospel presets ---
  {
    name: 'Afrobeat',
    short: 'Afr',
    steps: applyPattern({
      0: [4, 10, 14],                           // kick - syncopated, avoids beat 1
      1: [8],                                     // snare - beat 3 only (Tony Allen)
      2: [0, 2, 4, 6, 8, 10, 12, 14],           // hihat - straight 8ths
      3: [6],                                     // openhat - off-beat accent
      8: [0, 3, 6, 10, 12],                      // conga - rumba pattern
      9: [2, 5, 8, 13],                          // bongo - counter rhythm
      10: [1, 3, 5, 7, 9, 11, 13, 15],          // shaker - all off-beat 16ths
      12: [0, 3, 5, 8, 10, 13],                  // agogo - 3-2 clave bell
      15: [0, 10],                                // bass - root hits
      16: [0, 4, 10, 14],                          // bass guitar - groove line
    }),
  },
  {
    name: 'Gospel Praise',
    short: 'Gos',
    steps: applyPattern({
      0: [0, 3, 6, 8, 11, 14],                   // kick - busy, driving
      1: [4, 12],                                  // snare - backbeat
      2: [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], // hihat - every 16th
      4: [4, 12],                                  // clap - doubles snare
      7: [0],                                      // crash - downbeat
      8: [2, 5, 10, 13],                          // conga - syncopated
      11: [0, 4, 8, 12],                          // cowbell - quarter notes
      14: [0, 8],                                  // trumpet - phrase accents
      15: [0, 4, 8, 12],                          // bass - quarter note foundation
      16: [0, 3, 6, 8, 11, 14],                    // bass guitar - walking gospel bass
    }),
  },
  {
    name: 'Highlife',
    short: 'Hlf',
    steps: applyPattern({
      0: [0, 8],                                   // kick - beats 1 and 3
      1: [4, 12],                                  // snare - backbeat
      2: [0, 2, 4, 6, 8, 10, 12, 14],            // hihat - straight 8ths
      3: [14],                                     // openhat - fill before 1
      8: [0, 3, 6, 8, 11, 14],                   // conga - 3+3+2 grouping
      10: [0, 2, 4, 6, 8, 10, 12, 14],           // shaker - steady 8ths
      12: [0, 3, 6, 8, 11, 14],                  // agogo - highlife bell
      15: [0, 6, 8, 14],                          // bass - root movement
      16: [0, 3, 6, 8, 11, 14],                    // bass guitar - highlife bass line
    }),
  },
  {
    name: 'Juju',
    short: 'Juj',
    steps: applyPattern({
      0: [0, 8],                                   // kick - minimal
      1: [4, 12],                                  // snare - light backbeat
      2: [0, 4, 8, 12],                           // hihat - quarter notes
      8: [2, 5, 10, 14],                          // conga - supporting
      9: [1, 7, 9, 15],                           // bongo - counter-rhythm
      10: [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], // shaker - constant 16ths (sekere)
      12: [0, 2, 5, 8, 10, 13],                  // agogo - Yoruba bell
      13: [0, 3, 6, 8, 10, 13, 15],              // talking drum - melodic, busy
    }),
  },
  {
    name: 'Worship',
    short: 'Wor',
    steps: applyPattern({
      0: [0, 10],                                  // kick - beat 1 + pushed 3
      1: [8],                                      // snare - half-time beat 3
      2: [0, 4, 8, 12],                           // hihat - quarter notes
      3: [6, 14],                                  // openhat - atmosphere
      4: [8],                                      // clap - reinforces snare
      13: [0, 5, 10],                             // talking drum - sparse emotive
      14: [0],                                     // trumpet - opening accent
      15: [0, 8],                                  // bass - half notes
    }),
  },
  {
    name: 'Makossa',
    short: 'Mak',
    steps: applyPattern({
      0: [0, 3, 8, 11],                           // kick - bouncy syncopation
      1: [4, 12],                                  // snare - backbeat
      2: [0, 2, 4, 6, 8, 10, 12, 14],            // hihat - straight 8ths
      3: [3, 11],                                  // openhat - accents with kick
      8: [0, 4, 7, 10, 14],                       // conga - tumbao
      9: [2, 6, 9, 13],                           // bongo - fills
      11: [0, 3, 5, 8, 11, 13],                  // cowbell - clave variant
      15: [0, 3, 6, 8, 11, 14],                  // bass - makossa bass line
      16: [0, 3, 8, 11, 14],                       // bass guitar - bouncy makossa line
    }),
  },
];

// ---------------------------------------------------------------------------
// MongoDB API helpers
// ---------------------------------------------------------------------------

async function saveBeatsToMongo(beat: Beat): Promise<void> {
  try {
    await fetch('/api/beats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(beat),
    });
  } catch (err) {
    console.error('Failed to save beat to MongoDB:', err);
  }
}

async function loadBeatsFromMongo(): Promise<Beat[]> {
  try {
    const res = await fetch('/api/beats');
    if (!res.ok) return [];
    const data = await res.json();
    return (data.beats ?? []) as Beat[];
  } catch (err) {
    console.error('Failed to load beats from MongoDB:', err);
    return [];
  }
}

async function deleteBeatFromMongo(id: string): Promise<void> {
  try {
    await fetch(`/api/beats?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (err) {
    console.error('Failed to delete beat from MongoDB:', err);
  }
}

async function uploadRecordingToMongo(
  blob: Blob,
  name: string,
  duration: number,
): Promise<void> {
  try {
    const formData = new FormData();
    formData.append('audio', blob, name);
    formData.append('name', name);
    formData.append('source', 'drums');
    formData.append('duration', String(duration));
    await fetch('/api/recordings', { method: 'POST', body: formData });
  } catch (err) {
    console.error('Failed to upload recording to MongoDB:', err);
  }
}

// ---------------------------------------------------------------------------
// Memoized Step Button
// ---------------------------------------------------------------------------

interface StepButtonProps {
  voiceIdx: number;
  stepIdx: number;
  isActive: boolean;
  isCurrent: boolean;
  isPlaying: boolean;
  isBeatPos: boolean;
  color: string;
  onToggle: (voice: number, step: number) => void;
}

const StepButton = React.memo(function StepButton({
  voiceIdx,
  stepIdx,
  isActive,
  isCurrent,
  isPlaying,
  isBeatPos,
  color,
  onToggle,
}: StepButtonProps) {
  return (
    <button
      onClick={() => onToggle(voiceIdx, stepIdx)}
      className={`w-full rounded transition-all duration-75 ${
        isActive
          ? 'border border-transparent'
          : isBeatPos
            ? 'bg-surface border border-border/50'
            : 'bg-void border border-transparent hover:border-border/30'
      } ${
        isCurrent && isPlaying && !isActive ? 'ring-1 ring-accent/40' : ''
      }`}
      style={{
        // Use aspect-ratio to keep cells roughly square on wide screens,
        // but on narrow screens just fill height
        minHeight: '24px',
        ...(isActive
          ? {
              backgroundColor: color,
              boxShadow:
                isCurrent && isPlaying
                  ? `0 0 12px ${color}, 0 0 6px ${color}, inset 0 0 4px rgba(255,255,255,0.2)`
                  : `0 0 4px ${color}40`,
              opacity: isCurrent && isPlaying ? 1 : 0.85,
            }
          : isCurrent && isPlaying
            ? {
                backgroundColor: 'rgba(124, 58, 237, 0.15)',
                boxShadow: '0 0 8px rgba(124, 58, 237, 0.3)',
                borderColor: 'rgba(124, 58, 237, 0.4)',
              }
            : undefined),
      }}
      aria-label={`${VOICE_LABELS[voiceIdx]} step ${stepIdx + 1} ${isActive ? 'on' : 'off'}`}
    />
  );
});

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DrumsPanel(): React.JSX.Element {
  const { isMobile, isMobileLandscape } = useViewport();
  const compact = isMobile;
  const landscape = isMobileLandscape;

  // -- Store state --
  const bpm = useStore((s) => s.bpm);
  const setBpm = useStore((s) => s.setBpm);
  const drumIsPlaying = useStore((s) => s.drumIsPlaying);
  const setDrumIsPlaying = useStore((s) => s.setDrumIsPlaying);
  const currentStep = useStore((s) => s.currentStep);
  const setCurrentStep = useStore((s) => s.setCurrentStep);
  const setCurrentBeat = useStore((s) => s.setCurrentBeat);
  const currentBeat = useStore((s) => s.currentBeat);

  // -- Local state --
  const [steps, setSteps] = useState<boolean[][]>(emptyGrid);
  const [velocities, setVelocities] = useState<number[]>(() =>
    Array.from({ length: NUM_VOICES }, () => 0.8),
  );
  const [swing, setSwing] = useState<number>(0);
  const [bpmInput, setBpmInput] = useState<string>(String(bpm));
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingDuration, setRecordingDuration] = useState<number>(0);
  const [savedBeats, setSavedBeats] = useState<Beat[]>([]);
  const [showSavedBeats, setShowSavedBeats] = useState<boolean>(false);
  const [beatNameInput, setBeatNameInput] = useState<string>('');
  const [showSaveDialog, setShowSaveDialog] = useState<boolean>(false);
  const recordingStartTimeRef = useRef<number>(0);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // -- Refs --
  const schedulerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const nextStepTimeRef = useRef<number>(0);
  const currentStepRef = useRef<number>(0);
  const stepsRef = useRef<boolean[][]>(steps);
  const velocitiesRef = useRef<number[]>(velocities);
  const swingRef = useRef<number>(swing);
  const bpmRef = useRef<number>(bpm);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const destinationRef = useRef<AudioNode | null>(null);
  const stepTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const streamDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const recordingGainRef = useRef<GainNode | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const loadDropdownRef = useRef<HTMLDivElement>(null);
  const saveDialogRef = useRef<HTMLDivElement>(null);

  // Keep refs in sync
  useEffect(() => { stepsRef.current = steps; }, [steps]);
  useEffect(() => { velocitiesRef.current = velocities; }, [velocities]);
  useEffect(() => { swingRef.current = swing; }, [swing]);
  useEffect(() => {
    bpmRef.current = bpm;
    setBpmInput(String(bpm));
  }, [bpm]);

  useEffect(() => {
    if (currentBeat && currentBeat.steps) {
      setSteps(currentBeat.steps.map((row) => [...row]));
      if (currentBeat.bpm) setBpm(currentBeat.bpm);
    }
  }, [currentBeat, setBpm]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent): void {
      if (loadDropdownRef.current && !loadDropdownRef.current.contains(e.target as Node)) setShowSavedBeats(false);
      if (saveDialogRef.current && !saveDialogRef.current.contains(e.target as Node)) setShowSaveDialog(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ---------------------------------------------------------------------------
  // Audio context
  // ---------------------------------------------------------------------------

  const ensureAudioContext = useCallback((): AudioContext => {
    if (!audioCtxRef.current) audioCtxRef.current = getAudioContext();
    if (audioCtxRef.current.state === 'suspended') void audioCtxRef.current.resume();
    return audioCtxRef.current;
  }, []);

  const getDestination = useCallback((): AudioNode => {
    const ctx = ensureAudioContext();
    if (recordingGainRef.current) return recordingGainRef.current;
    if (destinationRef.current) return destinationRef.current;
    destinationRef.current = ctx.destination;
    return destinationRef.current;
  }, [ensureAudioContext]);

  const previewVoice = useCallback(
    (voiceIdx: number): void => {
      const ctx = ensureAudioContext();
      const dest = getDestination();
      triggerDrum(DRUM_VOICES[voiceIdx].name, ctx.currentTime, dest, velocities[voiceIdx]);
    },
    [ensureAudioContext, getDestination, velocities],
  );

  // ---------------------------------------------------------------------------
  // Scheduler
  // ---------------------------------------------------------------------------

  const scheduleStep = useCallback(
    (stepIndex: number, time: number): void => {
      const grid = stepsRef.current;
      const vels = velocitiesRef.current;
      const dest = getDestination();
      for (let voice = 0; voice < NUM_VOICES; voice++) {
        if (grid[voice][stepIndex]) {
          triggerDrum(DRUM_VOICES[voice].name, time, dest, vels[voice]);
        }
      }
    },
    [getDestination],
  );

  const startScheduler = useCallback((): void => {
    const ctx = ensureAudioContext();
    currentStepRef.current = 0;
    nextStepTimeRef.current = ctx.currentTime;
    const scheduler = (): void => {
      const currentBpm = bpmRef.current;
      const stepDuration = 60 / currentBpm / 4;
      const currentSwing = swingRef.current;
      while (nextStepTimeRef.current < ctx.currentTime + SCHEDULE_AHEAD_TIME) {
        const step = currentStepRef.current;
        let scheduledTime = nextStepTimeRef.current;
        if (step % 2 === 1 && currentSwing > 0) {
          scheduledTime += (currentSwing / 100) * stepDuration;
        }
        scheduleStep(step, scheduledTime);
        const delayMs = (scheduledTime - ctx.currentTime) * 1000;
        const capturedStep = step;
        if (delayMs > 0) {
          stepTimeoutsRef.current.push(setTimeout(() => setCurrentStep(capturedStep), delayMs));
        } else {
          setCurrentStep(capturedStep);
        }
        nextStepTimeRef.current += stepDuration;
        currentStepRef.current = (currentStepRef.current + 1) % NUM_STEPS;
      }
    };
    scheduler();
    schedulerRef.current = setInterval(scheduler, SCHEDULER_INTERVAL);
  }, [ensureAudioContext, scheduleStep, setCurrentStep]);

  const stopScheduler = useCallback((): void => {
    if (schedulerRef.current !== null) {
      clearInterval(schedulerRef.current);
      schedulerRef.current = null;
    }
    stepTimeoutsRef.current.forEach(clearTimeout);
    stepTimeoutsRef.current = [];
    setCurrentStep(-1);
  }, [setCurrentStep]);

  useEffect(() => {
    return () => {
      if (schedulerRef.current !== null) clearInterval(schedulerRef.current);
      if (recordingTimerRef.current !== null) clearInterval(recordingTimerRef.current);
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Transport
  // ---------------------------------------------------------------------------

  const handlePlayStop = useCallback((): void => {
    if (drumIsPlaying) {
      stopScheduler();
      setDrumIsPlaying(false);
    } else {
      ensureAudioContext();
      setDrumIsPlaying(true);
      startScheduler();
    }
  }, [drumIsPlaying, setDrumIsPlaying, startScheduler, stopScheduler, ensureAudioContext]);

  const handleBpmChange = useCallback(
    (newBpm: number): void => {
      setBpm(Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(newBpm))));
    },
    [setBpm],
  );

  const handleBpmInputBlur = useCallback((): void => {
    const parsed = parseInt(bpmInput, 10);
    if (!isNaN(parsed)) handleBpmChange(parsed);
    else setBpmInput(String(bpm));
  }, [bpmInput, bpm, handleBpmChange]);

  const handleBpmInputKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>): void => {
      if (e.key === 'Enter') handleBpmInputBlur();
    },
    [handleBpmInputBlur],
  );

  const handleTapTempo = useCallback((): void => {
    const now = performance.now();
    const taps = tapTimesRef.current;
    taps.push(now);
    if (taps.length > TAP_HISTORY_SIZE + 1) taps.splice(0, taps.length - (TAP_HISTORY_SIZE + 1));
    if (taps.length < 2) return;
    if (taps[taps.length - 1] - taps[taps.length - 2] > 2000) { tapTimesRef.current = [now]; return; }
    const intervals: number[] = [];
    for (let i = 1; i < taps.length; i++) intervals.push(taps[i] - taps[i - 1]);
    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    handleBpmChange(Math.round(60000 / avg));
  }, [handleBpmChange]);

  // ---------------------------------------------------------------------------
  // Grid
  // ---------------------------------------------------------------------------

  const toggleStep = useCallback((voice: number, step: number): void => {
    setSteps((prev) => {
      const next = prev.map((row) => [...row]);
      next[voice][step] = !next[voice][step];
      return next;
    });
  }, []);

  const clearTrack = useCallback((voice: number): void => {
    setSteps((prev) => {
      const next = prev.map((row) => [...row]);
      next[voice] = Array.from({ length: NUM_STEPS }, () => false);
      return next;
    });
  }, []);

  const handleSetVelocity = useCallback((voice: number, value: number): void => {
    setVelocities((prev) => { const next = [...prev]; next[voice] = value; return next; });
  }, []);

  const loadPreset = useCallback((preset: PresetPattern): void => {
    setSteps(preset.steps.map((row) => [...row]));
  }, []);

  const clearAll = useCallback((): void => { setSteps(emptyGrid()); }, []);

  // ---------------------------------------------------------------------------
  // Recording
  // ---------------------------------------------------------------------------

  const startRecording = useCallback((): void => {
    const ctx = ensureAudioContext();
    if (typeof MediaRecorder === 'undefined') return;
    const streamDest = ctx.createMediaStreamDestination();
    streamDestRef.current = streamDest;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(1, ctx.currentTime);
    gain.connect(ctx.destination);
    gain.connect(streamDest);
    recordingGainRef.current = gain;
    destinationRef.current = null;

    let mimeType = 'audio/webm';
    if (!MediaRecorder.isTypeSupported('audio/webm')) {
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) mimeType = 'audio/webm;codecs=opus';
      else if (MediaRecorder.isTypeSupported('audio/ogg')) mimeType = 'audio/ogg';
      else if (MediaRecorder.isTypeSupported('audio/mp4')) mimeType = 'audio/mp4';
    }

    try {
      const mediaRecorder = new MediaRecorder(streamDest.stream, { mimeType });
      recordedChunksRef.current = [];
      mediaRecorder.ondataavailable = (e: BlobEvent): void => { if (e.data.size > 0) recordedChunksRef.current.push(e.data); };
      mediaRecorder.onstop = (): void => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const durationSec = (Date.now() - recordingStartTimeRef.current) / 1000;
        const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        const fileName = `harmoniq-drums-${Date.now()}.${ext}`;
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          const meta: RecordingMeta = { id: generateId(), name: fileName, duration: durationSec, createdAt: Date.now(), size: blob.size, blob };
          saveRecording(meta).catch(console.error);
          void uploadRecordingToMongo(blob, fileName, durationSec);
        }
        if (recordingGainRef.current) { recordingGainRef.current.disconnect(); recordingGainRef.current = null; }
        streamDestRef.current = null;
        destinationRef.current = null;
      };
      mediaRecorder.onerror = () => {
        setIsRecording(false);
        if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
      };
      mediaRecorder.start(100);
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
      setRecordingDuration(0);
      recordingStartTimeRef.current = Date.now();
      recordingTimerRef.current = setInterval(() => {
        setRecordingDuration(Math.floor((Date.now() - recordingStartTimeRef.current) / 1000));
      }, 1000);
      if (!drumIsPlaying) { setDrumIsPlaying(true); startScheduler(); }
    } catch {
      gain.disconnect();
      recordingGainRef.current = null;
      destinationRef.current = null;
    }
  }, [ensureAudioContext, drumIsPlaying, setDrumIsPlaying, startScheduler]);

  const stopRecording = useCallback((): void => {
    if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') mediaRecorderRef.current.stop();
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingDuration(0);
  }, []);

  const handleRecordToggle = useCallback((): void => {
    if (isRecording) stopRecording(); else startRecording();
  }, [isRecording, startRecording, stopRecording]);

  // ---------------------------------------------------------------------------
  // Save / Load
  // ---------------------------------------------------------------------------

  const handleSaveBeat = useCallback((): void => {
    setShowSaveDialog(true);
    setBeatNameInput(`Beat ${new Date().toLocaleString()}`);
  }, []);

  const confirmSaveBeat = useCallback(async (): Promise<void> => {
    const name = beatNameInput.trim() || `Beat ${new Date().toLocaleString()}`;
    const beat: Beat = { id: generateId(), name, bpm, steps: steps.map((row) => [...row]), trackNames: DRUM_VOICES.map((v) => v.name), createdAt: Date.now() };
    await saveBeatIDB(beat);
    setCurrentBeat(beat);
    setShowSaveDialog(false);
    const updated = await loadBeatsIDB();
    setSavedBeats(updated);
  }, [bpm, steps, setCurrentBeat, beatNameInput]);

  const handleLoadBeats = useCallback(async (): Promise<void> => {
    const [localBeats, mongoBeats] = await Promise.all([loadBeatsIDB(), loadBeatsFromMongo()]);
    const beatMap = new Map<string, Beat>();
    for (const b of localBeats) beatMap.set(b.id, b);
    for (const b of mongoBeats) { const id = (b as Beat & { _id?: string })._id ?? b.id; beatMap.set(id, { ...b, id }); }
    setSavedBeats(Array.from(beatMap.values()).sort((a, b) => b.createdAt - a.createdAt));
    setShowSavedBeats(true);
  }, []);

  const handleLoadBeat = useCallback((beat: Beat): void => {
    const loaded = beat.steps.map((row) => [...row]);
    while (loaded.length < NUM_VOICES) loaded.push(Array.from({ length: NUM_STEPS }, () => false));
    for (let i = 0; i < loaded.length; i++) while (loaded[i].length < NUM_STEPS) loaded[i].push(false);
    setSteps(loaded.slice(0, NUM_VOICES).map((r) => r.slice(0, NUM_STEPS)));
    setBpm(beat.bpm);
    setCurrentBeat(beat);
    setShowSavedBeats(false);
  }, [setBpm, setCurrentBeat]);

  const handleDeleteBeat = useCallback(async (id: string): Promise<void> => {
    await Promise.all([deleteBeatIDB(id), deleteBeatFromMongo(id)]);
    const [localBeats, mongoBeats] = await Promise.all([loadBeatsIDB(), loadBeatsFromMongo()]);
    const beatMap = new Map<string, Beat>();
    for (const b of localBeats) beatMap.set(b.id, b);
    for (const b of mongoBeats) { const bid = (b as Beat & { _id?: string })._id ?? b.id; beatMap.set(bid, { ...b, id: bid }); }
    setSavedBeats(Array.from(beatMap.values()).sort((a, b) => b.createdAt - a.createdAt));
  }, []);

  const beatPositionSet = useMemo(() => new Set<number>(BEAT_POSITIONS), []);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  // Voice label width: on mobile just color dot + abbreviation
  const labelWidth = compact ? 36 : 100;
  const showClearBtn = !compact;
  const showVelocity = !compact;

  return (
    <div className="panel-fill" style={{ gap: landscape ? '2px' : '8px' }}>
      {/* ------------------------------------------------------------------ */}
      {/* Header + Presets - scrollable on mobile                            */}
      {/* ------------------------------------------------------------------ */}
      <div className="controls-scroll" style={{ gap: compact ? '4px' : '8px' }}>
        {!landscape && (
          <h2 className={`font-display text-text-primary flex-shrink-0 ${compact ? 'text-base mr-1' : 'text-xl mr-4'}`}>
            Drums
          </h2>
        )}
        {PRESETS.map((preset) => (
          <button
            key={preset.name}
            onClick={() => loadPreset(preset)}
            className={`flex-shrink-0 rounded font-body text-text-secondary bg-surface border border-border hover:border-accent hover:text-text-primary transition-colors ${
              compact ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1 text-xs'
            }`}
          >
            {compact ? preset.short : preset.name}
          </button>
        ))}
        <button
          onClick={clearAll}
          className={`flex-shrink-0 rounded font-body text-red bg-surface border border-border hover:border-red transition-colors ${
            compact ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1 text-xs'
          }`}
        >
          Clear
        </button>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Transport Controls - scrollable on mobile                          */}
      {/* ------------------------------------------------------------------ */}
      <div
        className="controls-scroll bg-panel rounded-lg border border-border"
        style={{ padding: compact ? '4px 6px' : '8px 12px', gap: compact ? '6px' : '12px' }}
      >
        {/* Play / Stop */}
        <button
          onClick={handlePlayStop}
          className={`flex items-center justify-center rounded-lg transition-all flex-shrink-0 ${
            compact ? 'w-8 h-8' : 'w-10 h-10'
          } ${
            drumIsPlaying
              ? 'bg-accent text-white shadow-[0_0_12px_rgba(124,58,237,0.5)]'
              : 'bg-surface text-text-primary border border-border hover:border-accent'
          }`}
        >
          {drumIsPlaying ? <Square className={compact ? 'w-3 h-3' : 'w-4 h-4'} /> : <Play className={compact ? 'w-3 h-3' : 'w-4 h-4'} />}
        </button>

        {/* BPM */}
        <div className="flex items-center gap-0.5 flex-shrink-0">
          <button
            onClick={() => handleBpmChange(bpm - 1)}
            className={`rounded bg-surface border border-border text-text-secondary hover:text-text-primary hover:border-accent transition-colors flex items-center justify-center ${
              compact ? 'w-6 h-6' : 'w-7 h-7'
            }`}
          >
            <Minus className="w-3 h-3" />
          </button>
          <input
            type="text"
            value={bpmInput}
            onChange={(e) => setBpmInput(e.target.value)}
            onBlur={handleBpmInputBlur}
            onKeyDown={handleBpmInputKeyDown}
            className={`bg-void border border-border rounded text-center text-text-primary font-mono outline-none focus:border-accent transition-colors ${
              compact ? 'w-12 h-6 text-xs' : 'w-14 h-7 text-sm'
            }`}
          />
          <button
            onClick={() => handleBpmChange(bpm + 1)}
            className={`rounded bg-surface border border-border text-text-secondary hover:text-text-primary hover:border-accent transition-colors flex items-center justify-center ${
              compact ? 'w-6 h-6' : 'w-7 h-7'
            }`}
          >
            <Plus className="w-3 h-3" />
          </button>
          {!landscape && <span className="text-text-muted font-mono text-[10px] ml-0.5">BPM</span>}
        </div>

        {/* Tap */}
        <button
          onClick={handleTapTempo}
          className={`flex-shrink-0 rounded font-body text-text-secondary bg-surface border border-border hover:border-gold hover:text-gold transition-colors ${
            compact ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1.5 text-xs'
          }`}
        >
          TAP
        </button>

        {/* Swing - hide in landscape */}
        {!landscape && (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <span className="text-text-muted font-body text-[10px]">Swing</span>
            <input
              type="range"
              min={0}
              max={70}
              value={swing}
              onChange={(e) => setSwing(Number(e.target.value))}
              className="w-16 h-1 accent-accent cursor-pointer"
            />
            <span className="text-text-secondary font-mono text-[10px] w-6 text-right">{swing}%</span>
          </div>
        )}

        <div className="w-px h-5 bg-border flex-shrink-0" />

        {/* Record */}
        <button
          onClick={handleRecordToggle}
          className={`flex items-center gap-1 flex-shrink-0 rounded font-body transition-all ${
            compact ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1.5 text-xs'
          } ${
            isRecording
              ? 'bg-red/20 text-red border border-red/50 animate-pulse'
              : 'bg-surface text-text-secondary border border-border hover:border-red hover:text-red'
          }`}
        >
          <Circle className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} ${isRecording ? 'fill-red' : ''}`} />
          {isRecording ? <span>REC {recordingDuration > 0 && `${recordingDuration}s`}</span> : 'Rec'}
        </button>

        {/* Save */}
        <div className="relative flex-shrink-0" ref={saveDialogRef}>
          <button
            onClick={handleSaveBeat}
            className={`flex items-center gap-1 rounded font-body text-text-secondary bg-surface border border-border hover:border-green hover:text-green transition-colors ${
              compact ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            <Save className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
            Save
          </button>
          {showSaveDialog && (
            <div className="absolute top-full left-0 mt-1 z-50 w-64 sm:w-72 bg-panel border border-border rounded-lg shadow-xl p-3 flex flex-col gap-2">
              <label className="text-xs font-body text-text-muted">Beat name</label>
              <input
                type="text"
                value={beatNameInput}
                onChange={(e) => setBeatNameInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void confirmSaveBeat(); }}
                className="w-full h-8 bg-void border border-border rounded px-2 text-text-primary font-body text-sm outline-none focus:border-accent transition-colors"
                autoFocus
                placeholder="Enter beat name..."
              />
              <div className="flex gap-2">
                <button onClick={() => void confirmSaveBeat()} className="flex-1 px-3 py-1.5 rounded text-xs font-body bg-accent text-white hover:bg-accent-bright transition-colors">
                  Save
                </button>
                <button onClick={() => setShowSaveDialog(false)} className="px-3 py-1.5 rounded text-xs font-body text-text-muted bg-surface border border-border hover:text-text-secondary transition-colors">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Load */}
        <div className="relative flex-shrink-0" ref={loadDropdownRef}>
          <button
            onClick={() => void handleLoadBeats()}
            className={`flex items-center gap-1 rounded font-body text-text-secondary bg-surface border border-border hover:border-cyan hover:text-cyan transition-colors ${
              compact ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1.5 text-xs'
            }`}
          >
            <Download className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
            Load
          </button>
          {showSavedBeats && savedBeats.length > 0 && (
            <div className="absolute top-full right-0 mt-1 z-50 w-64 sm:w-72 bg-panel border border-border rounded-lg shadow-xl max-h-60 overflow-y-auto">
              {savedBeats.map((beat) => (
                <div key={beat.id} className="flex items-center justify-between px-3 py-2 hover:bg-surface transition-colors group">
                  <button onClick={() => handleLoadBeat(beat)} className="flex-1 text-left text-xs text-text-secondary group-hover:text-text-primary truncate mr-2">
                    <span className="font-body">{beat.name}</span>
                    <span className="text-text-muted font-mono ml-2">{beat.bpm} bpm</span>
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); void handleDeleteBeat(beat.id); }}
                    className="text-text-muted hover:text-red transition-colors flex-shrink-0 p-1"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {showSavedBeats && savedBeats.length === 0 && (
            <div className="absolute top-full right-0 mt-1 z-50 w-48 bg-panel border border-border rounded-lg shadow-xl p-3 text-xs text-text-muted font-body">
              No saved beats
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Beat Markers                                                       */}
      {/* ------------------------------------------------------------------ */}
      {!landscape && (
        <div className="flex items-end flex-shrink-0">
          <div style={{ width: `${labelWidth}px` }} className="flex-shrink-0" />
          {showClearBtn && <div className="w-5 flex-shrink-0" />}
          <div className="flex-1 grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${NUM_STEPS}, 1fr)` }}>
            {Array.from({ length: NUM_STEPS }, (_, i) => (
              <div key={i} className="flex justify-center">
                {beatPositionSet.has(i) ? (
                  <span className="text-[9px] font-mono text-text-muted">{i / 4 + 1}</span>
                ) : (
                  <span className="text-[9px]">&nbsp;</span>
                )}
              </div>
            ))}
          </div>
          {showVelocity && <div className="w-[60px] flex-shrink-0 ml-1" />}
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Step Grid                                                          */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto" style={{ gap: compact ? '2px' : '3px' }}>
        {DRUM_VOICES.map((voice, voiceIdx) => (
          <div key={voice.name} className="flex items-stretch" style={{ minHeight: compact ? (landscape ? '22px' : '28px') : '32px', flex: landscape ? '1 1 0' : '0 0 auto' }}>
            {/* Voice label - tap to preview */}
            <button
              onClick={() => previewVoice(voiceIdx)}
              className="flex-shrink-0 flex items-center gap-1 cursor-pointer hover:opacity-80 transition-opacity rounded-l-md group"
              style={{ width: `${labelWidth}px`, paddingRight: compact ? '2px' : '8px' }}
              title={`Preview ${VOICE_LABELS[voiceIdx]}`}
            >
              <div
                className="rounded-full flex-shrink-0 transition-transform group-hover:scale-125"
                style={{
                  backgroundColor: VOICE_COLORS[voiceIdx],
                  width: compact ? '6px' : '8px',
                  height: compact ? '6px' : '8px',
                }}
              />
              <span className={`font-body text-text-secondary truncate group-hover:text-text-primary transition-colors ${compact ? 'text-[10px]' : 'text-xs'}`}>
                {compact ? VOICE_SHORT[voiceIdx] : VOICE_LABELS[voiceIdx]}
              </span>
            </button>

            {/* Clear track - hide on mobile */}
            {showClearBtn && (
              <button
                onClick={() => clearTrack(voiceIdx)}
                className="w-5 flex-shrink-0 flex items-center justify-center text-text-muted hover:text-red transition-colors"
                title="Clear track"
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            )}

            {/* Step buttons */}
            <div
              className="flex-1 grid"
              style={{
                gridTemplateColumns: `repeat(${NUM_STEPS}, 1fr)`,
                gap: compact ? '1px' : '3px',
              }}
            >
              {Array.from({ length: NUM_STEPS }, (_, stepIdx) => (
                <StepButton
                  key={stepIdx}
                  voiceIdx={voiceIdx}
                  stepIdx={stepIdx}
                  isActive={steps[voiceIdx][stepIdx]}
                  isCurrent={currentStep === stepIdx}
                  isPlaying={drumIsPlaying}
                  isBeatPos={beatPositionSet.has(stepIdx)}
                  color={VOICE_COLORS[voiceIdx]}
                  onToggle={toggleStep}
                />
              ))}
            </div>

            {/* Velocity - hide on mobile */}
            {showVelocity && (
              <div className="w-[60px] flex-shrink-0 ml-1 flex items-center gap-0.5">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={velocities[voiceIdx]}
                  onChange={(e) => handleSetVelocity(voiceIdx, Number(e.target.value))}
                  className="w-10 h-1 accent-accent cursor-pointer"
                />
                <span className="text-[9px] font-mono text-text-muted w-4 text-right">
                  {Math.round(velocities[voiceIdx] * 100)}
                </span>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Step position indicator                                            */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex items-center flex-shrink-0">
        <div style={{ width: `${labelWidth}px` }} className="flex-shrink-0" />
        {showClearBtn && <div className="w-5 flex-shrink-0" />}
        <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${NUM_STEPS}, 1fr)`, gap: compact ? '1px' : '3px' }}>
          {Array.from({ length: NUM_STEPS }, (_, i) => (
            <div
              key={i}
              className="h-1 rounded-full transition-all duration-75"
              style={{
                backgroundColor: currentStep === i && drumIsPlaying ? '#7c3aed' : 'transparent',
                boxShadow: currentStep === i && drumIsPlaying ? '0 0 6px rgba(124, 58, 237, 0.6)' : 'none',
              }}
            />
          ))}
        </div>
        {showVelocity && <div className="w-[60px] flex-shrink-0 ml-1" />}
      </div>
    </div>
  );
}
