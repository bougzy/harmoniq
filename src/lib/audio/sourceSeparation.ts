/**
 * Frequency-domain spectral masking source separation.
 *
 * Separates a mixed audio signal into four stems (vocals, drums, bass, other)
 * using STFT analysis, spectral masks, and overlap-add reconstruction.
 *
 * Includes a complete in-place radix-2 Cooley-Tukey FFT implementation.
 */

import type { StemData, StemType } from '@/types/music';
import { getAudioContext } from '@/lib/audio/audioEngine';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const FFT_SIZE = 4096;
const HOP_SIZE = 2048;

const STEM_COLORS: Record<StemType, string> = {
  vocals: '#a855f7',
  drums: '#f59e0b',
  bass: '#ef4444',
  other: '#06b6d4',
};

const STEM_LABELS: Record<StemType, string> = {
  vocals: 'Vocals',
  drums: 'Drums',
  bass: 'Bass',
  other: 'Other',
};

// ---------------------------------------------------------------------------
// Hann window
// ---------------------------------------------------------------------------

function createHannWindow(size: number): Float32Array {
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  return window;
}

// ---------------------------------------------------------------------------
// Radix-2 Cooley-Tukey FFT (in-place, iterative)
// ---------------------------------------------------------------------------

/**
 * Bit-reversal permutation for an array of length N (must be a power of 2).
 */
function bitReversalPermutation(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  let j = 0;

  for (let i = 0; i < n - 1; i++) {
    if (i < j) {
      // Swap real parts
      let tmp = real[i];
      real[i] = real[j];
      real[j] = tmp;
      // Swap imaginary parts
      tmp = imag[i];
      imag[i] = imag[j];
      imag[j] = tmp;
    }

    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }
}

/**
 * In-place radix-2 Cooley-Tukey FFT.
 *
 * Both `real` and `imag` must have a length that is a power of 2.
 * On return they contain the DFT coefficients.
 */
export function fft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;

  if (n <= 1) return;

  // Bit-reversal reorder
  bitReversalPermutation(real, imag);

  // Butterfly stages
  for (let size = 2; size <= n; size *= 2) {
    const halfSize = size / 2;
    const angleStep = (-2 * Math.PI) / size;

    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < halfSize; k++) {
        const angle = angleStep * k;
        const twiddleReal = Math.cos(angle);
        const twiddleImag = Math.sin(angle);

        const evenIdx = i + k;
        const oddIdx = i + k + halfSize;

        // Twiddle factor * odd element
        const tR = twiddleReal * real[oddIdx] - twiddleImag * imag[oddIdx];
        const tI = twiddleReal * imag[oddIdx] + twiddleImag * real[oddIdx];

        // Butterfly
        real[oddIdx] = real[evenIdx] - tR;
        imag[oddIdx] = imag[evenIdx] - tI;
        real[evenIdx] = real[evenIdx] + tR;
        imag[evenIdx] = imag[evenIdx] + tI;
      }
    }
  }
}

/**
 * In-place inverse FFT.
 *
 * Conjugates input, runs forward FFT, conjugates output and scales by 1/N.
 */
export function ifft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;

  // Conjugate the input
  for (let i = 0; i < n; i++) {
    imag[i] = -imag[i];
  }

  // Forward FFT
  fft(real, imag);

  // Conjugate and scale
  for (let i = 0; i < n; i++) {
    real[i] /= n;
    imag[i] = -imag[i] / n;
  }
}

// ---------------------------------------------------------------------------
// Magnitude / Phase helpers
// ---------------------------------------------------------------------------

function computeMagnitude(real: Float32Array, imag: Float32Array): Float32Array {
  const n = real.length;
  const mag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mag[i] = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]);
  }
  return mag;
}

function computePhase(real: Float32Array, imag: Float32Array): Float32Array {
  const n = real.length;
  const phase = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    phase[i] = Math.atan2(imag[i], real[i]);
  }
  return phase;
}

// ---------------------------------------------------------------------------
// Stereo mid/side extraction
// ---------------------------------------------------------------------------

