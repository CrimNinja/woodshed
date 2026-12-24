// The scrolling strip under the guitar. Tunes show sheet music and tab together,
// lined up note for note, so reading one teaches the other. Chord songs show
// chord blocks, strum arrows and words.

import { displayName } from '../core/chords.ts';
import type { Mark } from '../core/judge.ts';
import { barLength, songLength, type Song } from '../core/song.ts';
import { FINGER_COLORS, noteName, stringLabel } from '../core/theory.ts';
import { h } from './dom.ts';

const INK = '#1c2321';
const SOFT = '#8b9692';
const RULE = '#c6cfca';
const FONT = '"Bricolage Grotesque Variable", sans-serif';
const MARKS: Record<Mark, string> = { good: '#1f7a4d', early: '#c98a00', late: '#c98a00', wrong: '#d8342a', missed: '#d8342a' };
const STEP = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // pitch class to letter, spelling with sharps
const SHARP = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];

export class Roll {
  readonly el: HTMLCanvasElement;
  song: Song;
  position = 0;
  current = -1;
  loop: [number, number] | null = null;
  marks = new Map<number, Mark>();
  names = true;
  onSeek?: (beat: number) => void;
  onLoop?: (loop: [number, number] | null) => void;
  private ppb = 90;
  private hover = -1;

  constructor(song: Song) {
    this.song = song;
    this.el = h('canvas.roll', { tabIndex: 0, 'aria-label': 'Song timeline. Drag to move, drag along the bar numbers to loop a section.' });
    let drag: { x: number; at: number; loop: boolean; moved: boolean } | null = null;
    this.el.addEventListener('pointerdown', (e) => {
      drag = { x: e.offsetX, at: this.position, loop: e.offsetY < 24, moved: false };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      this.hover = e.offsetY < 24 ? e.offsetX : -1;
      this.el.style.cursor = e.offsetY < 24 ? 'col-resize' : 'grab';
      if (!drag) return;
      if (Math.abs(e.offsetX - drag.x) > 4) drag.moved = true;
      if (!drag.moved) return;
      if (drag.loop) {
        const bar = barLength(this.song);
        const [a, b] = [this.beatAt(drag.x), this.beatAt(e.offsetX)].sort((p, q) => p - q);
        const lo = Math.max(0, Math.floor(a / bar) * bar);
        this.loop = [lo, Math.min(songLength(this.song), Math.max(lo + bar, Math.ceil(b / bar) * bar))];
      } else this.onSeek?.(Math.max(0, drag.at - (e.offsetX - drag.x) / this.ppb));
    });
    this.el.addEventListener('pointerup', (e) => {
      if (drag?.loop) { if (!drag.moved) this.loop = null; this.onLoop?.(this.loop); } else if (drag && !drag.moved) {
        // A click lands on the nearest note.
        const at = this.beatAt(e.offsetX);
        const near = this.song.events.filter((v) => v.notes.length).reduce((a, v) => (Math.abs(v.at - at) < Math.abs(a - at) ? v.at : a), 0);
        this.onSeek?.(near);
      }
      drag = null;
    });
    this.el.addEventListener('pointerleave', () => { this.hover = -1; });
  }

  static height(song: Song) { return song.kind === 'notes' ? 262 : 196; }
  private get headX() { return Math.max(150, this.el.clientWidth * 0.27); }
  private beatAt(x: number) { return this.position + (x - this.headX) / this.ppb; }

  draw() {
    const { el, song } = this;
    const [w, hgt] = [el.clientWidth, el.clientHeight];
    if (!w || !hgt) return;
    const k = Math.min(2, devicePixelRatio);
    if (el.width !== Math.round(w * k) || el.height !== Math.round(hgt * k)) { el.width = Math.round(w * k); el.height = Math.round(hgt * k); }
    const g = el.getContext('2d')!;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, hgt);
    // Fast tunes need more room per beat, chord charts less.
    const quick = song.events.some((e) => e.dur < 0.5 && e.notes.length);
    this.ppb = song.kind === 'chords' ? 62 : quick ? 132 : 92;
    const X = (beat: number) => this.headX + (beat - this.position) * this.ppb;
    const bar = barLength(song);
    const end = songLength(song);
    const [from, to] = [this.position - this.headX / this.ppb - 1, this.position + (w - this.headX) / this.ppb + 1];

    const loop = this.loop;
    if (loop) {
      g.fillStyle = 'rgba(31, 90, 69, 0.09)';
      g.fillRect(X(loop[0]), 0, (loop[1] - loop[0]) * this.ppb, hgt);
      g.fillStyle = '#1f5a45';
      g.fillRect(X(loop[0]), 0, (loop[1] - loop[0]) * this.ppb, 3);
    }
    const [top, bottom] = song.kind === 'notes' ? this.notes(g, X, from, to, w) : this.chords(g, X, from, to);

