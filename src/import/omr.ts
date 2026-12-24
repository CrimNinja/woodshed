// Reads pictures of sheet music and tab. Pure pixel work, no network, no model:
// find the staves, scale each to a known size, then look for the few symbols
// that matter. Built for printed music (screenshots, PDFs, straight photos), not
// handwriting.

import DIGITS from './digits.json' with { type: 'json' };
import type { RawEvent } from '../core/arrange.ts';
import { LETTER_PC, keyAccidentals } from './text.ts';

/** Ink per pixel: 0 is paper, 1 is black. */
export interface Ink { w: number; h: number; d: Float32Array }
interface Box { x0: number; y0: number; x1: number; y1: number; n: number }
interface Line { y: number; x0: number; x1: number }
interface Staff { lines: Line[]; gap: number; x0: number; x1: number }

const S = 16; // every staff is scaled so its lines sit this many pixels apart

// ---------- clean-up ----------

export function toInk(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Ink {
  const g = new Float32Array(w * h);
  let mean = 0;
  for (let i = 0; i < g.length; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const v = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255;
    g[i] = v * a + 1 - a;
    mean += g[i];
  }
  if (mean / g.length < 0.45) for (let i = 0; i < g.length; i++) g[i] = 1 - g[i]; // dark mode
  // Paper brightness, tile by tile, evens out shadows in photos.
  const T = 48;
  const [tw, th] = [Math.ceil(w / T), Math.ceil(h / T)];
  const paper = new Float32Array(tw * th);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    const v: number[] = [];
    for (let y = ty * T; y < Math.min(h, (ty + 1) * T); y += 2) for (let x = tx * T; x < Math.min(w, (tx + 1) * T); x += 2) v.push(g[y * w + x]);
    v.sort((a, b) => a - b);
    paper[ty * tw + tx] = Math.max(0.25, v[Math.floor(v.length * 0.85)] ?? 1);
  }
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = Math.min(tw - 1, Math.max(0, x / T - 0.5));
    const fy = Math.min(th - 1, Math.max(0, y / T - 0.5));
    const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
    const at = (a: number, b: number) => paper[Math.min(th - 1, b) * tw + Math.min(tw - 1, a)];
    const p = (at(ix, iy) * (1 - fx + ix) + at(ix + 1, iy) * (fx - ix)) * (1 - fy + iy) + (at(ix, iy + 1) * (1 - fx + ix) + at(ix + 1, iy + 1) * (fx - ix)) * (fy - iy);
    d[y * w + x] = Math.min(1, Math.max(0, (1 - g[y * w + x] / p) * 1.15));
  }
  return { w, h, d };
}

/** Undo a slight tilt by sliding columns, using the angle that makes rows sharpest. */
export function straighten(ink: Ink): Ink {
  const { w, h, d } = ink;
  const sharpness = (slope: number) => {
    const rows = new Float64Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 4) {
      const v = d[y * w + x];
      if (v < 0.2) continue;
      const r = Math.round(y - (x - w / 2) * slope);
      if (r >= 0 && r < h) rows[r] += 1;
    }
    let s = 0;
    for (const r of rows) s += r * r;
    return s;
  };
  let best = 0, top = sharpness(0) * 1.03;
  for (let k = -24; k <= 24; k++) { const s = sharpness(k * 0.002); if (s > top) [best, top] = [k * 0.002, s]; }
  if (!best) return ink;
  const out = new Float32Array(w * h);
  for (let x = 0; x < w; x++) {
    const dy = (x - w / 2) * best;
    for (let y = 0; y < h; y++) {
      const sy = y + dy;
      const i = Math.floor(sy);
      if (i < 0 || i + 1 >= h) continue;
      out[y * w + x] = d[i * w + x] * (1 - sy + i) + d[(i + 1) * w + x] * (sy - i);
    }
  }
  return { w, h, d: out };
}

// ---------- staves ----------

function findLines({ w, h, d }: Ink): Line[] {
  const bridge = Math.max(6, w * 0.03);
  const rows: (Line & { ink: number })[] = [];
  for (let y = 0; y < h; y++) {
    let start = -1, last = -1, count = 0;
    let best: Line & { ink: number } | null = null;
    const close = () => {
      const len = last - start + 1;
      if (start >= 0 && len > Math.max(60, w * 0.12) && count / len > 0.55 && (!best || count > best.ink)) best = { y, x0: start, x1: last, ink: count };
      start = -1;
      count = 0;
    };
    for (let x = 0; x < w; x++) {
      if (d[y * w + x] < 0.1) continue;
      if (start >= 0 && x - last > bridge) close();
      if (start < 0) start = x;
      last = x;
      count++;
    }
    close();
    if (best) rows.push(best);
  }
  // Neighbouring rows are one thick line. A beam running along a line shares its
  // rows, but the line itself is far longer.
  const strong = rows.filter((r) => !rows.some((o) => Math.abs(o.y - r.y) <= 6 && r.ink < o.ink * 0.6));
  const out: Line[] = [];
  for (let i = 0; i < strong.length;) {
    let j = i;
    while (j + 1 < strong.length && strong[j + 1].y === strong[j].y + 1) j++;
    const group = strong.slice(i, j + 1);
    let sum = 0, at = 0;
    for (const r of group) {
      let row = 0;
      for (let x = r.x0; x <= r.x1; x++) row += d[r.y * w + x];
      sum += row;
      at += row * r.y;
    }
    out.push({ y: at / sum, x0: Math.min(...group.map((r) => r.x0)), x1: Math.max(...group.map((r) => r.x1)) });
    i = j + 1;
  }
  return out;
}

