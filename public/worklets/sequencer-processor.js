class SequencerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bpm = 120;
    this.isPlaying = false;
    this.currentStep = 0;
    this.numSteps = 16;
    this.nextStepTime = 0;
    this.scheduleAheadTime = 0.1;
    this.steps = [];

    this.port.onmessage = (e) => {
      const { type, data } = e.data;
      switch (type) {
        case 'setBPM':
          this.bpm = data;
          break;
        case 'play':
          this.isPlaying = true;
          this.currentStep = 0;
          this.nextStepTime = currentTime + 0.05;
          break;
        case 'stop':
          this.isPlaying = false;
          this.currentStep = 0;
          break;
        case 'setSteps':
          this.steps = data.steps;
          this.numSteps = data.numSteps || 16;
          break;
      }
    };
  }

  get stepDuration() {
    return (60 / this.bpm) / 4;
  }

  process() {
    if (!this.isPlaying) return true;

    while (this.nextStepTime < currentTime + this.scheduleAheadTime) {
      this.port.postMessage({
        type: 'step',
        step: this.currentStep,
        time: this.nextStepTime,
      });

      this.nextStepTime += this.stepDuration;
      this.currentStep = (this.currentStep + 1) % this.numSteps;
    }

    return true;
  }
}

registerProcessor('sequencer-processor', SequencerProcessor);
