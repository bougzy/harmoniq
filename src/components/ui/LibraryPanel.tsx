'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Trash2,
  Download,
  Play,
  Square,
  RefreshCw,
  Search,
  Music,
  Mic,
  Disc3,
  FolderOpen,
  Plus,
} from 'lucide-react';
import { useStore } from '@/store/useStore';
import type { Beat, Project } from '@/types/music';

/* ─────────────────────────── Constants ─────────────────────────── */

/** Voice colors for the mini grid preview (8 voices) */
const VOICE_COLORS: string[] = [
  '#ef4444', // red
  '#f59e0b', // amber
  '#22d3ee', // cyan light
  '#06b6d4', // cyan
  '#a855f7', // purple
  '#10b981', // green
  '#fbbf24', // gold
  '#c084fc', // violet
];

/** Source badge config */
const SOURCE_CONFIG: Record<string, { label: string; color: string; icon: 'mic' | 'upload' | 'drums' | 'stems' }> = {
  mic:    { label: 'Mic',    color: '#ef4444', icon: 'mic' },
  upload: { label: 'Upload', color: '#06b6d4', icon: 'upload' },
  drums:  { label: 'Drums',  color: '#f59e0b', icon: 'drums' },
  stems:  { label: 'Stems',  color: '#a855f7', icon: 'stems' },
};

/* ─────────────────────────── Types ─────────────────────────── */

interface RecordingFromAPI {
  _id: string;
  name: string;
  source?: string;
  duration: number;
  size: number;
  type?: string;
  createdAt: number;
}

interface BeatFromAPI {
  _id: string;
  id?: string;
  name: string;
  bpm: number;
  steps: boolean[][];
  trackNames: string[];
  createdAt: number;
}

interface ProjectFromAPI {
  _id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  beats: string[];
  recordings: string[];
}

/* ─────────────────────────── Utilities ─────────────────────────── */

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* ─────────────────────────── Sub-components ─────────────────────────── */

/** Mini grid preview: renders a tiny dot matrix for the beat's step grid */
function BeatMiniGrid({ steps }: { steps: boolean[][] }): React.JSX.Element {
  const rows = steps.length;
  const cols = rows > 0 ? steps[0].length : 0;

  return (
    <div
      className="grid gap-px"
      style={{
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gridTemplateRows: `repeat(${rows}, 1fr)`,
        width: `${Math.min(cols * 6, 96)}px`,
        height: `${rows * 6}px`,
      }}
    >
      {steps.map((row, ri) =>
        row.map((active, ci) => (
          <span
            key={`${ri}-${ci}`}
            className="rounded-[1px]"
            style={{
              width: '4px',
              height: '4px',
              backgroundColor: active
                ? VOICE_COLORS[ri % VOICE_COLORS.length]
                : '#1e1e35',
            }}
          />
        ))
      )}
    </div>
  );
}

/** Source icon mapper */
function SourceIcon({ source }: { source: string }): React.JSX.Element {
  switch (source) {
    case 'mic':
      return <Mic className="h-3 w-3" />;
    case 'drums':
      return <Disc3 className="h-3 w-3" />;
    case 'stems':
      return <Music className="h-3 w-3" />;
    default:
      return <Download className="h-3 w-3" />;
  }
}

/** Source badge */
function SourceBadge({ source }: { source: string }): React.JSX.Element {
  const config = SOURCE_CONFIG[source] || SOURCE_CONFIG.upload;
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium"
      style={{
        backgroundColor: `${config.color}20`,
        color: config.color,
        border: `1px solid ${config.color}30`,
      }}
    >
      <SourceIcon source={source} />
      {config.label}
    </span>
  );
}

/** Spinner */
function Spinner({ size = 'md' }: { size?: 'sm' | 'md' }): React.JSX.Element {
  const dim = size === 'sm' ? 'h-5 w-5' : 'h-8 w-8';
  return (
    <div
      className={`${dim} border-2 border-[#7c3aed] border-t-transparent rounded-full animate-spin`}
    />
  );
}

