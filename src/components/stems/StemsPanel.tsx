'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Upload,
  Play,
  Square,
  Volume2,
  VolumeX,
  Download,
  AlertCircle,
  Save,
  Loader2,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import {
  getAudioContext,
  playBuffer,
  applyGain,
  audioBufferToWav,
  downloadBlob,
  decodeAudioFile,
  pitchShift,
} from '@/lib/audio/audioEngine';
import { separateStems } from '@/lib/audio/sourceSeparation';
import { classifyVoice } from '@/lib/theory/musicTheory';
import type { StemData, StemType, VoiceType } from '@/types/music';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const STEM_COLORS: Record<StemType, string> = {
  vocals: '#a855f7',
  drums: '#f59e0b',
  bass: '#ef4444',
  other: '#06b6d4',
};

const STEM_ORDER: StemType[] = ['vocals', 'drums', 'bass', 'other'];

// ---------------------------------------------------------------------------
// Mini waveform canvas component
// ---------------------------------------------------------------------------

interface WaveformCanvasProps {
  buffer: AudioBuffer;
  color: string;
  width?: number;
  height?: number;
}

function WaveformCanvas({
  buffer,
  color,
  width = 160,
  height = 40,
}: WaveformCanvasProps): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const data = buffer.getChannelData(0);
    const step = Math.ceil(data.length / width);
    const midY = height / 2;

    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.8;

    for (let x = 0; x < width; x++) {
      const start = x * step;
      let min = 0;
      let max = 0;

      for (let j = 0; j < step && start + j < data.length; j++) {
        const sample = data[start + j];
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }

      const yLow = midY + min * midY;
      const yHigh = midY + max * midY;

      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
    }

    ctx.stroke();
    ctx.globalAlpha = 1;
  }, [buffer, color, width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      className="rounded border border-[#1e1e35]/30"
    />
  );
}

// ---------------------------------------------------------------------------
// StemTrack row component
// ---------------------------------------------------------------------------

interface StemTrackProps {
  stem: StemData;
  pitchSemitones: number;
  onPlaySingle: (stem: StemData) => void;
  isPlayingType: StemType | null;
}

