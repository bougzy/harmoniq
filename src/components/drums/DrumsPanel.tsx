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
import type { Beat, RecordingMeta } from '@/types/music';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const NUM_VOICES = 8;
const NUM_STEPS = 16;
const BEAT_POSITIONS = [0, 4, 8, 12] as const;
const SCHEDULE_AHEAD_TIME = 0.1;
const SCHEDULER_INTERVAL = 25;
const TAP_HISTORY_SIZE = 4;
const MIN_BPM = 30;
const MAX_BPM = 300;

const VOICE_LABELS: string[] = [
  'Kick', 'Snare', 'Hi-Hat', 'Open Hat', 'Clap', 'Rim', 'Tom', 'Crash',
];

const VOICE_COLORS: string[] = [
  '#ef4444', '#f59e0b', '#22d3ee', '#06b6d4',
  '#a855f7', '#10b981', '#fbbf24', '#c084fc',
];

// ---------------------------------------------------------------------------
// Preset Patterns
// ---------------------------------------------------------------------------

interface PresetPattern {
  name: string;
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
    steps: applyPattern({
      0: [0, 4, 8, 12],
      1: [4, 12],
      2: [0, 2, 4, 6, 8, 10, 12, 14],
    }),
  },
  {
    name: 'Hip-Hop',
    steps: applyPattern({
      0: [0, 5, 8, 13],
      1: [4, 12],
      2: [0, 2, 4, 6, 8, 10, 12, 14],
      4: [4, 12],
    }),
  },
  {
    name: 'Trap',
    steps: applyPattern({
      0: [0, 7, 14],
      1: [4, 12],
      2: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      3: [6, 14],
      4: [4, 12],
    }),
  },
  {
    name: 'Rock',
    steps: applyPattern({
      0: [0, 8],
      1: [4, 12],
      2: [0, 2, 4, 6, 8, 10, 12, 14],
      7: [0],
    }),
  },
  {
    name: 'Funk',
    steps: applyPattern({
      0: [0, 3, 8, 11],
      1: [4, 10, 12],
      2: [0, 2, 4, 6, 8, 10, 12, 14],
      4: [2, 6, 14],
      5: [1, 5, 9, 13],
    }),
  },
  {
    name: 'Reggae',
    steps: applyPattern({
      0: [0],
      1: [6, 14],
      2: [0, 4, 6, 10, 12],
      4: [4, 12],
    }),
  },
  {
    name: 'Bossa Nova',
    steps: applyPattern({
      0: [0, 9],
      1: [4, 12],
      2: [0, 2, 4, 6, 8, 10, 12, 14],
      5: [3, 6, 9, 12],
    }),
  },
  {
    name: 'Drum & Bass',
    steps: applyPattern({
      0: [0, 10],
      1: [4, 12],
      2: [0, 2, 4, 6, 8, 10, 12, 14],
      3: [6, 14],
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
    await fetch(`/api/beats?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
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
    await fetch('/api/recordings', {
      method: 'POST',
      body: formData,
    });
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
      className={`h-8 rounded transition-all duration-75 ${
        isActive
          ? 'border border-transparent'
          : isBeatPos
            ? 'bg-surface border border-border/50'
            : 'bg-void border border-transparent hover:border-border/30'
      } ${
        isCurrent && isPlaying && !isActive
          ? 'ring-1 ring-accent/40'
          : ''
      }`}
      style={
        isActive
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
            : undefined
      }
      aria-label={`${VOICE_LABELS[voiceIdx]} step ${stepIdx + 1} ${
        isActive ? 'on' : 'off'
      }`}
    />
  );
});

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DrumsPanel(): React.JSX.Element {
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

  // -- Refs for scheduler --
  const schedulerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const nextStepTimeRef = useRef<number>(0);
  const currentStepRef = useRef<number>(0);
  const stepsRef = useRef<boolean[][]>(steps);
  const velocitiesRef = useRef<number[]>(velocities);
  const swingRef = useRef<number>(swing);
  const bpmRef = useRef<number>(bpm);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const destinationRef = useRef<AudioNode | null>(null);

  // -- Refs for step display timeouts --
  const stepTimeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // -- Refs for recording --
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const streamDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const recordingGainRef = useRef<GainNode | null>(null);

  // -- Refs for tap tempo --
  const tapTimesRef = useRef<number[]>([]);

  // -- Ref for close-on-click-outside --
  const loadDropdownRef = useRef<HTMLDivElement>(null);
  const saveDialogRef = useRef<HTMLDivElement>(null);

  // Keep refs in sync with state
  useEffect(() => { stepsRef.current = steps; }, [steps]);
  useEffect(() => { velocitiesRef.current = velocities; }, [velocities]);
  useEffect(() => { swingRef.current = swing; }, [swing]);
  useEffect(() => {
    bpmRef.current = bpm;
    setBpmInput(String(bpm));
  }, [bpm]);

  // Load beat from store
  useEffect(() => {
    if (currentBeat && currentBeat.steps) {
      setSteps(currentBeat.steps.map((row) => [...row]));
      if (currentBeat.bpm) {
        setBpm(currentBeat.bpm);
      }
    }
  }, [currentBeat, setBpm]);

  // Close dropdowns on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent): void {
      if (
        loadDropdownRef.current &&
        !loadDropdownRef.current.contains(e.target as Node)
      ) {
        setShowSavedBeats(false);
      }
      if (
        saveDialogRef.current &&
        !saveDialogRef.current.contains(e.target as Node)
      ) {
        setShowSaveDialog(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ---------------------------------------------------------------------------
  // Audio context helpers
  // ---------------------------------------------------------------------------

  const ensureAudioContext = useCallback((): AudioContext => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = getAudioContext();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const getDestination = useCallback((): AudioNode => {
    const ctx = ensureAudioContext();
    if (recordingGainRef.current) {
      return recordingGainRef.current;
    }
    if (destinationRef.current) {
      return destinationRef.current;
    }
    destinationRef.current = ctx.destination;
    return destinationRef.current;
  }, [ensureAudioContext]);

  // ---------------------------------------------------------------------------
  // Pad preview - click voice label to preview sound
  // ---------------------------------------------------------------------------

  const previewVoice = useCallback(
    (voiceIdx: number): void => {
      const ctx = ensureAudioContext();
      const dest = getDestination();
      const voiceName = DRUM_VOICES[voiceIdx].name;
      triggerDrum(voiceName, ctx.currentTime, dest, velocities[voiceIdx]);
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
          const voiceName = DRUM_VOICES[voice].name;
          triggerDrum(voiceName, time, dest, vels[voice]);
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

      while (
        nextStepTimeRef.current <
        ctx.currentTime + SCHEDULE_AHEAD_TIME
      ) {
        const step = currentStepRef.current;
        let scheduledTime = nextStepTimeRef.current;

        if (step % 2 === 1 && currentSwing > 0) {
          const swingAmount = (currentSwing / 100) * stepDuration;
          scheduledTime += swingAmount;
        }

        scheduleStep(step, scheduledTime);

        const delayMs = (scheduledTime - ctx.currentTime) * 1000;
        const capturedStep = step;
        if (delayMs > 0) {
          stepTimeoutsRef.current.push(
            setTimeout(() => setCurrentStep(capturedStep), delayMs),
          );
        } else {
          setCurrentStep(capturedStep);
        }

        nextStepTimeRef.current += stepDuration;
        currentStepRef.current =
          (currentStepRef.current + 1) % NUM_STEPS;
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

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (schedulerRef.current !== null) {
        clearInterval(schedulerRef.current);
      }
      if (recordingTimerRef.current !== null) {
        clearInterval(recordingTimerRef.current);
      }
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Transport controls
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
      const clamped = Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(newBpm)));
      setBpm(clamped);
    },
    [setBpm],
  );

  const handleBpmInputBlur = useCallback((): void => {
    const parsed = parseInt(bpmInput, 10);
    if (!isNaN(parsed)) {
      handleBpmChange(parsed);
    } else {
      setBpmInput(String(bpm));
    }
  }, [bpmInput, bpm, handleBpmChange]);

  const handleBpmInputKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>): void => {
      if (e.key === 'Enter') {
        handleBpmInputBlur();
      }
    },
    [handleBpmInputBlur],
  );

  const handleTapTempo = useCallback((): void => {
    const now = performance.now();
    const taps = tapTimesRef.current;
    taps.push(now);

    if (taps.length > TAP_HISTORY_SIZE + 1) {
      taps.splice(0, taps.length - (TAP_HISTORY_SIZE + 1));
    }

    if (taps.length < 2) return;
    const lastInterval = taps[taps.length - 1] - taps[taps.length - 2];
    if (lastInterval > 2000) {
      tapTimesRef.current = [now];
      return;
    }

    const intervals: number[] = [];
    for (let i = 1; i < taps.length; i++) {
      intervals.push(taps[i] - taps[i - 1]);
    }
    const avgInterval =
      intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const tapBpm = Math.round(60000 / avgInterval);
    handleBpmChange(tapBpm);
  }, [handleBpmChange]);

  // ---------------------------------------------------------------------------
  // Grid interaction
  // ---------------------------------------------------------------------------

  const toggleStep = useCallback(
    (voice: number, step: number): void => {
      setSteps((prev) => {
        const next = prev.map((row) => [...row]);
        next[voice][step] = !next[voice][step];
        return next;
      });
    },
    [],
  );

  const clearTrack = useCallback((voice: number): void => {
    setSteps((prev) => {
      const next = prev.map((row) => [...row]);
      next[voice] = Array.from({ length: NUM_STEPS }, () => false);
      return next;
    });
  }, []);

  const handleSetVelocity = useCallback(
    (voice: number, value: number): void => {
      setVelocities((prev) => {
        const next = [...prev];
        next[voice] = value;
        return next;
      });
    },
    [],
  );

  const loadPreset = useCallback((preset: PresetPattern): void => {
    setSteps(preset.steps.map((row) => [...row]));
  }, []);

  const clearAll = useCallback((): void => {
    setSteps(emptyGrid());
  }, []);

  // ---------------------------------------------------------------------------
  // Recording - improved with error handling & feedback
  // ---------------------------------------------------------------------------

  const startRecording = useCallback((): void => {
    const ctx = ensureAudioContext();

    // Check if MediaRecorder is supported
    if (typeof MediaRecorder === 'undefined') {
      console.error('MediaRecorder is not supported in this browser');
      return;
    }

    const streamDest = ctx.createMediaStreamDestination();
    streamDestRef.current = streamDest;

    // Create a gain node that routes to both main output and stream
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(1, ctx.currentTime);
    gain.connect(ctx.destination);
    gain.connect(streamDest);
    recordingGainRef.current = gain;
    destinationRef.current = null;

    // Try different mimeTypes for broader browser support
    let mimeType = 'audio/webm';
    if (!MediaRecorder.isTypeSupported('audio/webm')) {
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        mimeType = 'audio/webm;codecs=opus';
      } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
        mimeType = 'audio/ogg';
      } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
        mimeType = 'audio/mp4';
      }
    }

    try {
      const mediaRecorder = new MediaRecorder(streamDest.stream, { mimeType });
      recordedChunksRef.current = [];

      mediaRecorder.ondataavailable = (e: BlobEvent): void => {
        if (e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = (): void => {
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        const durationSec = (Date.now() - recordingStartTimeRef.current) / 1000;
        const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        const fileName = `harmoniq-drums-${Date.now()}.${ext}`;

        // Only download if we have data
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);

          // Save metadata to IndexedDB
          const meta: RecordingMeta = {
            id: generateId(),
            name: fileName,
            duration: durationSec,
            createdAt: Date.now(),
            size: blob.size,
            blob,
          };
          saveRecording(meta).catch(console.error);

          // Upload to MongoDB
          void uploadRecordingToMongo(blob, fileName, durationSec);
        }

        // Clean up recording routing
        if (recordingGainRef.current) {
          recordingGainRef.current.disconnect();
          recordingGainRef.current = null;
        }
        streamDestRef.current = null;
        destinationRef.current = null;
      };

      mediaRecorder.onerror = (event) => {
        console.error('MediaRecorder error:', event);
        setIsRecording(false);
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
      };

      mediaRecorder.start(100);
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
      setRecordingDuration(0);
      recordingStartTimeRef.current = Date.now();

      // Update recording duration display
      recordingTimerRef.current = setInterval(() => {
        setRecordingDuration(
          Math.floor((Date.now() - recordingStartTimeRef.current) / 1000),
        );
      }, 1000);

      // Auto-start playback if not already playing
      if (!drumIsPlaying) {
        setDrumIsPlaying(true);
        startScheduler();
      }
    } catch (err) {
      console.error('Failed to create MediaRecorder:', err);
      // Clean up
      gain.disconnect();
      recordingGainRef.current = null;
      destinationRef.current = null;
    }
  }, [ensureAudioContext, drumIsPlaying, setDrumIsPlaying, startScheduler]);

  const stopRecording = useCallback((): void => {
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordingDuration(0);
  }, []);

  const handleRecordToggle = useCallback((): void => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  // ---------------------------------------------------------------------------
  // Save / Load / Delete beats
  // ---------------------------------------------------------------------------

  const handleSaveBeat = useCallback((): void => {
    setShowSaveDialog(true);
    setBeatNameInput(`Beat ${new Date().toLocaleString()}`);
  }, []);

  const confirmSaveBeat = useCallback(async (): Promise<void> => {
    const name = beatNameInput.trim() || `Beat ${new Date().toLocaleString()}`;

    const beat: Beat = {
      id: generateId(),
      name,
      bpm,
      steps: steps.map((row) => [...row]),
      trackNames: DRUM_VOICES.map((v) => v.name),
      createdAt: Date.now(),
    };

    // Save to IndexedDB (which also saves to MongoDB via storage.ts)
    await saveBeatIDB(beat);

    setCurrentBeat(beat);
    setShowSaveDialog(false);

    const updated = await loadBeatsIDB();
    setSavedBeats(updated);
  }, [bpm, steps, setCurrentBeat, beatNameInput]);

  const handleLoadBeats = useCallback(async (): Promise<void> => {
    const [localBeats, mongoBeats] = await Promise.all([
      loadBeatsIDB(),
      loadBeatsFromMongo(),
    ]);

    const beatMap = new Map<string, Beat>();
    for (const b of localBeats) {
      beatMap.set(b.id, b);
    }
    for (const b of mongoBeats) {
      const id = (b as Beat & { _id?: string })._id ?? b.id;
      beatMap.set(id, { ...b, id });
    }

    const merged = Array.from(beatMap.values()).sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    setSavedBeats(merged);
    setShowSavedBeats(true);
  }, []);

  const handleLoadBeat = useCallback(
    (beat: Beat): void => {
      const loaded = beat.steps.map((row) => [...row]);
      while (loaded.length < NUM_VOICES) {
        loaded.push(Array.from({ length: NUM_STEPS }, () => false));
      }
      for (let i = 0; i < loaded.length; i++) {
        while (loaded[i].length < NUM_STEPS) {
          loaded[i].push(false);
        }
      }
      setSteps(
        loaded.slice(0, NUM_VOICES).map((r) => r.slice(0, NUM_STEPS)),
      );
      setBpm(beat.bpm);
      setCurrentBeat(beat);
      setShowSavedBeats(false);
    },
    [setBpm, setCurrentBeat],
  );

  const handleDeleteBeat = useCallback(async (id: string): Promise<void> => {
    await Promise.all([deleteBeatIDB(id), deleteBeatFromMongo(id)]);

    const [localBeats, mongoBeats] = await Promise.all([
      loadBeatsIDB(),
      loadBeatsFromMongo(),
    ]);
    const beatMap = new Map<string, Beat>();
    for (const b of localBeats) {
      beatMap.set(b.id, b);
    }
    for (const b of mongoBeats) {
      const bid = (b as Beat & { _id?: string })._id ?? b.id;
      beatMap.set(bid, { ...b, id: bid });
    }
    const merged = Array.from(beatMap.values()).sort(
      (a, b) => b.createdAt - a.createdAt,
    );
    setSavedBeats(merged);
  }, []);

  // ---------------------------------------------------------------------------
  // Memoized beat position set
  // ---------------------------------------------------------------------------

  const beatPositionSet = useMemo(
    () => new Set<number>(BEAT_POSITIONS),
    [],
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-4 w-full max-w-6xl mx-auto p-4">
      {/* ------------------------------------------------------------------ */}
      {/* Header + Presets                                                    */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-text-primary text-xl mr-4">
          Drum Sequencer
        </h2>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              onClick={() => loadPreset(preset)}
              className="px-3 py-1 rounded text-xs font-body text-text-secondary
                         bg-surface border border-border hover:border-accent
                         hover:text-text-primary transition-colors"
            >
              {preset.name}
            </button>
          ))}
        </div>
        <button
          onClick={clearAll}
          className="px-3 py-1 rounded text-xs font-body text-red
                     bg-surface border border-border hover:border-red
                     transition-colors"
        >
          Clear All
        </button>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Transport Controls                                                  */}
      {/* ------------------------------------------------------------------ */}
      <div
        className="flex flex-wrap items-center gap-3 bg-panel rounded-lg
                    border border-border p-3"
      >
        {/* Play / Stop */}
        <button
          onClick={handlePlayStop}
          className={`flex items-center justify-center w-10 h-10 rounded-lg
                      transition-all ${
                        drumIsPlaying
                          ? 'bg-accent text-white shadow-[0_0_12px_rgba(124,58,237,0.5)]'
                          : 'bg-surface text-text-primary border border-border hover:border-accent'
                      }`}
          aria-label={drumIsPlaying ? 'Stop' : 'Play'}
        >
          {drumIsPlaying ? (
            <Square className="w-4 h-4" />
          ) : (
            <Play className="w-4 h-4" />
          )}
        </button>

        {/* BPM controls */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => handleBpmChange(bpm - 1)}
            className="w-7 h-7 rounded bg-surface border border-border
                       text-text-secondary hover:text-text-primary
                       hover:border-accent transition-colors flex items-center
                       justify-center"
            aria-label="Decrease BPM"
          >
            <Minus className="w-3 h-3" />
          </button>
          <input
            type="text"
            value={bpmInput}
            onChange={(e) => setBpmInput(e.target.value)}
            onBlur={handleBpmInputBlur}
            onKeyDown={handleBpmInputKeyDown}
            className="w-14 h-7 bg-void border border-border rounded text-center
                       text-text-primary font-mono text-sm outline-none
                       focus:border-accent transition-colors"
            aria-label="BPM"
          />
          <button
            onClick={() => handleBpmChange(bpm + 1)}
            className="w-7 h-7 rounded bg-surface border border-border
                       text-text-secondary hover:text-text-primary
                       hover:border-accent transition-colors flex items-center
                       justify-center"
            aria-label="Increase BPM"
          >
            <Plus className="w-3 h-3" />
          </button>
          <span className="text-text-muted font-mono text-xs ml-1">BPM</span>
        </div>

        {/* Tap Tempo */}
        <button
          onClick={handleTapTempo}
          className="px-3 py-1.5 rounded text-xs font-body text-text-secondary
                     bg-surface border border-border hover:border-gold
                     hover:text-gold transition-colors"
        >
          TAP
        </button>

        {/* Swing */}
        <div className="flex items-center gap-2">
          <span className="text-text-muted font-body text-xs">Swing</span>
          <input
            type="range"
            min={0}
            max={70}
            value={swing}
            onChange={(e) => setSwing(Number(e.target.value))}
            className="w-20 h-1 accent-accent cursor-pointer"
            aria-label="Swing amount"
          />
          <span className="text-text-secondary font-mono text-xs w-8 text-right">
            {swing}%
          </span>
        </div>

        <div className="w-px h-6 bg-border" />

        {/* Record */}
        <button
          onClick={handleRecordToggle}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs
                      font-body transition-all ${
                        isRecording
                          ? 'bg-red/20 text-red border border-red/50 animate-pulse'
                          : 'bg-surface text-text-secondary border border-border hover:border-red hover:text-red'
                      }`}
          aria-label={isRecording ? 'Stop Recording' : 'Start Recording'}
        >
          <Circle
            className={`w-3 h-3 ${isRecording ? 'fill-red' : ''}`}
          />
          {isRecording ? (
            <span>
              REC {recordingDuration > 0 && `${recordingDuration}s`}
            </span>
          ) : (
            'Rec'
          )}
        </button>

        {/* Save */}
        <div className="relative" ref={saveDialogRef}>
          <button
            onClick={handleSaveBeat}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs
                       font-body text-text-secondary bg-surface border border-border
                       hover:border-green hover:text-green transition-colors"
          >
            <Save className="w-3 h-3" />
            Save
          </button>

          {showSaveDialog && (
            <div
              className="absolute top-full left-0 mt-1 z-50 w-72
                          bg-panel border border-border rounded-lg shadow-xl p-3
                          flex flex-col gap-2"
            >
              <label className="text-xs font-body text-text-muted">
                Beat name
              </label>
              <input
                type="text"
                value={beatNameInput}
                onChange={(e) => setBeatNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void confirmSaveBeat();
                }}
                className="w-full h-8 bg-void border border-border rounded px-2
                           text-text-primary font-body text-sm outline-none
                           focus:border-accent transition-colors"
                autoFocus
                placeholder="Enter beat name..."
              />
              <div className="flex gap-2">
                <button
                  onClick={() => void confirmSaveBeat()}
                  className="flex-1 px-3 py-1.5 rounded text-xs font-body
                             bg-accent text-white hover:bg-accent-bright
                             transition-colors"
                >
                  Save Beat
                </button>
                <button
                  onClick={() => setShowSaveDialog(false)}
                  className="px-3 py-1.5 rounded text-xs font-body
                             text-text-muted bg-surface border border-border
                             hover:text-text-secondary transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Load */}
        <div className="relative" ref={loadDropdownRef}>
          <button
            onClick={() => void handleLoadBeats()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs
                       font-body text-text-secondary bg-surface border border-border
                       hover:border-cyan hover:text-cyan transition-colors"
          >
            <Download className="w-3 h-3" />
            Load
          </button>

          {showSavedBeats && savedBeats.length > 0 && (
            <div
              className="absolute top-full left-0 mt-1 z-50 w-72
                          bg-panel border border-border rounded-lg shadow-xl
                          max-h-60 overflow-y-auto"
            >
              {savedBeats.map((beat) => (
                <div
                  key={beat.id}
                  className="flex items-center justify-between px-3 py-2
                             hover:bg-surface transition-colors group"
                >
                  <button
                    onClick={() => handleLoadBeat(beat)}
                    className="flex-1 text-left text-xs text-text-secondary
                               group-hover:text-text-primary truncate mr-2"
                  >
                    <span className="font-body">{beat.name}</span>
                    <span className="text-text-muted font-mono ml-2">
                      {beat.bpm} bpm
                    </span>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteBeat(beat.id);
                    }}
                    className="text-text-muted hover:text-red transition-colors
                               flex-shrink-0 p-1"
                    aria-label={`Delete ${beat.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {showSavedBeats && savedBeats.length === 0 && (
            <div
              className="absolute top-full left-0 mt-1 z-50 w-48
                          bg-panel border border-border rounded-lg shadow-xl
                          p-3 text-xs text-text-muted font-body"
            >
              No saved beats
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Beat Markers                                                        */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex items-end">
        <div className="w-[100px] flex-shrink-0" />
        <div className="w-6 flex-shrink-0" />
        <div
          className="flex-1 grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${NUM_STEPS}, 1fr)` }}
        >
          {Array.from({ length: NUM_STEPS }, (_, i) => (
            <div key={i} className="flex justify-center">
              {beatPositionSet.has(i) ? (
                <span className="text-[10px] font-mono text-text-muted">
                  {i / 4 + 1}
                </span>
              ) : (
                <span className="text-[10px]">&nbsp;</span>
              )}
            </div>
          ))}
        </div>
        <div className="w-[72px] flex-shrink-0 ml-2" />
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Step Grid (8 x 16) with clickable voice pads                        */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex flex-col gap-[3px]">
        {DRUM_VOICES.map((voice, voiceIdx) => (
          <div key={voice.name} className="flex items-center gap-0">
            {/* Voice label - clickable to preview */}
            <button
              onClick={() => previewVoice(voiceIdx)}
              className="w-[100px] flex-shrink-0 flex items-center gap-1.5 pr-2
                         cursor-pointer hover:opacity-80 transition-opacity
                         rounded-l-md group"
              title={`Preview ${VOICE_LABELS[voiceIdx]}`}
            >
              <div
                className="w-2 h-2 rounded-full flex-shrink-0 transition-transform group-hover:scale-125"
                style={{ backgroundColor: VOICE_COLORS[voiceIdx] }}
              />
              <span className="text-xs font-body text-text-secondary truncate group-hover:text-text-primary transition-colors">
                {VOICE_LABELS[voiceIdx]}
              </span>
            </button>

            {/* Clear track button */}
            <button
              onClick={() => clearTrack(voiceIdx)}
              className="w-6 h-8 flex-shrink-0 flex items-center justify-center
                         text-text-muted hover:text-red transition-colors"
              aria-label={`Clear ${VOICE_LABELS[voiceIdx]}`}
              title="Clear track"
            >
              <Trash2 className="w-3 h-3" />
            </button>

            {/* Step buttons */}
            <div
              className="flex-1 grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${NUM_STEPS}, 1fr)` }}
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

            {/* Velocity slider */}
            <div className="w-[72px] flex-shrink-0 ml-2 flex items-center gap-1">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={velocities[voiceIdx]}
                onChange={(e) =>
                  handleSetVelocity(voiceIdx, Number(e.target.value))
                }
                className="w-12 h-1 accent-accent cursor-pointer"
                aria-label={`${VOICE_LABELS[voiceIdx]} velocity`}
              />
              <span className="text-[10px] font-mono text-text-muted w-5 text-right">
                {Math.round(velocities[voiceIdx] * 100)}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Step position indicator bar                                         */}
      {/* ------------------------------------------------------------------ */}
      <div className="flex items-center">
        <div className="w-[100px] flex-shrink-0" />
        <div className="w-6 flex-shrink-0" />
        <div
          className="flex-1 grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${NUM_STEPS}, 1fr)` }}
        >
          {Array.from({ length: NUM_STEPS }, (_, i) => (
            <div
              key={i}
              className="h-1 rounded-full transition-all duration-75"
              style={{
                backgroundColor:
                  currentStep === i && drumIsPlaying
                    ? '#7c3aed'
                    : 'transparent',
                boxShadow:
                  currentStep === i && drumIsPlaying
                    ? '0 0 6px rgba(124, 58, 237, 0.6)'
                    : 'none',
              }}
            />
          ))}
        </div>
        <div className="w-[72px] flex-shrink-0 ml-2" />
      </div>
    </div>
  );
}