export function findStaves(ink: Ink): Staff[] {
  const lines = findLines(ink);
  const out: Staff[] = [];
  for (let i = 0; i < lines.length;) {
    let n = 1;
    const gap = (lines[i + 1]?.y ?? Infinity) - lines[i].y;
    if (gap >= 4) while (i + n < lines.length) {
      const next = lines[i + n];
      const span = Math.min(next.x1, lines[i].x1) - Math.max(next.x0, lines[i].x0);
      if (Math.abs(next.y - lines[i].y - n * gap) > Math.max(1.6, gap * 0.22) || span < (lines[i].x1 - lines[i].x0) * 0.6) break;
      n++;
    }
    if (n === 5 || n === 6) {
      const own = lines.slice(i, i + n);
      out.push({ lines: own, gap: (own[n - 1].y - own[0].y) / (n - 1), x0: Math.min(...own.map((l) => l.x0)), x1: Math.max(...own.map((l) => l.x1)) });
      i += n;
    } else i++;
  }
  return out;
}

// ---------- one staff at a time ----------

/** A staff cut out and scaled: line k sits at y = top + k * S. */
interface Strip { w: number; h: number; top: number; g: Float32Array; raw: Float32Array; b: Uint8Array; lines: number }

function cut(ink: Ink, staff: Staff, above: number, below: number): Strip {
  const k = S / staff.gap;
  const n = staff.lines.length;
  const pad = Math.round(staff.gap * 0.6);
  const x0 = Math.max(0, staff.x0 - pad);
  const w = Math.ceil((Math.min(ink.w - 1, staff.x1 + pad) - x0) * k);
  const top = Math.round(above * S);
  const h = top + (n - 1) * S + Math.round(below * S) + 1;
  const g = new Float32Array(w * h);
  const y0 = staff.lines[0].y;
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= ink.w || y >= ink.h ? 0 : ink.d[y * ink.w + x]);
  // Average when shrinking, interpolate when enlarging.
  const reach = Math.max(1, Math.round(1 / k));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let a = 0; a < reach; a++) for (let b = 0; b < reach; b++) {
      const sx = x0 + (x + a / reach) / k;
      const sy = y0 + (y - top + b / reach) / k;
      const [ix, iy] = [Math.floor(sx), Math.floor(sy)];
      const [fx, fy] = [sx - ix, sy - iy];
      sum += (get(ix, iy) * (1 - fx) + get(ix + 1, iy) * fx) * (1 - fy) + (get(ix, iy + 1) * (1 - fx) + get(ix + 1, iy + 1) * fx) * fy;
    }
    g[y * w + x] = sum / (reach * reach);
  }
  const b = Uint8Array.from(g, (v) => (v > 0.45 ? 1 : 0));

  // Rub out the staff lines, except where something thicker crosses them.
  const runs: number[] = [];
  const run = (x: number, y: number) => {
    let a = y, z = y;
    while (a > 0 && b[(a - 1) * w + x]) a--;
    while (z < h - 1 && b[(z + 1) * w + x]) z++;
    return [a, z];
  };
  const onLine = (x: number, y: number) => { for (const o of [0, -1, 1, -2, 2]) if (b[(y + o) * w + x]) return y + o; return -1; };
  for (let i = 0; i < n; i++) for (let x = 0; x < w; x += 5) { const y = onLine(x, top + i * S); if (y >= 0) { const [a, z] = run(x, y); runs.push(z - a + 1); } }
  runs.sort((p, q) => p - q);
  const thick = runs.length > w / 25 ? Math.min(3, runs[runs.length >> 1]) : 1;
  const raw = g.slice();
  const erase: number[] = [];
  for (let i = 0; i < n; i++) for (let x = 0; x < w; x++) {
    const y = onLine(x, top + i * S);
    if (y < 0) continue;
    // Lines are left blank around tab digits, so a short dash there is part of a 2 or a 7.
    let [l, r2] = [x, x];
    while (l > 0 && b[y * w + l - 1] && x - l < S) l--;
    while (r2 < w - 1 && b[y * w + r2 + 1] && r2 - x < S) r2++;
    if (r2 - l < S * 0.75) continue;
    const [a, z] = run(x, y);
    if (z - a + 1 <= thick + 2) for (let r = a; r <= z; r++) erase.push(r * w + x);
  }
  for (const i of erase) { b[i] = 0; g[i] = Math.min(g[i], 0.2); }
  // Faint grey lines never reach full black. Fade them where nothing crosses.
  for (let i = 0; i < n; i++) for (let x = 0; x < w; x++) {
    const y = top + i * S;
    if (g[(y - 3) * w + x] > 0.3 || g[(y + 3) * w + x] > 0.3) continue;
    for (let o = -2; o <= 2; o++) { const p = (y + o) * w + x; if (g[p] < 0.6) g[p] = Math.min(g[p], 0.05); }
  }
  return { w, h, top, g, raw, b, lines: n };
}

