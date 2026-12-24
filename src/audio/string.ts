// A plucked steel string (extended Karplus-Strong): a burst of noise going round
// a loop as long as one wavelength, losing brightness on every lap.

import { midiToFreq } from '../core/theory.ts';

export interface PluckOptions { seconds?: number; bright?: number; pick?: number; rate?: number; dead?: boolean }

export function renderPluck(midi: number, { seconds = 4.5, bright = 0.6, pick = 0.17, rate = 48000, dead = false }: PluckOptions = {}): Float32Array {
  const f = midiToFreq(midi);
  const out = new Float32Array(Math.round((dead ? 0.25 : seconds) * rate));
  // Thick strings ring longer and darker.
  const t60 = dead ? 0.09 : 7.5 * 2 ** (-(midi - 40) / 22);
  const damp = Math.min(0.46, 0.09 + (midi - 40) * 0.0035 + (1 - bright) * 0.12);
  const loss = 10 ** (-3 / (f * t60));
  // The averaging filter delays by `damp` samples, and an all-pass makes up the fraction.
  const period = rate / f - damp;
  const len = Math.floor(period - 0.3);
  const frac = period - len;
  const ap = (1 - frac) / (1 + frac);

  let seed = midi * 7919 + 13;
  const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  const burst = new Float32Array(len);
  let lp = 0;
  const soft = 0.25 + bright * 0.55;
  for (let i = 0; i < len; i++) { lp += soft * (noise() - lp); burst[i] = lp; }
  // Picking near the bridge or the neck cancels some overtones.
  const comb = Math.max(1, Math.round(len * pick));
  const line = new Float32Array(len);
  let mean = 0;
  for (let i = 0; i < len; i++) { line[i] = burst[i] - burst[(i - comb + len) % len]; mean += line[i] / len; }
  for (let i = 0; i < len; i++) line[i] -= mean;

  let p = 0, last = 0, apIn = 0, apOut = 0, peak = 1e-6;
  for (let i = 0; i < out.length; i++) {
    const x = line[p];
    out[i] = x;
    const filtered = loss * ((1 - damp) * x + damp * last);
    last = x;
    apOut = ap * filtered + apIn - ap * apOut;
    apIn = filtered;
    line[p] = apOut;
    p = (p + 1) % len;
    peak = Math.max(peak, Math.abs(x));
  }
  const fade = Math.round(rate * 0.05);
  for (let i = 0; i < out.length; i++) {
    out[i] *= (0.9 / peak) * Math.min(1, i / (rate * 0.0008)) * Math.min(1, (out.length - i) / fade);
  }
  return out;
}