function extractMidSide(
  buffer: AudioBuffer,
): { mid: Float32Array; side: Float32Array } | null {
  if (buffer.numberOfChannels < 2) {
    return null;
  }

  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const length = buffer.length;
  const mid = new Float32Array(length);
  const side = new Float32Array(length);

  for (let i = 0; i < length; i++) {
    mid[i] = (left[i] + right[i]) / 2;
    side[i] = (left[i] - right[i]) / 2;
  }

  return { mid, side };
}

// ---------------------------------------------------------------------------
// Spectral mask computation
// ---------------------------------------------------------------------------

interface SpectralMasks {
  vocals: Float32Array;
  bass: Float32Array;
  drums: Float32Array;
  other: Float32Array;
}

/**
 * Computes per-bin spectral masks for one frame.
 *
 * @param magnitude      - Magnitude spectrum of the mono/mid signal.
 * @param midMagnitude   - Magnitude spectrum of the mid signal (null if mono input).
 * @param sideMagnitude  - Magnitude spectrum of the side signal (null if mono input).
 * @param prevMagnitude  - Magnitude spectrum of the previous frame (for spectral flux).
 * @param sampleRate     - Sample rate in Hz.
 * @param fftSize        - FFT size used.
 * @param avgMagnitude   - Running average magnitude per bin (for variance estimation).
 * @param varMagnitude   - Running variance magnitude per bin.
 */
function computeSpectralMasks(
  magnitude: Float32Array,
  midMagnitude: Float32Array | null,
  sideMagnitude: Float32Array | null,
  prevMagnitude: Float32Array | null,
  sampleRate: number,
  fftSize: number,
  avgMagnitude: Float32Array,
  varMagnitude: Float32Array,
): SpectralMasks {
  const numBins = magnitude.length;
  const binFrequency = sampleRate / fftSize;

  const vocalsMask = new Float32Array(numBins);
  const bassMask = new Float32Array(numBins);
  const drumsMask = new Float32Array(numBins);
  const otherMask = new Float32Array(numBins);

  // Compute spectral flux for this frame (transient indicator for drums)
  let spectralFlux = 0;
  if (prevMagnitude !== null) {
    for (let i = 0; i < numBins; i++) {
      const diff = magnitude[i] - prevMagnitude[i];
      if (diff > 0) {
        spectralFlux += diff;
      }
    }
  }

  // Normalize spectral flux (crude threshold: high flux = transient frame)
  // Average magnitude energy of the frame for normalization
  let frameEnergy = 0;
  for (let i = 0; i < numBins; i++) {
    frameEnergy += magnitude[i];
  }
  const normalizedFlux = frameEnergy > 0 ? spectralFlux / frameEnergy : 0;
  const isTransientFrame = normalizedFlux > 0.3;

  for (let bin = 0; bin < numBins; bin++) {
    const freq = bin * binFrequency;

    // ----- Bass mask: frequencies below 250Hz -----
    if (freq < 250) {
      bassMask[bin] = 1.0;
    } else if (freq < 320) {
      // Smooth rolloff
      bassMask[bin] = 1.0 - (freq - 250) / 70;
    }

    // ----- Vocals mask -----
    if (midMagnitude !== null && sideMagnitude !== null) {
      // Stereo: vocals are centered (mid energy >> side energy)
      if (freq >= 200 && freq <= 8000) {
        const midE = midMagnitude[bin] * midMagnitude[bin];
        const sideE = sideMagnitude[bin] * sideMagnitude[bin];
        if (midE > sideE * 2) {
          // Soft mask based on ratio
          const ratio = sideE > 0 ? midE / sideE : 10;
          vocalsMask[bin] = Math.min(1.0, (ratio - 2) / 8);
        }
      }
    } else {
      // Mono fallback: use frequency band heuristic for vocal presence
      // Vocals typically occupy 300Hz-5000Hz with strongest energy 1000-3000Hz
      if (freq >= 300 && freq <= 5000) {
        const center = 1500;
        const spread = 2000;
        const dist = Math.abs(freq - center) / spread;
        vocalsMask[bin] = Math.max(0, 1.0 - dist * dist) * 0.6;
      }
    }

    // ----- Drums mask: transient frames + high-variance bins -----
    if (isTransientFrame) {
      // Drums are broadband during transients, emphasize attack frequencies
      // Kick drum: 60-150Hz, snare: 150-500Hz + 2-8kHz, hi-hat: 6-16kHz
      if (freq >= 60 && freq <= 500) {
        drumsMask[bin] = Math.max(drumsMask[bin], 0.7);
      }
      if (freq >= 2000 && freq <= 16000) {
        drumsMask[bin] = Math.max(drumsMask[bin], 0.5);
      }
    }

    // High-variance bins across frames are likely percussive
    if (varMagnitude[bin] > avgMagnitude[bin] * 1.5 && avgMagnitude[bin] > 0) {
      const varianceRatio = varMagnitude[bin] / avgMagnitude[bin];
      const drumWeight = Math.min(1.0, (varianceRatio - 1.5) / 3.0) * 0.5;
      // Only in drum-relevant frequency ranges
      if ((freq >= 60 && freq <= 500) || (freq >= 2000 && freq <= 16000)) {
        drumsMask[bin] = Math.min(1.0, drumsMask[bin] + drumWeight);
      }
    }

    // Reduce drum mask in low bass region to avoid overlap
    if (freq < 60) {
      drumsMask[bin] *= 0.2;
    }
  }

  // ----- Other mask: residual -----
  for (let bin = 0; bin < numBins; bin++) {
    const usedEnergy = vocalsMask[bin] + bassMask[bin] + drumsMask[bin];
    otherMask[bin] = Math.max(0, Math.min(1.0, 1.0 - usedEnergy));
  }

  return {
    vocals: vocalsMask,
    bass: bassMask,
    drums: drumsMask,
    other: otherMask,
  };
}

