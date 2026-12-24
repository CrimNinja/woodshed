// Signal processing: raw mic blocks in, musical events out. No browser APIs, so
// the tests run the same code the app does. Grew out of chord-change-coach.

import { parseChord, shapeFor, shapeMidi } from './chords.ts';
import { freqToMidi, midiToFreq } from './theory.ts';

export const SAMPLE_RATE = 48000;
export const BLOCK = 1024; // ~21 ms
const N = 16384; // ~341 ms: long enough to separate E2 from F2
const LO_HZ = 70;
const HI_HZ = 1000;
const TOP_NOTE = 81;

// ---------- spectrum ----------

function makeSpectrum(size: number) {
  const hann = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const cosT = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
  const sinT = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
  const flip = Uint16Array.from({ length: size }, (_, i) => {
    let r = 0;
    for (let b = 0, v = i; b < Math.log2(size); b++, v >>= 1) r = (r << 1) | (v & 1);
    return r;
  });
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  /** Hann-windowed magnitude spectrum. */
  return (samples: Float32Array): Float32Array => {
    for (let i = 0; i < size; i++) re[flip[i]] = samples[i] * hann[i];
    im.fill(0);
    for (let span = 2; span <= size; span *= 2) {
      const half = span / 2;
      const step = size / span;
      for (let start = 0; start < size; start += span) {
        for (let k = 0; k < half; k++) {
          const c = cosT[k * step];
          const s = -sinT[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
        }
      }
    }
    const mag = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
    return mag;
  };
}
export const spectrum = makeSpectrum(N);

const FLUX_N = 2048;
const quickSpectrum = makeSpectrum(FLUX_N);
/** Loudness per third of an octave or so, on a log scale, for spotting new notes. */
function bands(samples: Float32Array): Float32Array {
  const mag = quickSpectrum(samples.subarray(samples.length - FLUX_N));
  const out = new Float32Array(BANDS.length - 1);
  for (let b = 0; b < out.length; b++) {
    let top = 0;
    for (let i = BANDS[b]; i < BANDS[b + 1]; i++) top = Math.max(top, mag[i]);
    out[b] = Math.log(1 + top * 20);
  }
  return out;
}
const BANDS = (() => {
  const edges = [3];
  while (edges.at(-1)! < 340) edges.push(Math.max(edges.at(-1)! + 1, Math.round(edges.at(-1)! * 1.06)));
  return edges;
})();

const weight = (f: number) => (f < 500 ? 1 : 500 / f);

/** Energy per pitch class (C..B), from spectral peaks. */
export function chroma(mag: Float32Array): number[] {
  const binHz = SAMPLE_RATE / N;
  const lo = Math.floor(LO_HZ / binHz);
  const hi = Math.ceil(HI_HZ / binHz);
  let top = 0;
  for (let i = lo; i <= hi; i++) top = Math.max(top, mag[i]);
  const out = new Array(12).fill(0);
  for (let i = lo; i <= hi; i++) {
    const m = mag[i];
    if (m < top * 0.03 || m < mag[i - 1] || m <= mag[i + 1]) continue;
    const denom = mag[i - 1] - 2 * m + mag[i + 1];
    const f = (i + (denom ? (0.5 * (mag[i - 1] - mag[i + 1])) / denom : 0)) * binHz;
    // Square root compresses loud strings so quiet ones still count.
    out[Math.round(freqToMidi(f)) % 12] += Math.sqrt(m) * weight(f);
  }
  return out;
}

// ---------- chord matching ----------

const templates = new Map<string, number[]>();
/** What chroma() should roughly give for a set of ringing strings, overtones included. */
export function expectedChroma(midis: number[]): number[] {
  const key = midis.join();
  let out = templates.get(key);
  if (out) return out;
  const notes = new Map<number, number>();
  for (const midi of midis) {
    const f0 = midiToFreq(midi);
    for (let h = 1; h * f0 < HI_HZ && h <= 6; h++) {
      const m = Math.round(freqToMidi(h * f0));
      notes.set(m, (notes.get(m) ?? 0) + 0.6 ** (h - 1));
    }
  }
  out = new Array(12).fill(0) as number[];
  for (const [m, a] of notes) out[m % 12] += Math.sqrt(a) * weight(midiToFreq(m));
  templates.set(key, out);
  return out;
}

export function correlation(a: number[], b: number[]): number {
  const ma = a.reduce((x, y) => x + y, 0) / 12;
  const mb = b.reduce((x, y) => x + y, 0) / 12;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < 12; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

const RIVALS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].flatMap((r) => [r, `${r}m`]).map((name) => {
  const midis = shapeMidi(shapeFor(name)!).filter((m) => m !== null);
  return { name, midis, tones: new Set(midis.map((m) => m % 12)) };
});

export interface Match { ok: boolean; score: number; heard: string | null }

/**
 * Did this sound like the target notes? Near-ties go to the player, with more
 * slack for chords that contain each other, which differ by a single note.
 */
export function matchChord(chr: number[], midis: number[]): Match {
  const score = correlation(chr, expectedChroma(midis));
  const want = new Set(midis.map((m) => m % 12));
  let ok = score >= 0.6;
  let best = 0;
  let heard: string | null = null;
  for (const r of RIVALS) {
    const s = correlation(chr, expectedChroma(r.midis));
    const shared = [...r.tones].filter((t) => want.has(t)).length;
    const same = shared === want.size && shared === r.tones.size;
    if (same) continue;
    const kin = shared === Math.min(want.size, r.tones.size);
    // Two notes on their own say little about the full chord they came from.
    if (want.size >= 3 && score < s - (kin ? 0.1 : 0.03)) ok = false;
    if (s > best) [best, heard] = [s, r.name];
  }
  return { ok, score, heard: best > score && best > 0.7 ? heard : null };
}

// ---------- single notes ----------

function peakNear(mag: Float32Array, f: number): number {
  const c = (f * N) / SAMPLE_RATE;
  const r = Math.max(1.5, c * 0.02);
  let top = 0;
  for (let i = Math.max(1, Math.round(c - r)); i <= Math.round(c + r); i++) top = Math.max(top, mag[i] ?? 0);
  return top;
}

/**
 * Which note was just picked, ignoring strings already ringing: only what got
 * louder between the two spectra counts. Returns MIDI, or null if unclear.
 */
export function pickedNote(before: Float32Array, after: Float32Array): number | null {
  const gain = after.map((v, i) => Math.max(0, v - before[i]));
  let top = 0;
  for (let i = 20; i < 700; i++) top = Math.max(top, gain[i]);
  if (!top) return null;
  let best: number | null = null;
  let bestScore = 0;
  for (let midi = 36; midi <= TOP_NOTE; midi++) {
    const f0 = midiToFreq(midi);
    let score = 0;
    for (let h = 1; h <= 6; h++) {
      const at = Math.sqrt(peakNear(gain, f0 * h) / top);
      // Energy halfway between harmonics means the real note is an octave lower.
      const between = Math.sqrt(peakNear(gain, f0 * (h - 0.5)) / top);
      score += (at - 0.7 * between) * 0.8 ** (h - 1);
    }
    // Without energy at its own pitch, it is probably an octave too low.
    if (peakNear(gain, f0) < top * 0.05) score *= 0.5;
    if (score > bestScore) [best, bestScore] = [midi, score];
  }
  return bestScore > 0.9 ? best : null;
}

/**
 * Precise pitch of one ringing string, by normalised autocorrelation over the
 * newest `size` samples. Null when the sound isn't a single clear note.
 */
export function detectPitch(samples: Float32Array, { size = 4096, lo = 60, hi = 420, clarity = 0.85 } = {}): number | null {
  const minLag = Math.floor(SAMPLE_RATE / hi);
  const maxLag = Math.ceil(SAMPLE_RATE / lo);
  if (samples.length < size + maxLag) return null;
  const x = samples.subarray(samples.length - size - maxLag);
  const nsdf = new Float64Array(maxLag + 1);
  for (let lag = minLag - 1; lag <= maxLag; lag++) {
    let ac = 0, energy = 0;
    // The window ends at the newest sample, whatever the lag.
    for (let i = maxLag - lag; i < maxLag - lag + size; i++) {
      ac += x[i] * x[i + lag];
      energy += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    nsdf[lag] = energy ? (2 * ac) / energy : 0;
  }
  let top = 0;
  for (let lag = minLag; lag < maxLag; lag++) top = Math.max(top, nsdf[lag]);
  if (top < clarity) return null;
  for (let lag = minLag; lag < maxLag; lag++) {
    const [a, b, c] = [nsdf[lag - 1], nsdf[lag], nsdf[lag + 1]];
    if (b < top * 0.95 || b < a || b < c) continue;
    const denom = a - 2 * b + c;
    return SAMPLE_RATE / (lag + (denom ? (0.5 * (a - c)) / denom : 0));
  }
  return null;
}

// ---------- the stream ----------

export interface StrumHeard { time: number; chroma: number[]; note: number | null; sustain: number }
export interface Handlers {
  /** Every block. */
  level?(e: { time: number; rms: number; active: boolean }): void;
  /** Something was struck. */
  onset?(time: number): void;
  /** A quick read on a single note, ~110 ms after it was picked. */
  note?(e: { time: number; midi: number }): void;
  /** The careful read, ~360 ms after the strike or when the next one interrupts. */
  strum?(e: StrumHeard): void;
  /** About 23 times a second while there is sound. */
  frame?(e: { time: number; chroma: number[] }): void;
}

const QUICK_BLOCKS = 5;
const FLUX = 0.25;

export class Listener {
  samples = new Float32Array(N);
  handlers: Handlers;
  private bands: Float32Array[] = [];
  flux = 0;
  private floor = 0.001;
  private lastOnset = -1;
  private pending: { time: number; before: Float32Array; peak: number; blocks: number } | null = null;
  private count = 0;

  constructor(handlers: Handlers = {}) {
    this.handlers = handlers;
  }

  push(block: Float32Array, time: number) {
    let sum = 0;
    for (const v of block) sum += v * v;
    const rms = Math.sqrt(sum / block.length);

    // Room noise: drop to it at once, creep up slowly.
    this.floor = Math.min(0.01, rms < this.floor ? Math.max(rms, 1e-4) : this.floor * 1.0005);
    const gate = Math.max(0.0015, this.floor * 3);
    const active = rms > gate;

    const older = this.samples.slice();
    this.samples.copyWithin(0, block.length);
    this.samples.set(block, N - block.length);

    // A new note makes many bands louder at once, even under notes still ringing.
    const now = bands(this.samples);
    const then = this.bands[0];
    this.flux = 0;
    if (then) for (let b = 0; b < now.length; b++) this.flux += Math.max(0, now[b] - then[b]);
    this.flux /= now.length;
    this.bands.push(now);
    if (this.bands.length > 2) this.bands.shift();
    const isOnset = active && time - this.lastOnset > 0.1 && this.flux > FLUX;
    const before = isOnset ? spectrum(older) : null;
    // Fast playing: judge what we have of the last strike before the next covers it.
    if (before && this.pending && this.pending.blocks >= 6) this.finish(before, rms);

    this.handlers.level?.({ time, rms, active });

    if (before) {
      this.lastOnset = time;
      this.pending = { time, before, peak: rms, blocks: 0 };
      this.handlers.onset?.(time);
    }

    const p = this.pending;
    if (p) {
      p.peak = Math.max(p.peak, rms);
      p.blocks++;
      if (p.blocks === QUICK_BLOCKS && this.handlers.note) {
        const f = detectPitch(this.samples, { size: 2400, lo: 70, hi: 900, clarity: 0.9 });
        if (f) this.handlers.note({ time: p.time, midi: Math.round(freqToMidi(f)) });
      }
      // Wait until the window holds only sound from after the strike.
      if (p.blocks > N / BLOCK) this.finish(spectrum(this.samples), rms);
    }

    if (active && this.handlers.frame && ++this.count % 2 === 0) {
      this.handlers.frame({ time: time + BLOCK / SAMPLE_RATE, chroma: chroma(spectrum(this.samples)) });
    }
  }

  private finish(mag: Float32Array, rms: number) {
    const p = this.pending!;
    this.pending = null;
    this.handlers.strum?.({ time: p.time, chroma: chroma(mag), note: pickedNote(p.before, mag), sustain: rms / p.peak });
  }
}

export const chordMidis = (name: string, tuning?: number[], capo = 0): number[] => {
  const shape = parseChord(name) && shapeFor(name, tuning);
  return shape ? shapeMidi(shape, tuning, capo).filter((m) => m !== null) : [];
};
