'use client';

import { useRef, useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { NOTE_NAMES } from '@/lib/theory/musicTheory';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CANVAS_SIZE = 250;
const CENTER = CANVAS_SIZE / 2;
const OUTER_RADIUS = 105;
const INNER_RADIUS = 55;
const LABEL_RADIUS = 115;
const SEGMENT_ARC = (2 * Math.PI) / 12;
const START_OFFSET = -Math.PI / 2;

const BG_COLOR = '#0f0f1a';
const RING_BG_COLOR = '#151525';
const LABEL_COLOR = '#f0f0ff';
const DIM_OPACITY = 0.15;

function pitchClassColor(index: number): string {
  const hue = index * 30;
  return `hsl(${hue}, 70%, 55%)`;
}

// ---------------------------------------------------------------------------
// Component - draws only when chromaValues change (not 60fps)
// ---------------------------------------------------------------------------

export function ChromaWheel(): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chromaValues = useStore((s) => s.chromaValues);
  const prevChromaRef = useRef<number[]>([]);
  const initializedRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Skip draw if chroma hasn't actually changed
    if (initializedRef.current) {
      const prev = prevChromaRef.current;
      if (prev.length === chromaValues.length) {
        let same = true;
        for (let i = 0; i < 12; i++) {
          if (Math.abs((prev[i] ?? 0) - (chromaValues[i] ?? 0)) > 0.001) {
            same = false;
            break;
          }
        }
        if (same) return;
      }
    }
    initializedRef.current = true;
    prevChromaRef.current = [...chromaValues];

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = CANVAS_SIZE * dpr;
    canvas.height = CANVAS_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear
    ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Background circle
    ctx.fillStyle = BG_COLOR;
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, OUTER_RADIUS + 15, 0, 2 * Math.PI);
    ctx.fill();

    // Dark ring background
    ctx.fillStyle = RING_BG_COLOR;
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, OUTER_RADIUS, 0, 2 * Math.PI);
    ctx.arc(CENTER, CENTER, INNER_RADIUS, 0, 2 * Math.PI, true);
    ctx.fill();

    // Draw 12 arc segments
    for (let i = 0; i < 12; i++) {
      const startAngle = START_OFFSET + i * SEGMENT_ARC;
      const endAngle = startAngle + SEGMENT_ARC;
      const value = chromaValues[i] ?? 0;

      const dynamicRadius = INNER_RADIUS + (OUTER_RADIUS - INNER_RADIUS) * (0.3 + 0.7 * value);
      const opacity = DIM_OPACITY + (1 - DIM_OPACITY) * value;

      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.fillStyle = pitchClassColor(i);

      ctx.beginPath();
      ctx.arc(CENTER, CENTER, dynamicRadius, startAngle + 0.02, endAngle - 0.02);
      ctx.arc(CENTER, CENTER, INNER_RADIUS, endAngle - 0.02, startAngle + 0.02, true);
      ctx.closePath();
      ctx.fill();

      if (value > 0.5) {
        ctx.shadowColor = pitchClassColor(i);
        ctx.shadowBlur = 12 * value;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      ctx.restore();

      // Note label
      const labelAngle = startAngle + SEGMENT_ARC / 2;
      const labelX = CENTER + LABEL_RADIUS * Math.cos(labelAngle);
      const labelY = CENTER + LABEL_RADIUS * Math.sin(labelAngle);

      ctx.fillStyle = value > 0.3 ? LABEL_COLOR : '#9090b0';
      ctx.font = `${value > 0.5 ? 'bold ' : ''}11px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(NOTE_NAMES[i], labelX, labelY);
    }

    // Center circle
    ctx.fillStyle = '#080810';
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, INNER_RADIUS - 5, 0, 2 * Math.PI);
    ctx.fill();

    // Center label
    ctx.fillStyle = '#9090b0';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHROMA', CENTER, CENTER);
  }, [chromaValues]);

  return (
    <div className="flex items-center justify-center">
      <canvas
        ref={canvasRef}
        className="rounded-full"
        style={{ width: `${CANVAS_SIZE}px`, height: `${CANVAS_SIZE}px` }}
      />
    </div>
  );
}