function blobs(s: Strip): Box[] {
  const seen = new Uint8Array(s.w * s.h);
  const out: Box[] = [];
  const stack: number[] = [];
  for (let i = 0; i < seen.length; i++) {
    if (!s.b[i] || seen[i]) continue;
    const box = { x0: s.w, y0: s.h, x1: 0, y1: 0, n: 0 };
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const [x, y] = [p % s.w, Math.floor(p / s.w)];
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y);
      box.n++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const [nx, ny] = [x + dx, y + dy];
        const q = ny * s.w + nx;
        if (nx >= 0 && ny >= 0 && nx < s.w && ny < s.h && s.b[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (box.n > 4) out.push(box);
  }
  return out.sort((a, b) => a.x0 - b.x0);
}
const wide = (b: Box) => (b.x1 - b.x0 + 1) / S;
const tall = (b: Box) => (b.y1 - b.y0 + 1) / S;
const midX = (b: Box) => (b.x0 + b.x1) / 2;
const midY = (b: Box) => (b.y0 + b.y1) / 2;

/** Columns inked all the way from the top line to the bottom one. */
function barLines(s: Strip): number[] {
  const y1 = s.top + (s.lines - 1) * S;
  const full: number[] = [];
  for (let x = 0; x < s.w; x++) {
    let n = 0;
    for (let y = s.top; y <= y1; y++) if (s.b[y * s.w + x] || s.b[y * s.w + x + 1]) n++;
    if (n >= (y1 - s.top) * 0.94) full.push(x);
  }
  const out: number[] = [];
  let start = -1;
  full.forEach((x, i) => {
    if (start < 0) start = x;
    if (full[i + 1] === x + 1) return;
    // Double bars count once.
    const at = (start + x) / 2;
    if (!out.length || at - out.at(-1)! > S * 1.2) out.push(at);
    start = -1;
  });
  return out;
}

// ---------- digits ----------

const GLYPHS = (DIGITS as [string, number, string][]).map(([ch, ratio, bits]) => ({ ch, ratio, v: normal([...bits].map((c) => Number(c) / 9)) }));
function normal(raw: number[]): number[] {
  // A slight blur forgives a pixel of misplacement in small print.
  const v = raw.map((x, i) => (x * 2 + (i % 10 ? raw[i - 1] : 0) + (i % 10 < 9 ? raw[i + 1] : 0) + (raw[i - 10] ?? 0) + (raw[i + 10] ?? 0)) / 6);
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const len = Math.hypot(...v.map((x) => x - m)) || 1;
  return v.map((x) => (x - m) / len);
}
function readGlyph(s: Strip, box: Box, only?: string): { ch: string; score: number } {
  const [W, H] = [10, 14];
  const [bw, bh] = [box.x1 - box.x0 + 1, box.y1 - box.y0 + 1];
  const v: number[] = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    let sum = 0;
    for (const a of [0.25, 0.75]) for (const b of [0.25, 0.75]) {
      sum += s.g[Math.min(s.h - 1, Math.floor(box.y0 + ((r + a) / H) * bh)) * s.w + Math.min(s.w - 1, Math.floor(box.x0 + ((c + b) / W) * bw))];
    }
    v.push(sum / 4);
  }
  const me = normal(v);
  let best = { ch: '', score: -1 };
  for (const g of GLYPHS) {
    if (only && !only.includes(g.ch)) continue;
    const score = g.v.reduce((a, x, i) => a + x * me[i], 0) - Math.abs(Math.log(g.ratio / (bw / bh))) * 0.35;
    if (score > best.score) best = { ch: g.ch, score };
  }
  // A slashed zero looks like an 8 without the waist.
  if (best.ch === '8') {
    const edge = [5, 6, 7, 8].map((r) => Math.min(Math.max(v[r * W], v[r * W + 1]), Math.max(v[r * W + 8], v[r * W + 9])));
    if (Math.min(...edge) > 0.25 && Math.min(...edge) > Math.max(...edge) * 0.65) best.ch = '0';
  }
  return best;
}

// ---------- tab ----------

export interface TabColumn { x: number; notes: { string: number; fret: number; dead: boolean }[] }
interface TabRead { cols: TabColumn[]; bars: number[]; w: number }

