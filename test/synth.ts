// A rough synthetic guitar, so detection can be tested without a player.
import { BLOCK, Listener, SAMPLE_RATE, chordMidis, type Handlers } from '../src/core/listen.ts';
import { midiToFreq } from '../src/core/theory.ts';

export function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rand = () => number;
interface Pluck { rand: Rand; decay?: number; gain?: number; until?: number; cents?: number }

/** Add one plucked string with random tone, slight detuning and inharmonicity. */
export function pluck(out: Float32Array, midi: number, at: number, { rand, decay = 1.5, gain = 0.05, until = Infinity, cents = (rand() - 0.5) * 16 }: Pluck) {
  const f0 = midiToFreq(midi + cents / 100);
  const start = Math.round(at * SAMPLE_RATE);
  const end = Math.min(out.length, Math.round(until * SAMPLE_RATE), start + 4 * decay * SAMPLE_RATE);
  for (let h = 1; h <= 14; h++) {
    const f = f0 * h * Math.sqrt(1 + 0.00005 * h * h);
    const amp = ((gain * (0.4 + 1.2 * rand())) / h ** 1.1) * (h === 1 && midi < 48 ? 0.5 : 1);
    const tau = decay / (1 + 0.25 * (h - 1));
    // Rotating a phasor is far quicker than calling sin and exp per sample.
    const w = (6.2831853 * f) / SAMPLE_RATE;
    const k = Math.exp(-1 / (tau * SAMPLE_RATE));
    const [c, s] = [Math.cos(w) * k, Math.sin(w) * k];
    const phase = rand() * 6.28;
    let [x, y] = [Math.cos(phase) * amp, Math.sin(phase) * amp];
    for (let i = start; i < end; i++) {
      // Quick attack, and a finger lifting off takes a moment to stop the string.
      out[i] += y * Math.min(1, (i - start) / (0.002 * SAMPLE_RATE), (end - i) / (0.04 * SAMPLE_RATE));
      [x, y] = [x * c - y * s, x * s + y * c];
    }
  }
}

export function strum(out: Float32Array, chord: string | number[], at: number, opts: Pluck) {
  const notes = Array.isArray(chord) ? chord : chordMidis(chord);
  notes.forEach((m, i) => pluck(out, m, at + i * 0.008, { ...opts, gain: 0.03 + 0.04 * opts.rand() }));
}

export const silence = (seconds: number, rand: Rand, noise = 0.0005) =>
  Float32Array.from({ length: Math.round(seconds * SAMPLE_RATE) }, () => (rand() - 0.5) * 2 * noise);

export function listen(audio: Float32Array, handlers: Handlers) {
  const listener = new Listener(handlers);
  for (let i = 0; i + BLOCK <= audio.length; i += BLOCK) listener.push(audio.subarray(i, i + BLOCK), i / SAMPLE_RATE);
  return listener;
}
