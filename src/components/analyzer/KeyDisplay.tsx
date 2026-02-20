'use client';

import { useStore } from '@/store/useStore';

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function KeyDisplay(): JSX.Element {
  const currentKey = useStore((s) => s.currentKey);
  const modulations = useStore((s) => s.modulations);

  const confidencePercent = currentKey
    ? Math.max(0, Math.min(100, currentKey.confidence * 100))
    : 0;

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
        Detected Key
      </span>

      {currentKey ? (
        <>
          {/* Key name */}
          <span className="font-display text-3xl text-[#f0f0ff]">
            {currentKey.root}{' '}
            <span className="text-[#a855f7] capitalize">{currentKey.type}</span>
          </span>

          {/* Confidence bar */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="font-body text-xs text-[#9090b0]">
                Confidence
              </span>
              <span className="font-mono text-xs text-[#9090b0]">
                {confidencePercent.toFixed(0)}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#0f0f1a] border border-[#1e1e35] overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${confidencePercent}%`,
                  background: 'linear-gradient(to right, #7c3aed, #a855f7)',
                }}
              />
            </div>
          </div>

          {/* Relative key */}
          <div className="flex items-center gap-2">
            <span className="font-body text-xs text-[#9090b0]">Relative:</span>
            <span className="font-body text-sm text-[#06b6d4]">
              {currentKey.relativeKey}
            </span>
          </div>

          {/* Modulation count */}
          <div className="flex items-center gap-2 mt-1">
            <span className="font-body text-xs text-[#9090b0]">
              Modulations:
            </span>
            <span
              className={`
                font-mono text-sm
                ${modulations.length > 0 ? 'text-[#f59e0b]' : 'text-[#9090b0]'}
              `}
            >
              {modulations.length}
            </span>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <span className="font-display text-3xl text-[#1e1e35]">--</span>
          <span className="font-body text-sm text-[#9090b0] mt-2">
            Upload an audio file to detect the key
          </span>
        </div>
      )}
    </div>
  );
}