function readTab(ink: Ink, staff: Staff): TabRead {
  const s = cut(ink, staff, 0.9, 0.9);
  const all = blobs(s);
  const bars = barLines(s);
  // Typed tab draws bars as a stack of separate "|" characters, after the string names.
  const pipes = all.filter((b) => wide(b) < 0.25 && tall(b) > 0.55);
  for (const p of pipes) {
    if (pipes.filter((o) => Math.abs(o.x0 - p.x0) < 3).length >= 4 && !bars.some((b) => Math.abs(b - p.x0) < S)) bars.push(midX(p));
  }
  bars.sort((a, b) => a - b);
  const start = bars[0] < S * 3 ? bars[0] : 0;
  const chars: { x0: number; x1: number; line: number; ch: string }[] = [];
  for (const box of all) {
    if (box.x0 < start || tall(box) < 0.4 || tall(box) > 1.35 || wide(box) > 1.3 || wide(box) < 0.12) continue;
    const line = Math.round((midY(box) - s.top) / S);
    if (line < 0 || line > 5 || Math.abs(midY(box) - s.top - line * S) > S * 0.36) continue;
    if (bars.some((b) => b > box.x0 - 3 && b < box.x1 + 3)) continue;
    const { ch, score } = readGlyph(s, box, tall(box) > 1 ? undefined : '0123456789x');
    if (score < 0.3 || 'TAB'.includes(ch)) continue;
    chars.push({ x0: box.x0, x1: box.x1, line, ch });
  }
  const marks: { x: number; string: number; fret: number; dead: boolean }[] = [];
  const used = new Set<object>();
  for (const c of chars) {
    if (used.has(c)) continue;
    const next = chars.find((o) => o !== c && !used.has(o) && o.line === c.line && o.x0 > c.x0 && o.x0 - c.x1 < S * 0.32);
    const pair = next && /^[12]\d$/.test(c.ch + next.ch) ? next : undefined;
    if (pair) used.add(pair);
    marks.push({ x: (c.x0 + (pair ?? c).x1) / 2, string: 5 - c.line, fret: c.ch === 'x' ? 0 : Number(c.ch + (pair?.ch ?? '')), dead: c.ch === 'x' });
  }
  marks.sort((a, b) => a.x - b.x);
  const cols: TabColumn[] = [];
  for (const { x, ...note } of marks) {
    const last = cols.at(-1);
    if (last && x - last.x < S * 0.6 && !last.notes.some((n) => n.string === note.string)) last.notes.push(note);
    else cols.push({ x, notes: [note] });
  }
  return { cols, bars, w: s.w };
}

// ---------- notation ----------

interface Head { x: number; y: number; step: number; open: boolean; score: number }
interface Sign { x: number; dur: number; steps: { step: number; acc: number | null }[] }
interface StaffRead { signs: Sign[]; bars: number[]; fifths: number; meter: [number, number] | null; bass: boolean; clef: boolean; w: number }

const TILT = 0.36;
/** Points of a notehead-shaped ellipse at a given size. */
const oval = (size: number, n: number, rx = 0.62, ry = 0.43, tilt = TILT) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * 2 * Math.PI;
  const [x, y] = [Math.cos(a) * rx * S * size, Math.sin(a) * ry * S * size];
  return [x * Math.cos(tilt) + y * Math.sin(tilt), -x * Math.sin(tilt) + y * Math.cos(tilt)];
});
const CORE = [[0, 0], ...oval(0.35, 6), ...oval(0.7, 12)];
const SLIT = [[0, 0], ...[-0.24, 0.24].map((t) => [t * S * Math.cos(0.5), -t * S * Math.sin(0.5)])];
const LEDGER_SLIT = [[0, -3.5], [0, 3.5], [2, -3.5], [-2, 3.5]]; // either side of a ledger line
const RIM = oval(0.86, 18);
const WHOLE_RIM = oval(0.82, 18, 0.84, 0.48, 0); // whole notes are wider and upright
const HALO = oval(1.42, 24);

function findHeads(s: Strip, from: number): Head[] {
  const mean = (pts: number[][], x: number, y: number, from = s.g) => {
    let sum = 0;
    for (const [px, py] of pts) {
      const [i, j] = [Math.round(x + px), Math.round(y + py)];
      if (i >= 0 && j >= 0 && i < s.w && j < s.h) sum += from[j * s.w + i];
    }
    return sum / pts.length;
  };
  const found: Head[] = [];
  const bottom = s.top + 4 * S;
  for (let step = -8; step <= 16; step++) {
    const y0 = bottom - (step * S) / 2;
    if (y0 < 4 || y0 > s.h - 4) continue;
    for (let x = from; x < s.w - 4; x++) for (const dy of [0, -2, 2]) {
      const y = y0 + dy;
      const core = mean(CORE, x, y);
      const halo = mean(HALO, x, y);
      if (halo > 0.52) continue;
      if (core > 0.8) found.push({ x, y, step, open: false, score: core - halo * 0.5 - Math.abs(dy) * 0.02 });
      else if (core > 0.15) {
        const rim = Math.max(mean(RIM, x, y, s.raw), mean(WHOLE_RIM, x, y, s.raw)); // erasing lines can break a thin rim
        const slit = (step <= -2 || step >= 10) && step % 2 === 0 ? mean(LEDGER_SLIT, x, y) : mean(SLIT, x, y);
        if (rim - slit * 0.5 - halo * 0.5 > 0.62) found.push({ x, y, step, open: true, score: rim - slit * 0.5 - halo * 0.5 - Math.abs(dy) * 0.02 });
      }
    }
  }
  found.sort((a, b) => b.score - a.score);
  const kept: Head[] = [];
  for (const h of found) if (!kept.some((k) => Math.abs(k.x - h.x) < S * 0.95 && Math.abs(k.y - h.y) < S * 0.7)) kept.push(h);
  return kept.sort((a, b) => a.x - b.x);
}

