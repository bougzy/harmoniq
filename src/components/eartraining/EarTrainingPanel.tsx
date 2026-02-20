'use client';

import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Play, RotateCcw, Trophy, Flame, Volume2, Mic, MicOff } from 'lucide-react';
import { pianoSynth } from '@/lib/instruments/pianoSynth';
import { useStore } from '@/store/useStore';
import { NOTE_NAMES } from '@/lib/theory/musicTheory';

/* ------------------------------------------------------------------ */
/*  TYPES                                                              */
/* ------------------------------------------------------------------ */

type ExerciseMode = 'pitch' | 'intervals' | 'chords' | 'scales' | 'solfege';
type Difficulty = 'easy' | 'medium' | 'hard';

interface QuestionState {
  /** Whether the user has submitted an answer for the current question */
  answered: boolean;
  /** Whether the submitted answer was correct */
  correct: boolean;
  /** The correct answer string (for display when incorrect) */
  correctAnswer: string;
  /** Optional mnemonic / explanation text */
  mnemonic: string;
}

/* ------------------------------------------------------------------ */
/*  CONSTANTS                                                          */
/* ------------------------------------------------------------------ */

const MODES: { key: ExerciseMode; label: string }[] = [
  { key: 'pitch', label: 'Pitch Match' },
  { key: 'intervals', label: 'Intervals' },
  { key: 'chords', label: 'Chord Quality' },
  { key: 'scales', label: 'Scale Type' },
  { key: 'solfege', label: 'Solfege' },
];

const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

/** Semitone offsets for chord types built on a root MIDI note. */
const CHORD_TYPES: Record<string, number[]> = {
  Major: [0, 4, 7],
  Minor: [0, 3, 7],
  Diminished: [0, 3, 6],
  Augmented: [0, 4, 8],
};

const ALL_CHORD_NAMES = Object.keys(CHORD_TYPES);

/** Scale definitions: name -> array of semitone offsets from root (ascending + octave). */
const SCALE_DEFS: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11, 12],
  minor: [0, 2, 3, 5, 7, 8, 10, 12],
  dorian: [0, 2, 3, 5, 7, 9, 10, 12],
  phrygian: [0, 1, 3, 5, 7, 8, 10, 12],
  lydian: [0, 2, 4, 6, 7, 9, 11, 12],
  mixolydian: [0, 2, 4, 5, 7, 9, 10, 12],
};

const ALL_SCALE_NAMES = Object.keys(SCALE_DEFS);

const SOLFEGE_SYLLABLES = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'] as const;

/** Degree -> semitone offset from the root (major scale). */
const SOLFEGE_SEMITONES: Record<string, number> = {
  Do: 0,
  Re: 2,
  Mi: 4,
  Fa: 5,
  Sol: 7,
  La: 9,
  Si: 11,
};

const INTERVAL_MNEMONICS: Record<number, { name: string; song: string }> = {
  0: { name: 'Unison', song: '' },
  1: { name: 'minor 2nd', song: 'Jaws theme' },
  2: { name: 'Major 2nd', song: 'Happy Birthday' },
  3: { name: 'minor 3rd', song: 'Greensleeves' },
  4: { name: 'Major 3rd', song: 'Oh When the Saints' },
  5: { name: 'Perfect 4th', song: 'Here Comes the Bride' },
  6: { name: 'Tritone', song: 'The Simpsons' },
  7: { name: 'Perfect 5th', song: 'Star Wars' },
  8: { name: 'minor 6th', song: 'The Entertainer' },
  9: { name: 'Major 6th', song: 'My Bonnie' },
  10: { name: 'minor 7th', song: 'Somewhere (West Side Story)' },
  11: { name: 'Major 7th', song: 'Take On Me' },
  12: { name: 'Octave', song: 'Somewhere Over the Rainbow' },
};

