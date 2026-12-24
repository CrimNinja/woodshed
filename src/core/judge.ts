// Compares what was heard with what the song asked for.

import { diagnoseStrum, judgeNote } from './coach.ts';
import type { StrumHeard } from './listen.ts';
import { barLength, chordAt, type Song, type SongEvent } from './song.ts';
import { mod12 } from './theory.ts';

export type Mark = 'good' | 'early' | 'late' | 'wrong' | 'missed';
export interface Result { index: number; mark: Mark; offset: number; hint?: string }

const sounding = (e: SongEvent) => e.notes.filter((n) => !n.dead);

/** Was this strike the event's notes? */
export function judge(song: Song, e: SongEvent, heard: StrumHeard): { ok: boolean; hint?: string; strings: number[] } {
  const notes = sounding(e);
  if (!notes.length) return { ok: true, strings: [] };
  if (notes.length === 1) {
    const v = judgeNote(notes[0], heard.note, Math.max(heard.sustain, 0.13), song.tuning, song.capo);
    return { ok: v.result === 'clean', hint: v.result === 'clean' ? undefined : v.text, strings: v.result === 'clean' ? [] : [notes[0].string] };
  }
  const v = diagnoseStrum(notes, heard, song.tuning, song.capo);
  return { ok: v.ok, hint: v.hints[0] ?? (v.heard ? `That sounded more like ${v.heard}.` : undefined), strings: v.strings };
}

/** Marks a play-along. Feed it strikes; ask it what was missed as time passes. */
export class Scorer {
  results = new Map<number, Result>();
  private targets: { index: number; at: number }[];
  private pending: { index: number; time: number; offset: number }[] = [];
  private song: Song;
  private spb: number;
  private timeOf: (beat: number) => number;

  /** `timeOf` gives the moment a beat should be heard by the mic. */
  constructor(song: Song, spb: number, timeOf: (beat: number) => number, range: [number, number]) {
    this.song = song;
    this.spb = spb;
    this.timeOf = timeOf;
    this.targets = song.events.flatMap((e, index) => (e.notes.length && e.at >= range[0] - 1e-6 && e.at < range[1] - 1e-6 ? [{ index, at: e.at }] : []));
  }

  private window(k: number) {
    const gap = Math.min(this.targets[k + 1] ? this.targets[k + 1].at - this.targets[k].at : 4, k ? this.targets[k].at - this.targets[k - 1].at : 4) * this.spb;
    return Math.min(0.28, gap * 0.5);
  }

  onset(time: number) {
    let best = -1, near = Infinity;
    this.targets.forEach((t, k) => {
      if (this.results.has(t.index) || this.pending.some((p) => p.index === t.index)) return;
      const off = Math.abs(time - this.timeOf(t.at));
      if (off < near && off <= this.window(k)) [best, near] = [k, off];
    });
    if (best >= 0) this.pending.push({ index: this.targets[best].index, time, offset: time - this.timeOf(this.targets[best].at) });
  }

  private settle(time: number, ok: boolean, hint?: string): Result | null {
    const i = this.pending.findIndex((p) => Math.abs(p.time - time) < 1e-4);
    if (i < 0) return null;
    const p = this.pending[i];
    this.pending.splice(i, 1);
    const mark: Mark = !ok ? 'wrong' : p.offset < -0.09 ? 'early' : p.offset > 0.09 ? 'late' : 'good';
    const r = { index: p.index, mark, offset: p.offset, ...(hint && !ok && { hint }) };
    this.results.set(p.index, r);
    return r;
  }

  /** The quick read can confirm a right note, but never condemns one. */
  note(time: number, midi: number): Result | null {
    const p = this.pending.find((q) => Math.abs(q.time - time) < 1e-4);
    const notes = p && sounding(this.song.events[p.index]);
    return notes?.length === 1 && mod12(midi - notes[0].midi) === 0 ? this.settle(time, true) : null;
  }
  strum(heard: StrumHeard): Result | null {
    const p = this.pending.find((q) => Math.abs(q.time - heard.time) < 1e-4);
    if (!p) return null;
    const v = judge(this.song, this.song.events[p.index], heard);
    return this.settle(heard.time, v.ok, v.hint);
  }