/** A small speck just right of a note, with nothing above, below or beyond it. */
function hasDot(s: Strip, x: number, y: number): boolean {
  const ink = (x0: number, x1: number, y0: number, y1: number) => {
    let sum = 0, n = 0;
    for (let j = Math.round(y0); j <= y1; j++) for (let i = Math.round(x0); i <= x1; i++) { sum += j >= 0 && j < s.h && i < s.w ? s.g[j * s.w + i] : 0; n++; }
    return n ? sum / n : 0;
  };
  for (let cx = Math.round(x + S * 0.8); cx < x + S * 1.8; cx++) for (let cy = Math.round(y - S * 0.7); cy <= y + S * 0.3; cy++) {
    const dot = ink(cx - 2, cx + 2, cy - 2, cy + 2);
    if (dot < 0.6) continue;
    if (ink(cx - 2, cx + 2, cy - 8, cy - 6) < 0.15 && ink(cx - 2, cx + 2, cy + 6, cy + 8) < 0.15 && ink(cx + 6, cx + 9, cy - 5, cy + 5) < 0.12 && ink(cx - 6, cx - 5, cy - 1, cy + 1) < dot * 0.75) return true;
  }
  return false;
}

interface Stem { x: number; tip: number; up: boolean; len: number }
function findStem(s: Strip, h: Head): Stem | null {
  let best: Stem | null = null;
  for (const up of [true, false]) {
    const edge = h.x + (up ? 1 : -1) * 0.58 * S;
    for (let x = Math.round(edge - 4); x <= edge + 4; x++) {
      if (x < 0 || x >= s.w) continue;
      let y = Math.round(h.y + (up ? -2 : 2));
      const y0 = y;
      let gap = 0;
      while (y > 0 && y < s.h - 1 && gap < 3) { gap = s.b[y * s.w + x] ? 0 : gap + 1; y += up ? -1 : 1; }
      y += (up ? 1 : -1) * gap;
      const len = Math.abs(y - y0) / S;
      if (len > 2 && (!best || len > best.len)) best = { x, tip: y, up, len };
    }
  }
  return best;
}

/** Beams or flags crossing just beside the free end of a stem. */
function countBeams(s: Strip, stem: Stem): number {
  const dir = stem.up ? 1 : -1;
  const depth = Math.min(2.3, stem.len - 0.9) * S;
  let most = 0;
  for (const dx of [-7, -5, 5, 7, 9]) {
    const x = stem.x + dx;
    if (x < 0 || x >= s.w) continue;
    let n = 0, len = 0;
    for (let k = -4; k <= depth + 1; k++) {
      const y = stem.tip + dir * k;
      const on = k <= depth && y >= 0 && y < s.h && s.b[y * s.w + x];
      if (on) len++;
      else { if (len >= 0.2 * S && len <= 1.35 * S) n++; len = 0; }
    }
    most = Math.max(most, n);
  }
  return Math.min(2, most);
}

/** ♯, ♭ and ♮ differ in their uprights: ♭ has one, and ♮ starts higher on the left. */
function accidental(s: Strip, b: Box): number | null {
  if (tall(b) < 1.7 || tall(b) > 3.3 || wide(b) < 0.4 || wide(b) > 1.45) return null;
  const upright = (x0: number, x1: number) => {
    let best = { top: 0, len: 0 };
    for (let x = Math.round(x0); x <= x1; x++) {
      let top = -1, gap = 0;
      for (let y = b.y0; y <= b.y1 + 4; y++) {
        if (y <= b.y1 && s.b[y * s.w + x]) { if (top < 0) top = y; gap = 0; } else if (top >= 0 && ++gap > 3) {
          if (y - gap - top + 1 > best.len) best = { top, len: y - gap - top + 1 };
          top = -1;
          gap = 0;
        }
      }
    }
    return best;
  };
  const w = b.x1 - b.x0;
  const left = upright(b.x0, b.x0 + w * 0.42);
  const right = upright(b.x0 + w * 0.58, b.x1);
  if (left.len < S * 1.2) return null;
  if (right.len < left.len * 0.62) return -1;
  return left.top < right.top - 3 ? 0 : 1;
}

/** An accidental joined to its note by a ledger line has no outline of its own, so look beside the note. */
function touching(s: Strip, edge: number, y: number): number | null {
  const box = { x0: Infinity, x1: -1, y0: Infinity, y1: -1, n: 0 };
  for (let py = Math.max(0, Math.round(y - S * 1.9)); py <= Math.min(s.h - 1, y + S * 1.9); py++) {
    for (let px = Math.max(0, Math.round(edge - S * 1.3)); px <= edge - S * 0.3; px++) {
      if (!s.b[py * s.w + px]) continue;
      box.n++;
      box.x0 = Math.min(box.x0, px); box.x1 = Math.max(box.x1, px);
      box.y0 = Math.min(box.y0, py); box.y1 = Math.max(box.y1, py);
    }
  }
  if (box.n < 40 || Math.abs(midY(box) - y) > S * 0.6 || tall(box) < 2) return null;
  return accidental(s, box);
}

