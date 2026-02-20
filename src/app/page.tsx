'use client';

import dynamic from 'next/dynamic';
import { useStore } from '@/store/useStore';

const TopBar = dynamic(() => import('@/components/ui/TopBar'), { ssr: false });
const TabNav = dynamic(() => import('@/components/ui/TabNav'), { ssr: false });
const BackgroundCanvas = dynamic(() => import('@/components/ui/BackgroundCanvas'), { ssr: false });
const AnalyzerPanel = dynamic(() => import('@/components/analyzer/AnalyzerPanel'), { ssr: false });
const StemsPanel = dynamic(() => import('@/components/stems/StemsPanel'), { ssr: false });
const PianoPanel = dynamic(() => import('@/components/piano/PianoPanel'), { ssr: false });
const DrumsPanel = dynamic(() => import('@/components/drums/DrumsPanel'), { ssr: false });
const EarTrainingPanel = dynamic(() => import('@/components/eartraining/EarTrainingPanel'), { ssr: false });
const LibraryPanel = dynamic(() => import('@/components/ui/LibraryPanel'), { ssr: false });

function ActivePanel() {
  const activeTab = useStore((s) => s.activeTab);

  return (
    <div className="tab-content h-full">
      {activeTab === 'analyzer' && <AnalyzerPanel />}
      {activeTab === 'stems' && <StemsPanel />}
      {activeTab === 'piano' && <PianoPanel />}
      {activeTab === 'drums' && <DrumsPanel />}
      {activeTab === 'eartraining' && <EarTrainingPanel />}
      {activeTab === 'library' && <LibraryPanel />}
    </div>
  );
}

export default function Home() {
  return (
    <div className="relative flex flex-col h-[100dvh] overflow-hidden">
      <BackgroundCanvas />

      {/* Top bar */}
      <TopBar />

      {/* Content row: sidebar (desktop) + main panel */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Desktop sidebar */}
        <TabNav variant="sidebar" />

        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1.5 sm:px-3 md:px-4 py-1 sm:py-2 relative z-10">
          <ActivePanel />
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <TabNav variant="bottom" />
    </div>
  );
}
