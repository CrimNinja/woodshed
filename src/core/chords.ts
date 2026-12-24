// Chord names, shapes and fingerings. Common shapes are hand-picked, because the
// best fingering is a matter of custom. Everything else is worked out.

import { STANDARD, mod12, pitchClass } from './theory.ts';

export interface Shape {
  frets: number[]; // -1 = don't play, 0 = open
  fingers: number[]; // 0 = none, 1 index .. 4 pinky
}
export interface Chord { name: string; root: number; bass: number; tones: number[]; minor: boolean }

const X = -1;
const COMMON: Record<string, [number[], number[]]> = {
  Em: [[0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0]],
  E: [[0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0]],
  Am: [[X, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0]],
  A: [[X, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0]],
  D: [[X, X, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2]],
  Dm: [[X, X, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1]],
  G: [[3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3]],
  C: [[X, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0]],
  F: [[1, 3, 3, 2, 1, 1], [1, 3, 4, 2, 1, 1]],
  Bm: [[X, 2, 4, 4, 3, 2], [0, 1, 3, 4, 2, 1]],
  B: [[X, 2, 4, 4, 4, 2], [0, 1, 2, 3, 4, 1]],
  'F#m': [[2, 4, 4, 2, 2, 2], [1, 3, 4, 1, 1, 1]],
  'F#': [[2, 4, 4, 3, 2, 2], [1, 3, 4, 2, 1, 1]],
  'C#m': [[X, 4, 6, 6, 5, 4], [0, 1, 3, 4, 2, 1]],
  Gm: [[3, 5, 5, 3, 3, 3], [1, 3, 4, 1, 1, 1]],
  Cm: [[X, 3, 5, 5, 4, 3], [0, 1, 3, 4, 2, 1]],
  Fm: [[1, 3, 3, 1, 1, 1], [1, 3, 4, 1, 1, 1]],
  Bb: [[X, 1, 3, 3, 3, 1], [0, 1, 2, 3, 4, 1]],
  A7: [[X, 0, 2, 0, 2, 0], [0, 0, 2, 0, 3, 0]],
  E7: [[0, 2, 0, 1, 0, 0], [0, 2, 0, 1, 0, 0]],
  D7: [[X, X, 0, 2, 1, 2], [0, 0, 0, 2, 1, 3]],
  G7: [[3, 2, 0, 0, 0, 1], [3, 2, 0, 0, 0, 1]],
  C7: [[X, 3, 2, 3, 1, 0], [0, 3, 2, 4, 1, 0]],
  B7: [[X, 2, 1, 2, 0, 2], [0, 2, 1, 3, 0, 4]],
  Em7: [[0, 2, 0, 0, 0, 0], [0, 2, 0, 0, 0, 0]],
  Am7: [[X, 0, 2, 0, 1, 0], [0, 0, 2, 0, 1, 0]],
  Dm7: [[X, X, 0, 2, 1, 1], [0, 0, 0, 2, 1, 1]],
  Bm7: [[X, 2, 0, 2, 0, 2], [0, 1, 0, 2, 0, 3]],
  Fmaj7: [[X, X, 3, 2, 1, 0], [0, 0, 3, 2, 1, 0]],
  Cmaj7: [[X, 3, 2, 0, 0, 0], [0, 3, 2, 0, 0, 0]],
  Gmaj7: [[3, 2, 0, 0, 0, 2], [3, 2, 0, 0, 0, 1]],
  Dmaj7: [[X, X, 0, 2, 2, 2], [0, 0, 0, 1, 1, 1]],
  Amaj7: [[X, 0, 2, 1, 2, 0], [0, 0, 2, 1, 3, 0]],
  Cadd9: [[X, 3, 2, 0, 3, 0], [0, 2, 1, 0, 3, 0]],
  Dsus4: [[X, X, 0, 2, 3, 3], [0, 0, 0, 1, 2, 3]],
  Dsus2: [[X, X, 0, 2, 3, 0], [0, 0, 0, 1, 3, 0]],
  Asus4: [[X, 0, 2, 2, 3, 0], [0, 0, 1, 2, 3, 0]],
  Asus2: [[X, 0, 2, 2, 0, 0], [0, 0, 1, 2, 0, 0]],
  Esus4: [[0, 2, 2, 2, 0, 0], [0, 1, 2, 3, 0, 0]],
  'D/F#': [[2, X, 0, 2, 3, 2], [1, 0, 0, 2, 4, 3]],
  'G/B': [[X, 2, 0, 0, 0, 3], [0, 1, 0, 0, 0, 3]],
  'C/G': [[3, 3, 2, 0, 1, 0], [3, 4, 2, 0, 1, 0]],
};

