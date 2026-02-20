/**
 * Core audio utilities module for Harmoniq.
 *
 * Provides singleton AudioContext management, analysis helpers,
 * worklet loading, encoding/decoding, playback, and DSP utilities.
 *
 * All functions are individually exported.
 */

// ---------------------------------------------------------------------------
// Singleton AudioContext
// ---------------------------------------------------------------------------

let audioContextInstance: AudioContext | null = null;

/**
 * Returns the singleton AudioContext, creating it on first call.
 * If the context is in a suspended state (e.g. before user gesture),
 * it will be resumed automatically.
 */
export function getAudioContext(): AudioContext {
  if (!audioContextInstance) {
    audioContextInstance = new AudioContext();
  }
  if (audioContextInstance.state === "suspended") {
    void audioContextInstance.resume();
  }
  return audioContextInstance;
}

// ---------------------------------------------------------------------------
// Analyser
// ---------------------------------------------------------------------------

/**
 * Creates an AnalyserNode from the singleton AudioContext.
 *
 * @param fftSize - FFT window size (must be a power of 2). Defaults to 2048.
 */
export function getAnalyser(fftSize: number = 2048): AnalyserNode {
  const ctx = getAudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = fftSize;
  return analyser;
}

// ---------------------------------------------------------------------------
// Worklet loading
// ---------------------------------------------------------------------------

let workletsLoaded = false;

/**
 * Loads the pitch-detector and sequencer-processor AudioWorklet modules.
 * Must be called after a user gesture so that the AudioContext is running.
 * Safe to call multiple times - only loads once.
 */
export async function loadWorklets(): Promise<void> {
  if (workletsLoaded) return;
  const ctx = getAudioContext();
  await ctx.audioWorklet.addModule("/worklets/pitch-detector.js");
  await ctx.audioWorklet.addModule("/worklets/sequencer-processor.js");
  workletsLoaded = true;
}

// ---------------------------------------------------------------------------
// Decode / Encode
// ---------------------------------------------------------------------------

/**
 * Reads a File as an ArrayBuffer and decodes it into an AudioBuffer.
 */
export async function decodeAudioFile(file: File): Promise<AudioBuffer> {
  const ctx = getAudioContext();
  const arrayBuffer = await file.arrayBuffer();
  const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
  return audioBuffer;
}

// ---------------------------------------------------------------------------
// Channel helpers
// ---------------------------------------------------------------------------

/**
 * Converts an AudioBuffer to a mono Float32Array.
 * If the buffer is stereo (or multi-channel), the channels are averaged.
 * If already mono, channel 0 is returned directly.
 */
export function toMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) {
    return buffer.getChannelData(0);
  }

  const length = buffer.length;
  const mono = new Float32Array(length);
  const channels = buffer.numberOfChannels;

  for (let ch = 0; ch < channels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i];
    }
  }

  for (let i = 0; i < length; i++) {
    mono[i] /= channels;
  }

  return mono;
}

// ---------------------------------------------------------------------------
// Frame extraction
// ---------------------------------------------------------------------------

/**
 * Extracts overlapping frames from a mono representation of the AudioBuffer.
 *
 * @param buffer    - The source AudioBuffer.
 * @param frameSize - Number of samples per frame.
 * @param hopSize   - Number of samples to advance between frames.
 * @returns An array of Float32Array frames.
 */
export function extractFrames(
  buffer: AudioBuffer,
  frameSize: number,
  hopSize: number,
): Float32Array[] {
  const mono = toMono(buffer);
  const frames: Float32Array[] = [];

  for (let offset = 0; offset + frameSize <= mono.length; offset += hopSize) {
    frames.push(mono.slice(offset, offset + frameSize));
  }

  return frames;
}

// ---------------------------------------------------------------------------
// Playback
// ---------------------------------------------------------------------------

/**
 * Creates an AudioBufferSourceNode, connects it to the given destination
 * (defaulting to the context destination), starts playback, and returns
 * the source node so the caller can stop it or listen for `ended`.
 *
 * @param buffer       - The AudioBuffer to play.
 * @param destination  - Target AudioNode. Defaults to ctx.destination.
 * @param playbackRate - Playback speed multiplier. Defaults to 1.
 */
export function playBuffer(
  buffer: AudioBuffer,
  destination?: AudioNode,
  playbackRate: number = 1,
): AudioBufferSourceNode {
  const ctx = getAudioContext();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = playbackRate;
  source.connect(destination ?? ctx.destination);
  source.start();
  return source;
}

// ---------------------------------------------------------------------------
// Offline rendering
// ---------------------------------------------------------------------------

/**
 * Renders an audio graph offline and returns the result as a WAV Blob.
 *
 * The caller supplies a callback that receives the OfflineAudioContext and
 * should set up the desired audio graph (create nodes, connect them, start
 * sources, etc.).
 *
 * @param callback   - A function that builds the audio graph on the provided
 *                     OfflineAudioContext.
 * @param duration   - Duration in seconds.
 * @param sampleRate - Sample rate. Defaults to 44100.
 */
export async function renderToBlob(
  callback: (ctx: OfflineAudioContext) => void,
  duration: number,
  sampleRate: number = 44100,
): Promise<Blob> {
  const length = Math.ceil(duration * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, length, sampleRate);
  callback(offlineCtx);
  const renderedBuffer = await offlineCtx.startRendering();
  return audioBufferToWav(renderedBuffer);
}

// ---------------------------------------------------------------------------
// WAV encoding
// ---------------------------------------------------------------------------

