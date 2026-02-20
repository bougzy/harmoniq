class PitchDetectorProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 2048;
    this.buffer = new Float32Array(this.bufferSize);
    this.writeIndex = 0;
    this.threshold = 0.1;
    this.minFreq = 50;
    this.maxFreq = 2000;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      this.buffer[this.writeIndex] = channel[i];
      this.writeIndex++;

      if (this.writeIndex >= this.bufferSize) {
        this.writeIndex = 0;
        this.analyzeBuffer();
      }
    }

    return true;
  }

  analyzeBuffer() {
    const rms = this.calculateRMS(this.buffer);

    if (rms < 0.01) {
      this.port.postMessage({ type: 'silence', rms });
      return;
    }

    const frequency = this.yinDetect(this.buffer, sampleRate);

    if (frequency > 0) {
      this.port.postMessage({ type: 'pitch', frequency, rms });
    } else {
      this.port.postMessage({ type: 'silence', rms });
    }
  }

  calculateRMS(buffer) {
    let sum = 0;
    for (let i = 0; i < buffer.length; i++) {
      sum += buffer[i] * buffer[i];
    }
    return Math.sqrt(sum / buffer.length);
  }

  yinDetect(buffer, sr) {
    const halfLen = Math.floor(buffer.length / 2);
    const minPeriod = Math.floor(sr / this.maxFreq);
    const maxPeriod = Math.floor(sr / this.minFreq);
    const clampedMax = Math.min(maxPeriod, halfLen);

    // Step 1: Difference function
    const diff = new Float32Array(halfLen);
    for (let tau = 0; tau < halfLen; tau++) {
      let sum = 0;
      for (let i = 0; i < halfLen; i++) {
        const d = buffer[i] - buffer[i + tau];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // Step 2: Cumulative mean normalized difference
    const cmndf = new Float32Array(halfLen);
    cmndf[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau < halfLen; tau++) {
      runningSum += diff[tau];
      cmndf[tau] = diff[tau] * tau / runningSum;
    }

    // Step 3: Absolute threshold
    let tauEstimate = -1;
    for (let tau = minPeriod; tau < clampedMax; tau++) {
      if (cmndf[tau] < this.threshold) {
        while (tau + 1 < clampedMax && cmndf[tau + 1] < cmndf[tau]) {
          tau++;
        }
        tauEstimate = tau;
        break;
      }
    }

    if (tauEstimate === -1) {
      // Find global minimum if threshold not reached
      let minVal = Infinity;
      for (let tau = minPeriod; tau < clampedMax; tau++) {
        if (cmndf[tau] < minVal) {
          minVal = cmndf[tau];
          tauEstimate = tau;
        }
      }
      if (minVal > 0.3) return -1;
    }

    if (tauEstimate < 1) return -1;

    // Step 4: Parabolic interpolation
    let betterTau = tauEstimate;
    if (tauEstimate > 0 && tauEstimate < halfLen - 1) {
      const s0 = cmndf[tauEstimate - 1];
      const s1 = cmndf[tauEstimate];
      const s2 = cmndf[tauEstimate + 1];
      const denom = 2 * s1 - s2 - s0;
      if (denom !== 0) {
        betterTau = tauEstimate + (s0 - s2) / (2 * denom);
      }
    }

    const frequency = sr / betterTau;
    if (frequency < this.minFreq || frequency > this.maxFreq) return -1;

    return frequency;
  }
}

registerProcessor('pitch-detector', PitchDetectorProcessor);
