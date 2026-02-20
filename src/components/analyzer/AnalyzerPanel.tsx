'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { Mic, MicOff, Upload, Music, Circle, Square } from 'lucide-react';
import { useStore } from '@/store/useStore';
import {
  getAudioContext,
  getAnalyser,
  loadWorklets,
  getMicrophoneStream,
  decodeAudioFile,
  extractFrames,
} from '@/lib/audio/audioEngine';
import {
  buildDetectedNote,
  computeChroma,
  detectKey,
  detectModulations,
} from '@/lib/theory/musicTheory';
import { WaveformDisplay, OscilloscopeDisplay } from './WaveformDisplay';
import { ChromaWheel } from './ChromaWheel';
import { NoteDisplay } from './NoteDisplay';
import { KeyDisplay } from './KeyDisplay';
import ModulationTimeline from './ModulationTimeline';

import type { NoteName } from '@/types/music';

// ---------------------------------------------------------------------------
// Degree labels for major scale
// ---------------------------------------------------------------------------

const DEGREE_LABELS: readonly string[] = [
  'I - Tonic',
  'II - Supertonic',
  'III - Mediant',
  'IV - Subdominant',
  'V - Dominant',
  'VI - Submediant',
  'VII - Leading Tone',
] as const;

const SOLFEGE_DEGREES: readonly string[] = [
  'Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si',
] as const;

// ---------------------------------------------------------------------------
// Utility: save audio to MongoDB via /api/recordings
// ---------------------------------------------------------------------------

