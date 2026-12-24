// Chooses where on the neck to play notes, and with which finger. A note can be
// found in up to five places; this finds the path that keeps the hand still.

import { fingersFor } from './chords.ts';
import type { Note, SongEvent } from './song.ts';

const MAX_FRET = 17;

/** What an importer knows: a pitch, and the exact spot if it came from tab. */
export interface RawNote { midi: number; string?: number; fret?: number; tech?: string; dead?: boolean }
export interface RawEvent extends Omit<SongEvent, 'notes'> { notes: RawNote[] }

interface Option { notes: Note[]; pos: number; cost: number }

function placements(raw: RawNote[], tuning: number[], capo: number): Note[][] {
  const out: Note[][] = [];
  const order = [...raw].sort((a, b) => a.midi - b.midi);
  const walk = (i: number, used: Note[]) => {
    if (out.length > 60) return;
    if (i === order.length) { out.push([...used]); return; }
    const n = order[i];
    for (let s = 0; s < 6; s++) {
      if (used.some((u) => u.string === s)) continue;
      if (n.string !== undefined && n.string !== s) continue;
      const fret = n.fret ?? n.midi - tuning[s] - capo;
      if (fret < 0 || (fret > MAX_FRET && n.fret === undefined)) continue;
      const all = [...used.map((u) => u.fret), fret].filter((f) => f > 0);
      if (n.fret === undefined && all.length > 1 && Math.max(...all) - Math.min(...all) > 3) continue;
      used.push({ string: s, fret, midi: n.midi, finger: 0, ...(n.tech && { tech: n.tech }), ...(n.dead && { dead: true }) });
      walk(i + 1, used);
      used.pop();
    }
  };
  walk(0, []);
  return out;
}

function options(raw: RawNote[], tuning: number[], capo: number): Option[] {
  const out: Option[] = [];
  for (const notes of placements(raw, tuning, capo)) {
    const fretted = notes.filter((n) => n.fret > 0 && !n.dead);
    // Low frets and open strings are where a beginner lives.
    const height = notes.reduce((sum, n) => sum + (n.fret > 4 ? 1.5 + (n.fret - 4) * 0.5 : n.fret ? 0.3 : 0), 0);
    if (!fretted.length) { out.push({ notes, pos: 0, cost: height }); continue; }
    if (fretted.length === 1) {
      const { fret } = fretted[0];
      for (let finger = 1; finger <= 4; finger++) {
        const pos = fret - finger + 1;
        if (pos < 1) continue;
        out.push({ notes: notes.map((n) => (n === fretted[0] ? { ...n, finger } : n)), pos, cost: height + (finger === 4 ? 0.3 : 0) });
      }
      continue;
    }
    const frets = [-1, -1, -1, -1, -1, -1];
    notes.forEach((n) => { if (!n.dead) frets[n.string] = n.fret; });
    const fingers = fingersFor(frets);
    const lo = Math.min(...fretted.map((n) => n.fret));
    out.push({
      notes: notes.map((n) => ({ ...n, finger: n.fret === 0 || n.dead ? 0 : fingers?.[n.string] ?? Math.min(4, n.fret - lo + 1) })),
      pos: lo,
      cost: height + fretted.length * 0.3 + (fingers ? 0 : 6),
    });
  }
  return out;
}

/** Viterbi over hand positions. Notes that can't be reached are reported, not dropped silently. */
export function arrange(raw: RawEvent[], tuning: number[], capo = 0): { events: SongEvent[]; lost: number } {
  let lost = 0;
  const steps = raw.map((e) => {
    let o = e.notes.length ? options(e.notes, tuning, capo) : [];
    if (e.notes.length && !o.length) {
      // Too wide a chord: keep the highest notes, which carry the tune.
      const sorted = [...e.notes].sort((a, b) => b.midi - a.midi);
      while (sorted.length && !o.length) { sorted.pop(); lost++; o = sorted.length ? options(sorted, tuning, capo) : []; }
    }
    return o.length ? o : [{ notes: [], pos: 0, cost: 0 }];
  });
  // `anchor` is where the hand rests; open strings leave it where it was.
  type Cell = { cost: number; from: number; anchor: number };
  const table: Cell[][] = [];
  steps.forEach((opts, i) => {
    table.push(opts.map((o) => {
      if (!i) return { cost: o.cost + Math.max(0, o.pos - 1) * 0.4, from: -1, anchor: o.pos || 1 };
      const hurry = raw[i].at - raw[i - 1].at < 0.75 ? 1.6 : 1;
      let best: Cell = { cost: Infinity, from: 0, anchor: 1 };
      table[i - 1].forEach((prev, j) => {
        const shift = o.pos ? Math.abs(o.pos - prev.anchor) : 0;
        const before = steps[i - 1][j].notes;
        // The same finger hopping to another string at once is awkward.
        const hop = o.notes.length === 1 && before.length === 1 && o.notes[0].finger > 0 && before[0].finger === o.notes[0].finger
          && (before[0].string !== o.notes[0].string || before[0].fret !== o.notes[0].fret) ? 0.8 : 0;
        const c = prev.cost + o.cost + (shift ? (0.8 + shift * 0.5) * hurry : 0) + hop;
        if (c < best.cost) best = { cost: c, from: j, anchor: o.pos || prev.anchor };
      });
      return best;
    }));
  });
  const events: SongEvent[] = [];
  let k = table.length ? table.at(-1)!.reduce((b, c, i, all) => (c.cost < all[b].cost ? i : b), 0) : 0;
  for (let i = steps.length - 1; i >= 0; i--) {
    events.unshift({ ...raw[i], notes: steps[i][k].notes });
    k = table[i][k].from;
  }
  return { events, lost };
}

/**
 * Guitar music is written an octave above how it sounds, and tunes for other
 * instruments can sit out of reach. Pick the octave that lands on easy frets.
 */
export function bestOctave(raw: RawEvent[], tuning: number[], capo = 0, prefer = -12): number {
  const notes = raw.flatMap((e) => e.notes.map((n) => n.midi));
  const low = tuning[0] + capo;
  const high = tuning[5] + capo;
  const score = (shift: number) => notes.reduce((sum, m) => {
    const n = m + shift;
    return sum + (n < low ? 20 : n <= high + 5 ? 0 : n <= high + 12 ? 1.5 : 12);
  }, 0) + (shift === prefer ? 0 : notes.length * 0.25);
  return [0, -12, 12, -24, 24].reduce((a, b) => (score(b) < score(a) ? b : a), prefer);
}