    // Bars, numbered along the top edge.
    g.textBaseline = 'alphabetic';
    for (let b = Math.max(0, Math.floor(from / bar)); b * bar <= Math.min(end, to); b++) {
      const x = X(b * bar);
      g.fillStyle = b * bar >= end - 1e-6 ? INK : SOFT;
      g.globalAlpha = 0.6;
      g.fillRect(x - 12, top, b * bar >= end - 1e-6 ? 3 : 1, bottom - top);
      g.globalAlpha = 1;
      if (b * bar >= end - 1e-6) break;
      g.fillStyle = SOFT;
      g.font = `500 11px ${FONT}`;
      g.textAlign = 'left';
      g.fillText(String(b + 1), x - 8, 17);
      const s = song.sections.find((q) => Math.abs(q.at - b * bar) < 0.01);
      if (s) { g.fillStyle = INK; g.font = `650 12px ${FONT}`; g.fillText(s.name, x + 10, 17); }
    }
    if (this.hover >= 0 && !loop) { g.fillStyle = '#1f5a45'; g.font = `500 11px ${FONT}`; g.textAlign = 'center'; g.fillText('Drag to loop bars', Math.min(w - 60, Math.max(60, this.hover)), 17); }

    g.fillStyle = '#1f5a45';
    g.fillRect(this.headX - 1, 22, 2, hgt - 26);
    g.beginPath();
    g.moveTo(this.headX - 6, 20); g.lineTo(this.headX + 6, 20); g.lineTo(this.headX, 28);
    g.fill();
  }

  private mark(g: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const m = this.marks.get(i);
    if (!m) return;
    g.fillStyle = MARKS[m];
    g.font = `650 11px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(m === 'good' ? '✓' : m === 'early' ? 'early' : m === 'late' ? 'late' : m === 'missed' ? 'missed' : '✗', x, y);
  }

  private notes(g: CanvasRenderingContext2D, X: (b: number) => number, from: number, to: number, w: number): [number, number] {
    const { song } = this;
    const sp = 9;
    const staffTop = 56;
    const E4 = staffTop + 4 * sp; // bottom line
    const tabTop = 146;
    const gap = 17;
    g.lineWidth = 1;
    g.fillStyle = RULE;
    for (let i = 0; i < 5; i++) g.fillRect(0, staffTop + i * sp, w, 1);
    for (let i = 0; i < 6; i++) g.fillRect(0, tabTop + i * gap, w, 0.8 + i * 0.22);

    const shift = song.staffShift ?? -12;
    song.events.forEach((e, i) => {
      if (e.at + e.dur < from || e.at > to) return;
      const x = X(e.at);
      const on = i === this.current;
      if (e.chord) { g.fillStyle = INK; g.font = `650 14px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(displayName(e.chord), x, 40); }
      if (on) {
        g.fillStyle = 'rgba(232, 163, 23, 0.16)';
        g.beginPath(); g.roundRect(x - 17, 30, 34, tabTop + 5 * gap - 16, 10); g.fill();
      }
      // Staff
      const steps = e.notes.filter((n) => !n.dead).map((n) => {
        const written = n.midi - shift;
        const pc = ((written % 12) + 12) % 12;
        return { n, y: E4 - ((Math.floor(written / 12) - 1) * 7 + STEP[pc] - 30) * (sp / 2), sharp: SHARP[pc] };
      });
      if (steps.length) {
        const solid = e.dur < 1.99;
        const mid = steps.reduce((a, s) => a + s.y, 0) / steps.length;
        const up = mid > staffTop + 2 * sp;
        for (const s of steps) {
          g.fillStyle = SOFT;
          for (let y = E4 + sp; y <= s.y + 1; y += sp) g.fillRect(x - 10, y, 20, 1.2);
          for (let y = staffTop - sp; y >= s.y - 1; y -= sp) g.fillRect(x - 10, y, 20, 1.2);
          const c = s.n.fret ? FINGER_COLORS[s.n.finger] : INK;
          g.save();
          g.translate(x, s.y);
          g.rotate(-0.3);
          g.beginPath();
          g.ellipse(0, 0, 6.6, 4.9, 0, 0, 7);
          if (solid) { g.fillStyle = c; g.fill(); } else { g.lineWidth = 2.4; g.strokeStyle = c; g.fillStyle = '#f7f8f5'; g.fill(); g.stroke(); }
          g.restore();
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          if (this.names) { g.fillStyle = solid ? '#fff' : c; g.font = `700 8px ${FONT}`; g.fillText(noteName(s.n.midi)[0], x, s.y + 0.6); }
          if (s.sharp) { g.fillStyle = INK; g.font = '17px Bravura'; g.textBaseline = 'alphabetic'; g.fillText('\ue262', x - 14, s.y); }
          if ([0.75, 1.5, 3, 6].some((d) => Math.abs(e.dur - d) < 0.02)) { g.fillStyle = INK; g.beginPath(); g.arc(x + 11, s.y - 2, 1.7, 0, 7); g.fill(); }
        }
        if (e.dur < 3.99) {
          const ys = steps.map((s) => s.y);
          const [a, b] = up ? [Math.max(...ys), Math.min(...ys) - 29] : [Math.min(...ys), Math.max(...ys) + 29];
          const sx = up ? x + 5.9 : x - 6.5;
          g.fillStyle = INK;
          g.fillRect(sx, Math.min(a, b), 1.2, Math.abs(a - b));
          if (e.dur < 0.99) { g.font = `${sp * 3.6}px Bravura`; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText(e.dur < 0.45 ? (up ? '\ue242' : '\ue243') : up ? '\ue240' : '\ue241', sx, b); }
        }
      }
      // Tab
      for (const n of e.notes) {
        const y = tabTop + (5 - n.string) * gap;
        const c = n.dead ? SOFT : FINGER_COLORS[n.finger];
        const len = Math.max(0, Math.min(e.dur, 8) * this.ppb - 26);
        g.fillStyle = c;
        g.globalAlpha = 0.26;
        g.beginPath(); g.roundRect(x, y - 4, len + 8, 8, 4); g.fill();
        g.globalAlpha = 1;
        g.beginPath(); g.arc(x, y, on ? 10.5 : 8.8, 0, 7);
        if (n.fret === 0 && !n.dead) { g.fillStyle = '#f7f8f5'; g.fill(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); g.fillStyle = INK; } else { g.fill(); g.fillStyle = '#fff'; }
        g.font = `700 12px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(n.dead ? '×' : String(n.fret), x, y + 0.8);
      }
      this.mark(g, i, x, tabTop + 5 * gap + 20);
    });

    // Fixed labels on the left, fading into the paper.
    const fade = g.createLinearGradient(0, 0, 104, 0);
    fade.addColorStop(0.62, '#f7f8f5');
    fade.addColorStop(1, 'rgba(247, 248, 245, 0)');
    g.fillStyle = fade;
    g.fillRect(0, 26, 104, tabTop + 5 * gap);
    g.fillStyle = INK;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.font = `${sp * 4}px Bravura`;
    g.fillText('\ue050', 14, staffTop + 3 * sp);
    g.font = `600 11px ${FONT}`;
    g.textBaseline = 'middle';
    for (let s = 0; s < 6; s++) {
      g.fillStyle = SOFT;
      const label = stringLabel(s, song.tuning).split(' string')[0];
      g.fillText(label, 14, tabTop + (5 - s) * gap + 1);
    }
    return [staffTop, tabTop + 5 * gap + 1];
  }

  private chords(g: CanvasRenderingContext2D, X: (b: number) => number, from: number, to: number): [number, number] {
    const { song } = this;
    const [top, tall] = [34, 58];
    const strumY = top + tall + 24;
    const starts = song.events.flatMap((e, i) => (e.chord ? [{ e, i }] : []));
    starts.forEach(({ e, i }, k) => {
      const until = starts[k + 1]?.e.at ?? songLength(song);
      if (until < from || e.at > to) return;
      const on = this.current >= i && this.current < (starts[k + 1]?.i ?? Infinity);
      const [x, wide] = [X(e.at) - 6, (until - e.at) * this.ppb - 6];
      g.fillStyle = on ? '#1f5a45' : '#e3e9e5';
      g.beginPath(); g.roundRect(x, top, wide, tall, 9); g.fill();
      g.save();
      g.beginPath(); g.rect(x, top, wide, tall + 200); g.clip();
      g.fillStyle = on ? '#fff' : INK;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = `700 24px ${FONT}`;
      // A long chord keeps its name in view until it has gone by.
      const name = displayName(e.chord!);
      g.fillText(name, Math.min(Math.max(x + 13, 14), x + wide - 14 - g.measureText(name).width), top + tall / 2 + 1);
      g.restore();
      if (e.lyric) { g.fillStyle = on ? INK : '#5d6a66'; g.font = `${on ? 600 : 450} 16px ${FONT}`; g.textBaseline = 'alphabetic'; g.fillText(e.lyric, x + 2, strumY + 50); }
    });
    song.events.forEach((e, i) => {
      if (!e.notes.length || e.at < from || e.at > to) return;
      const x = X(e.at);
      const on = i === this.current;
      const up = e.stroke === 'up';
      const len = on ? 13 : 10;
      g.strokeStyle = on ? '#e2574c' : up ? '#5d6a66' : INK;
      g.lineWidth = on ? 3 : 2.2;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const [a, b] = up ? [strumY + len, strumY - len] : [strumY - len, strumY + len];
      const d = up ? 5 : -5;
      g.beginPath(); g.moveTo(x, a); g.lineTo(x, b); g.moveTo(x - 5, b + d); g.lineTo(x, b); g.lineTo(x + 5, b + d); g.stroke();
      this.mark(g, i, x + 17, strumY);
    });
    return [top, strumY + 20];
  }
}