  /** Events whose moment has passed without a strike. */
  sweep(now: number): Result[] {
    const out: Result[] = [];
    this.targets.forEach((t, k) => {
      if (this.results.has(t.index) || this.pending.some((p) => p.index === t.index)) return;
      if (now > this.timeOf(t.at) + this.window(k) + 0.05) {
        const r: Result = { index: t.index, mark: 'missed', offset: 0 };
        this.results.set(t.index, r);
        out.push(r);
      }
    });
    return out;
  }
}

export interface Summary {
  total: number; right: number; onTime: number; percent: number;
  /** Median timing error in seconds; positive is late. */
  drift: number;
  advice: string[];
  /** The stretch worth looping, in beats. */
  trouble: { from: number; to: number; bars: string } | null;
}

export function summarise(song: Song, results: Iterable<Result>, rate = 1): Summary {
  const all = [...results].sort((a, b) => a.index - b.index);
  const total = all.length;
  const hit = all.filter((r) => r.mark !== 'missed' && r.mark !== 'wrong');
  const right = hit.length;
  const onTime = hit.filter((r) => r.mark === 'good').length;
  const offs = hit.map((r) => r.offset).sort((a, b) => a - b);
  const drift = offs.length ? offs[offs.length >> 1] : 0;
  const percent = total ? Math.round((right / total) * 100) : 0;
  const bar = barLength(song);

  const byBar = new Map<number, { bad: number; n: number }>();
  for (const r of all) {
    const b = Math.floor(song.events[r.index].at / bar + 1e-6);
    const v = byBar.get(b) ?? { bad: 0, n: 0 };
    v.n++;
    if (r.mark === 'missed' || r.mark === 'wrong') v.bad++;
    byBar.set(b, v);
  }
  const worst = [...byBar].filter(([, v]) => v.bad).sort((a, b) => b[1].bad / b[1].n - a[1].bad / a[1].n || b[1].bad - a[1].bad)[0];
  const trouble = worst && percent < 97 ? (() => {
    // Practise into the hard bar, not just from it.
    const first = Math.max(0, worst[0] - 1);
    return { from: first * bar, to: (worst[0] + 1) * bar, bars: first === worst[0] ? `bar ${worst[0] + 1}` : `bars ${first + 1} and ${worst[0] + 1}` };
  })() : null;

  const advice: string[] = [];
  if (!right && total) advice.push('I barely heard you. Check the microphone level, and that your guitar is in tune.');
  else {
    // Misses right on a chord change point to the change, not the chord.
    const changes = new Map<string, number>();
    for (const r of all) {
      const e = song.events[r.index];
      if (!e.chord || (r.mark !== 'missed' && r.mark !== 'wrong')) continue;
      const from = chordAt(song, e.at - 0.01);
      if (from && from !== e.chord) changes.set(`${from} to ${e.chord}`, (changes.get(`${from} to ${e.chord}`) ?? 0) + 1);
    }
    const top = [...changes].sort((a, b) => b[1] - a[1])[0];
    if (top) advice.push(`The change from ${top[0]} is tripping you up. Practise just that change.`);
    else if (trouble) advice.push(`Most slips were in ${trouble.bars}. Loop it slowly until it feels easy.`);
    const spread = offs.length > 4 ? offs[Math.floor(offs.length * 0.8)] - offs[Math.floor(offs.length * 0.2)] : 0;
    if (Math.abs(drift) > 0.06) advice.push(drift > 0 ? 'You tend to play just after the beat. Start moving to the next note sooner.' : 'You tend to rush ahead of the beat. Wait for the click.');
    else if (spread > 0.16) advice.push('Your timing wanders. Tap your foot with the click and let your hand follow it.');
    const hints = new Map<string, number>();
    all.forEach((r) => r.hint && hints.set(r.hint, (hints.get(r.hint) ?? 0) + 1));
    const hint = [...hints].sort((a, b) => b[1] - a[1])[0];
    if (hint && hint[1] > 1) advice.push(hint[0]);
    if (percent >= 90 && rate < 1) advice.push(`Solid. Try it at ${Math.min(100, Math.round(rate * 100) + 10)}% speed.`);
    else if (percent >= 90) advice.push('That was full speed and clean. This one is yours.');
    else if (percent < 60 && rate > 0.5) advice.push(`Slow down to ${Math.max(40, Math.round(rate * 100) - 20)}%. Slow and right beats fast and wrong.`);
  }
  return { total, right, onTime, percent, drift, advice: advice.slice(0, 3), trouble };
}
