'use client';

import { useRef, useEffect, useCallback, type RefObject } from 'react';

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

const BG_COLOR = '#0f0f1a';
const LINE_COLOR = '#22c55e'; // green waveform
const GRID_COLOR = '#1e1e35';
const ZERO_LINE_COLOR = '#9090b0';

// ---------------------------------------------------------------------------
// WaveformDisplay (buffer mode)
// ---------------------------------------------------------------------------

interface WaveformDisplayProps {
  buffer: AudioBuffer;
}

export function WaveformDisplay({ buffer }: WaveformDisplayProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const draw = useCallback((): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // Background
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(0, 0, width, height);

    // Grid lines
    ctx.strokeStyle = GRID_COLOR;
    ctx.lineWidth = 0.5;
    for (let i = 1; i < 4; i++) {
      const y = (height / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Zero line
    ctx.strokeStyle = ZERO_LINE_COLOR;
    ctx.lineWidth = 0.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Waveform data (channel 0)
    const channelData = buffer.getChannelData(0);
    const samplesPerPixel = Math.floor(channelData.length / width);

    ctx.strokeStyle = LINE_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();

    for (let x = 0; x < width; x++) {
      const startSample = x * samplesPerPixel;
      let min = 1.0;
      let max = -1.0;

      for (let s = 0; s < samplesPerPixel; s++) {
        const sample = channelData[startSample + s] ?? 0;
        if (sample < min) min = sample;
        if (sample > max) max = sample;
      }

      const yMin = ((1 - max) / 2) * height;
      const yMax = ((1 - min) / 2) * height;

      if (x === 0) {
        ctx.moveTo(x, yMin);
      } else {
        ctx.lineTo(x, yMin);
      }
      ctx.lineTo(x, yMax);
    }

    ctx.stroke();

    // Duration label
    ctx.fillStyle = ZERO_LINE_COLOR;
    ctx.font = '11px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${buffer.duration.toFixed(1)}s`, width - 8, height - 8);
  }, [buffer]);

  useEffect(() => {
    draw();

    const handleResize = (): void => {
      draw();
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [draw]);

  return (
    <div
      className="
        w-full rounded-lg overflow-hidden
        bg-[#0f0f1a] border border-[#1e1e35]
      "
    >
      <canvas
        ref={canvasRef}
        className="w-full"
        style={{ height: '150px' }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// OscilloscopeDisplay (live mode)
// ---------------------------------------------------------------------------

interface OscilloscopeDisplayProps {
  analyserRef: RefObject<AnalyserNode | null>;
}

export function OscilloscopeDisplay({
  analyserRef,
}: OscilloscopeDisplayProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    // Resize canvas only when dimensions change (via ResizeObserver)
    const resizeCanvas = (): void => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (sizeRef.current.width !== w || sizeRef.current.height !== h) {
        sizeRef.current = { width: w, height: h };
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resizeCanvas();

    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(canvas);

    const draw = (): void => {
      rafRef.current = requestAnimationFrame(draw);

      const { width, height } = sizeRef.current;
      if (width === 0 || height === 0) return;

      analyser.getByteTimeDomainData(dataArray);

      // Background
      ctx.fillStyle = BG_COLOR;
      ctx.fillRect(0, 0, width, height);

      // Grid lines
      ctx.strokeStyle = GRID_COLOR;
      ctx.lineWidth = 0.5;
      for (let i = 1; i < 4; i++) {
        const y = (height / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Zero line
      ctx.strokeStyle = ZERO_LINE_COLOR;
      ctx.lineWidth = 0.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Waveform
      ctx.strokeStyle = LINE_COLOR;
      ctx.lineWidth = 1.5;
      ctx.shadowColor = LINE_COLOR;
      ctx.shadowBlur = 4;
      ctx.beginPath();

      const sliceWidth = width / dataArray.length;
      let x = 0;

      for (let i = 0; i < dataArray.length; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * height) / 2;

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }

        x += sliceWidth;
      }

      ctx.lineTo(width, height / 2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Live label
      ctx.fillStyle = '#7c3aed';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText('LIVE', 8, 16);
    };

    rafRef.current = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafRef.current);
      observer.disconnect();
    };
  }, [analyserRef]);

  return (
    <div
      className="
        w-full rounded-lg overflow-hidden
        bg-[#0f0f1a] border border-[#1e1e35]
      "
    >
      <canvas
        ref={canvasRef}
        className="w-full"
        style={{ height: '150px' }}
      />
    </div>
  );
}