// Longest first, so "maj7" is not read as "m".
const QUALITIES: [RegExp, number[]][] = [
  [/^(maj|major|M|Δ)7$/, [0, 4, 7, 11]],
  [/^(maj|M)9$/, [0, 4, 7, 11, 2]],
  [/^(m|min|-)\(?maj7\)?$/, [0, 3, 7, 11]],
  [/^(m7b5|m7♭5|ø7?|m7-5)$/, [0, 3, 6, 10]],
  [/^(dim7|°7|o7)$/, [0, 3, 6, 9]],
  [/^(dim|°)$/, [0, 3, 6]],
  [/^(aug|\+)$/, [0, 4, 8]],
  [/^(aug7|7#5|\+7)$/, [0, 4, 8, 10]],
  [/^7sus4?$/, [0, 5, 7, 10]],
  [/^(sus|sus4)$/, [0, 5, 7]],
  [/^sus2$/, [0, 2, 7]],
  [/^(m|min|minor|-)$/, [0, 3, 7]],
  [/^(m|min|-)6$/, [0, 3, 7, 9]],
  [/^(m|min|-)7$/, [0, 3, 7, 10]],
  [/^(m|min|-)9$/, [0, 3, 7, 10, 2]],
  [/^(m|min|-)11$/, [0, 3, 7, 10, 5]],
  [/^madd9$/, [0, 3, 7, 2]],
  [/^(add9|add2|2)$/, [0, 4, 7, 2]],
  [/^(6\/9|69)$/, [0, 4, 7, 9, 2]],
  [/^6$/, [0, 4, 7, 9]],
  [/^7$/, [0, 4, 7, 10]],
  [/^7b9$/, [0, 4, 7, 10, 1]],
  [/^7#9$/, [0, 4, 7, 10, 3]],
  [/^9$/, [0, 4, 7, 10, 2]],
  [/^11$/, [0, 4, 7, 10, 5]],
  [/^13$/, [0, 4, 7, 10, 9]],
  [/^5$/, [0, 7]],
  [/^(maj|major|M)?$/, [0, 4, 7]],
];

/** Parse a chord name. Returns null for anything that isn't one. */
export function parseChord(text: string): Chord | null {
  const m = /^([A-G][#♯b♭]?)(.*?)(?:\/([A-G][#♯b♭]?))?$/.exec(text.trim());
  if (!m) return null;
  const quality = QUALITIES.find(([re]) => re.test(m[2]));
  if (!quality) return null;
  const root = pitchClass(m[1])!;
  const tones = quality[1].map((t) => mod12(root + t));
  const bass = m[3] ? pitchClass(m[3])! : root;
  if (!tones.includes(bass)) tones.push(bass);
  const name = text.trim().replace(/♯/g, '#').replace(/♭/g, 'b');
  return { name, root, bass, tones, minor: quality[1][1] === 3 };
}

const PLAIN = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export function transposeChord(name: string, semitones: number): string {
  const c = parseChord(name);
  if (!c || !mod12(semitones)) return name;
  const m = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(c.name)!;
  return PLAIN[mod12(c.root + semitones)] + m[2] + (m[3] ? `/${PLAIN[mod12(c.bass + semitones)]}` : '');
}

export const displayName = (name: string) => name.replace(/#/g, '♯').replace(/(?<=^[A-G]|\/[A-G]|\d|m\d)b/g, '♭');

const cost = (shape: Shape) => {
  const used = shape.frets.filter((f) => f > 0);
  if (!used.length) return 0;
  const lo = Math.min(...used);
  const barre = isBarre(shape);
  return (barre ? 5 : 0) + new Set(shape.fingers.filter(Boolean)).size + (Math.max(...used) - lo) + (lo > 4 ? 2 : lo * 0.3);
};
export const isBarre = ({ fingers, frets }: Shape) =>
  [1, 2, 3, 4].some((n) => fingers.filter((f, i) => f === n && frets[i] > 0).length > 1);

/** Hand out fingers from the lowest fret up, laying the index flat if there are too few. */
export function fingersFor(frets: number[]): number[] | null {
  const fretted = frets.map((f, s) => ({ f, s })).filter((p) => p.f > 0).sort((a, b) => a.f - b.f || a.s - b.s);
  const fingers = frets.map(() => 0);
  if (!fretted.length) return fingers;
  const lo = fretted[0].f;
  if (fretted.at(-1)!.f - lo > 3) return null;
  let rest = fretted;
  let next = 1;
  if (fretted.length > 4) {
    const flat = fretted.filter((p) => p.f === lo);
    // A flat finger covers everything between its ends, so no open string may sit under it.
    if (frets.some((f, s) => f === 0 && s > flat[0].s)) return null;
    flat.forEach((p) => (fingers[p.s] = 1));
    rest = fretted.filter((p) => p.f !== lo);
    next = 2;
    if (rest.length > 3) return null;
  }
  for (let i = 0; i < rest.length; i++) {
    // Leave a finger unused for each skipped fret, as long as enough remain.
    const wanted = Math.min(rest[i].f - lo + 1, 4 - (rest.length - 1 - i));
    next = Math.max(next, wanted);
    fingers[rest[i].s] = next++;
  }
  return fingers;
}

const cache = new Map<string, Shape | null>();

/** The easiest good way to play a chord in a tuning, or null if there is none. */
export function shapeFor(name: string, tuning: number[] = STANDARD): Shape | null {
  const chord = parseChord(name);
  if (!chord) return null;
  const relative = tuning.map((m) => m - tuning[0]).join();
  const key = `${name}|${tuning.join()}`;
  if (cache.has(key)) return cache.get(key)!;
  let shape: Shape | null = null;
  if (relative === STANDARD.map((m) => m - 40).join()) {
    // Tuned evenly down: the shape keeps its look, so look up what it would be called.
    const hand = transposeChord(chord.name, 40 - tuning[0]);
    const common = COMMON[hand] ?? COMMON[Object.keys(COMMON).find((k) => sameChord(k, hand)) ?? ''];
    if (common) shape = { frets: [...common[0]], fingers: [...common[1]] };
  }
  shape ??= search(chord, tuning);
  cache.set(key, shape);
  return shape;
}

export function sameChord(a: string, b: string): boolean {
  const [x, y] = [parseChord(a), parseChord(b)];
  return !!x && !!y && x.root === y.root && x.bass === y.bass && x.tones.length === y.tones.length && x.tones.every((t) => y.tones.includes(t));
}

function search(chord: Chord, tuning: number[]): Shape | null {
  let best: Shape | null = null;
  let bestCost = Infinity;
  // The fifth is the note least missed when there aren't enough fingers.
  const fifth = mod12(chord.root + 7);
  const essential = chord.tones.length > 3 ? chord.tones.filter((t) => t !== fifth) : chord.tones;
  for (let pos = 1; pos <= 9; pos++) {
    const options = tuning.map((open) => {
      const o = [X];
      for (const f of [0, pos, pos + 1, pos + 2, pos + 3]) if (chord.tones.includes(mod12(open + f))) o.push(f);
      return o;
    });
    const walk = (s: number, frets: number[]) => {
      if (s === 6) {
        const first = frets.findIndex((f) => f >= 0);
        if (first < 0 || first > 2 || mod12(tuning[first] + frets[first]) !== chord.bass) return;
        const sounding = frets.slice(first);
        if (sounding.length < 4) return;
        const inner = sounding.filter((f) => f < 0).length;
        if (inner > 0) return;
        const pcs = new Set(frets.flatMap((f, i) => (f < 0 ? [] : [mod12(tuning[i] + f)])));
        const missing = essential.filter((t) => !pcs.has(t)).length;
        if (missing) return;
        const fingers = fingersFor(frets);
        if (!fingers) return;
        const shape = { frets: [...frets], fingers };
        const c = cost(shape) + first * 0.4 + (pcs.has(fifth) ? 0 : 1);
        if (c < bestCost) [best, bestCost] = [shape, c];
        return;
      }
      for (const f of options[s]) {
        if (f < 0 && frets.some((g) => g >= 0)) continue;
        frets.push(f);
        walk(s + 1, frets);
        frets.pop();
      }
    };
    walk(0, []);
  }
  return best;
}

/** 0 = a couple of fingers, 10+ = a barre chord most beginners can't hold yet. */
export function difficulty(name: string, tuning?: number[]): number {
  const s = shapeFor(name, tuning);
  return s ? cost(s) : 12;
}
export const isHard = (name: string, tuning?: number[]) => {
  const s = shapeFor(name, tuning);
  return !s || isBarre(s) && s.fingers.filter((f) => f === 1).length > 2;
};

/** A stand-in that sounds close and is much easier to hold. */
export function easierChord(name: string): string | null {
  const c = parseChord(name);
  if (!c) return null;
  const swaps: Record<string, string> = { F: 'Fmaj7', Bm: 'Bm7', B: 'B7', Bb: 'Bbmaj7', 'F#m': 'F#m7', Gm: 'Gm7', Cm: 'Cm7' };
  const direct = swaps[name];
  if (direct && difficulty(direct) < difficulty(name) - 1) return direct;
  if (name.includes('/')) return name.split('/')[0];
  return null;
}

/** Where to put a capo so the same song uses easier shapes. Null if it wouldn't help. */
export function suggestCapo(names: string[]): { capo: number; chords: string[] } | null {
  const unique = [...new Set(names)];
  if (!unique.some((n) => isHard(n))) return null;
  const total = (capo: number) => unique.reduce((sum, n) => sum + difficulty(transposeChord(n, -capo)) ** 1.5, 0) + capo * 0.8;
  let best = 0;
  for (let c = 1; c <= 7; c++) if (total(c) < total(best)) best = c;
  return best && total(best) < total(0) * 0.8 ? { capo: best, chords: unique.map((n) => transposeChord(n, -best)) } : null;
}

/** MIDI note per string, null where the string isn't played. */
export const shapeMidi = (shape: Shape, tuning: number[] = STANDARD, capo = 0) =>
  shape.frets.map((f, s) => (f < 0 ? null : tuning[s] + capo + f));
