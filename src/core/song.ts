// The one format every importer produces and every screen plays. Times are in
// quarter notes from the start; frets count from the capo.

import { shapeFor, shapeMidi, type Shape } from './chords.ts';
import { STANDARD } from './theory.ts';

export interface Note {
  string: number;
  fret: number;
  finger: number;
  midi: number;
  tech?: string; // h, p, /, \, b, ~ as written in tab
  dead?: boolean; // an x in tab: a muffled click, no pitch
}
export interface SongEvent {
  at: number;
  dur: number;
  notes: Note[];
  chord?: string;
  stroke?: 'down' | 'up';
  lyric?: string;
}
/** One chord of a chord chart, before a strumming pattern is applied. */
export interface Slot { chord: string; beats: number; lyric?: string; section?: string }
export interface Section { at: number; name: string }

export interface Song {
  id: string;
  title: string;
  artist?: string;
  tempo: number; // quarter notes a minute
  meter: [number, number];
  tuning: number[];
  capo: number;
  kind: 'chords' | 'notes';
  events: SongEvent[];
  sections: Section[];
  chart?: Slot[];
  pattern?: string;
  shapes?: Record<string, Shape>;
  /** Semitones added to written staff notes to get the sounding pitch. */
  staffShift?: number;
  builtIn?: boolean;
  level?: number;
  about?: string;
}

export const barLength = (song: Pick<Song, 'meter'>) => (song.meter[0] * 4) / song.meter[1];
/** Length of one click, in quarter notes. Compound time clicks in threes. */
export const clickLength = (song: Pick<Song, 'meter'>) => (song.meter[1] === 8 && song.meter[0] % 3 === 0 ? 1.5 : 4 / song.meter[1]);
export const songLength = (song: Song) => {
  const end = song.events.reduce((m, e) => Math.max(m, e.at + e.dur), 0);
  const bar = barLength(song);
  return Math.max(bar, Math.ceil(end / bar - 1e-6) * bar);
};
export const barCount = (song: Song) => Math.round(songLength(song) / barLength(song));
export const playable = (e: SongEvent) => e.notes.length > 0;

export const shapeIn = (song: Song, chord: string): Shape | null => song.shapes?.[chord] ?? shapeFor(chord, song.tuning);

export function chordNotes(song: Song, chord: string): Note[] {
  const shape = shapeIn(song, chord);
  if (!shape) return [];
  return shapeMidi(shape, song.tuning, song.capo).flatMap((midi, s) =>
    midi === null ? [] : [{ string: s, fret: shape.frets[s], finger: shape.fingers[s], midi }]);
}

// ---------- strumming ----------

export interface Pattern { id: string; name: string; bar: number; strokes: string; hint: string }
/** One character per eighth note: D down, U up, . keep the hand moving but miss the strings. */
export const PATTERNS: Pattern[] = [
  { id: 'once', name: 'One strum a bar', bar: 4, strokes: 'D.......', hint: 'Strum once and let it ring while you move to the next chord.' },
  { id: 'half', name: 'Two a bar', bar: 4, strokes: 'D...D...', hint: 'Strum on 1 and 3.' },
  { id: 'downs', name: 'Steady downs', bar: 4, strokes: 'D.D.D.D.', hint: 'One down-strum on every beat.' },
  { id: 'campfire', name: 'Campfire', bar: 4, strokes: 'D.DU.UDU', hint: 'Down, down-up, up-down-up. Your hand never stops moving.' },
  { id: 'eighths', name: 'Driving eighths', bar: 4, strokes: 'DUDUDUDU', hint: 'Down on the beat, up between beats.' },
  { id: 'waltz-once', name: 'One strum a bar', bar: 3, strokes: 'D.....', hint: 'Strum once and let it ring.' },
  { id: 'waltz', name: 'Waltz', bar: 3, strokes: 'D.D.D.', hint: 'One down-strum on each of the three beats.' },
  { id: 'waltz-up', name: 'Flowing waltz', bar: 3, strokes: 'D.DUDU', hint: 'Down, down-up, down-up.' },
];
export const patternsFor = (song: Song) => PATTERNS.filter((p) => p.bar === barLength(song));

/** Turn a chord chart into strums. Call again after changing capo, pattern or shapes. */
export function expandChart(song: Song): Song {
  if (!song.chart) return song;
  const bar = barLength(song);
  const pattern = PATTERNS.find((p) => p.id === song.pattern && p.bar === bar) ?? patternsFor(song)[0];
  const strokes = pattern?.strokes ?? 'D' + '.'.repeat(Math.max(0, Math.round(bar * 2) - 1));
  const events: SongEvent[] = [];
  const sections: Section[] = [];
  let at = 0;
  for (const slot of song.chart) {
    if (slot.section) sections.push({ at, name: slot.section });
    const notes = chordNotes(song, slot.chord);
    const steps = Math.max(1, Math.round(slot.beats * 2));
    const hits: { at: number; stroke: 'down' | 'up' }[] = [];
    for (let i = 0; i < steps; i++) {
      const c = strokes[(Math.round(at * 2) + i) % strokes.length];
      // A new chord always gets a strum, even if the pattern has a gap there.
      if (c !== '.' || i === 0) hits.push({ at: at + i / 2, stroke: c === 'U' && i > 0 ? 'up' : 'down' });
    }
    hits.forEach((h, i) => events.push({
      at: h.at,
      dur: (hits[i + 1]?.at ?? at + slot.beats) - h.at,
      notes: h.stroke === 'up' ? notes.slice(-4) : notes,
      stroke: h.stroke,
      ...(i === 0 && { chord: slot.chord, lyric: slot.lyric }),
    }));
    at += slot.beats;
  }
  return { ...song, events, sections };
}

export const newId = () => Math.random().toString(36).slice(2, 10);

export function makeSong(part: Partial<Song> & Pick<Song, 'kind'>): Song {
  return expandChart({ id: newId(), title: 'Untitled', tempo: 80, meter: [4, 4], tuning: [...STANDARD], capo: 0, events: [], sections: [], ...part });
}

/** The chord names a song uses, in order of first appearance. */
export const chordsUsed = (song: Song) => [...new Set(song.events.flatMap((e) => (e.chord ? [e.chord] : [])))];

/** The chord in effect at each event. */
export function chordAt(song: Song, at: number): string | undefined {
  let chord: string | undefined;
  for (const e of song.events) {
    if (e.at > at + 1e-6) break;
    if (e.chord) chord = e.chord;
  }
  return chord;
}
