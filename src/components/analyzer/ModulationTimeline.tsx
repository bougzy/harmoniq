'use client';

import { useMemo } from 'react';
import { useStore } from '@/store/useStore';

// ---------------------------------------------------------------------------
// Color palette for key sections
// ---------------------------------------------------------------------------

const SECTION_COLORS: readonly string[] = [
  '#7c3aed', // accent
  '#06b6d4', // cyan
  '#f59e0b', // gold
  '#22c55e', // green
  '#ef4444', // red
  '#ec4899', // pink
  '#8b5cf6', // violet
  '#14b8a6', // teal
  '#f97316', // orange
  '#6366f1', // indigo
] as const;

function getSectionColor(index: number): string {
  return SECTION_COLORS[index % SECTION_COLORS.length];
}

/**
 * Formats a timestamp in seconds to mm:ss.
 */
function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ModulationTimeline() {
  const modulations = useStore((s) => s.modulations);
  const duration = useStore((s) => s.duration);

  // Build sections from modulations
  const sections = useMemo(() => {
    if (duration <= 0) return [];

    if (modulations.length === 0) {
      return [
        {
          startTime: 0,
          endTime: duration,
          key: 'Unknown',
          color: SECTION_COLORS[0],
        },
      ];
    }

    const result: Array<{
      startTime: number;
      endTime: number;
      key: string;
      color: string;
    }> = [];

    // First section: from 0 to first modulation
    result.push({
      startTime: 0,
      endTime: modulations[0].timestamp,
      key: modulations[0].fromKey,
      color: getSectionColor(0),
    });

    // Middle sections
    for (let i = 0; i < modulations.length; i++) {
      const endTime =
        i < modulations.length - 1
          ? modulations[i + 1].timestamp
          : duration;

      result.push({
        startTime: modulations[i].timestamp,
        endTime,
        key: modulations[i].toKey,
        color: getSectionColor(i + 1),
      });
    }

    return result;
  }, [modulations, duration]);

  return (
    <div
      className="
        flex flex-col gap-3 p-5 rounded-xl
        bg-[#151525]/60 backdrop-blur-sm
        border border-[#1e1e35]
      "
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="font-body text-xs uppercase tracking-widest text-[#9090b0]">
          Key Timeline
        </span>
        {duration > 0 && (
          <span className="font-mono text-xs text-[#9090b0]">
            {formatTime(duration)}
          </span>
        )}
      </div>

      {modulations.length === 0 ? (
        <div className="flex items-center justify-center py-4">
          <span className="font-body text-sm text-[#9090b0]">
            No modulations detected
          </span>
        </div>
      ) : (
        <>
          {/* Timeline bar */}
          <div className="w-full h-6 rounded-md overflow-hidden flex bg-[#0f0f1a] border border-[#1e1e35]">
            {sections.map((section, index) => {
              const widthPercent =
                duration > 0
                  ? ((section.endTime - section.startTime) / duration) * 100
                  : 0;

              return (
                <div
                  key={`section-${index}`}
                  className="h-full flex items-center justify-center relative group"
                  style={{
                    width: `${widthPercent}%`,
                    backgroundColor: section.color,
                    opacity: 0.7,
                    minWidth: widthPercent > 3 ? undefined : '4px',
                  }}
                  title={`${section.key} (${formatTime(section.startTime)} - ${formatTime(section.endTime)})`}
                >
                  {widthPercent > 8 && (
                    <span className="font-mono text-[9px] text-white/90 truncate px-1">
                      {section.key}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Time markers */}
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] text-[#9090b0]">
              {formatTime(0)}
            </span>
            <span className="font-mono text-[10px] text-[#9090b0]">
              {formatTime(duration)}
            </span>
          </div>

          {/* Modulation list */}
          <div className="flex flex-col gap-2 mt-1">
            <span className="font-body text-xs text-[#9090b0]">
              Modulation Points
            </span>
            <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
              {modulations.map((mod, index) => (
                <div
                  key={`mod-${index}`}
                  className="
                    flex items-center gap-3 px-3 py-1.5 rounded-md
                    bg-[#0f0f1a] border border-[#1e1e35]
                  "
                >
                  {/* Color dot */}
                  <div
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: getSectionColor(index + 1) }}
                  />

                  {/* Timestamp */}
                  <span className="font-mono text-xs text-[#06b6d4] w-12 flex-shrink-0">
                    {formatTime(mod.timestamp)}
                  </span>

                  {/* From key */}
                  <span className="font-body text-xs text-[#9090b0]">
                    {mod.fromKey}
                  </span>

                  {/* Arrow */}
                  <span className="font-mono text-xs text-[#7c3aed]">
                    &rarr;
                  </span>

                  {/* To key */}
                  <span className="font-body text-xs text-[#f0f0ff]">
                    {mod.toKey}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