async function saveRecordingToMongo(
  file: File | Blob,
  name: string,
  source: 'upload' | 'mic',
  duration: number,
): Promise<void> {
  try {
    const formData = new FormData();
    formData.append('audio', file instanceof File ? file : new File([file], name, { type: file.type }));
    formData.append('name', name);
    formData.append('source', source);
    formData.append('duration', String(duration));

    const res = await fetch('/api/recordings', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      console.error('Failed to save recording to MongoDB:', res.statusText);
    }
  } catch (err) {
    console.error('Error saving recording to MongoDB:', err);
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function AnalyzerPanel(): JSX.Element {
  // Store ------------------------------------------------------------------
  const micActive = useStore((s) => s.micActive);
  const setMicActive = useStore((s) => s.setMicActive);
  const currentNote = useStore((s) => s.currentNote);
  const setCurrentNote = useStore((s) => s.setCurrentNote);
  const addNoteToHistory = useStore((s) => s.addNoteToHistory);
  const currentKey = useStore((s) => s.currentKey);
  const setCurrentKey = useStore((s) => s.setCurrentKey);
  const setModulations = useStore((s) => s.setModulations);
  const setChromaValues = useStore((s) => s.setChromaValues);
  const uploadedBuffer = useStore((s) => s.uploadedBuffer);
  const setUploadedBuffer = useStore((s) => s.setUploadedBuffer);
  const setUploadedFile = useStore((s) => s.setUploadedFile);
  const setDuration = useStore((s) => s.setDuration);

  // Local state ------------------------------------------------------------
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [fileName, setFileName] = useState<string>('');

  // Recording state --------------------------------------------------------
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingDuration, setRecordingDuration] = useState<number>(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartRef = useRef<number>(0);

  // Refs for mic / audio graph cleanup -------------------------------------
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const rafRef = useRef<number>(0);

  // -----------------------------------------------------------------------
  // Microphone toggle
  // -----------------------------------------------------------------------

  const startMic = useCallback(async (): Promise<void> => {
    try {
      // 1. Resume AudioContext (requires user gesture)
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      // 2. Load AudioWorklet modules
      await loadWorklets();

      // 3. Get mic stream
      const stream = await getMicrophoneStream();
      streamRef.current = stream;

      // 4. Create MediaStreamSource
      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;

      // 5. Create AnalyserNode with fftSize 2048
      const analyser = getAnalyser(2048);
      analyserRef.current = analyser;

      // 6. Connect source -> analyser
      source.connect(analyser);

      // 7. Create AudioWorkletNode for pitch detection
      const pitchNode = new AudioWorkletNode(ctx, 'pitch-detector');
      workletRef.current = pitchNode;
      source.connect(pitchNode);

      // 8. Listen for pitch messages from worklet
      pitchNode.port.onmessage = (event: MessageEvent): void => {
        const { type, frequency, rms } = event.data as {
          type?: string;
          frequency: number;
          rms: number;
        };

        if (type === 'pitch' && frequency > 0 && rms > 0.01) {
          const keyRoot: NoteName | undefined = useStore.getState().currentKey?.root;
          const note = buildDetectedNote(frequency, rms, keyRoot);
          setCurrentNote(note);
          addNoteToHistory(note);
        }
      };

      // 9. RAF loop for live chroma visualization
      // Throttled to ~15fps to reduce Zustand store update pressure
      const freqData = new Uint8Array(analyser.frequencyBinCount);
      let lastChromaUpdate = 0;
      const CHROMA_UPDATE_INTERVAL = 66; // ~15fps

      const updateChroma = (): void => {
        rafRef.current = requestAnimationFrame(updateChroma);

        const now = performance.now();
        if (now - lastChromaUpdate < CHROMA_UPDATE_INTERVAL) return;
        lastChromaUpdate = now;

        analyser.getByteFrequencyData(freqData);

        // Group frequency bins into 12 pitch classes
        const chroma = new Array<number>(12).fill(0);
        const binCount = analyser.frequencyBinCount;
        const nyquist = ctx.sampleRate / 2;
        const binWidth = nyquist / binCount;

        for (let i = 1; i < binCount; i++) {
          const freq = i * binWidth;
          if (freq < 60 || freq > 5000) continue; // musical range

          const amplitude = freqData[i] / 255;
          if (amplitude < 0.01) continue;

          // Map frequency to pitch class (0-11)
          const midiNote = 69 + 12 * Math.log2(freq / 440);
          const pitchClass = ((Math.round(midiNote) % 12) + 12) % 12;

          chroma[pitchClass] += amplitude * amplitude; // energy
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

        setChromaValues(chroma);
      };

      rafRef.current = requestAnimationFrame(updateChroma);
      setMicActive(true);
    } catch (err) {
      console.error('Failed to start microphone:', err);
    }
  }, [setMicActive, setCurrentNote, addNoteToHistory, setChromaValues]);

  const stopMic = useCallback((): void => {
    // Stop recording if active
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsRecording(false);
    setRecordingDuration(0);

    // Cancel RAF
    cancelAnimationFrame(rafRef.current);

    // Disconnect nodes
    if (workletRef.current) {
      workletRef.current.disconnect();
      workletRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (analyserRef.current) {
      analyserRef.current.disconnect();
      analyserRef.current = null;
    }

    // Stop stream tracks
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    setMicActive(false);
    setCurrentNote(null);
  }, [setMicActive, setCurrentNote]);

  const toggleMic = useCallback((): void => {
    if (micActive) {
      stopMic();
    } else {
      void startMic();
    }
  }, [micActive, startMic, stopMic]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopMic();
    };
  }, [stopMic]);

  // -----------------------------------------------------------------------
  // Recording (MediaRecorder on mic stream)
  // -----------------------------------------------------------------------

  const startRecording = useCallback((): void => {
    const stream = streamRef.current;
    if (!stream) return;

    recordedChunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : 'audio/webm';

    const recorder = new MediaRecorder(stream, { mimeType });
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (event: BlobEvent): void => {
      if (event.data.size > 0) {
        recordedChunksRef.current.push(event.data);
      }
    };

    recorder.onstop = async (): Promise<void> => {
      const blob = new Blob(recordedChunksRef.current, { type: mimeType });
      const duration = (Date.now() - recordingStartRef.current) / 1000;

      // Save to MongoDB
      const recordingName = `Mic Recording ${new Date().toLocaleString()}`;
      await saveRecordingToMongo(blob, recordingName, 'mic', duration);

      // Trigger browser download
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `harmoniq-recording-${Date.now()}.webm`;
      anchor.click();
      URL.revokeObjectURL(url);

      if (recordingTimerRef.current) {
        clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
      setIsRecording(false);
      setRecordingDuration(0);
    };

    recorder.start(250); // collect data every 250ms
    recordingStartRef.current = Date.now();
    setIsRecording(true);

    // Timer for UI duration display
    recordingTimerRef.current = setInterval(() => {
      setRecordingDuration((Date.now() - recordingStartRef.current) / 1000);
    }, 100);
  }, []);

  const stopRecording = useCallback((): void => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  const toggleRecording = useCallback((): void => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  // -----------------------------------------------------------------------
  // File upload handling
  // -----------------------------------------------------------------------

  const processFile = useCallback(
    async (file: File): Promise<void> => {
      setIsProcessing(true);
      setFileName(file.name);
      setUploadedFile(file);

      try {
        // Validate via API (field name: 'audio')
        const validateForm = new FormData();
        validateForm.append('audio', file);

        const res = await fetch('/api/analyze', {
          method: 'POST',
          body: validateForm,
        });

        if (!res.ok) {
          throw new Error(`Validation failed: ${res.statusText}`);
        }

        // Decode audio file to AudioBuffer
        const audioBuffer = await decodeAudioFile(file);
        setUploadedBuffer(audioBuffer);
        setDuration(audioBuffer.duration);

        // Extract frames and compute chroma
        const frameSize = 4096;
        const hopSize = 2048;
        const frames = extractFrames(audioBuffer, frameSize, hopSize);

        const chromaFrames: number[][] = frames.map((frame) =>
          computeChroma(frame, audioBuffer.sampleRate),
        );

        // Average all chromas for overall key detection
        const avgChroma: number[] = new Array<number>(12).fill(0);
        for (const frame of chromaFrames) {
          for (let i = 0; i < 12; i++) {
            avgChroma[i] += frame[i];
          }
        }
        if (chromaFrames.length > 0) {
          for (let i = 0; i < 12; i++) {
            avgChroma[i] /= chromaFrames.length;
          }
        }

        // Normalize
        let maxVal = 0;
        for (let i = 0; i < 12; i++) {
          if (avgChroma[i] > maxVal) maxVal = avgChroma[i];
        }
        if (maxVal > 0) {
          for (let i = 0; i < 12; i++) {
            avgChroma[i] /= maxVal;
          }
        }

        setChromaValues(avgChroma);

        // Detect key
        const key = detectKey(avgChroma);
        setCurrentKey(key);

        // Detect modulations
        const frameRate = audioBuffer.sampleRate / hopSize;
        const mods = detectModulations(chromaFrames, frameRate);
        setModulations(mods);

        // Save the uploaded audio to MongoDB
        await saveRecordingToMongo(file, file.name, 'upload', audioBuffer.duration);
      } catch (err) {
        console.error('Failed to process file:', err);
      } finally {
        setIsProcessing(false);
      }
    },
    [
      setUploadedFile,
      setUploadedBuffer,
      setDuration,
      setChromaValues,
      setCurrentKey,
      setModulations,
    ],
  );

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>): void => {
      const file = e.target.files?.[0];
      if (file) {
        void processFile(file);
      }
    },
    [processFile],
  );

  // -----------------------------------------------------------------------
  // Drag & drop
  // -----------------------------------------------------------------------

  const handleDragOver = useCallback((e: React.DragEvent): void => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent): void => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent): void => {
      e.preventDefault();
      setIsDragging(false);

      const file = e.dataTransfer.files[0];
      if (file && file.type.startsWith('audio/')) {
        void processFile(file);
      }
    },
    [processFile],
  );

  // -----------------------------------------------------------------------
  // Format recording duration
  // -----------------------------------------------------------------------

  function formatDuration(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 10);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}.${ms}`;
  }

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* ================================================================= */}
      {/* Controls row                                                      */}
      {/* ================================================================= */}
      <div className="flex flex-wrap items-center gap-4">
        {/* Mic toggle */}
        <button
          onClick={toggleMic}
          className={`
            flex items-center gap-2 px-5 py-2.5 rounded-lg font-body text-sm
            transition-all duration-200 border
            ${
              micActive
                ? 'bg-[#7c3aed]/20 border-[#7c3aed] text-[#a855f7] shadow-[0_0_15px_rgba(124,58,237,0.3)]'
                : 'bg-[#151525] border-[#1e1e35] text-[#9090b0] hover:border-[#7c3aed]/50 hover:text-[#f0f0ff]'
            }
          `}
        >
          {micActive ? (
            <>
              <MicOff className="w-4 h-4" />
              Stop Mic
            </>
          ) : (
            <>
              <Mic className="w-4 h-4" />
              Start Mic
            </>
          )}
        </button>

        {/* Record button (visible when mic is active) */}
        {micActive && (
          <button
            onClick={toggleRecording}
            className={`
              flex items-center gap-2 px-5 py-2.5 rounded-lg font-body text-sm
              transition-all duration-200 border
              ${
                isRecording
                  ? 'bg-[#ef4444]/20 border-[#ef4444] text-[#f87171] shadow-[0_0_15px_rgba(239,68,68,0.3)]'
                  : 'bg-[#151525] border-[#1e1e35] text-[#9090b0] hover:border-[#ef4444]/50 hover:text-[#f0f0ff]'
              }
            `}
          >
            {isRecording ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop Recording
              </>
            ) : (
              <>
                <Circle className="w-3.5 h-3.5 fill-red-500 text-red-500" />
                Record
              </>
            )}
          </button>
        )}

        {/* Recording indicator */}
        {isRecording && (
          <div className="flex items-center gap-2.5 px-4 py-2 rounded-lg bg-[#ef4444]/10 border border-[#ef4444]/30">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500" />
            </span>
            <span className="font-mono text-sm text-[#f87171]">
              {formatDuration(recordingDuration)}
            </span>
          </div>
        )}

        {/* File upload drop zone */}
        <label
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`
            flex-1 min-w-[250px] flex items-center justify-center gap-3
            px-6 py-4 rounded-lg cursor-pointer
            border-2 border-dashed transition-all duration-200
            ${
              isDragging
                ? 'border-[#7c3aed] bg-[#7c3aed]/10 text-[#a855f7]'
                : 'border-[#1e1e35] bg-[#0f0f1a] text-[#9090b0] hover:border-[#7c3aed]/50'
            }
            ${isProcessing ? 'opacity-50 pointer-events-none' : ''}
          `}
        >
          <Upload className="w-5 h-5 flex-shrink-0" />
          <span className="font-body text-sm">
            {isProcessing
              ? 'Processing...'
              : fileName
                ? fileName
                : 'Drop audio file or click to upload'}
          </span>
          <input
            type="file"
            accept="audio/*"
            onChange={handleFileInput}
            className="hidden"
            disabled={isProcessing}
          />
        </label>
      </div>

      {/* ================================================================= */}
      {/* Live visualizations row (mic active)                               */}
      {/* ================================================================= */}
      {micActive && analyserRef.current && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div
            className="
              rounded-xl overflow-hidden
              bg-[#151525]/60 backdrop-blur-sm
              border border-[#1e1e35]
              p-3
            "
          >
            <span className="font-body text-xs uppercase tracking-widest text-[#9090b0] mb-2 block">
              Oscilloscope
            </span>
            <OscilloscopeDisplay analyserRef={analyserRef} />
          </div>
          <div
            className="
              rounded-xl overflow-hidden
              bg-[#151525]/60 backdrop-blur-sm
              border border-[#1e1e35]
              p-3
              flex flex-col items-center
            "
          >
            <span className="font-body text-xs uppercase tracking-widest text-[#9090b0] mb-2 block self-start">
              Chroma Analysis
            </span>
            <ChromaWheel />
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* File analysis visualizations (buffer loaded, mic off)              */}
      {/* ================================================================= */}
      {uploadedBuffer && !micActive && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div
            className="
              rounded-xl overflow-hidden
              bg-[#151525]/60 backdrop-blur-sm
              border border-[#1e1e35]
              p-3
            "
          >
            <span className="font-body text-xs uppercase tracking-widest text-[#9090b0] mb-2 block">
              Waveform
            </span>
            <WaveformDisplay buffer={uploadedBuffer} />
          </div>
          <div
            className="
              rounded-xl overflow-hidden
              bg-[#151525]/60 backdrop-blur-sm
              border border-[#1e1e35]
              p-3
              flex flex-col items-center
            "
          >
            <span className="font-body text-xs uppercase tracking-widest text-[#9090b0] mb-2 block self-start">
              Chroma Analysis
            </span>
            <ChromaWheel />
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* Note & Key display row                                             */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <NoteDisplay />
        <KeyDisplay />
      </div>

      {/* ================================================================= */}
      {/* Modulation timeline (only when buffer is loaded)                    */}
      {/* ================================================================= */}
      {uploadedBuffer && (
        <ModulationTimeline />
      )}

      {/* ================================================================= */}
      {/* Scale note cards (when key is detected)                            */}
      {/* ================================================================= */}
      {currentKey && (
        <div
          className="
            flex flex-col gap-4 p-5 rounded-xl
            bg-[#151525]/60 backdrop-blur-sm
            border border-[#1e1e35]
          "
        >
          <h3 className="font-display text-lg text-[#f0f0ff] flex items-center gap-2">
            <Music className="w-4 h-4 text-[#7c3aed]" />
            {currentKey.root} {currentKey.type} Scale
          </h3>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {currentKey.scale.map((note: NoteName, index: number) => (
              <div
                key={`${note}-${index}`}
                className="
                  group relative flex flex-col items-center gap-1.5 p-4 rounded-xl
                  bg-[#0f0f1a]/80 border border-[#1e1e35]
                  hover:border-[#7c3aed]/60 hover:bg-[#7c3aed]/5
                  transition-all duration-300
                  backdrop-blur-sm
                "
              >
                {/* Degree number */}
                <span className="font-mono text-[10px] text-[#7c3aed]/60 absolute top-1.5 right-2">
                  {index + 1}
                </span>

                {/* Note name */}
                <span className="font-display text-2xl text-[#a855f7] group-hover:text-[#c084fc] transition-colors">
                  {note}
                </span>

                {/* Solfege syllable */}
                <span className="font-body text-xs text-[#f59e0b]">
                  {SOLFEGE_DEGREES[index]}
                </span>

                {/* Degree label */}
                <span className="font-mono text-[10px] text-[#9090b0] text-center leading-tight">
                  {DEGREE_LABELS[index]}
                </span>

                {/* Subtle glow on hover */}
                <div
                  className="
                    absolute inset-0 rounded-xl opacity-0 group-hover:opacity-100
                    transition-opacity duration-300 pointer-events-none
                  "
                  style={{
                    boxShadow: '0 0 20px rgba(124, 58, 237, 0.08) inset',
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