/** Erasing staff lines can cut ♯ and ♮ into two upright strokes, and ♭ into stem and bowl. */
function joinStrokes(all: Box[]): Box[] {
  const thin = (b: Box) => wide(b) < 0.5 && tall(b) > 1.5 && tall(b) < 3;
  const out: Box[] = [];
  for (const b of all) {
    const p = out.at(-1);
    const pair = p && thin(b) && thin(p) && b.x0 - p.x1 < S * 0.5 && Math.abs(midY(b) - midY(p)) < S;
    const bowl = p && thin(p) && tall(p) > 2 && b.x0 - p.x1 < 4 && wide(b) < 0.8 && tall(b) > 0.5 && tall(b) < 1.6 && midY(b) > midY(p) && b.y1 < p.y1 + 4;
    if (pair || bowl) {
      out[out.length - 1] = { x0: p.x0, x1: Math.max(p.x1, b.x1), y0: Math.min(p.y0, b.y0), y1: Math.max(p.y1, b.y1), n: p.n + b.n };
    } else out.push(b);
  }
  return out;
}

/** The two numbers of a time signature often touch. Cut them apart at the middle line. */
function splitMeter(s: Strip, all: Box[]): Box[] {
  return all.flatMap((b) => {
    if (b.x0 > S * 16 || wide(b) < 0.9 || wide(b) > 3 || tall(b) < 3.6 || tall(b) > 4.4 || Math.abs(midY(b) - s.top - 2 * S) > 4) return [b];
    const mid = Math.round(s.top + 2 * S);
    const halves = [[b.y0, mid - 1], [mid + 1, b.y1]].map(([y0, y1]) => {
      const box = { x0: b.x1, x1: b.x0, y0, y1, n: 0 };
      for (let y = y0; y <= y1; y++) for (let x = b.x0; x <= b.x1; x++) if (s.b[y * s.w + x]) { box.n++; box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); }
      return box;
    });
    // A note on its stem is as tall, but its stem half is thin.
    return halves.every((k) => wide(k) > 0.75) ? halves : [b];
  });
}

function readStaff(ink: Ink, staff: Staff, above: number, below: number): StaffRead {
  const s = cut(ink, staff, above, below);
  const all = splitMeter(s, joinStrokes(blobs(s)));
  const bottom = s.top + 4 * S;
  const inStaff = (b: Box) => b.y1 > s.top - S && b.y0 < bottom + S;
  let x = 0;
  let bass = false;
  let fifths = 0;
  let meter: [number, number] | null = null;
  let clef = all.find((b) => b.x0 < S * 8 && wide(b) > 1.2 && wide(b) < 4 && tall(b) > 1.9 && inStaff(b));
  // In rough images the clef comes apart. Gather the pieces above and below each other.
  if (clef) for (const b of all) {
    if (b.x1 > clef.x0 && b.x0 < clef.x1 - 3 && wide(b) > 0.3 && wide(b) < 3) clef = { x0: Math.min(clef.x0, b.x0), x1: Math.max(clef.x1, b.x1), y0: Math.min(clef.y0, b.y0), y1: Math.max(clef.y1, b.y1), n: clef.n + b.n };
  }
  if (clef) {
    bass = tall(clef) < 4.6;
    x = clef.x1 + 1;
    let last = clef.x1;
    // Then the key signature, tightly packed, and the time signature.
    for (const b of all) {
      if (b.x0 <= clef.x1 || !inStaff(b)) continue;
      if (b.x0 - last > S * 1.6) break;
      if (bass && wide(b) < 0.6 && tall(b) < 0.6) { last = b.x1; x = last + 1; continue; } // the clef's two dots
      const acc = tall(b) > 1.9 ? accidental(s, b) : null;
      const spansStaff = tall(b) > 1.5 && tall(b) < 2.25 && (Math.abs(b.y0 - s.top) < 5 || Math.abs(b.y1 - bottom) < 5);
      if (acc && !spansStaff) { fifths += acc; last = Math.max(last, b.x1); x = last + 1; continue; }
      break;
    }
    const tops = all.filter((b) => b.x0 >= x - 2 && b.x0 < x + S * 3 && tall(b) > 1.5 && tall(b) < 2.3 && Math.abs(midY(b) - s.top - S) < 5);
    const lows = all.filter((b) => b.x0 >= x - 2 && b.x0 < x + S * 3 && tall(b) > 1.5 && tall(b) < 2.3 && Math.abs(midY(b) - s.top - 3 * S) < 5);
    if (tops.length && lows.length && Math.abs(midX(tops[0]) - midX(lows[0])) < S * 1.5) {
      const num = (bs: Box[]) => Number(bs.map((b) => readGlyph(s, b, '0123456789').ch).join(''));
      const m: [number, number] = [num(tops), num(lows)];
      if (m[0] >= 2 && m[0] <= 12 && [2, 4, 8].includes(m[1])) meter = m;
      x = Math.max(...tops.map((b) => b.x1), ...lows.map((b) => b.x1)) + 2;
    } else {
      const c = all.find((b) => b.x0 >= x - 2 && b.x0 < x + S * 2.5 && tall(b) > 1.7 && tall(b) < 3.2 && wide(b) > 1.2 && wide(b) < 2.2 && Math.abs(midY(b) - s.top - 2 * S) < 4);
      if (c) { meter = [4, 4]; x = c.x1 + 2; }
    }
  }

  const heads = findHeads(s, x);
  const rawBars = barLines(s);
  const notes = heads.map((h) => ({ ...h, stem: findStem(s, h) })).filter((h) =>
    // Only a whole note has no stem. The gap in a double bar can pass for an open note.
    h.open ? !rawBars.some((b) => Math.abs(b - h.x) < S * 1.3) : h.stem);
  const bars = rawBars.filter((b) => !notes.some((n) => n.stem && Math.abs(n.stem.x - b) < 5) && b > x);

  const signs: Sign[] = [];
  const used = new Set<Box>();
  const groups: (typeof notes)[] = [];
  for (const n of notes) {
    const g = groups.find((k) => k.some((o) => (o.stem && n.stem ? Math.abs(o.stem.x - n.stem.x) < 4 && o.stem.up === n.stem.up : !o.stem && !n.stem && Math.abs(o.x - n.x) < S * 0.7)));
    if (g) g.push(n); else groups.push([n]);
  }
  for (const g of groups) {
    const stem = g.reduce<Stem | null>((a, n) => (n.stem && (!a || n.stem.len > a.len) ? n.stem : a), null);
    const open = g.filter((n) => n.open).length > g.length / 2;
    let dur = !stem ? 4 : open ? 2 : 1;
    if (stem && !open) {
      // The stem's free length starts at the head nearest its tip.
      const near = Math.min(...g.map((n) => Math.abs(n.y - stem.tip))) / S;
      dur /= 2 ** countBeams(s, { ...stem, len: near });
    }
    const right = Math.max(...g.map((n) => n.x));
    if (g.some((n) => hasDot(s, right, n.y))) dur *= 1.5;
    const steps = g.map((n) => {
      const left = Math.min(...g.map((o) => o.x)) - S * 0.6;
      const acc = all.find((b) => !used.has(b) && b.x1 < left + 3 && b.x1 > left - S * 1.1 && Math.abs((accidental(s, b) === -1 ? b.y1 - S * 0.5 : midY(b)) - n.y) < S * 0.45 && accidental(s, b) !== null);
      if (acc) used.add(acc);
      return { step: n.step, acc: acc ? accidental(s, acc) : touching(s, left, n.y) };
    });
    signs.push({ x: g[0].x, dur, steps });
  }
  // Whatever is left inside the staff and the right size is a rest.
  for (const b of all) {
    if (used.has(b) || b.x0 < x || bars.some((k) => Math.abs(k - midX(b)) < S * 0.5)) continue;
    if (notes.some((n) => n.x > b.x0 - S * 0.7 && n.x < b.x1 + S * 0.7)) continue;
    if (midY(b) < s.top + S * 0.7 || midY(b) > bottom - S * 0.7) continue;
    const [bw, bh] = [wide(b), tall(b)];
    let dur = 0;
    if (bw > 0.8 && bw < 1.8 && bh > 0.3 && bh < 0.8 && b.n / (bw * bh * S * S) > 0.8) dur = Math.abs(b.y0 - s.top - S) < 5 ? 4 : 2;
    else if (bh > 2.2 && bh < 3.5 && bw > 0.6 && bw < 1.5) dur = 1;
    else if (bh > 1.35 && bh <= 2.2 && bw > 0.6 && bw < 1.5) dur = 0.5;
    if (dur) signs.push({ x: midX(b), dur, steps: [] });
  }
  signs.sort((a, b) => a.x - b.x);
  return { signs, bars, fifths, meter, bass, clef: !!clef, w: s.w };
}