// ---------------------------------------------------------------------------
// Buffer normalization
// ---------------------------------------------------------------------------

function normalizeBuffer(data: Float32Array): void {
  let maxAbs = 0;
  for (let i = 0; i < data.length; i++) {
    const abs = Math.abs(data[i]);
    if (abs > maxAbs) {
      maxAbs = abs;
    }
  }

  if (maxAbs > 0 && maxAbs > 1e-6) {
    const scale = 1.0 / maxAbs;
    for (let i = 0; i < data.length; i++) {
      data[i] *= scale;
    }
  }
}

// ---------------------------------------------------------------------------
// Create AudioBuffer from Float32Array
// ---------------------------------------------------------------------------

function createAudioBufferFromFloat32(
  data: Float32Array,
  sampleRate: number,
): AudioBuffer {
  const ctx = getAudioContext();
  const buffer = ctx.createBuffer(1, data.length, sampleRate);
  buffer.getChannelData(0).set(data);
  return buffer;
}

// ---------------------------------------------------------------------------
// Main separation function
// ---------------------------------------------------------------------------

/**
 * Separates an audio buffer into four stems using frequency-domain spectral
 * masking: vocals, drums, bass, and other.
 *
 * @param buffer     - The input AudioBuffer to separate.
 * @param onProgress - Optional callback receiving progress (0-100) and stage name.
 * @returns Array of StemData objects, one for each stem type.
 */
