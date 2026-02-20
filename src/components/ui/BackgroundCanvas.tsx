'use client';

import React, { useEffect, useRef } from 'react';
import { useStore } from '@/store/useStore';

interface Particle {
  x: number;
  y: number;
  radius: number;
  color: string;
  vx: number;
  vy: number;
  alpha: number;
  alphaDir: number;
}

const PARTICLE_COUNT = 50;
const RING_COUNT = 12;

const ACCENT_PALETTE: string[] = [
  '#7c3aed', // accent
  '#a855f7', // accent-bright
  '#06b6d4', // cyan
  '#f59e0b', // gold
  '#6366f1', // indigo accent
  '#8b5cf6', // violet
];

function createParticle(width: number, height: number): Particle {
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    radius: 2 + Math.random() * 3,
    color: ACCENT_PALETTE[Math.floor(Math.random() * ACCENT_PALETTE.length)],
    vx: (Math.random() - 0.5) * 0.3,
    vy: (Math.random() - 0.5) * 0.3,
    alpha: 0.1 + Math.random() * 0.3,
    alphaDir: (Math.random() - 0.5) * 0.005,
  };
}

export default function BackgroundCanvas(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const frameRef = useRef<number>(0);

  const chromaValues = useStore((s) => s.chromaValues);
  const chromaRef = useRef<number[]>(chromaValues);

  // Keep chroma values in sync without re-running the effect
  useEffect(() => {
    chromaRef.current = chromaValues;
  }, [chromaValues]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    function resize(): void {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx!.scale(dpr, dpr);
    }

    resize();
    window.addEventListener('resize', resize);

    // Initialize particles
    const w = window.innerWidth;
    const h = window.innerHeight;
    particlesRef.current = Array.from({ length: PARTICLE_COUNT }, () =>
      createParticle(w, h)
    );

    let running = true;

    function animate(): void {
      if (!running || !ctx || !canvas) return;

      const width = window.innerWidth;
      const height = window.innerHeight;

      // Clear with void background
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#080810';
      ctx.fillRect(0, 0, width, height);

      // --- Draw chroma energy rings ---
      const cx = width / 2;
      const cy = height / 2;
      const maxRadius = Math.min(width, height) * 0.4;
      const chroma = chromaRef.current;

      for (let i = 0; i < RING_COUNT; i++) {
        const value = chroma[i] ?? 0;
        const baseRadius = (maxRadius / RING_COUNT) * (i + 1);
        // Pulse radius based on chroma energy
        const pulseRadius = baseRadius + value * 20;
        const alpha = 0.03 + value * 0.15;

        ctx.beginPath();
        ctx.arc(cx, cy, pulseRadius, 0, Math.PI * 2);
        ctx.strokeStyle = ACCENT_PALETTE[i % ACCENT_PALETTE.length];
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 1 + value * 2;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // --- Draw particles ---
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        // Update position
        p.x += p.vx;
        p.y += p.vy;

        // Oscillate alpha
        p.alpha += p.alphaDir;
        if (p.alpha > 0.5 || p.alpha < 0.05) {
          p.alphaDir *= -1;
        }

        // Wrap around edges
        if (p.x < -10) p.x = width + 10;
        if (p.x > width + 10) p.x = -10;
        if (p.y < -10) p.y = height + 10;
        if (p.y > height + 10) p.y = -10;

        // Draw particle
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      frameRef.current = requestAnimationFrame(animate);
    }

    frameRef.current = requestAnimationFrame(animate);

    return () => {
      running = false;
      cancelAnimationFrame(frameRef.current);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-0 pointer-events-none"
      aria-hidden="true"
    />
  );
}