function StemTrack({
  stem,
  pitchSemitones,
  onPlaySingle,
  isPlayingType,
}: StemTrackProps): React.ReactElement {
  const updateStem = useStore((s) => s.updateStem);

  const handleMuteToggle = useCallback(() => {
    updateStem(stem.type, { muted: !stem.muted });
  }, [updateStem, stem.type, stem.muted]);

  const handleSoloToggle = useCallback(() => {
    updateStem(stem.type, { solo: !stem.solo });
  }, [updateStem, stem.type, stem.solo]);

  const handleVolumeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      updateStem(stem.type, { volume: parseFloat(e.target.value) });
    },
    [updateStem, stem.type],
  );

  const handleDownload = useCallback(() => {
    const wav = audioBufferToWav(stem.buffer);
    downloadBlob(wav, `${stem.label.toLowerCase()}-stem.wav`);
  }, [stem.buffer, stem.label]);

  const handlePlay = useCallback(() => {
    onPlaySingle(stem);
  }, [onPlaySingle, stem]);

  // Classify voice type for vocals stem
  const voiceType: VoiceType | null = useMemo(() => {
    if (stem.type !== 'vocals') return null;

    const data = stem.buffer.getChannelData(0);
    const sampleRate = stem.buffer.sampleRate;

    // Estimate dominant frequency range via zero-crossing rate
    let crossings = 0;
    for (let i = 1; i < data.length; i++) {
      if ((data[i] >= 0 && data[i - 1] < 0) || (data[i] < 0 && data[i - 1] >= 0)) {
        crossings++;
      }
    }

    const duration = data.length / sampleRate;
    const avgFreq = crossings / (2 * duration);

    const minFreq = avgFreq * 0.6;
    const maxFreq = avgFreq * 1.4;

    return classifyVoice(minFreq, maxFreq);
  }, [stem.buffer, stem.type]);

  const stemColor = STEM_COLORS[stem.type];
  const isThisPlaying = isPlayingType === stem.type;

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:gap-4"
      style={{
        borderColor: isThisPlaying ? stemColor : '#1e1e35',
        backgroundColor: isThisPlaying ? `${stemColor}08` : 'rgba(21, 21, 37, 0.8)',
      }}
    >
      {/* Left: color dot + label + voice badge */}
      <div className="flex items-center gap-3 min-w-[140px]">
        <div
          className="h-3 w-3 rounded-full shrink-0"
          style={{ backgroundColor: stemColor }}
        />
        <span className="font-display text-sm font-semibold text-gray-100">
          {stem.label}
        </span>
        {voiceType !== null && (
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider"
            style={{
              backgroundColor: `${stemColor}20`,
              color: stemColor,
              border: `1px solid ${stemColor}40`,
            }}
          >
            {voiceType}
          </span>
        )}
      </div>

      {/* Controls row */}
      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap flex-1">
        {/* Mute */}
        <button
          onClick={handleMuteToggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded transition-colors"
          style={{
            backgroundColor: stem.muted ? 'rgba(239, 68, 68, 0.2)' : '#0f0f1a',
            color: stem.muted ? '#ef4444' : '#9ca3af',
          }}
          title={stem.muted ? 'Unmute' : 'Mute'}
          aria-label={stem.muted ? 'Unmute' : 'Mute'}
        >
          {stem.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>

        {/* Solo */}
        <button
          onClick={handleSoloToggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded font-mono text-xs font-bold transition-colors"
          style={{
            backgroundColor: stem.solo ? 'rgba(245, 158, 11, 0.2)' : '#0f0f1a',
            color: stem.solo ? '#f59e0b' : '#9ca3af',
          }}
          title={stem.solo ? 'Unsolo' : 'Solo'}
          aria-label={stem.solo ? 'Unsolo' : 'Solo'}
        >
          S
        </button>

        {/* Play single */}
        <button
          onClick={handlePlay}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded transition-colors"
          style={{
            backgroundColor: isThisPlaying ? `${stemColor}20` : '#0f0f1a',
            color: isThisPlaying ? stemColor : '#9ca3af',
          }}
          title={`Play ${stem.label}`}
          aria-label={`Play ${stem.label}`}
        >
          <Play size={14} />
        </button>

        {/* Volume slider */}
        <div className="flex items-center gap-2 flex-1 min-w-[100px]">
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={stem.volume}
            onChange={handleVolumeChange}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full"
            style={
              {
                background: `linear-gradient(to right, ${stemColor} ${stem.volume * 100}%, #0f0f1a ${stem.volume * 100}%)`,
                '--thumb-color': stemColor,
              } as React.CSSProperties
            }
            title={`Volume: ${Math.round(stem.volume * 100)}%`}
            aria-label={`${stem.label} volume`}
          />
          <span className="font-mono text-[10px] text-gray-500 w-8 text-right shrink-0">
            {Math.round(stem.volume * 100)}%
          </span>
        </div>

        {/* Download */}
        <button
          onClick={handleDownload}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded transition-colors hover:text-green-400"
          style={{ backgroundColor: '#0f0f1a', color: '#9ca3af' }}
          title={`Download ${stem.label} as WAV`}
          aria-label={`Download ${stem.label} as WAV`}
        >
          <Download size={14} />
        </button>
      </div>

      {/* Inline waveform */}
      <div className="shrink-0">
        <WaveformCanvas buffer={stem.buffer} color={stemColor} width={160} height={40} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helper: save a single stem to MongoDB via POST /api/recordings
// ---------------------------------------------------------------------------

async function saveStemToMongo(stem: StemData): Promise<boolean> {
  try {
    const wavBlob = audioBufferToWav(stem.buffer);
    const formData = new FormData();
    formData.append('name', `${stem.label} Stem`);
    formData.append('source', 'stems');
    formData.append('duration', String(stem.buffer.duration));
    formData.append('audio', new File([wavBlob], `${stem.type}-stem.wav`, { type: 'audio/wav' }));

    const res = await fetch('/api/recordings', { method: 'POST', body: formData });
    const json = await res.json();
    return json.ok === true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// StemsPanel main component
// ---------------------------------------------------------------------------

export default function StemsPanel(): React.ReactElement {
  // Store state
  const stems = useStore((s) => s.stems);
  const separating = useStore((s) => s.separating);
  const separationProgress = useStore((s) => s.separationProgress);
  const separationStage = useStore((s) => s.separationStage);
  const setStems = useStore((s) => s.setStems);
  const setSeparating = useStore((s) => s.setSeparating);
  const setSeparationProgress = useStore((s) => s.setSeparationProgress);
  const setSeparationStage = useStore((s) => s.setSeparationStage);

  // Local state
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [masterVolume, setMasterVolume] = useState<number>(1);
  const [pitchSemitones, setPitchSemitones] = useState<number>(0);
  const [isPlayingAll, setIsPlayingAll] = useState<boolean>(false);
  const [playingStemType, setPlayingStemType] = useState<StemType | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [saveResult, setSaveResult] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  // Track active audio sources for Stop functionality
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const activeGainNodesRef = useRef<GainNode[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sorted stems in consistent order
  const orderedStems = useMemo<StemData[]>(() => {
    return STEM_ORDER
      .map((type) => stems.find((s) => s.type === type))
      .filter((s): s is StemData => s !== undefined);
  }, [stems]);

  const hasStems = orderedStems.length > 0;

  // ---------------------------------------------------------------------------
  // Cleanup active sources on unmount
  // ---------------------------------------------------------------------------

  useEffect(() => {
    return () => {
      stopAllSources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------------------
  // Stop all playing sources
  // ---------------------------------------------------------------------------

  const stopAllSources = useCallback(() => {
    for (const source of activeSourcesRef.current) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Source may have already ended
      }
    }
    for (const gain of activeGainNodesRef.current) {
      try {
        gain.disconnect();
      } catch {
        // Already disconnected
      }
    }
    activeSourcesRef.current = [];
    activeGainNodesRef.current = [];
    setIsPlayingAll(false);
    setPlayingStemType(null);
  }, []);

  // ---------------------------------------------------------------------------
  // File handling
  // ---------------------------------------------------------------------------

  const processFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('audio/') && !file.name.match(/\.(wav|mp3|ogg|flac|m4a|aac|webm)$/i)) {
        setError('Please upload an audio file (WAV, MP3, OGG, FLAC, M4A, AAC, or WebM).');
        return;
      }

      setError(null);
      setSaveResult(null);
      setSeparating(true);
      setSeparationProgress(0);
      setSeparationStage('Decoding audio...');
      setStems([]);
      stopAllSources();
      setUploadedFileName(file.name);

      try {
        const audioBuffer = await decodeAudioFile(file);

        setSeparationStage('Starting separation...');
        setSeparationProgress(5);

        const result = await separateStems(audioBuffer, (progress, stage) => {
          setSeparationProgress(progress);
          setSeparationStage(stage);
        });

        // Classify voice type for vocals stem
        const stemsWithVoice = result.map((stem) => {
          if (stem.type === 'vocals') {
            const data = stem.buffer.getChannelData(0);
            const sampleRate = stem.buffer.sampleRate;

            let crossings = 0;
            for (let i = 1; i < data.length; i++) {
              if (
                (data[i] >= 0 && data[i - 1] < 0) ||
                (data[i] < 0 && data[i - 1] >= 0)
              ) {
                crossings++;
              }
            }

            const duration = data.length / sampleRate;
            const avgFreq = crossings / (2 * duration);
            const voiceType = classifyVoice(avgFreq * 0.6, avgFreq * 1.4);

            return { ...stem, voiceType };
          }
          return stem;
        });

        setStems(stemsWithVoice);
        setSeparationProgress(100);
        setSeparationStage('Complete');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Separation failed. The audio file may be corrupted or unsupported.';
        setError(message);
      } finally {
        setSeparating(false);
      }
    },
    [
      setStems,
      setSeparating,
      setSeparationProgress,
      setSeparationStage,
      stopAllSources,
    ],
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        void processFile(file);
      }
      // Reset file input so the same file can be re-selected
      if (e.target) {
        e.target.value = '';
      }
    },
    [processFile],
  );

  // ---------------------------------------------------------------------------
  // Drag & drop handlers
  // ---------------------------------------------------------------------------

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      const file = e.dataTransfer.files[0];
      if (file) {
        void processFile(file);
      }
    },
    [processFile],
  );

  // ---------------------------------------------------------------------------
  // Play single stem
  // ---------------------------------------------------------------------------

  const handlePlaySingle = useCallback(
    (stem: StemData) => {
      stopAllSources();

      const ctx = getAudioContext();
      const gainNode = ctx.createGain();
      gainNode.gain.value = stem.volume * masterVolume;
      gainNode.connect(ctx.destination);

      const { rate } = pitchShift(stem.buffer, pitchSemitones);
      const source = playBuffer(stem.buffer, gainNode, rate);

      activeSourcesRef.current = [source];
      activeGainNodesRef.current = [gainNode];
      setPlayingStemType(stem.type);

      source.onended = () => {
        const idx = activeSourcesRef.current.indexOf(source);
        if (idx !== -1) {
          activeSourcesRef.current.splice(idx, 1);
          activeGainNodesRef.current.splice(idx, 1);
        }
        if (activeSourcesRef.current.length === 0) {
          setIsPlayingAll(false);
          setPlayingStemType(null);
        }
      };
    },
    [masterVolume, pitchSemitones, stopAllSources],
  );

  // ---------------------------------------------------------------------------
  // Play All stems (respecting mute/solo)
  // ---------------------------------------------------------------------------

  const handlePlayAll = useCallback(() => {
    stopAllSources();

    const ctx = getAudioContext();
    const anySoloed = orderedStems.some((s) => s.solo);

    const stemsToPlay = orderedStems.filter((stem) => {
      if (anySoloed) return stem.solo;
      return !stem.muted;
    });

    if (stemsToPlay.length === 0) return;

    const sources: AudioBufferSourceNode[] = [];
    const gains: GainNode[] = [];

    for (const stem of stemsToPlay) {
      const gainNode = ctx.createGain();
      gainNode.gain.value = stem.volume * masterVolume;
      gainNode.connect(ctx.destination);

      const { rate } = pitchShift(stem.buffer, pitchSemitones);
      const source = playBuffer(stem.buffer, gainNode, rate);

      sources.push(source);
      gains.push(gainNode);

      source.onended = () => {
        const idx = activeSourcesRef.current.indexOf(source);
        if (idx !== -1) {
          activeSourcesRef.current.splice(idx, 1);
          activeGainNodesRef.current.splice(idx, 1);
        }
        if (activeSourcesRef.current.length === 0) {
          setIsPlayingAll(false);
          setPlayingStemType(null);
        }
      };
    }

    activeSourcesRef.current = sources;
    activeGainNodesRef.current = gains;
    setIsPlayingAll(true);
    setPlayingStemType(null); // null means "all"
  }, [orderedStems, masterVolume, pitchSemitones, stopAllSources]);

  // ---------------------------------------------------------------------------
  // Stop
  // ---------------------------------------------------------------------------

  const handleStop = useCallback(() => {
    stopAllSources();
  }, [stopAllSources]);

  // ---------------------------------------------------------------------------
  // Export Mix (offline render respecting volumes, mute, solo, pitch)
  // ---------------------------------------------------------------------------

  const handleExportMix = useCallback(async () => {
    if (orderedStems.length === 0) return;

    setExporting(true);
    setError(null);

    const anySoloed = orderedStems.some((s) => s.solo);
    const stemsToMix = orderedStems.filter((stem) => {
      if (anySoloed) return stem.solo;
      return !stem.muted;
    });

    if (stemsToMix.length === 0) {
      setError('No stems to export. Unmute or solo at least one stem.');
      setExporting(false);
      return;
    }

    // Determine duration and sample rate from the longest stem
    const sampleRate = stemsToMix[0].buffer.sampleRate;
    const maxLength = Math.max(...stemsToMix.map((s) => s.buffer.length));

    const { rate } = pitchShift(stemsToMix[0].buffer, pitchSemitones);
    // Adjust length for pitch-shifted playback rate
    const adjustedLength = Math.ceil(maxLength / rate);

    const offlineCtx = new OfflineAudioContext(2, adjustedLength, sampleRate);

    for (const stem of stemsToMix) {
      const gainedBuffer = applyGain(stem.buffer, stem.volume * masterVolume);

      const source = offlineCtx.createBufferSource();
      source.buffer = gainedBuffer;

      const { rate: stemRate } = pitchShift(stem.buffer, pitchSemitones);
      source.playbackRate.value = stemRate;

      source.connect(offlineCtx.destination);
      source.start(0);
    }

    try {
      const rendered = await offlineCtx.startRendering();
      const wav = audioBufferToWav(rendered);
      const baseName = uploadedFileName
        ? uploadedFileName.replace(/\.[^/.]+$/, '')
        : 'harmoniq';
      downloadBlob(wav, `${baseName}-mix.wav`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Export failed.';
      setError(message);
    } finally {
      setExporting(false);
    }
  }, [orderedStems, masterVolume, pitchSemitones, uploadedFileName]);

  // ---------------------------------------------------------------------------
  // Save stems to MongoDB
  // ---------------------------------------------------------------------------

  const handleSaveToMongo = useCallback(async () => {
    if (orderedStems.length === 0) return;

    setSaving(true);
    setSaveResult(null);
    setError(null);

    let successCount = 0;
    let failCount = 0;

    for (const stem of orderedStems) {
      const ok = await saveStemToMongo(stem);
      if (ok) {
        successCount++;
      } else {
        failCount++;
      }
    }

    setSaving(false);

    if (failCount === 0) {
      setSaveResult(`All ${successCount} stems saved successfully.`);
    } else {
      setSaveResult(`Saved ${successCount} stems. ${failCount} failed.`);
    }
  }, [orderedStems]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-5 w-full">
      {/* Upload zone */}
      {!hasStems && !separating && (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-10 transition-all duration-200"
          style={{
            borderColor: isDragOver ? '#7c3aed' : '#1e1e35',
            backgroundColor: isDragOver ? 'rgba(124, 58, 237, 0.1)' : 'transparent',
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          aria-label="Upload audio file for stem separation"
        >
          <div
            className="rounded-full p-4 transition-colors"
            style={{
              backgroundColor: isDragOver ? 'rgba(124, 58, 237, 0.2)' : '#0f0f1a',
            }}
          >
            <Upload
              size={28}
              style={{ color: isDragOver ? '#7c3aed' : '#9ca3af' }}
              className="transition-colors"
            />
          </div>
          <div className="text-center">
            <p className="font-display text-sm font-semibold text-gray-100">
              Drop an audio file here
            </p>
            <p className="mt-1 font-body text-xs text-gray-400">
              or click to browse &mdash; WAV, MP3, OGG, FLAC, M4A supported
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aac,.webm"
            onChange={handleFileChange}
            className="hidden"
            aria-hidden="true"
          />
        </div>
      )}

      {/* Error display */}
      {error !== null && (
        <div
          className="flex items-center gap-2 rounded-lg px-4 py-3"
          style={{
            border: '1px solid rgba(239, 68, 68, 0.3)',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
          }}
        >
          <AlertCircle size={16} className="shrink-0" style={{ color: '#ef4444' }} />
          <p className="font-body text-sm" style={{ color: '#ef4444' }}>{error}</p>
        </div>
      )}

      {/* Processing progress */}
      {separating && (
        <div
          className="flex flex-col gap-3 rounded-xl p-6"
          style={{
            border: '1px solid #1e1e35',
            backgroundColor: 'rgba(21, 21, 37, 0.8)',
          }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Loader2
                size={16}
                className="animate-spin"
                style={{ color: '#7c3aed' }}
              />
              <p className="font-display text-sm font-semibold text-gray-100">
                Separating Stems
              </p>
            </div>
            <span className="font-mono text-xs" style={{ color: '#7c3aed' }}>
              {Math.round(separationProgress)}%
            </span>
          </div>

          {/* Progress bar */}
          <div
            className="h-2 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: '#0f0f1a' }}
          >
            <div
              className="h-full rounded-full transition-all duration-300 ease-out"
              style={{
                width: `${separationProgress}%`,
                background: 'linear-gradient(to right, #7c3aed, #a855f7)',
              }}
            />
          </div>

          <p className="font-body text-xs text-gray-400">
            {separationStage}
          </p>

          {uploadedFileName && (
            <p className="font-mono text-[10px] text-gray-500">
              File: {uploadedFileName}
            </p>
          )}
        </div>
      )}

      {/* Stems list */}
      {hasStems && (
        <>
          {/* Header with re-upload button */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h3 className="font-display text-sm font-semibold text-gray-100">
                Separated Stems
              </h3>
              {uploadedFileName && (
                <span className="font-mono text-[10px] text-gray-500 truncate max-w-[200px]">
                  {uploadedFileName}
                </span>
              )}
            </div>
            <button
              onClick={() => {
                stopAllSources();
                setStems([]);
                setError(null);
                setSaveResult(null);
                setUploadedFileName(null);
              }}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-body text-xs transition-colors hover:text-gray-100"
              style={{
                border: '1px solid #1e1e35',
                color: '#9ca3af',
              }}
            >
              <Upload size={12} />
              New File
            </button>
          </div>

          {/* Stem tracks */}
          <div className="flex flex-col gap-2">
            {orderedStems.map((stem) => (
              <StemTrack
                key={stem.type}
                stem={stem}
                pitchSemitones={pitchSemitones}
                onPlaySingle={handlePlaySingle}
                isPlayingType={
                  isPlayingAll
                    ? stem.type // highlight all playing stems during Play All
                    : playingStemType
                }
              />
            ))}
          </div>

          {/* Master controls */}
          <div
            className="flex flex-col gap-4 rounded-xl p-4"
            style={{
              border: '1px solid #1e1e35',
              backgroundColor: 'rgba(21, 21, 37, 0.8)',
            }}
          >
            <h4
              className="font-display text-xs font-semibold uppercase tracking-wider"
              style={{ color: '#6b7280' }}
            >
              Master Controls
            </h4>

            {/* Transport buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Play All */}
              <button
                onClick={handlePlayAll}
                disabled={isPlayingAll}
                className="flex items-center gap-1.5 rounded-lg px-4 py-2 font-body text-xs font-semibold transition-colors disabled:cursor-not-allowed"
                style={{
                  backgroundColor: isPlayingAll ? 'rgba(124, 58, 237, 0.2)' : '#7c3aed',
                  color: isPlayingAll ? '#7c3aed' : '#ffffff',
                }}
              >
                <Play size={14} />
                {isPlayingAll ? 'Playing...' : 'Play All'}
              </button>

              {/* Stop */}
              <button
                onClick={handleStop}
                disabled={activeSourcesRef.current.length === 0 && !isPlayingAll}
                className="flex items-center gap-1.5 rounded-lg px-4 py-2 font-body text-xs font-semibold transition-colors hover:text-red-400"
                style={{
                  backgroundColor: '#0f0f1a',
                  color: '#9ca3af',
                }}
              >
                <Square size={14} />
                Stop
              </button>

              {/* Export Mix */}
              <button
                onClick={() => void handleExportMix()}
                disabled={exporting}
                className="flex items-center gap-1.5 rounded-lg px-4 py-2 font-body text-xs font-semibold transition-colors hover:text-green-400 disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  backgroundColor: '#0f0f1a',
                  color: '#9ca3af',
                }}
              >
                {exporting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Download size={14} />
                )}
                {exporting ? 'Exporting...' : 'Export Mix'}
              </button>

              {/* Save to MongoDB */}
              <button
                onClick={() => void handleSaveToMongo()}
                disabled={saving}
                className="flex items-center gap-1.5 rounded-lg px-4 py-2 font-body text-xs font-semibold transition-colors hover:text-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  backgroundColor: '#0f0f1a',
                  color: '#9ca3af',
                }}
              >
                {saving ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Save size={14} />
                )}
                {saving ? 'Saving...' : 'Save Stems'}
              </button>
            </div>

            {/* Save result feedback */}
            {saveResult !== null && (
              <p
                className="font-body text-xs"
                style={{
                  color: saveResult.includes('failed') ? '#ef4444' : '#10b981',
                }}
              >
                {saveResult}
              </p>
            )}

            {/* Sliders row */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {/* Master Volume */}
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center justify-between">
                  <span className="font-body text-xs text-gray-400">
                    Master Volume
                  </span>
                  <span className="font-mono text-[10px] text-gray-500">
                    {Math.round(masterVolume * 100)}%
                  </span>
                </label>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={masterVolume}
                  onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full"
                  style={{
                    background: `linear-gradient(to right, #7c3aed ${masterVolume * 100}%, #0f0f1a ${masterVolume * 100}%)`,
                  }}
                  aria-label="Master volume"
                />
              </div>

              {/* Pitch Shift */}
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center justify-between">
                  <span className="font-body text-xs text-gray-400">
                    Pitch Shift
                  </span>
                  <span className="font-mono text-[10px] text-gray-500">
                    {pitchSemitones > 0 ? '+' : ''}
                    {pitchSemitones} st
                  </span>
                </label>
                <input
                  type="range"
                  min="-12"
                  max="12"
                  step="1"
                  value={pitchSemitones}
                  onChange={(e) => setPitchSemitones(parseInt(e.target.value, 10))}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full"
                  style={{
                    background: `linear-gradient(to right, #06b6d4 ${((pitchSemitones + 12) / 24) * 100}%, #0f0f1a ${((pitchSemitones + 12) / 24) * 100}%)`,
                  }}
                  aria-label="Pitch shift in semitones"
                />
              </div>

              {/* Pitch reset button */}
              <div className="flex items-end">
                <button
                  onClick={() => setPitchSemitones(0)}
                  disabled={pitchSemitones === 0}
                  className="rounded-lg px-3 py-1.5 font-mono text-[10px] transition-colors hover:text-gray-100 disabled:cursor-not-allowed disabled:opacity-30"
                  style={{
                    border: '1px solid #1e1e35',
                    color: '#9ca3af',
                  }}
                >
                  Reset Pitch
                </button>
              </div>
            </div>
          </div>

          {/* Disclaimer */}
          <div
            className="flex items-start gap-2 rounded-lg p-3"
            style={{
              border: '1px solid rgba(124, 58, 237, 0.15)',
              backgroundColor: 'rgba(124, 58, 237, 0.05)',
            }}
          >
            <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#7c3aed' }} />
            <p className="font-body text-xs text-gray-400 leading-relaxed">
              <strong className="text-gray-300">Browser-based separation notice:</strong>{' '}
              This uses client-side spectral masking which works best on simple arrangements
              with clearly separated instruments. Results will vary depending on the
              complexity of the mix. For professional-quality stem isolation, consider
              dedicated ML-based tools such as Demucs or Spleeter running on a GPU server.
              Stereo files yield better vocal isolation via mid/side analysis.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