export async function separateStems(
  buffer: AudioBuffer,
  onProgress?: (progress: number, stage: string) => void,
): Promise<StemData[]> {
  const sampleRate = buffer.sampleRate;
  const totalLength = buffer.length;
  const isStereo = buffer.numberOfChannels >= 2;

  // ---- Step 1: Convert to mono ----
  const mono = toMonoFloat32(buffer);

  // Extract mid/side if stereo
  const midSide = isStereo ? extractMidSide(buffer) : null;

  // Hann window
  const hannWindow = createHannWindow(FFT_SIZE);

  // Count frames
  const numFrames = Math.floor((totalLength - FFT_SIZE) / HOP_SIZE) + 1;

  if (numFrames <= 0) {
    // Audio too short for analysis - return silence stems
    return createSilentStems(buffer);
  }

  // ---- Step 2: First pass - compute average and variance of magnitudes ----
  onProgress?.(5, 'Analyzing frequencies...');

  const halfBins = FFT_SIZE; // We work with full FFT_SIZE for symmetry
  const avgMagnitude = new Float32Array(halfBins);
  const avgMagnitudeSq = new Float32Array(halfBins);

  // Collect all magnitudes for statistics
  const allMagnitudes: Float32Array[] = [];

  for (let frame = 0; frame < numFrames; frame++) {
    const offset = frame * HOP_SIZE;

    const frameReal = new Float32Array(FFT_SIZE);
    const frameImag = new Float32Array(FFT_SIZE);

    // Copy and apply window
    for (let i = 0; i < FFT_SIZE; i++) {
      frameReal[i] = (offset + i < totalLength ? mono[offset + i] : 0) * hannWindow[i];
    }

    fft(frameReal, frameImag);
    const mag = computeMagnitude(frameReal, frameImag);
    allMagnitudes.push(mag);

    for (let bin = 0; bin < halfBins; bin++) {
      avgMagnitude[bin] += mag[bin];
      avgMagnitudeSq[bin] += mag[bin] * mag[bin];
    }

    if (frame % 50 === 0) {
      const progress = 5 + (frame / numFrames) * 15;
      onProgress?.(progress, 'Analyzing frequencies...');
      // Yield to event loop periodically
      await yieldToEventLoop();
    }
  }

  // Finalize average and variance
  const varMagnitude = new Float32Array(halfBins);
  for (let bin = 0; bin < halfBins; bin++) {
    avgMagnitude[bin] /= numFrames;
    avgMagnitudeSq[bin] /= numFrames;
    varMagnitude[bin] = avgMagnitudeSq[bin] - avgMagnitude[bin] * avgMagnitude[bin];
    if (varMagnitude[bin] < 0) varMagnitude[bin] = 0;
    varMagnitude[bin] = Math.sqrt(varMagnitude[bin]); // standard deviation
  }

  // ---- Step 3: Second pass - apply masks and reconstruct ----
  onProgress?.(25, 'Separating vocals...');

  // Output buffers (overlap-add)
  const vocalsOut = new Float32Array(totalLength);
  const drumsOut = new Float32Array(totalLength);
  const bassOut = new Float32Array(totalLength);
  const otherOut = new Float32Array(totalLength);

  // Precompute mid/side FFTs if stereo
  let midMagnitudes: Float32Array[] | null = null;
  let sideMagnitudes: Float32Array[] | null = null;

  if (midSide !== null) {
    midMagnitudes = [];
    sideMagnitudes = [];

    for (let frame = 0; frame < numFrames; frame++) {
      const offset = frame * HOP_SIZE;

      const midReal = new Float32Array(FFT_SIZE);
      const midImag = new Float32Array(FFT_SIZE);
      const sideReal = new Float32Array(FFT_SIZE);
      const sideImag = new Float32Array(FFT_SIZE);

      for (let i = 0; i < FFT_SIZE; i++) {
        const idx = offset + i;
        midReal[i] = (idx < totalLength ? midSide.mid[idx] : 0) * hannWindow[i];
        sideReal[i] = (idx < totalLength ? midSide.side[idx] : 0) * hannWindow[i];
      }

      fft(midReal, midImag);
      fft(sideReal, sideImag);

      midMagnitudes.push(computeMagnitude(midReal, midImag));
      sideMagnitudes.push(computeMagnitude(sideReal, sideImag));

      if (frame % 50 === 0) {
        await yieldToEventLoop();
      }
    }
  }

  // Apply masks frame by frame
  for (let frame = 0; frame < numFrames; frame++) {
    const offset = frame * HOP_SIZE;

    const frameReal = new Float32Array(FFT_SIZE);
    const frameImag = new Float32Array(FFT_SIZE);

    // Copy and apply window
    for (let i = 0; i < FFT_SIZE; i++) {
      frameReal[i] = (offset + i < totalLength ? mono[offset + i] : 0) * hannWindow[i];
    }

    fft(frameReal, frameImag);

    const magnitude = allMagnitudes[frame];
    const phase = computePhase(frameReal, frameImag);

    const prevMagnitude = frame > 0 ? allMagnitudes[frame - 1] : null;
    const midMag = midMagnitudes !== null ? midMagnitudes[frame] : null;
    const sideMag = sideMagnitudes !== null ? sideMagnitudes[frame] : null;

    // Compute masks
    const masks = computeSpectralMasks(
      magnitude,
      midMag,
      sideMag,
      prevMagnitude,
      sampleRate,
      FFT_SIZE,
      avgMagnitude,
      varMagnitude,
    );

    // Reconstruct each stem via masked IFFT
    reconstructStem(magnitude, phase, masks.vocals, offset, vocalsOut, hannWindow);
    reconstructStem(magnitude, phase, masks.drums, offset, drumsOut, hannWindow);
    reconstructStem(magnitude, phase, masks.bass, offset, bassOut, hannWindow);
    reconstructStem(magnitude, phase, masks.other, offset, otherOut, hannWindow);

    // Progress reporting with stage changes
    if (frame % 30 === 0) {
      const frameProgress = frame / numFrames;
      let progress: number;
      let stage: string;

      if (frameProgress < 0.3) {
        progress = 25 + frameProgress * 50;
        stage = 'Separating vocals...';
      } else if (frameProgress < 0.5) {
        progress = 25 + frameProgress * 50;
        stage = 'Separating drums...';
      } else if (frameProgress < 0.7) {
        progress = 25 + frameProgress * 50;
        stage = 'Separating bass...';
      } else {
        progress = 25 + frameProgress * 50;
        stage = 'Finalizing...';
      }

      onProgress?.(progress, stage);
      await yieldToEventLoop();
    }
  }

  // ---- Step 4: Normalize each output buffer ----
  onProgress?.(85, 'Finalizing...');

  normalizeBuffer(vocalsOut);
  normalizeBuffer(drumsOut);
  normalizeBuffer(bassOut);
  normalizeBuffer(otherOut);

  // ---- Step 5: Create AudioBuffers and return StemData ----
  onProgress?.(95, 'Finalizing...');

  const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];
  const stemBuffers: Record<StemType, Float32Array> = {
    vocals: vocalsOut,
    drums: drumsOut,
    bass: bassOut,
    other: otherOut,
  };

  const stems: StemData[] = stemTypes.map((type) => ({
    type,
    buffer: createAudioBufferFromFloat32(stemBuffers[type], sampleRate),
    label: STEM_LABELS[type],
    color: STEM_COLORS[type],
    muted: false,
    solo: false,
    volume: 1,
  }));

  onProgress?.(100, 'Finalizing...');

  return stems;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Apply a spectral mask to the magnitude spectrum, reconstruct complex
 * spectrum using original phase, inverse FFT, and overlap-add into the
 * output buffer.
 */