/** For scripts/omr-debug.ts. */
export function inspect(ink: Ink, staff: Staff): string {
  const s = cut(ink, staff, 2.5, 2.5);
  const shapes = joinStrokes(blobs(s)).filter((b) => b.n > 20).map((b) => `  x${b.x0} w${wide(b).toFixed(2)} h${tall(b).toFixed(2)} y${((b.y0 - s.top) / S).toFixed(1)} acc=${accidental(s, b)}`);
  const r = staff.lines.length === 5 ? readStaff(ink, staff, 2.5, 2.5) : readTab(ink, staff);
  return `${shapes.join('\n')}\n${JSON.stringify(r)}`;
}

// ---------- the page ----------

export interface OmrResult {
  kind: 'staff' | 'tab' | 'both';
  events: RawEvent[];
  meter: [number, number];
  /** Bars (from 1) where the note lengths don't add up. */
  doubtful: number[];
  barCount: number;
  staves: { x0: number; x1: number; top: number; bottom: number }[];
}

export function readMusic(source: Ink): OmrResult | null {
  const ink = straighten(source);
  const staves = findStaves(ink);
  if (!staves.length) return null;
  const top = (s: Staff) => s.lines[0].y;
  const end = (s: Staff) => s.lines.at(-1)!.y;

  const staffs = staves.filter((s) => s.lines.length === 5);
  const tabs = staves.filter((s) => s.lines.length === 6);
  const reads = new Map<Staff, StaffRead>();
  for (const s of staffs) {
    const i = staves.indexOf(s);
    // Room for ledger lines, but never into the next staff.
    const above = Math.min(5, i ? (top(s) - end(staves[i - 1])) / s.gap - 0.6 : top(s) / s.gap);
    const below = Math.min(5, staves[i + 1] ? (top(staves[i + 1]) - end(s)) / s.gap - 0.6 : (ink.h - end(s)) / s.gap);
    reads.set(s, readStaff(ink, s, Math.max(0.5, above), Math.max(0.5, below)));
  }
  const meter = [...reads.values()].find((r) => r.meter)?.meter ?? guessMeter([...reads.values()]);
  const bar = (meter[0] * 4) / meter[1];

  const events: RawEvent[] = [];
  const doubtful: number[] = [];
  let barNo = 0;
  let fifths = 0;

  const eachBar = <T extends { x: number }>(items: T[], bars: number[], w: number, use: (items: T[], x0: number, x1: number) => void) => {
    const edges = [0, ...bars.filter((b) => b > S * 1.5), w].sort((a, b) => a - b);
    for (let i = 0; i + 1 < edges.length; i++) {
      const inside = items.filter((it) => it.x > edges[i] && it.x <= edges[i + 1]);
      if (inside.length) use(inside, edges[i], edges[i + 1]);
    }
  };

  const tabOf = (s: Staff) => tabs.find((t) => top(t) > end(s) && top(t) - end(s) < s.gap * 14 && !staves.some((o) => o !== t && top(o) > end(s) && top(o) < top(t)));
  if (staffs.length) {
    for (const s of staffs) {
      const r = reads.get(s)!;
      const under = tabOf(s);
      const tab = under && readTab(ink, under);
      if (r.clef) fifths = r.fifths;
      const key = keyAccidentals(fifths);
      eachBar(r.signs, r.bars, r.w, (signs, x0, x1) => {
        barNo++;
        const carried = new Map<number, number>();
        const total = signs.reduce((a, g) => a + g.dur, 0);
        const pickup = barNo === 1 && total < bar - 0.01;
        const wholeRest = signs.length === 1 && !signs[0].steps.length && signs[0].dur === 4;
        if (!pickup && !wholeRest && Math.abs(total - bar) > 0.01) doubtful.push(barNo);
        const fit = total > bar + 0.01 ? bar / total : 1;
        let at = (barNo - 1) * bar + (pickup ? bar - total : 0);
        const cols = tab?.cols.filter((c) => c.x / tab.w > (x0 - S) / r.w && c.x / tab.w <= (x1 + S * 0.5) / r.w) ?? [];
        const sounding = signs.filter((g) => g.steps.length);
        for (const g of signs) {
          const dur = g.dur * fit;
          if (g.steps.length) {
            const notes = g.steps.map(({ step, acc }) => {
              // Steps count up from the bottom line: E4 in treble clef, G2 in bass.
              const abs = step + (r.bass ? 4 + 2 * 7 : 2 + 4 * 7);
              const letter = ((abs % 7) + 7) % 7;
              if (acc !== null) carried.set(abs, acc);
              return { midi: 12 * (Math.floor(abs / 7) + 1) + LETTER_PC[letter] + (carried.get(abs) ?? key[letter]) };
            });
            const near = tab && cols.length === sounding.length ? cols[sounding.indexOf(g)]
              : tab && cols.reduce<TabColumn | undefined>((a, c) => { const far = (v: TabColumn) => Math.abs(v.x / tab.w - g.x / r.w) * r.w; return far(c) < S * 1.2 && (!a || far(c) < far(a)) ? c : a; }, undefined);
            events.push({ at, dur, notes: near ? near.notes.map((n) => ({ midi: 0, ...n })) : notes });
          }
          at += dur;
        }
      });
    }
  } else {
    for (const t of tabs) {
      const { cols, bars, w } = readTab(ink, t);
      eachBar(cols, bars, w, (inside, x0, x1) => {
        const start = barNo++ * bar;
        const lead = Math.min(inside[0].x - x0, S * 3);
        const spots = inside.map((c) => ((c.x - x0 - lead) / (x1 - x0 - lead)) * bar);
        const grid = [1, 0.5, 0.25].find((g) => new Set(spots.map((v) => Math.round(v / g))).size === spots.length && spots.every((v) => Math.round(v / g) * g < bar)) ?? 0;
        const times = spots.map((v, i) => (grid ? Math.round(v / grid) * grid : (i * bar) / spots.length));
        inside.forEach((c, i) => events.push({ at: start + times[i], dur: (times[i + 1] ?? bar) - times[i], notes: c.notes.map((n) => ({ midi: 0, ...n })) }));
      });
    }
  }
  const fromTab = events.some((e) => e.notes.some((n) => n.fret !== undefined));
  return {
    kind: staffs.length ? (fromTab ? 'both' : 'staff') : 'tab', events, meter, doubtful, barCount: barNo,
    staves: staves.map((s) => ({ x0: s.x0, x1: s.x1, top: top(s), bottom: end(s) })),
  };
}

/** Without a readable time signature, the most common bar length decides. */
function guessMeter(reads: StaffRead[]): [number, number] {
  const count = new Map<number, number>();
  for (const r of reads) {
    const edges = [0, ...r.bars, r.w];
    for (let i = 0; i + 1 < edges.length; i++) {
      const sum = r.signs.filter((g) => g.x > edges[i] && g.x <= edges[i + 1]).reduce((a, g) => a + g.dur, 0);
      if (sum) count.set(sum, (count.get(sum) ?? 0) + 1);
    }
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best === 3 ? [3, 4] : best === 2 ? [2, 4] : [4, 4];
}
