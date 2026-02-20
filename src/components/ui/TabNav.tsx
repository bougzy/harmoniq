'use client';

import React from 'react';
import {
  AudioWaveform,
  Layers,
  Music2,
  Disc3,
  Brain,
  FolderOpen,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import { useViewport } from '@/lib/hooks/useViewport';
import type { TabName } from '@/types/music';
import type { LucideIcon } from 'lucide-react';

interface TabDef {
  id: TabName;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

const tabs: TabDef[] = [
  { id: 'analyzer', label: 'Analyzer', shortLabel: 'Analyze', icon: AudioWaveform },
  { id: 'stems', label: 'Stems', shortLabel: 'Stems', icon: Layers },
  { id: 'piano', label: 'Piano', shortLabel: 'Piano', icon: Music2 },
  { id: 'drums', label: 'Drums', shortLabel: 'Drums', icon: Disc3 },
  { id: 'eartraining', label: 'Ear Training', shortLabel: 'Ear', icon: Brain },
  { id: 'library', label: 'Library', shortLabel: 'Library', icon: FolderOpen },
];

interface TabNavProps {
  variant?: 'sidebar' | 'bottom';
}

export default function TabNav({ variant }: TabNavProps): React.JSX.Element | null {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const { isMobileLandscape } = useViewport();

  // Desktop sidebar
  if (variant === 'sidebar') {
    return (
      <nav className="hidden md:flex flex-col flex-shrink-0 w-48 lg:w-56 bg-panel/60 backdrop-blur-md border-r border-border py-3 px-2 gap-1 overflow-y-auto z-40">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`
                flex items-center gap-3 w-full px-3 py-2.5 rounded-lg
                font-body text-sm transition-all duration-200
                ${
                  isActive
                    ? 'bg-accent/20 text-accent-bright shadow-[0_0_16px_rgba(124,58,237,0.25)] border border-accent/30'
                    : 'text-text-secondary hover:text-text-primary hover:bg-border/30 border border-transparent'
                }
              `}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate">{tab.label}</span>
              {isActive && (
                <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent-bright shadow-[0_0_6px_rgba(168,85,247,0.6)]" />
              )}
            </button>
          );
        })}
      </nav>
    );
  }

  // Mobile bottom bar
  if (variant === 'bottom') {
    return (
      <nav className="md:hidden flex-shrink-0 z-50 bg-surface/80 backdrop-blur-xl border-t border-border safe-area-bottom">
        <div
          className="flex items-center justify-around px-0.5"
          style={{ height: isMobileLandscape ? '2.25rem' : '3.25rem' }}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`
                  flex flex-col items-center justify-center gap-0.5 w-full h-full
                  rounded-lg transition-all duration-200
                  ${
                    isActive
                      ? 'text-accent-bright'
                      : 'text-text-muted hover:text-text-secondary'
                  }
                `}
              >
                <div
                  className={`
                    relative rounded-lg transition-all duration-200
                    ${isMobileLandscape ? 'p-0.5' : 'p-1'}
                    ${
                      isActive
                        ? 'bg-accent/20 shadow-[0_0_12px_rgba(124,58,237,0.3)]'
                        : ''
                    }
                  `}
                >
                  <Icon className={isMobileLandscape ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
                </div>
                {!isMobileLandscape && (
                  <span className="text-[9px] font-body leading-tight">
                    {tab.shortLabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  return null;
}
