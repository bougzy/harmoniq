'use client';

import React from 'react';
import { Music, Mic, MicOff } from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useViewport } from '@/lib/hooks/useViewport';

export default function TopBar(): React.JSX.Element {
  const currentNote = useStore((s) => s.currentNote);
  const currentKey = useStore((s) => s.currentKey);
  const micActive = useStore((s) => s.micActive);
  const { isMobileLandscape, isMobile } = useViewport();

  return (
    <header className="flex-shrink-0 z-50 w-full bg-surface/70 backdrop-blur-xl border-b border-border safe-area-top">
      <div
        className="flex items-center justify-between px-2 sm:px-4 md:px-6"
        style={{ height: isMobileLandscape ? '2rem' : isMobile ? '2.75rem' : '3.5rem' }}
      >
        {/* Left: Logo */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Music className={`${isMobileLandscape ? 'h-3.5 w-3.5' : 'h-4 w-4 sm:h-5 sm:w-5'} text-accent-bright`} />
          <span
            className={`font-display font-bold text-accent-bright tracking-wide ${
              isMobileLandscape ? 'text-sm' : 'text-base sm:text-lg md:text-xl'
            }`}
          >
            HarmoniQ
          </span>
        </div>

        {/* Center: Live detected note - hide on small/landscape */}
        {!isMobileLandscape && (
          <div className="hidden sm:flex items-center gap-3 font-mono text-sm">
            {currentNote ? (
              <>
                <span className="text-xl md:text-2xl font-bold text-text-primary">
                  {currentNote.noteName}
                  <span className="text-sm md:text-base text-text-secondary">
                    {currentNote.octave}
                  </span>
                </span>
                <span className="text-text-muted">
                  {currentNote.frequency.toFixed(1)}
                  <span className="ml-0.5 text-xs">Hz</span>
                </span>
                <span
                  className={`text-xs px-1.5 py-0.5 rounded ${
                    Math.abs(currentNote.cents) < 10
                      ? 'text-emerald-400 bg-emerald-400/10'
                      : 'text-gold bg-gold/10'
                  }`}
                >
                  {currentNote.cents > 0 ? '+' : ''}
                  {currentNote.cents.toFixed(0)}c
                </span>
              </>
            ) : (
              <span className="text-xl md:text-2xl font-bold text-text-muted">--</span>
            )}
          </div>
        )}

        {/* Right: Key + mic indicator */}
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          {/* Detected key - hide on small screens and landscape */}
          {!isMobileLandscape && (
            <div className="hidden sm:flex items-center gap-2">
              {currentKey ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs sm:text-sm text-text-primary font-semibold">
                    {currentKey.root} {currentKey.type}
                  </span>
                  <div className="hidden md:flex items-center gap-1">
                    <div className="w-16 h-1.5 bg-border rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.round(currentKey.confidence * 100)}%`,
                          background:
                            currentKey.confidence > 0.7
                              ? '#a855f7'
                              : currentKey.confidence > 0.4
                                ? '#f59e0b'
                                : '#50506a',
                        }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-text-muted">
                      {Math.round(currentKey.confidence * 100)}%
                    </span>
                  </div>
                </div>
              ) : (
                <span className="font-mono text-xs sm:text-sm text-text-muted">
                  No key
                </span>
              )}
            </div>
          )}

          {/* Mic indicator */}
          <div className="flex items-center gap-1">
            {micActive ? (
              <Mic className={`${isMobileLandscape ? 'h-3 w-3' : 'h-4 w-4'} text-text-secondary`} />
            ) : (
              <MicOff className={`${isMobileLandscape ? 'h-3 w-3' : 'h-4 w-4'} text-text-muted`} />
            )}
            <span
              className={`rounded-full ${isMobileLandscape ? 'h-2 w-2' : 'h-2.5 w-2.5'} ${
                micActive
                  ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.6)] animate-pulse'
                  : 'bg-text-muted'
              }`}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