/** Chord difficulty: easy=2, medium=3, hard=4 */
const CHORD_CHOICE_COUNT: Record<Difficulty, number> = { easy: 2, medium: 3, hard: 4 };
/** Scale difficulty: easy=2, medium=4, hard=6 */
const SCALE_CHOICE_COUNT: Record<Difficulty, number> = { easy: 2, medium: 4, hard: 6 };
/** Interval difficulty: easy=3, medium=5, hard=7 */
const INTERVAL_CHOICE_COUNT: Record<Difficulty, number> = { easy: 3, medium: 5, hard: 7 };

/* ------------------------------------------------------------------ */
/*  HELPERS                                                            */
/* ------------------------------------------------------------------ */

/** Convert a MIDI note number to its note name (e.g. 60 -> "C4"). */
function midiToNoteName(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const noteIndex = midi % 12;
  return `${NOTE_NAMES[noteIndex]}${octave}`;
}

/** Return a random integer in [min, max]. */
function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** Fisher-Yates shuffle (returns a new array). */
function shuffle<T>(arr: readonly T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Pick `count` random items from `pool` that always includes `mustInclude`.
 * Returns a shuffled array.
 */
function pickChoices<T>(pool: readonly T[], mustInclude: T, count: number): T[] {
  const clamped = Math.min(count, pool.length);
  const others = pool.filter((x) => x !== mustInclude);
  const shuffled = shuffle(others);
  const picked = shuffled.slice(0, clamped - 1);
  return shuffle([mustInclude, ...picked]);
}

/* ------------------------------------------------------------------ */
/*  COMPONENT                                                          */
/* ------------------------------------------------------------------ */

export default function EarTrainingPanel(): React.ReactElement {
  /* ---- store ---- */
  const addScore = useStore((s) => s.addScore);
  const incrementStreak = useStore((s) => s.incrementStreak);
  const resetStreak = useStore((s) => s.resetStreak);
  const streak = useStore((s) => s.streak);
  const score = useStore((s) => s.score);
  const micActive = useStore((s) => s.micActive);

  /* ---- local state ---- */
  const [mode, setMode] = useState<ExerciseMode>('pitch');
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  const [questionState, setQuestionState] = useState<QuestionState>({
    answered: false,
    correct: false,
    correctAnswer: '',
    mnemonic: '',
  });

  /** Fade-in animation key: incremented each time feedback appears. */
  const [feedbackKey, setFeedbackKey] = useState(0);

  // Pitch Match
  const [targetMidi, setTargetMidi] = useState<number>(60);
  const [detectedNote, setDetectedNote] = useState<string>('--');
  const [pitchMatch, setPitchMatch] = useState<boolean | null>(null);

  // Intervals
  const [intervalSemitones, setIntervalSemitones] = useState<number>(0);
  const [intervalChoices, setIntervalChoices] = useState<string[]>([]);

  // Chords
  const [chordType, setChordType] = useState<string>('Major');
  const [chordChoices, setChordChoices] = useState<string[]>([]);
  const [chordRoot, setChordRoot] = useState<number>(48);

  // Scales
  const [scaleType, setScaleType] = useState<string>('major');
  const [scaleChoices, setScaleChoices] = useState<string[]>([]);
  const [scaleRoot, setScaleRoot] = useState<number>(48);

  // Solfege
  const [solfegeAnswer, setSolfegeAnswer] = useState<string>('Do');
  const [solfegeChoices, setSolfegeChoices] = useState<string[]>([]);
  const [solfegeRoot, setSolfegeRoot] = useState<number>(48);

  // Pitch detection via polling
  const pitchIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Track which choice the user clicked (for red highlight on wrong answer)
  const [userChoice, setUserChoice] = useState<string | null>(null);

  /* ---- helpers: scoring ---- */

  const awardPoints = useCallback(() => {
    const bonus = streak * 2;
    addScore(10 + bonus);
    incrementStreak();
  }, [streak, addScore, incrementStreak]);

  const penalise = useCallback(() => {
    resetStreak();
  }, [resetStreak]);

  /* ================================================================ */
  /*  NOTE PLAY HELPERS                                                */
  /* ================================================================ */

  /** Play a single note and schedule noteOff after `durationMs` milliseconds. */
  const playNote = useCallback((midi: number, velocity = 0.7, durationMs = 1000) => {
    pianoSynth.noteOn(midi, velocity);
    setTimeout(() => {
      pianoSynth.noteOff(midi);
    }, durationMs);
  }, []);

  /** Play root then second note with 600ms delay, each for 1s. */
  const playTwoNotes = useCallback(
    (root: number, second: number, velocity = 0.7) => {
      playNote(root, velocity, 1000);
      setTimeout(() => {
        playNote(second, velocity, 1000);
      }, 600);
    },
    [playNote],
  );

  /* ================================================================ */
  /*  QUESTION GENERATORS                                              */
  /* ================================================================ */

  /** Generate a new Pitch Match question. */
  const generatePitch = useCallback(() => {
    const midi = randInt(48, 72); // C3 (48) to C5 (72)
    setTargetMidi(midi);
    setDetectedNote('--');
    setPitchMatch(null);
    setUserChoice(null);
    setQuestionState({
      answered: false,
      correct: false,
      correctAnswer: midiToNoteName(midi),
      mnemonic: '',
    });
    // Play the target note for 1 second
    playNote(midi, 0.7, 1000);
  }, [playNote]);

  /** Generate a new Interval question. */
  const generateInterval = useCallback(() => {
    const root = 60; // C4
    const semi = randInt(1, 12);
    setIntervalSemitones(semi);
    setUserChoice(null);

    const correctName = INTERVAL_MNEMONICS[semi].name;
    const allNames = Array.from({ length: 12 }, (_, i) => INTERVAL_MNEMONICS[i + 1].name);
    const count = Math.min(INTERVAL_CHOICE_COUNT[difficulty], allNames.length);
    setIntervalChoices(pickChoices(allNames, correctName, count));

    setQuestionState({
      answered: false,
      correct: false,
      correctAnswer: correctName,
      mnemonic: INTERVAL_MNEMONICS[semi].song,
    });

    // Play root then interval note
    playTwoNotes(root, root + semi);
  }, [difficulty, playTwoNotes]);

  /** Generate a new Chord Quality question. */
  const generateChord = useCallback(() => {
    const root = randInt(48, 67); // C3 to G4
    setUserChoice(null);

    // Build pool based on difficulty
    let pool: string[];
    if (difficulty === 'easy') {
      pool = ['Major', 'Minor'];
    } else if (difficulty === 'medium') {
      pool = ['Major', 'Minor', 'Diminished'];
    } else {
      pool = ALL_CHORD_NAMES; // all 4
    }

    const chosen = pool[randInt(0, pool.length - 1)];
    setChordType(chosen);
    setChordRoot(root);

    const count = Math.min(CHORD_CHOICE_COUNT[difficulty], pool.length);
    setChordChoices(pickChoices(pool, chosen, count));

    setQuestionState({
      answered: false,
      correct: false,
      correctAnswer: chosen,
      mnemonic: '',
    });

    const offsets = CHORD_TYPES[chosen];
    const midiNotes = offsets.map((o) => root + o);
    pianoSynth.playChord(midiNotes, 0.7);

    // Schedule noteOff for chord notes after 2 seconds
    setTimeout(() => {
      midiNotes.forEach((m) => pianoSynth.noteOff(m));
    }, 2000);
  }, [difficulty]);

  /** Generate a new Scale Type question. */
  const generateScale = useCallback(() => {
    const root = randInt(48, 60); // C3 to C4
    setUserChoice(null);

    // Build pool based on difficulty
    let pool: string[];
    if (difficulty === 'easy') {
      pool = ['major', 'minor'];
    } else if (difficulty === 'medium') {
      pool = ['major', 'minor', 'dorian', 'phrygian'];
    } else {
      pool = ALL_SCALE_NAMES; // all 6
    }

    const chosen = pool[randInt(0, pool.length - 1)];
    setScaleType(chosen);
    setScaleRoot(root);

    const count = Math.min(SCALE_CHOICE_COUNT[difficulty], pool.length);
    setScaleChoices(pickChoices(pool, chosen, count));

    setQuestionState({
      answered: false,
      correct: false,
      correctAnswer: chosen,
      mnemonic: '',
    });

    const offsets = SCALE_DEFS[chosen];
    const midiNotes = offsets.map((o) => root + o);
    pianoSynth.playSequence(midiNotes, 0.3);
  }, [difficulty]);

  /** Generate a new Solfege question. */
  const generateSolfege = useCallback(() => {
    const root = randInt(48, 60);
    const idx = randInt(0, SOLFEGE_SYLLABLES.length - 1);
    const answer = SOLFEGE_SYLLABLES[idx];
    setSolfegeAnswer(answer);
    setSolfegeRoot(root);
    setSolfegeChoices(shuffle([...SOLFEGE_SYLLABLES]));
    setUserChoice(null);

    setQuestionState({
      answered: false,
      correct: false,
      correctAnswer: answer,
      mnemonic: '',
    });

    // Play root then the scale degree
    playTwoNotes(root, root + SOLFEGE_SEMITONES[answer]);
  }, [playTwoNotes]);

  /* ---- unified generate ---- */

  const generateQuestion = useCallback(() => {
    switch (mode) {
      case 'pitch':
        generatePitch();
        break;
      case 'intervals':
        generateInterval();
        break;
      case 'chords':
        generateChord();
        break;
      case 'scales':
        generateScale();
        break;
      case 'solfege':
        generateSolfege();
        break;
    }
  }, [mode, generatePitch, generateInterval, generateChord, generateScale, generateSolfege]);

  /* ---- auto-generate on mode / difficulty change ---- */
  const initialised = useRef(false);
  useEffect(() => {
    if (!initialised.current) {
      initialised.current = true;
      generateQuestion();
      return;
    }
    generateQuestion();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, difficulty]);

  /* ================================================================ */
  /*  ANSWER HANDLERS                                                  */
  /* ================================================================ */

  const handleAnswer = useCallback(
    (userAnswer: string, correctAnswer: string, mnemonic = '') => {
      if (questionState.answered) return; // prevent double-answer

      setUserChoice(userAnswer);
      const isCorrect = userAnswer === correctAnswer;
      setQuestionState({ answered: true, correct: isCorrect, correctAnswer, mnemonic });
      setFeedbackKey((k) => k + 1);

      if (isCorrect) {
        awardPoints();
      } else {
        penalise();
      }
    },
    [questionState.answered, awardPoints, penalise],
  );

  /* ---- Pitch Match: mic-based detection ---- */
  useEffect(() => {
    if (mode !== 'pitch' || !micActive) {
      if (pitchIntervalRef.current) {
        clearInterval(pitchIntervalRef.current);
        pitchIntervalRef.current = null;
      }
      return;
    }

    // Poll the store's currentNote every 200ms
    pitchIntervalRef.current = setInterval(() => {
      if (questionState.answered) return;

      const currentNote = useStore.getState().currentNote;
      if (currentNote == null || currentNote.frequency <= 0) return;

      // Convert frequency to MIDI
      const detectedMidi = Math.round(12 * Math.log2(currentNote.frequency / 440) + 69);
      const noteName = midiToNoteName(detectedMidi);
      setDetectedNote(noteName);

      const diff = Math.abs(detectedMidi - targetMidi);
      if (diff <= 1) {
        setPitchMatch(true);
        setQuestionState({
          answered: true,
          correct: true,
          correctAnswer: midiToNoteName(targetMidi),
          mnemonic: '',
        });
        setFeedbackKey((k) => k + 1);
        awardPoints();
      } else {
        setPitchMatch(false);
      }
    }, 200);

    return () => {
      if (pitchIntervalRef.current) {
        clearInterval(pitchIntervalRef.current);
        pitchIntervalRef.current = null;
      }
    };
  }, [mode, micActive, targetMidi, questionState.answered, awardPoints]);

  /* ================================================================ */
  /*  REPLAY HANDLERS                                                  */
  /* ================================================================ */

  const handleReplay = useCallback(() => {
    switch (mode) {
      case 'pitch':
        playNote(targetMidi, 0.7, 1000);
        break;
      case 'intervals':
        playTwoNotes(60, 60 + intervalSemitones);
        break;
      case 'chords': {
        const offsets = CHORD_TYPES[chordType];
        const midiNotes = offsets.map((o) => chordRoot + o);
        pianoSynth.playChord(midiNotes, 0.7);
        setTimeout(() => {
          midiNotes.forEach((m) => pianoSynth.noteOff(m));
        }, 2000);
        break;
      }
      case 'scales': {
        const offsets = SCALE_DEFS[scaleType];
        pianoSynth.playSequence(
          offsets.map((o) => scaleRoot + o),
          0.3,
        );
        break;
      }
      case 'solfege':
        playTwoNotes(solfegeRoot, solfegeRoot + SOLFEGE_SEMITONES[solfegeAnswer]);
        break;
    }
  }, [
    mode,
    targetMidi,
    intervalSemitones,
    chordType,
    chordRoot,
    scaleType,
    scaleRoot,
    solfegeRoot,
    solfegeAnswer,
    playNote,
    playTwoNotes,
  ]);

  /* ---- Play an interval from the reference table ---- */
  const playReferenceInterval = useCallback(
    (semitones: number) => {
      const root = 60;
      playTwoNotes(root, root + semitones);
    },
    [playTwoNotes],
  );

  /* ================================================================ */
  /*  RENDER HELPERS                                                   */
  /* ================================================================ */

  /** Feedback banner shown after answering with animation. */
  const renderFeedback = (): React.ReactNode => {
    if (!questionState.answered) return null;

    return (
      <div
        key={feedbackKey}
        className={`animate-feedback mt-4 rounded-lg border px-4 py-3 text-center font-body text-sm ${
          questionState.correct
            ? 'border-[#10b981]/40 bg-[#10b981]/10 text-[#10b981]'
            : 'border-[#ef4444]/40 bg-[#ef4444]/10 text-[#ef4444]'
        }`}
        style={{
          animation: 'feedbackPop 0.35s cubic-bezier(0.34, 1.56, 0.64, 1) forwards',
        }}
      >
        <span
          className="mr-2 inline-block text-2xl font-bold"
          style={{
            animation: questionState.correct
              ? 'checkPulse 0.5s ease-out'
              : 'shakeFail 0.4s ease-out',
          }}
        >
          {questionState.correct ? '\u2713' : '\u2717'}
        </span>
        {questionState.correct ? (
          <span className="font-semibold">Correct!</span>
        ) : (
          <>
            Incorrect. The answer was{' '}
            <span className="font-semibold text-[#f0f0ff]">{questionState.correctAnswer}</span>.
          </>
        )}
        {questionState.mnemonic && (
          <div className="mt-1 text-xs text-[#9090b0]">
            Song reference:{' '}
            <span className="italic text-[#a855f7]">{questionState.mnemonic}</span>
          </div>
        )}
      </div>
    );
  };

  /**
   * Render a grid of choice buttons. Reused across intervals, chords, scales, solfege.
   */
  const renderChoiceButtons = (
    choices: string[],
    correctAnswer: string,
    mnemonic: string,
    capitalize = false,
  ): React.ReactNode => (
    <div className="flex flex-wrap justify-center gap-2">
      {choices.map((name) => {
        const isCorrectChoice = name === correctAnswer;
        const isUserWrong = questionState.answered && userChoice === name && !isCorrectChoice;
        return (
          <button
            key={name}
            disabled={questionState.answered}
            onClick={() => handleAnswer(name, correctAnswer, mnemonic)}
            className={`rounded-lg border px-5 py-2.5 font-body text-sm font-medium transition-all duration-200 ${
              capitalize ? 'capitalize' : ''
            } ${
              questionState.answered
                ? isCorrectChoice
                  ? 'border-[#10b981]/60 bg-[#10b981]/20 text-[#10b981] shadow-[0_0_12px_rgba(16,185,129,0.15)]'
                  : isUserWrong
                    ? 'border-[#ef4444]/60 bg-[#ef4444]/20 text-[#ef4444] shadow-[0_0_12px_rgba(239,68,68,0.15)]'
                    : 'border-[#1e1e35] bg-[#0f0f1a] text-[#50506a]'
                : 'border-[#1e1e35] bg-[#151525] text-[#f0f0ff] hover:border-[#7c3aed] hover:bg-[#7c3aed]/10 hover:shadow-[0_0_12px_rgba(124,58,237,0.1)]'
            } disabled:cursor-not-allowed`}
          >
            {name}
          </button>
        );
      })}
    </div>
  );

  /* ---------------------------------------------------------------- */
  /*  MODE-SPECIFIC PANELS                                             */
  /* ---------------------------------------------------------------- */

  const renderPitchMatch = (): React.ReactNode => (
    <div className="flex flex-col items-center gap-6">
      {/* Target note */}
      <div className="text-center">
        <p className="mb-1 font-body text-sm text-[#9090b0]">Target Note</p>
        <p className="font-display text-6xl font-bold tracking-tight text-[#a855f7] drop-shadow-[0_0_20px_rgba(168,85,247,0.3)]">
          {midiToNoteName(targetMidi)}
        </p>
      </div>

      {/* Detected note */}
      <div className="text-center">
        <p className="mb-1 font-body text-sm text-[#9090b0]">
          {micActive ? 'Detected Note' : 'Microphone Off'}
        </p>
        <p
          className={`font-display text-5xl font-bold transition-colors duration-300 ${
            pitchMatch === true
              ? 'text-[#10b981] drop-shadow-[0_0_16px_rgba(16,185,129,0.4)]'
              : pitchMatch === false
                ? 'text-[#ef4444] drop-shadow-[0_0_16px_rgba(239,68,68,0.3)]'
                : 'text-[#50506a]'
          }`}
        >
          {detectedNote}
        </p>
      </div>

      {/* Mic status hint */}
      {!micActive && (
        <div className="flex items-center gap-2 rounded-lg border border-[#1e1e35] bg-[#0f0f1a] px-4 py-2.5">
          <MicOff className="h-4 w-4 text-[#50506a]" />
          <p className="font-body text-xs text-[#9090b0]">
            Enable your microphone to use pitch detection.
          </p>
        </div>
      )}

      {micActive && !questionState.answered && (
        <div className="flex items-center gap-2 rounded-lg border border-[#7c3aed]/30 bg-[#7c3aed]/5 px-4 py-2.5">
          <Mic className="h-4 w-4 animate-pulse text-[#7c3aed]" />
          <p className="font-body text-xs text-[#9090b0]">Listening... sing or play the note</p>
        </div>
      )}

      {/* Visual bar comparing target vs detected */}
      <div className="flex w-full max-w-xs items-center justify-between gap-4">
        <div className="flex flex-1 flex-col items-center rounded-lg border border-[#1e1e35] bg-[#0f0f1a] p-3">
          <span className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[#50506a]">
            Target
          </span>
          <span className="font-display text-lg text-[#a855f7]">
            {midiToNoteName(targetMidi)}
          </span>
        </div>
        <span className="font-body text-lg text-[#50506a]">vs</span>
        <div
          className={`flex flex-1 flex-col items-center rounded-lg border p-3 transition-all duration-300 ${
            pitchMatch === true
              ? 'border-[#10b981]/40 bg-[#10b981]/10'
              : pitchMatch === false
                ? 'border-[#ef4444]/40 bg-[#ef4444]/10'
                : 'border-[#1e1e35] bg-[#0f0f1a]'
          }`}
        >
          <span className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[#50506a]">
            Detected
          </span>
          <span
            className={`font-display text-lg transition-colors duration-300 ${
              pitchMatch === true
                ? 'text-[#10b981]'
                : pitchMatch === false
                  ? 'text-[#ef4444]'
                  : 'text-[#50506a]'
            }`}
          >
            {detectedNote}
          </span>
        </div>
      </div>

      {renderFeedback()}
    </div>
  );

  const renderIntervals = (): React.ReactNode => (
    <div className="flex flex-col items-center gap-5">
      <p className="font-body text-sm text-[#9090b0]">Identify the interval played</p>
      {renderChoiceButtons(
        intervalChoices,
        INTERVAL_MNEMONICS[intervalSemitones]?.name ?? '',
        INTERVAL_MNEMONICS[intervalSemitones]?.song ?? '',
      )}
      {renderFeedback()}
    </div>
  );

  const renderChords = (): React.ReactNode => (
    <div className="flex flex-col items-center gap-5">
      <p className="font-body text-sm text-[#9090b0]">Identify the chord quality</p>
      {renderChoiceButtons(chordChoices, chordType, '')}
      {renderFeedback()}
    </div>
  );

  const renderScales = (): React.ReactNode => (
    <div className="flex flex-col items-center gap-5">
      <p className="font-body text-sm text-[#9090b0]">Identify the scale type</p>
      {renderChoiceButtons(scaleChoices, scaleType, '', true)}
      {renderFeedback()}
    </div>
  );

  const renderSolfege = (): React.ReactNode => (
    <div className="flex flex-col items-center gap-5">
      <p className="font-body text-sm text-[#9090b0]">Identify the solfege syllable</p>
      {renderChoiceButtons(solfegeChoices, solfegeAnswer, '')}
      {renderFeedback()}
    </div>
  );

  /** Interval reference table -- shown only in Intervals mode. */
  const renderIntervalReferenceTable = (): React.ReactNode => {
    if (mode !== 'intervals') return null;

    return (
      <div className="mt-6">
        <h3 className="mb-3 font-display text-sm font-semibold text-[#9090b0]">
          Interval Reference
        </h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 13 }, (_, i) => {
            const info = INTERVAL_MNEMONICS[i];
            return (
              <button
                key={i}
                onClick={() => playReferenceInterval(i)}
                className="group flex flex-col items-start rounded-lg border border-[#1e1e35] bg-[#0f0f1a] px-3 py-2 text-left transition-all hover:border-[#7c3aed]/50 hover:bg-[#7c3aed]/5"
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-body text-xs font-semibold text-[#f0f0ff]">
                    {info.name}
                  </span>
                  <Volume2 className="h-3 w-3 text-[#50506a] transition-colors group-hover:text-[#7c3aed]" />
                </div>
                {info.song && (
                  <span className="mt-0.5 font-body text-[10px] italic text-[#50506a] group-hover:text-[#9090b0]">
                    {info.song}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  /* ================================================================ */
  /*  MAIN RENDER                                                      */
  /* ================================================================ */

  const currentPanel = (): React.ReactNode => {
    switch (mode) {
      case 'pitch':
        return renderPitchMatch();
      case 'intervals':
        return renderIntervals();
      case 'chords':
        return renderChords();
      case 'scales':
        return renderScales();
      case 'solfege':
        return renderSolfege();
    }
  };

  return (
    <>
      {/* Inline keyframes for feedback animations */}
      <style>{`
        @keyframes feedbackPop {
          0% { opacity: 0; transform: scale(0.92) translateY(8px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        @keyframes checkPulse {
          0% { transform: scale(0.5); opacity: 0; }
          50% { transform: scale(1.3); }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes shakeFail {
          0% { transform: translateX(0); }
          20% { transform: translateX(-6px); }
          40% { transform: translateX(6px); }
          60% { transform: translateX(-4px); }
          80% { transform: translateX(4px); }
          100% { transform: translateX(0); }
        }
      `}</style>

      <div className="flex h-full w-full flex-col rounded-xl border border-[#1e1e35] bg-[#151525]">
        {/* ---- HEADER: Score / Streak / Difficulty ---- */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1e1e35] px-5 py-3">
          {/* Difficulty selector */}
          <div className="flex items-center gap-1">
            {DIFFICULTIES.map((d) => (
              <button
                key={d}
                onClick={() => setDifficulty(d)}
                className={`rounded-md px-3 py-1 font-body text-xs capitalize transition-all ${
                  difficulty === d
                    ? 'bg-[#7c3aed] text-white shadow-[0_0_12px_rgba(124,58,237,0.25)]'
                    : 'border border-[#1e1e35] bg-[#0f0f1a] text-[#9090b0] hover:border-[#7c3aed]/40 hover:text-[#f0f0ff]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>

          {/* Score & Streak */}
          <div className="flex items-center gap-4">
            {/* Streak */}
            <div className="flex items-center gap-1.5" title="Current streak">
              <Flame
                className={`h-4 w-4 ${streak > 0 ? 'text-[#f59e0b] drop-shadow-[0_0_6px_rgba(245,158,11,0.4)]' : 'text-[#50506a]'}`}
              />
              <span
                className={`font-display text-sm font-bold ${streak > 0 ? 'text-[#f59e0b]' : 'text-[#50506a]'}`}
              >
                {streak}
              </span>
            </div>

            {/* Score */}
            <div className="flex items-center gap-1.5" title="Total score">
              <Trophy
                className={`h-4 w-4 ${score > 0 ? 'text-[#f59e0b]' : 'text-[#50506a]'}`}
              />
              <span
                className={`font-display text-sm font-bold ${score > 0 ? 'text-[#f59e0b]' : 'text-[#50506a]'}`}
              >
                {score}
              </span>
            </div>
          </div>
        </div>

        {/* ---- MODE TABS ---- */}
        <div className="flex overflow-x-auto border-b border-[#1e1e35]">
          {MODES.map((m) => (
            <button
              key={m.key}
              onClick={() => setMode(m.key)}
              className={`whitespace-nowrap px-4 py-2.5 font-body text-xs font-medium transition-all ${
                mode === m.key
                  ? 'border-b-2 border-[#7c3aed] text-[#a855f7]'
                  : 'text-[#50506a] hover:text-[#9090b0]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* ---- BODY ---- */}
        <div className="flex-1 overflow-y-auto px-5 py-6">
          {currentPanel()}

          {/* ---- Play Again / Next Question controls ---- */}
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1e1e35] bg-[#0f0f1a] px-4 py-2 font-body text-xs text-[#9090b0] transition-all hover:border-[#7c3aed]/40 hover:text-[#f0f0ff]"
            >
              <Play className="h-3.5 w-3.5" />
              Play Again
            </button>

            <button
              disabled={!questionState.answered}
              onClick={generateQuestion}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-body text-xs font-medium transition-all ${
                questionState.answered
                  ? 'bg-[#7c3aed] text-white hover:bg-[#a855f7] shadow-[0_0_16px_rgba(124,58,237,0.2)]'
                  : 'cursor-not-allowed bg-[#1e1e35] text-[#50506a]'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Next Question
            </button>
          </div>

          {/* ---- Interval Reference Table ---- */}
          {renderIntervalReferenceTable()}
        </div>
      </div>
    </>
  );
}
