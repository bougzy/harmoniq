import { openDB, type IDBPDatabase } from 'idb';
import type { Beat, Project, RecordingMeta } from '@/types/music';

const DB_NAME = 'harmoniq';
const DB_VERSION = 1;

interface HarmoniQDB {
  projects: {
    key: string;
    value: Project;
  };
  beats: {
    key: string;
    value: Beat;
  };
  recordings: {
    key: string;
    value: RecordingMeta;
  };
  settings: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<HarmoniQDB>> | null = null;

function getDB(): Promise<IDBPDatabase<HarmoniQDB>> {
  if (!dbPromise) {
    dbPromise = openDB<HarmoniQDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('beats')) {
          db.createObjectStore('beats', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('recordings')) {
          db.createObjectStore('recordings', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      },
    });
  }
  return dbPromise;
}

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// ========== BEATS ==========

export async function saveBeat(beat: Beat): Promise<void> {
  // Save to IndexedDB
  const db = await getDB();
  await db.put('beats', beat);

  // Also sync to MongoDB
  try {
    await fetch('/api/beats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...beat, _id: beat.id }),
    });
  } catch (e) {
    console.warn('Failed to sync beat to MongoDB:', e);
  }
}

export async function loadBeats(): Promise<Beat[]> {
  // Try MongoDB first, fall back to IndexedDB
  try {
    const res = await fetch('/api/beats');
    if (res.ok) {
      const data = await res.json();
      if (data.beats && data.beats.length > 0) {
        return data.beats.map((b: Record<string, unknown>) => ({
          id: (b._id as string) || (b.id as string),
          name: b.name as string,
          bpm: b.bpm as number,
          steps: b.steps as boolean[][],
          trackNames: b.trackNames as string[],
          createdAt: b.createdAt as number,
        }));
      }
    }
  } catch (e) {
    console.warn('Failed to load beats from MongoDB, using IndexedDB:', e);
  }

  const db = await getDB();
  return db.getAll('beats');
}

export async function deleteBeat(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('beats', id);

  try {
    await fetch(`/api/beats?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    console.warn('Failed to delete beat from MongoDB:', e);
  }
}

// ========== RECORDINGS ==========

export async function saveRecording(recording: RecordingMeta): Promise<void> {
  const db = await getDB();
  await db.put('recordings', recording);
}

export async function saveRecordingToMongo(
  blob: Blob,
  name: string,
  source: string = 'mic',
  duration: number = 0
): Promise<void> {
  const formData = new FormData();
  formData.append('audio', blob, `${name}.webm`);
  formData.append('name', name);
  formData.append('source', source);
  formData.append('duration', duration.toString());

  try {
    await fetch('/api/recordings', {
      method: 'POST',
      body: formData,
    });
  } catch (e) {
    console.warn('Failed to save recording to MongoDB:', e);
  }
}

export async function loadRecordings(): Promise<RecordingMeta[]> {
  // Try MongoDB first
  try {
    const res = await fetch('/api/recordings');
    if (res.ok) {
      const data = await res.json();
      if (data.recordings && data.recordings.length > 0) {
        return data.recordings.map((r: Record<string, unknown>) => ({
          id: (r._id as string) || (r.id as string),
          name: r.name as string,
          duration: (r.duration as number) || 0,
          createdAt: r.createdAt as number,
          size: (r.size as number) || 0,
          source: r.source as string,
          type: r.type as string,
        }));
      }
    }
  } catch (e) {
    console.warn('Failed to load recordings from MongoDB, using IndexedDB:', e);
  }

  const db = await getDB();
  return db.getAll('recordings');
}

export async function deleteRecording(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('recordings', id);

  try {
    await fetch(`/api/recordings?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch (e) {
    console.warn('Failed to delete recording from MongoDB:', e);
  }
}

export async function downloadRecordingFromMongo(id: string): Promise<Blob | null> {
  try {
    const res = await fetch(`/api/audio?id=${encodeURIComponent(id)}`);
    if (res.ok) {
      return await res.blob();
    }
  } catch (e) {
    console.warn('Failed to download recording from MongoDB:', e);
  }
  return null;
}

// ========== PROJECTS ==========

export async function saveProject(project: Project): Promise<void> {
  const db = await getDB();
  await db.put('projects', project);

  try {
    await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...project, _id: project.id }),
    });
  } catch (e) {
    console.warn('Failed to sync project to MongoDB:', e);
  }
}

export async function loadProjects(): Promise<Project[]> {
  try {
    const res = await fetch('/api/projects');
    if (res.ok) {
      const data = await res.json();
      if (data.projects && data.projects.length > 0) {
        return data.projects.map((p: Record<string, unknown>) => ({
          id: (p._id as string) || (p.id as string),
          name: p.name as string,
          createdAt: p.createdAt as number,
          updatedAt: p.updatedAt as number,
          beats: (p.beats as string[]) || [],
          recordings: (p.recordings as string[]) || [],
        }));
      }
    }
  } catch (e) {
    console.warn('Failed to load projects from MongoDB:', e);
  }

  const db = await getDB();
  return db.getAll('projects');
}

// ========== AUDIO UPLOAD ==========

export async function uploadAudioToMongo(
  file: File,
  name?: string,
  source: string = 'upload'
): Promise<{ ok: boolean; id?: string }> {
  const formData = new FormData();
  formData.append('audio', file);
  formData.append('name', name || file.name);
  formData.append('source', source);

  try {
    const res = await fetch('/api/audio', {
      method: 'POST',
      body: formData,
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, id: data.audio?._id };
    }
  } catch (e) {
    console.warn('Failed to upload audio to MongoDB:', e);
  }
  return { ok: false };
}

// ========== SETTINGS ==========

export async function saveSetting(key: string, value: unknown): Promise<void> {
  const db = await getDB();
  await db.put('settings', value, key);
}

export async function loadSetting<T = unknown>(key: string): Promise<T | undefined> {
  const db = await getDB();
  return db.get('settings', key) as Promise<T | undefined>;
}
