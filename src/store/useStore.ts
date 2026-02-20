import { create } from 'zustand';
import type {
  DetectedKey,
  DetectedNote,
  Modulation,
  StemData,
  StemType,
  TabName,
  EarTrainingMode,
  Beat,
} from '@/types/music';

interface HarmoniQState {
  // Audio/Playback
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  setIsPlaying: (v: boolean) => void;
  setCurrentTime: (v: number) => void;
  setDuration: (v: number) => void;

  // Analysis
  currentKey: DetectedKey | null;
  currentNote: DetectedNote | null;
  noteHistory: DetectedNote[];
  modulations: Modulation[];
  chromaValues: number[];
  setCurrentKey: (k: DetectedKey | null) => void;
  setCurrentNote: (n: DetectedNote | null) => void;
  addNoteToHistory: (n: DetectedNote) => void;
  setModulations: (m: Modulation[]) => void;
  setChromaValues: (v: number[]) => void;

  // Stems
  stems: StemData[];
  separating: boolean;
  separationProgress: number;
  separationStage: string;
  setStems: (s: StemData[]) => void;
  setSeparating: (v: boolean) => void;
  setSeparationProgress: (v: number) => void;
  setSeparationStage: (v: string) => void;
  updateStem: (type: StemType, partial: Partial<StemData>) => void;

  // Ear Training
  earTrainingMode: EarTrainingMode;
  targetNote: number | null;
  streak: number;
  score: number;
  setEarTrainingMode: (m: EarTrainingMode) => void;
  setTargetNote: (n: number | null) => void;
  incrementStreak: () => void;
  resetStreak: () => void;
  addScore: (pts: number) => void;

  // UI
  activeTab: TabName;
  micActive: boolean;
  uploadedFile: File | null;
  uploadedBuffer: AudioBuffer | null;
  setActiveTab: (t: TabName) => void;
  setMicActive: (v: boolean) => void;
  setUploadedFile: (f: File | null) => void;
  setUploadedBuffer: (b: AudioBuffer | null) => void;

  // Drums
  currentBeat: Beat | null;
  drumIsPlaying: boolean;
  bpm: number;
  currentStep: number;
  setCurrentBeat: (b: Beat | null) => void;
  setDrumIsPlaying: (v: boolean) => void;
  setBpm: (v: number) => void;
  setCurrentStep: (v: number) => void;
}

export const useStore = create<HarmoniQState>((set) => ({
  // Audio/Playback
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  setIsPlaying: (v) => set({ isPlaying: v }),
  setCurrentTime: (v) => set({ currentTime: v }),
  setDuration: (v) => set({ duration: v }),

  // Analysis
  currentKey: null,
  currentNote: null,
  noteHistory: [],
  modulations: [],
  chromaValues: new Array(12).fill(0),
  setCurrentKey: (k) => set({ currentKey: k }),
  setCurrentNote: (n) => set({ currentNote: n }),
  addNoteToHistory: (n) =>
    set((state) => ({
      noteHistory: [...state.noteHistory.slice(-199), n],
    })),
  setModulations: (m) => set({ modulations: m }),
  setChromaValues: (v) => set({ chromaValues: v }),

  // Stems
  stems: [],
  separating: false,
  separationProgress: 0,
  separationStage: '',
  setStems: (s) => set({ stems: s }),
  setSeparating: (v) => set({ separating: v }),
  setSeparationProgress: (v) => set({ separationProgress: v }),
  setSeparationStage: (v) => set({ separationStage: v }),
  updateStem: (type, partial) =>
    set((state) => ({
      stems: state.stems.map((s) =>
        s.type === type ? { ...s, ...partial } : s
      ),
    })),

  // Ear Training
  earTrainingMode: 'pitch',
  targetNote: null,
  streak: 0,
  score: 0,
  setEarTrainingMode: (m) => set({ earTrainingMode: m }),
  setTargetNote: (n) => set({ targetNote: n }),
  incrementStreak: () => set((state) => ({ streak: state.streak + 1 })),
  resetStreak: () => set({ streak: 0 }),
  addScore: (pts) => set((state) => ({ score: state.score + pts })),

  // UI
  activeTab: 'analyzer',
  micActive: false,
  uploadedFile: null,
  uploadedBuffer: null,
  setActiveTab: (t) => set({ activeTab: t }),
  setMicActive: (v) => set({ micActive: v }),
  setUploadedFile: (f) => set({ uploadedFile: f }),
  setUploadedBuffer: (b) => set({ uploadedBuffer: b }),

  // Drums
  currentBeat: null,
  drumIsPlaying: false,
  bpm: 120,
  currentStep: -1,
  setCurrentBeat: (b) => set({ currentBeat: b }),
  setDrumIsPlaying: (v) => set({ drumIsPlaying: v }),
  setBpm: (v) => set({ bpm: v }),
  setCurrentStep: (v) => set({ currentStep: v }),
}));
