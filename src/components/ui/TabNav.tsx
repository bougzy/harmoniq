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
import type { TabName } from '@/types/music';
import type { LucideIcon } from 'lucide-react';

interface TabDef {
  id: TabName;
  label: string;
  icon: LucideIcon;
}

const tabs: TabDef[] = [
  { id: 'analyzer', label: 'Analyzer', icon: AudioWaveform },
  { id: 'stems', label: 'Stems', icon: Layers },
  { id: 'piano', label: 'Piano', icon: Music2 },
  { id: 'drums', label: 'Drums', icon: Disc3 },
  { id: 'eartraining', label: 'Ear Training', icon: Brain },
  { id: 'library', label: 'Library', icon: FolderOpen },
];

export default function TabNav(): React.JSX.Element {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);

  return (
    <>
      {/* Mobile: Fixed bottom bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-surface/80 backdrop-blur-xl border-t border-border">
        <div className="flex items-center justify-around h-16 px-1">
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
                    relative p-1.5 rounded-lg transition-all duration-200
                    ${
                      isActive
                        ? 'bg-accent/20 shadow-[0_0_12px_rgba(124,58,237,0.3)]'
                        : ''
                    }
                  `}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-body leading-tight">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Desktop: Fixed left sidebar */}
      <nav className="hidden md:fixed md:top-14 md:left-0 md:bottom-0 md:flex flex-col w-56 bg-panel/60 backdrop-blur-md border-r border-border py-4 px-2 gap-1 overflow-y-auto z-40">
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
    </>
  );
}
