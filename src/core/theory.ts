// Notes, tunings and the geometry of a fretboard. Strings are indexed 0..5
// from the thickest (low E, "6th") to the thinnest (high E, "1st").

export const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const mod12 = (n: number) => ((Math.round(n) % 12) + 12) % 12;
export const midiToFreq = (m: number) => 440 * 2 ** ((m - 69) / 12);
export const freqToMidi = (f: number) => 69 + 12 * Math.log2(f / 440);
export const noteName = (midi: number, flats = false) => (flats ? FLATS : SHARPS)[mod12(midi)];

/** "F#", "Bb", "E♭" to a pitch class, or null. */
export function pitchClass(name: string): number | null {
  const m = /^([A-Ga-g])([#♯b♭]*)$/.exec(name);
  if (!m) return null;
  let pc = LETTER[m[1].toUpperCase()];
  for (const a of m[2]) pc += a === '#' || a === '♯' ? 1 : -1;
  return mod12(pc);
}

/** "E2", "Bb3" to MIDI, or null. */
export function parsePitch(text: string): number | null {
  const m = /^([A-Ga-g])([#♯b♭]*)(-?\d)$/.exec(text);
  if (!m) return null;
  let midi = LETTER[m[1].toUpperCase()] + 12 * (Number(m[3]) + 1);
  for (const a of m[2]) midi += a === '#' || a === '♯' ? 1 : -1;
  return midi;
}

export interface Tuning { id: string; name: string; midi: number[]; hint: string }

export const TUNINGS: Tuning[] = [
  { id: 'standard', name: 'Standard', midi: [40, 45, 50, 55, 59, 64], hint: 'The usual one. Start here.' },
  { id: 'half-down', name: 'Half step down', midi: [39, 44, 49, 54, 58, 63], hint: 'Every string one fret lower. Same shapes, slightly easier to press.' },
  { id: 'drop-d', name: 'Drop D', midi: [38, 45, 50, 55, 59, 64], hint: 'Only the thickest string changes, down two frets.' },
  { id: 'whole-down', name: 'Whole step down', midi: [38, 43, 48, 53, 57, 62], hint: 'Every string two frets lower.' },
  { id: 'dadgad', name: 'DADGAD', midi: [38, 45, 50, 55, 57, 62], hint: 'Open, ringing sound. Common in folk.' },
  { id: 'open-g', name: 'Open G', midi: [38, 43, 50, 55, 59, 62], hint: 'Strummed open, it is a G chord.' },
];
export const STANDARD = TUNINGS[0].midi;

export function tuningFor(midi: number[]): Tuning {
  return TUNINGS.find((t) => t.midi.every((m, i) => m === midi[i]))
    ?? { id: 'custom', name: midi.map((m) => noteName(m)).join(' '), midi, hint: 'A custom tuning from this song.' };
}

const ORDINAL = ['6th', '5th', '4th', '3rd', '2nd', '1st'];
/** "A string (5th)", or in other tunings the name that string has there. */
export function stringLabel(s: number, tuning: number[] = STANDARD): string {
  const n = noteName(tuning[s], tuning[s] === 63 || tuning[s] === 39);
  const same = tuning.filter((m) => mod12(m) === mod12(tuning[s])).length > 1;
  const which = same ? (s === 0 ? 'low ' : s === 5 ? 'high ' : '') : '';
  return `${which}${n} string (${ORDINAL[s]})`;
}

export const FINGERS = ['', 'index', 'middle', 'ring', 'pinky'];
/** Shown wherever a finger appears: on the fretboard, the hand, the tab and in text. */
export const FINGER_COLORS = ['#5d6a66', '#e8a317', '#e2574c', '#1f8fa8', '#7d5bd0'];

/** Distance from the nut to a fret, as a share of the string's length. */
export const fretAt = (fret: number) => 1 - 2 ** (-fret / 12);