function reconstructStem(
  magnitude: Float32Array,
  phase: Float32Array,
  mask: Float32Array,
  offset: number,
  output: Float32Array,
  hannWindow: Float32Array,
): void {
  const n = magnitude.length;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);

  // Apply mask and reconstruct complex spectrum from magnitude and phase
  for (let i = 0; i < n; i++) {
    const maskedMag = magnitude[i] * mask[i];
    real[i] = maskedMag * Math.cos(phase[i]);
    imag[i] = maskedMag * Math.sin(phase[i]);
  }

  // Inverse FFT
  ifft(real, imag);

  // Apply synthesis window and overlap-add
  for (let i = 0; i < n; i++) {
    const outIdx = offset + i;
    if (outIdx < output.length) {
      output[outIdx] += real[i] * hannWindow[i];
    }
  }
}

/**
 * Converts an AudioBuffer to a mono Float32Array by averaging all channels.
 */
function toMonoFloat32(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) {
    return buffer.getChannelData(0);
  }

  const length = buffer.length;
  const mono = new Float32Array(length);
  const numChannels = buffer.numberOfChannels;

  for (let ch = 0; ch < numChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i];
    }
  }

  for (let i = 0; i < length; i++) {
    mono[i] /= numChannels;
  }

  return mono;
}

/**
 * Creates silent stems for audio buffers too short to process.
 */
function createSilentStems(buffer: AudioBuffer): StemData[] {
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const stemTypes: StemType[] = ['vocals', 'drums', 'bass', 'other'];

  return stemTypes.map((type) => ({
    type,
    buffer: createAudioBufferFromFloat32(new Float32Array(length), sampleRate),
    label: STEM_LABELS[type],
    color: STEM_COLORS[type],
    muted: false,
    solo: false,
    volume: 1,
  }));
}

/**
 * Yields control to the browser event loop to prevent UI freezing
 * during long-running processing.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}