/**
 * Converts an AudioBuffer to a WAV format Blob (PCM 16-bit).
 *
 * Layout:
 *   Bytes 0-3   : "RIFF"
 *   Bytes 4-7   : file size - 8
 *   Bytes 8-11  : "WAVE"
 *   Bytes 12-15 : "fmt "
 *   Bytes 16-19 : fmt chunk size (16 for PCM)
 *   Bytes 20-21 : audio format (1 = PCM)
 *   Bytes 22-23 : number of channels
 *   Bytes 24-27 : sample rate
 *   Bytes 28-31 : byte rate (sampleRate * numChannels * bitsPerSample/8)
 *   Bytes 32-33 : block align (numChannels * bitsPerSample/8)
 *   Bytes 34-35 : bits per sample (16)
 *   Bytes 36-39 : "data"
 *   Bytes 40-43 : data chunk size
 *   Bytes 44+   : interleaved 16-bit PCM samples
 */
export function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const numSamples = buffer.length;
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;
  const totalSize = headerSize + dataSize;

  const arrayBuffer = new ArrayBuffer(totalSize);
  const view = new DataView(arrayBuffer);

  // Gather channel data upfront
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 0;

  // --- RIFF header ---
  writeString(view, offset, "RIFF");
  offset += 4;
  view.setUint32(offset, totalSize - 8, true); // file size minus RIFF header
  offset += 4;
  writeString(view, offset, "WAVE");
  offset += 4;

  // --- fmt subchunk ---
  writeString(view, offset, "fmt ");
  offset += 4;
  view.setUint32(offset, 16, true); // subchunk1 size (PCM = 16)
  offset += 4;
  view.setUint16(offset, 1, true); // audio format (1 = PCM)
  offset += 2;
  view.setUint16(offset, numChannels, true);
  offset += 2;
  view.setUint32(offset, sampleRate, true);
  offset += 4;
  view.setUint32(offset, byteRate, true);
  offset += 4;
  view.setUint16(offset, blockAlign, true);
  offset += 2;
  view.setUint16(offset, bitsPerSample, true);
  offset += 2;

  // --- data subchunk ---
  writeString(view, offset, "data");
  offset += 4;
  view.setUint32(offset, dataSize, true);
  offset += 4;

  // --- Interleaved 16-bit PCM samples ---
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = channels[ch][i];
      // Clamp to [-1, 1] then scale to 16-bit signed integer range
      const clamped = Math.max(-1, Math.min(1, sample));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

/** Writes an ASCII string into a DataView at the given byte offset. */
function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

// ---------------------------------------------------------------------------
// Download helper
// ---------------------------------------------------------------------------

/**
 * Triggers a browser download for the given Blob.
 *
 * @param blob     - The Blob to download.
 * @param filename - Suggested file name.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Microphone
// ---------------------------------------------------------------------------

/**
 * Requests a microphone MediaStream with echo cancellation, noise
 * suppression, and auto gain control all disabled for raw capture.
 */
export async function getMicrophoneStream(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  return stream;
}

// ---------------------------------------------------------------------------
// DSP utilities
// ---------------------------------------------------------------------------

/**
 * Creates a new AudioBuffer with every sample scaled by the given gain.
 *
 * @param buffer - Source AudioBuffer.
 * @param gain   - Linear gain multiplier.
 * @returns A new AudioBuffer with the gain applied.
 */
export function applyGain(buffer: AudioBuffer, gain: number): AudioBuffer {
  const ctx = getAudioContext();
  const newBuffer = ctx.createBuffer(
    buffer.numberOfChannels,
    buffer.length,
    buffer.sampleRate,
  );

  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const inputData = buffer.getChannelData(ch);
    const outputData = newBuffer.getChannelData(ch);
    for (let i = 0; i < inputData.length; i++) {
      outputData[i] = inputData[i] * gain;
    }
  }

  return newBuffer;
}

/**
 * Simple pitch-shift helper. Calculates the playback rate required to
 * shift by the given number of semitones and returns it alongside the
 * original buffer.
 *
 * Note: true pitch shifting without tempo change requires resampling;
 * this helper simply computes the rate for use with playBuffer().
 *
 * @param buffer    - The source AudioBuffer (returned unchanged).
 * @param semitones - Number of semitones to shift (positive = up, negative = down).
 * @returns An object containing the original buffer and the computed playback rate.
 *
 * Usage:
 *   const { buffer, rate } = pitchShift(myBuffer, 3);
 *   playBuffer(buffer, undefined, rate);
 */
export function pitchShift(
  buffer: AudioBuffer,
  semitones: number,
): { buffer: AudioBuffer; rate: number } {
  const rate = Math.pow(2, semitones / 12);
  return { buffer, rate };
}

// ---------------------------------------------------------------------------
// Analyser data helpers
// ---------------------------------------------------------------------------

/**
 * Populates and returns a Uint8Array of frequency-domain data from the
 * given AnalyserNode.
 */
export function getFrequencyData(analyser: AnalyserNode): Uint8Array {
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(data);
  return data;
}

/**
 * Populates and returns a Uint8Array of time-domain (waveform) data from
 * the given AnalyserNode.
 */
export function getTimeDomainData(analyser: AnalyserNode): Uint8Array {
  const data = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteTimeDomainData(data);
  return data;
}

// ---------------------------------------------------------------------------
// RMS
// ---------------------------------------------------------------------------

/**
 * Calculates the root-mean-square (RMS) of a Float32Array signal.
 *
 * @param data - Signal samples.
 * @returns The RMS value.
 */
export function calculateRMS(data: Float32Array): number {
  if (data.length === 0) {
    return 0;
  }

  let sumOfSquares = 0;
  for (let i = 0; i < data.length; i++) {
    sumOfSquares += data[i] * data[i];
  }

  return Math.sqrt(sumOfSquares / data.length);
}
