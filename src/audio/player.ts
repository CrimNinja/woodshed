// Plays a song in time and says where it is. Sounds are queued a little ahead on
// the audio clock, so a busy screen never makes the music stumble.

import { barLength, clickLength, songLength, type Song } from '../core/song.ts';
import { engine } from './engine.ts';

const AHEAD = 0.15;
interface Anchor { time: number; beat: number }

export class Player {
  song: Song;
  rate = 1;
  loop: [number, number] | null = null;
  guide = true;
  clickOn = false;
  countIn = true;
  playing = false;
  onEnd?: () => void;
  onLoop?: () => void;
  private anchors: Anchor[] = [];
  private rest = 0; // position while stopped
  private cursor = 0; // beats queued so far
  private timer = 0;
  private startsAt = 0;

  constructor(song: Song) { this.song = song; }

  /** Where the current pass through the song is pinned to the audio clock. */
  get anchor() { return this.anchors.at(-1)!; }
  get secondsPerBeat() { return 60 / (this.song.tempo * this.rate); }
  get length() { return songLength(this.song); }
  /** Song position in beats, or before the start while counting in. */
  get position() { return this.playing ? this.beatAt(engine.now - (engine.ctx.outputLatency || 0)) : this.rest; }

  beatAt(time: number): number {
    let a = this.anchors[0];
    for (const b of this.anchors) if (b.time <= time) a = b;
    return a.beat + (time - a.time) / this.secondsPerBeat;
  }
  /** When a beat sounds (or sounded) most recently, on the audio clock. */
  timeOf(beat: number): number {
    const a = this.anchors.at(-1) ?? { time: engine.now, beat: this.rest };
    return a.time + (beat - a.beat) * this.secondsPerBeat;
  }
  /** Clicks left before the music starts, or 0. */
  get counting() {
    if (!this.playing || engine.now >= this.startsAt) return 0;
    return Math.ceil((this.startsAt - engine.now) / (clickLength(this.song) * this.secondsPerBeat));
  }

  async play() {
    if (this.playing) return;
    await engine.resume();
    engine.warm(this.song.events.flatMap((e) => e.notes.map((n) => n.midi)));
    if (this.rest >= this.length - 0.01) this.rest = 0;
    if (this.loop && (this.rest < this.loop[0] || this.rest >= this.loop[1] - 0.01)) this.rest = this.loop[0];
    let start = engine.now + 0.1;
    if (this.countIn) {
      const click = clickLength(this.song);
      const n = Math.max(2, Math.round(barLength(this.song) / click));
      for (let i = 0; i < n; i++) engine.click(start + i * click * this.secondsPerBeat, i === 0);
      start += n * click * this.secondsPerBeat;
    }
    this.startsAt = start;
    this.anchors = [{ time: start, beat: this.rest }];
    this.cursor = this.rest;
    this.playing = true;
    this.timer = window.setInterval(() => this.fill(), 25);
    this.fill();
  }

  pause() {
    if (!this.playing) return;
    this.rest = Math.min(this.length, Math.max(this.anchors[0].beat, this.position));
    this.stop();
  }
  private stop() {
    this.playing = false;
    clearInterval(this.timer);
    engine.hush();
  }

  seek(beat: number) {
    const was = this.playing;
    if (was) this.stop();
    this.rest = Math.max(0, Math.min(this.length, beat));
    if (was) { const c = this.countIn; this.countIn = false; void this.play().then(() => { this.countIn = c; }); }
  }

  setRate(rate: number) {
    const was = this.playing;
    const at = this.position;
    if (was) this.stop();
    this.rate = rate;
    if (was) this.seekAndPlay(at); else this.rest = Math.max(0, at);
  }
  private seekAndPlay(at: number) { this.rest = Math.max(0, at); const c = this.countIn; this.countIn = false; void this.play().then(() => { this.countIn = c; }); }

  private fill() {
    const spb = this.secondsPerBeat;
    const end = this.loop?.[1] ?? this.length;
    for (;;) {
      const until = Math.min(end, this.beatAt(engine.now + AHEAD));
      const base = this.anchors.at(-1)!;
      if (until > this.cursor) {
        const when = (beat: number) => base.time + (beat - base.beat) * spb;
        if (this.guide) for (const e of this.song.events) if (e.at >= this.cursor - 1e-6 && e.at < until - 1e-6 && e.notes.length) engine.play(e.notes, when(e.at), e.stroke);
        if (this.clickOn) {
          const c = clickLength(this.song);
          const bar = barLength(this.song);
          for (let b = Math.ceil(this.cursor / c - 1e-6) * c; b < until - 1e-6; b += c) engine.click(when(b), Math.abs(b % bar) < 1e-6);
        }
        this.cursor = until;
      }
      if (this.cursor < end - 1e-6) return;
      if (!this.loop) {
        if (engine.now > base.time + (end - base.beat) * spb + 0.3) { this.rest = 0; this.stop(); this.onEnd?.(); }
        return;
      }
      const time = base.time + (end - base.beat) * spb;
      if (time > engine.now + AHEAD) return;
      this.anchors.push({ time, beat: this.loop[0] });
      if (this.anchors.length > 4) this.anchors.shift();
      this.cursor = this.loop[0];
      this.onLoop?.();
    }
  }
}
