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
    <div className="tab-content">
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
    <div className="relative min-h-screen">
      <BackgroundCanvas />
      <TopBar />
      <div className="flex">
        <TabNav />
        <main className="flex-1 md:ml-56 pb-20 md:pb-4 pt-16 px-4 relative z-10">
          <ActivePanel />
        </main>
      </div>
    </div>
  );
}