/** Section header */
function SectionHeader({
  title,
  count,
  icon,
}: {
  title: string;
  count: number;
  icon: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 mb-4">
      <span className="text-[#7c3aed]">{icon}</span>
      <h2 className="font-display text-lg text-[#e2e0ff]">{title}</h2>
      <span className="ml-auto px-2.5 py-0.5 rounded-full text-xs font-mono bg-[#7c3aed]/15 text-[#a78bfa] border border-[#7c3aed]/25">
        {count}
      </span>
    </div>
  );
}

/* ─────────────────────────── Main Component ─────────────────────────── */

export default function LibraryPanel(): React.JSX.Element {
  const setCurrentBeat = useStore((s) => s.setCurrentBeat);
  const setBpm = useStore((s) => s.setBpm);

  /* ── State ── */
  const [beats, setBeats] = useState<BeatFromAPI[]>([]);
  const [recordings, setRecordings] = useState<RecordingFromAPI[]>([]);
  const [projects, setProjects] = useState<ProjectFromAPI[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [refreshing, setRefreshing] = useState<boolean>(false);

  // Audio playback state
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  // New project dialog
  const [showNewProject, setShowNewProject] = useState<boolean>(false);
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [creatingProject, setCreatingProject] = useState<boolean>(false);

  /* ── Data fetching ── */
  const fetchData = useCallback(async () => {
    setError(null);
    try {
      const [beatsRes, recRes, projRes] = await Promise.all([
        fetch('/api/beats'),
        fetch('/api/recordings'),
        fetch('/api/projects'),
      ]);

      if (!beatsRes.ok) throw new Error(`Beats API returned ${beatsRes.status}`);
      if (!recRes.ok) throw new Error(`Recordings API returned ${recRes.status}`);
      if (!projRes.ok) throw new Error(`Projects API returned ${projRes.status}`);

      const [beatsData, recData, projData] = await Promise.all([
        beatsRes.json(),
        recRes.json(),
        projRes.json(),
      ]);

      setBeats(beatsData.beats || []);
      setRecordings(recData.recordings || []);
      setProjects(projData.projects || []);
    } catch (err) {
      console.error('[LibraryPanel] Failed to load data:', err);
      setError(err instanceof Error ? err.message : 'Failed to load library data');
    }
  }, []);

  const initialLoad = useCallback(async () => {
    setLoading(true);
    await fetchData();
    setLoading(false);
  }, [fetchData]);

  useEffect(() => {
    void initialLoad();
  }, [initialLoad]);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  /* ── Refresh ── */
  const handleRefresh = async (): Promise<void> => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  /* ── Beat actions ── */
  const handleLoadBeat = (beat: BeatFromAPI): void => {
    const storeBeat: Beat = {
      id: beat._id || beat.id || '',
      name: beat.name,
      bpm: beat.bpm,
      steps: beat.steps,
      trackNames: beat.trackNames,
      createdAt: beat.createdAt,
    };
    setCurrentBeat(storeBeat);
    setBpm(beat.bpm);
  };

  const handleDeleteBeat = async (id: string): Promise<void> => {
    try {
      const res = await fetch(`/api/beats?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setBeats((prev) => prev.filter((b) => b._id !== id));
    } catch (err) {
      console.error('[LibraryPanel] Failed to delete beat:', err);
    }
  };

  /* ── Recording actions ── */
  const fetchAudioBlob = async (id: string): Promise<Blob> => {
    const res = await fetch(`/api/audio?id=${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`Audio fetch failed: ${res.status}`);
    return res.blob();
  };

  const handlePlayRecording = async (rec: RecordingFromAPI): Promise<void> => {
    // If already playing this recording, stop it
    if (playingId === rec._id) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setPlayingId(null);
      return;
    }

    // Stop any currently playing audio
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }

    setLoadingAudioId(rec._id);
    try {
      const blob = await fetchAudioBlob(rec._id);
      const url = URL.createObjectURL(blob);
      blobUrlRef.current = url;

      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onended = () => {
        setPlayingId(null);
      };

      audio.onerror = () => {
        console.error('[LibraryPanel] Audio playback error');
        setPlayingId(null);
      };

      await audio.play();
      setPlayingId(rec._id);
    } catch (err) {
      console.error('[LibraryPanel] Failed to play recording:', err);
      setPlayingId(null);
    } finally {
      setLoadingAudioId(null);
    }
  };

  const handleDownloadRecording = async (rec: RecordingFromAPI): Promise<void> => {
    try {
      const blob = await fetchAudioBlob(rec._id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${rec.name || 'recording'}.webm`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('[LibraryPanel] Failed to download recording:', err);
    }
  };

  const handleDeleteRecording = async (id: string): Promise<void> => {
    // Stop if currently playing
    if (playingId === id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
    }
    try {
      const res = await fetch(`/api/recordings?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setRecordings((prev) => prev.filter((r) => r._id !== id));
    } catch (err) {
      console.error('[LibraryPanel] Failed to delete recording:', err);
    }
  };

  /* ── Project actions ── */
  const handleCreateProject = async (): Promise<void> => {
    const name = newProjectName.trim();
    if (!name) return;

    setCreatingProject(true);
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          beats: [],
          recordings: [],
        }),
      });
      if (!res.ok) throw new Error('Create project failed');
      const data = await res.json();
      if (data.project) {
        setProjects((prev) => [data.project, ...prev]);
      }
      setNewProjectName('');
      setShowNewProject(false);
    } catch (err) {
      console.error('[LibraryPanel] Failed to create project:', err);
    } finally {
      setCreatingProject(false);
    }
  };

  const handleDeleteProject = async (id: string): Promise<void> => {
    try {
      const res = await fetch(`/api/projects?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      setProjects((prev) => prev.filter((p) => p._id !== id));
    } catch (err) {
      console.error('[LibraryPanel] Failed to delete project:', err);
    }
  };

  /* ── Filtering ── */
  const query = searchQuery.toLowerCase().trim();
  const filteredBeats = query
    ? beats.filter((b) => b.name.toLowerCase().includes(query))
    : beats;
  const filteredRecordings = query
    ? recordings.filter((r) => r.name.toLowerCase().includes(query))
    : recordings;
  const filteredProjects = query
    ? projects.filter((p) => p.name.toLowerCase().includes(query))
    : projects;

  /* ── Loading state ── */
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3">
        <Spinner />
        <p className="text-sm font-body text-[#8a86b0]">Loading library...</p>
      </div>
    );
  }

  /* ── Render ── */
  return (
    <div className="flex flex-col gap-6 p-4 md:p-6 overflow-y-auto max-h-full">
      {/* ── Toolbar: Search + Refresh ── */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8a86b0]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search beats, recordings, projects..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl text-sm font-body
              bg-[#0f0f1a]/70 backdrop-blur-md border border-[#1e1e35]
              text-[#e2e0ff] placeholder-[#8a86b0]/60
              focus:outline-none focus:border-[#7c3aed]/50 focus:ring-1 focus:ring-[#7c3aed]/25
              transition-colors"
          />
        </div>
        <button
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-body
            bg-[#0f0f1a]/70 backdrop-blur-md border border-[#1e1e35]
            text-[#8a86b0] hover:text-[#e2e0ff] hover:border-[#7c3aed]/40
            disabled:opacity-50 transition-colors"
          title="Refresh library"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* ── Error banner ── */}
      {error && (
        <div className="flex items-center gap-3 p-3 rounded-xl bg-[#ef4444]/10 border border-[#ef4444]/25 text-[#ef4444] text-sm font-body">
          <span className="shrink-0">Failed to load data: {error}</span>
          <button
            onClick={() => void handleRefresh()}
            className="ml-auto text-xs underline hover:no-underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* ────────────────── SAVED BEATS ────────────────── */}
      <section>
        <SectionHeader
          title="Saved Beats"
          count={filteredBeats.length}
          icon={<Music className="h-5 w-5" />}
        />

        {filteredBeats.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 rounded-xl bg-[#0f0f1a]/50 backdrop-blur-md border border-[#1e1e35] border-dashed">
            <Music className="h-10 w-10 text-[#1e1e35] mb-3" />
            <p className="text-[#8a86b0] text-sm font-body text-center">
              {query
                ? 'No beats match your search.'
                : 'No saved beats yet. Create one in the Drums tab!'}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredBeats.map((beat) => (
              <div
                key={beat._id}
                className="group bg-[#0f0f1a]/70 backdrop-blur-md border border-[#1e1e35] rounded-xl p-4
                  flex flex-col gap-3 hover:border-[#7c3aed]/40 transition-colors"
              >
                {/* Top row: name + BPM + date */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-body font-semibold text-[#e2e0ff] text-sm truncate">
                      {beat.name}
                    </h3>
                    <span className="font-mono text-xs text-[#f59e0b]">
                      {beat.bpm} BPM
                    </span>
                  </div>
                  <span className="text-[10px] text-[#8a86b0] font-mono shrink-0">
                    {formatDate(beat.createdAt)}
                  </span>
                </div>

                {/* Mini grid preview */}
                {beat.steps && beat.steps.length > 0 && (
                  <div className="flex items-center justify-center py-1">
                    <BeatMiniGrid steps={beat.steps} />
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1e1e35]/60">
                  <button
                    onClick={() => handleLoadBeat(beat)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body
                      bg-[#7c3aed]/20 text-[#a78bfa] hover:bg-[#7c3aed]/30
                      transition-colors"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Load
                  </button>
                  <button
                    onClick={() => void handleDeleteBeat(beat._id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body
                      text-[#8a86b0] hover:text-[#ef4444] hover:bg-[#ef4444]/10
                      transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ────────────────── RECORDINGS ────────────────── */}
      <section>
        <SectionHeader
          title="Recordings"
          count={filteredRecordings.length}
          icon={<Mic className="h-5 w-5" />}
        />

        {filteredRecordings.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 rounded-xl bg-[#0f0f1a]/50 backdrop-blur-md border border-[#1e1e35] border-dashed">
            <Mic className="h-10 w-10 text-[#1e1e35] mb-3" />
            <p className="text-[#8a86b0] text-sm font-body text-center">
              {query
                ? 'No recordings match your search.'
                : 'No recordings yet. Use the Analyzer to capture audio!'}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredRecordings.map((rec) => {
              const isPlaying = playingId === rec._id;
              const isLoadingAudio = loadingAudioId === rec._id;

              return (
                <div
                  key={rec._id}
                  className="group bg-[#0f0f1a]/70 backdrop-blur-md border border-[#1e1e35] rounded-xl p-4
                    flex flex-col gap-3 hover:border-[#06b6d4]/40 transition-colors"
                >
                  {/* Info */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-body font-semibold text-[#e2e0ff] text-sm truncate">
                        {rec.name}
                      </h3>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {rec.source && <SourceBadge source={rec.source} />}
                        <span className="font-mono text-xs text-[#8a86b0]">
                          {formatDuration(rec.duration)}
                        </span>
                        <span className="text-[#1e1e35]">|</span>
                        <span className="font-mono text-xs text-[#8a86b0]">
                          {formatSize(rec.size)}
                        </span>
                      </div>
                    </div>
                    <span className="text-[10px] text-[#8a86b0] font-mono shrink-0">
                      {formatDate(rec.createdAt)}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1e1e35]/60">
                    <button
                      onClick={() => void handlePlayRecording(rec)}
                      disabled={isLoadingAudio}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body transition-colors ${
                        isPlaying
                          ? 'bg-[#ef4444]/20 text-[#ef4444] hover:bg-[#ef4444]/30'
                          : 'bg-[#10b981]/20 text-[#10b981] hover:bg-[#10b981]/30'
                      } disabled:opacity-50`}
                    >
                      {isLoadingAudio ? (
                        <Spinner size="sm" />
                      ) : isPlaying ? (
                        <>
                          <Square className="h-3.5 w-3.5" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          Play
                        </>
                      )}
                    </button>
                    <button
                      onClick={() => void handleDownloadRecording(rec)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body
                        bg-[#06b6d4]/20 text-[#06b6d4] hover:bg-[#06b6d4]/30
                        transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                    <button
                      onClick={() => void handleDeleteRecording(rec._id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body
                        text-[#8a86b0] hover:text-[#ef4444] hover:bg-[#ef4444]/10
                        transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ────────────────── PROJECTS ────────────────── */}
      <section>
        <div className="flex items-center gap-2 mb-4">
          <span className="text-[#7c3aed]">
            <FolderOpen className="h-5 w-5" />
          </span>
          <h2 className="font-display text-lg text-[#e2e0ff]">Projects</h2>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-[#7c3aed]/15 text-[#a78bfa] border border-[#7c3aed]/25">
            {filteredProjects.length}
          </span>
          <button
            onClick={() => setShowNewProject(true)}
            className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body
              bg-[#7c3aed]/20 text-[#a78bfa] hover:bg-[#7c3aed]/30
              transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </button>
        </div>

        {/* New project inline form */}
        {showNewProject && (
          <div className="mb-4 flex items-center gap-2 p-3 rounded-xl bg-[#0f0f1a]/70 backdrop-blur-md border border-[#7c3aed]/30">
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleCreateProject();
                if (e.key === 'Escape') {
                  setShowNewProject(false);
                  setNewProjectName('');
                }
              }}
              placeholder="Project name..."
              autoFocus
              className="flex-1 px-3 py-2 rounded-lg text-sm font-body
                bg-[#151525] border border-[#1e1e35]
                text-[#e2e0ff] placeholder-[#8a86b0]/60
                focus:outline-none focus:border-[#7c3aed]/50
                transition-colors"
            />
            <button
              onClick={() => void handleCreateProject()}
              disabled={!newProjectName.trim() || creatingProject}
              className="px-4 py-2 rounded-lg text-xs font-body font-medium
                bg-[#7c3aed] text-white hover:bg-[#6d28d9]
                disabled:opacity-50 transition-colors"
            >
              {creatingProject ? 'Creating...' : 'Create'}
            </button>
            <button
              onClick={() => {
                setShowNewProject(false);
                setNewProjectName('');
              }}
              className="px-3 py-2 rounded-lg text-xs font-body
                text-[#8a86b0] hover:text-[#e2e0ff] transition-colors"
            >
              Cancel
            </button>
          </div>
        )}

        {filteredProjects.length === 0 && !showNewProject ? (
          <div className="flex flex-col items-center justify-center py-10 rounded-xl bg-[#0f0f1a]/50 backdrop-blur-md border border-[#1e1e35] border-dashed">
            <FolderOpen className="h-10 w-10 text-[#1e1e35] mb-3" />
            <p className="text-[#8a86b0] text-sm font-body text-center">
              {query
                ? 'No projects match your search.'
                : 'No projects yet. Create one to organize your beats and recordings!'}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filteredProjects.map((project) => (
              <div
                key={project._id}
                className="group bg-[#0f0f1a]/70 backdrop-blur-md border border-[#1e1e35] rounded-xl p-4
                  flex flex-col gap-3 hover:border-[#f59e0b]/40 transition-colors"
              >
                {/* Project info */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-body font-semibold text-[#e2e0ff] text-sm truncate">
                      {project.name}
                    </h3>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#8a86b0]">
                        <Music className="h-3 w-3 text-[#7c3aed]" />
                        {project.beats?.length || 0} beats
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#8a86b0]">
                        <Mic className="h-3 w-3 text-[#06b6d4]" />
                        {project.recordings?.length || 0} recordings
                      </span>
                    </div>
                  </div>
                </div>

                {/* Dates */}
                <div className="flex items-center gap-3 text-[10px] font-mono text-[#8a86b0]/70">
                  <span>Created: {formatDate(project.createdAt)}</span>
                  <span>Updated: {formatDate(project.updatedAt)}</span>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1e1e35]/60">
                  <button
                    onClick={() => void handleDeleteProject(project._id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-body
                      text-[#8a86b0] hover:text-[#ef4444] hover:bg-[#ef4444]/10
                      transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
