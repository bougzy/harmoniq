'use client';

import { useStore } from '@/store/useStore';

// ---------------------------------------------------------------------------
// Tuning meter helpers
// ---------------------------------------------------------------------------

/**
 * Maps cents (-50 to +50) to a horizontal position (0% to 100%).
 */
function centsToPercent(cents: number): number {
  const clamped = Math.max(-50, Math.min(50, cents));
  return ((clamped + 50) / 100) * 100;
}

/**
 * Returns a color based on how far from center (in-tune) the cents value is.
 * Center = green, edges = red/gold.
 */
function centsColor(cents: number): string {
  const abs = Math.abs(cents);
  if (abs < 5) return '#22c55e'; // green - in tune
  if (abs < 15) return '#84cc16'; // lime
  if (abs < 30) return '#f59e0b'; // gold
  return '#ef4444'; // red - very off
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function NoteDisplay(): JSX.Element {
  const currentNote = useStore((s) => s.currentNote);

  return (
    <div
      className="
        flex flex-col gap-3 p-5 rounded-xl
        bg-[#151525]/60 backdrop-blur-sm
        border border-[#1e1e35]
      "
    >
      {/* Header */}
      <span className="font-body text-xs uppercase tracking-widest text-[#9090b0]">
        Detected Note
      </span>

      {currentNote ? (
        <>
          {/* Note name + octave */}
          <div className="flex items-baseline gap-1">
            <span className="font-display text-4xl text-[#a855f7]">
              {currentNote.noteName}
            </span>
            <span className="font-display text-xl text-[#9090b0]">
              {currentNote.octave}
            </span>
          </div>

          {/* Solfege */}
          <span className="font-body text-sm text-[#f59e0b]">
            {currentNote.solfege}
          </span>

          {/* Frequency */}
          <span className="font-mono text-xs text-[#9090b0]">
            {currentNote.frequency.toFixed(1)} Hz
          </span>

          {/* Tuning meter */}
          <div className="flex flex-col gap-1.5 mt-1">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-[#9090b0]">
                -50c
              </span>
              <span className="font-mono text-[10px] text-[#9090b0]">
                {currentNote.cents > 0 ? '+' : ''}
                {currentNote.cents.toFixed(1)}c
              </span>
              <span className="font-mono text-[10px] text-[#9090b0]">
                +50c
              </span>
            </div>

            {/* Meter bar */}
            <div className="relative w-full h-3 rounded-full bg-[#0f0f1a] border border-[#1e1e35] overflow-hidden">
              {/* Gradient background */}
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background:
                    'linear-gradient(to right, #ef4444, #f59e0b, #22c55e, #f59e0b, #ef4444)',
                  opacity: 0.15,
                }}
              />

              {/* Center marker */}
              <div
                className="absolute top-0 bottom-0 w-px bg-[#22c55e]/50"
                style={{ left: '50%' }}
              />

              {/* Indicator dot */}
              <div
                className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full shadow-lg transition-all duration-100"
                style={{
                  left: `calc(${centsToPercent(currentNote.cents)}% - 5px)`,
                  backgroundColor: centsColor(currentNote.cents),
                  boxShadow: `0 0 8px ${centsColor(currentNote.cents)}`,
                }}
              />
            </div>

            {/* Flat / Sharp labels */}
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-[#f59e0b]">
                Flat
              </span>
              <span className="font-mono text-[10px] text-[#22c55e]">
                In Tune
              </span>
              <span className="font-mono text-[10px] text-[#ef4444]">
                Sharp
              </span>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <span className="font-display text-4xl text-[#1e1e35]">--</span>
          <span className="font-body text-sm text-[#9090b0] mt-2">
            Start the mic or upload a file to detect notes
          </span>
        </div>
      )}
    </div>
  );
}
