// Reads whatever text people copy off the web: chords over lyrics, ChordPro,
// bar charts, ASCII tab, ABC notation, or just a list of chords or notes.

import { arrange, bestOctave, type RawEvent, type RawNote } from '../core/arrange.ts';
import { fingersFor, parseChord, shapeFor, type Shape } from '../core/chords.ts';
import { makeSong, type Slot, type Song } from '../core/song.ts';
import { STANDARD, TUNINGS, mod12, parsePitch, pitchClass } from '../core/theory.ts';

export type Format = 'chords' | 'tab' | 'abc' | 'notes';
export interface Imported { song: Song; format: string; notices: string[] }
export class ImportError extends Error {}

const lines = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\t/g, '        ').replace(/[\u2010-\u2015\u2212]/g, '-').split('\n');

// ---------- what is it? ----------

const TAB_LINE = /^\s*([A-Ga-g][#b]?)?\s*[|:\]]?[-0-9hpbrstxXvV\/\\~()|<>*=.^ ]{6,}\s*(x\d+)?$/;
export const isTabLine = (l: string) => TAB_LINE.test(l) && (l.match(/-/g)?.length ?? 0) >= 4 && (l.match(/-/g)!.length > l.length * 0.3);

const chordTokens = (l: string) => l.trim().split(/[\s|,]+/).filter((t) => t && !/^(-+|%|\/+|\.+|x\d+|\(?\d+x\)?|N\.?C\.?|:|\|:|:\|)$/i.test(t));
const cleanChord = (t: string) => t.replace(/^[([{]+|[)\]},;:*]+$/g, '');
export function isChordLine(l: string): boolean {
  const tokens = chordTokens(l);
  if (!tokens.length) return false;
  const good = tokens.filter((t) => parseChord(cleanChord(t))).length;
  return good / tokens.length > 0.65;
}

export function detect(text: string): Format {
  const ls = lines(text);
  if (/^K:\s*\S/m.test(text) && /^[XTML]:/m.test(text)) return 'abc';
  if (ls.filter(isTabLine).length >= 3) return 'tab';
  const tokens = text.trim().split(/[\s,|\-]+/).filter(Boolean);
  if (tokens.length && tokens.every((t) => /^[A-G][#b♯♭]?\d$/.test(t))) return 'notes';
  // Bare letters could be either. Tunes repeat notes and run on; chord lists rarely do.
  if (tokens.length >= 7 && tokens.every((t) => /^[A-G][#b♯♭]?$/.test(t)) && tokens.some((t, i) => t === tokens[i - 1])) return 'notes';
  return 'chords';
}

export function importText(text: string, as?: Format): Imported {
  if (!text.trim()) throw new ImportError('There was nothing to read.');
  const format = as ?? detect(text);
  return { chords: importChords, tab: importTab, abc: importAbc, notes: importNotes }[format](text);
}

// ---------- headers shared by chord sheets and tab ----------

function readHeader(ls: string[]) {
  const head: Partial<Song> = {};
  const used = new Set<number>();
  ls.forEach((l, i) => {
    const directive = /^\s*\{\s*(\w+)\s*:\s*(.*?)\s*\}\s*$/.exec(l);
    const plain = /^\s*(title|song|artist|by|capo|tempo|bpm|tuning|time|key)\b\s*[:=]?\s*(.+?)\s*$/i.exec(l);
    const [key, value] = directive ? [directive[1].toLowerCase(), directive[2]] : plain && (/[:=]/.test(l) || /^\s*capo/i.test(l)) ? [plain[1].toLowerCase(), plain[2]] : ['', ''];
    if (!key) return;
    if (['title', 't', 'song'].includes(key)) head.title = value;
    else if (['artist', 'subtitle', 'st', 'by'].includes(key)) head.artist = value;
    else if (key === 'capo') {
      const n = /\d+/.exec(value);
      if (n) head.capo = Math.min(11, Number(n[0]));
      else if (!/no|none/i.test(value)) return;
    } else if (key === 'tempo' || key === 'bpm') {
      const n = Number(/\d+/.exec(value)?.[0]);
      if (n >= 30 && n <= 280) head.tempo = n;
    } else if (key === 'time') {
      const m = /(\d+)\/(\d+)/.exec(value);
      if (m) head.meter = [Number(m[1]), Number(m[2])];
    } else if (key === 'tuning') head.tuning = readTuning(value) ?? undefined;
    else if (key !== 'key') return;
    used.add(i);
  });
  if (!head.tuning) delete head.tuning;
  return { head, used };
}

/** "DADGAD", "Eb Ab Db Gb Bb Eb", "drop D", "half step down" */
export function readTuning(text: string): number[] | null {
  if (/standard/i.test(text) && !/down/i.test(text)) return [...STANDARD];
  if (/half.?step|1\/2 step/i.test(text)) return [...TUNINGS[1].midi];
  if (/(whole|full).?step/i.test(text)) return [...TUNINGS[3].midi];
  if (/drop.?d\b/i.test(text)) return [...TUNINGS[2].midi];
  const names = text.replace(/[\s,\-]+/g, '').match(/[A-Ga-g][#b♯♭]?/g);
  if (names?.length !== 6 || names.join('').length !== text.replace(/[\s,\-]+/g, '').length) return null;
  return names.map((n, s) => {
    // Nearest octave to the standard string.
    const d = mod12(pitchClass(n)! - STANDARD[s]);
    return STANDARD[s] + (d > 5 ? d - 12 : d);
  });
}

function readShape(l: string): [string, Shape] | null {
  const m = /^\s*([A-G][^\s:=]*)\s*[:=\-]*\s*\(?([xX\d]{6}|(?:[xX\d]{1,2}[\s\-]){5}[xX\d]{1,2})\)?\s*$/.exec(l);
  if (!m || !parseChord(m[1])) return null;
  const parts = m[2].length === 6 ? [...m[2]] : m[2].split(/[\s\-]/);
  const frets = parts.map((p) => (/x/i.test(p) ? -1 : Number(p)));
  const fingers = fingersFor(frets);
  return fingers && frets.length === 6 ? [m[1], { frets, fingers }] : null;
}

/** A chord typed a letter or two off its word still belongs to the whole word. */
function wordStart(line: string, col: number): number {
  for (const d of [0, -1, 1, -2, 2]) if (col + d >= line.length || (line[col + d - 1] === ' ' && line[col + d] !== ' ')) return Math.min(line.length, col + d);
  return col;
}

const SECTION = /^\s*[[({]?\s*((?:pre-?chorus|chorus|verse|intro|outro|bridge|solo|interlude|refrain|hook|tag|ending|instrumental|break|riff)\b[^\])}:]*)[\])}:]*\s*$/i;

// ---------- chord sheets ----------

function importChords(text: string): Imported {
  const ls = lines(text);
  const { head, used } = readHeader(ls);
  const chart: Slot[] = [];
  const shapes: Record<string, Shape> = {};
  const notices: string[] = [];
  const unknown = new Set<string>();
  const meter = head.meter ?? [4, 4];
  const bar = (meter[0] * 4) / meter[1];
  let section: string | undefined;
  let guessed = false;
  let firstText: string | undefined;

  const add = (chord: string, beats: number, lyric?: string) => {
    chart.push({ chord, beats, ...(lyric?.trim() && { lyric: lyric.trim() }), ...(section && { section }) });
    section = undefined;
  };
  // Nothing in a lyric sheet says how long a chord lasts, so assume a bar, or half if they're packed in.
  const share = (n: number) => { guessed = true; return n > 4 && bar % 2 === 0 ? bar / 2 : bar; };

  for (let i = 0; i < ls.length; i++) {
    if (used.has(i)) continue;
    const l = ls[i];
    if (!l.trim()) continue;
    const shape = readShape(l);
    if (shape) { shapes[shape[0]] = shape[1]; continue; }
    const sec = SECTION.exec(l) ?? /^\s*\{(?:c|comment|soc|start_of_\w+)(?::\s*(.*?))?\}\s*$/i.exec(l);
    if (sec) { section = sec[1]?.trim() || 'Chorus'; continue; }
    if (/^\s*\{.*\}\s*$/.test(l)) continue;

    const inline = [...l.matchAll(/\[([^\]]+)\]/g)].filter((m) => parseChord(m[1]));
    if (inline.length) {
      inline.forEach((m, k) => add(m[1], share(inline.length), l.slice(m.index + m[0].length, inline[k + 1]?.index).replace(/\[[^\]]*\]/g, '')));
      continue;
    }

    if (isChordLine(l)) {
      if (l.includes('|')) {
        // A bar chart: chords share the bar they are written in.
        let last = '';
        for (const cell of l.split('|').map((c) => c.replace(/:/g, ' ').trim()).filter(Boolean)) {
          const parts = cell.split(/\s+/);
          const heard = parts.map((p) => (/^[%\/.\-]+$/.test(p) ? null : cleanChord(p)));
          if (heard.every((c) => c === null)) { if (last) add(last, bar); continue; }
          const steps = bar / parts.length;
          heard.forEach((c) => {
            if (c === null && chart.length) chart[chart.length - 1].beats += steps;
            else if (c && parseChord(c)) { add(c, steps); last = c; }
            else if (c) unknown.add(c);
          });
        }
        continue;
      }
      const found = [...l.matchAll(/[^\s|,]+/g)].map((m) => ({ name: cleanChord(m[0]).replace(/^-+|-+$/g, ''), col: m.index })).filter((c) => {
        if (parseChord(c.name)) return true;
        if (/^[A-G]/.test(c.name)) unknown.add(c.name);
        return false;
      });
      const next = ls[i + 1];
      const hasWords = next?.trim() && !used.has(i + 1) && !isChordLine(next) && !SECTION.test(next) && !next.includes('[');
      const cuts = found.map((c, k) => (k && hasWords ? wordStart(next, c.col) : 0));
      found.forEach((c, k) => add(c.name, share(found.length), hasWords ? next.slice(cuts[k], cuts[k + 1]) : undefined));
      if (hasWords) i++;
      continue;
    }
    // "G-D-Em-C" and friends.
    const dashed = l.trim().split(/\s*(?:-|–|→|->|>)\s*/);
    if (dashed.length > 1 && dashed.every((t) => parseChord(t))) { dashed.forEach((c) => add(c, share(dashed.length))); continue; }
    if (!chart.length) firstText ??= l.trim();
  }
  if (!chart.length) throw new ImportError('I couldn\'t find any chords in that. Try chords like G, D, Em on their own line, or paste the tab.');
  for (const c of [...new Set(chart.map((s) => s.chord))]) if (!shapes[c] && !shapeFor(c, head.tuning)) notices.push(`No playable shape found for ${c}, so it stays silent.`);
  if (unknown.size) notices.push(`Skipped ${[...unknown].join(', ')}: not a chord I know.`);
  if (guessed) notices.push(`A chord sheet doesn't say how long each chord lasts. I gave each ${bar} beats or half that. Adjust any that feel wrong.`);
  if (firstText && !head.title && firstText.length < 60) {
    const by = /^(.+?)\s+(?:by|-)\s+(.+)$/i.exec(firstText);
    head.title = by ? by[1] : firstText;
    if (by) head.artist ??= by[2];
  }
  return {
    format: 'Chord chart', notices,
    song: makeSong({ ...head, title: head.title ?? [...new Set(chart.map((s) => s.chord))].slice(0, 4).join(' · '), kind: 'chords', chart, shapes, pattern: bar === 3 ? 'waltz-once' : 'once' }),
  };
}

// ---------- ASCII tab ----------

interface TabMark { col: number; notes: RawNote[] }

function importTab(text: string): Imported {
  const ls = lines(text);
  const { head } = readHeader(ls.map((l) => (isTabLine(l) ? '' : l)));
  const capo = head.capo ?? 0;
  const meter = head.meter ?? [4, 4];
  const bar = (meter[0] * 4) / meter[1];
  const raw: RawEvent[] = [];
  const sections: Song['sections'] = [];
  const notices: string[] = [];
  let tuning = head.tuning;
  let at = 0;
  let title = head.title;
  let section: string | undefined;

  for (let i = 0; i < ls.length; i++) {
    if (!isTabLine(ls[i])) {
      const sec = SECTION.exec(ls[i]);
      if (sec) section = sec[1].trim();
      else if (!raw.length && !title && /[a-z]{3}/i.test(ls[i]) && ls[i].length < 60 && !isChordLine(ls[i]) && !/[:=]|capo/i.test(ls[i])) title = ls[i].trim();
      continue;
    }
    let n = 1;
    while (n < 6 && i + n < ls.length && isTabLine(ls[i + n])) n++;
    if (n < 6) {
      if (n >= 3) notices.push(`Skipped a block of ${n} tab lines near line ${i + 1}: a guitar needs 6.`);
      i += n - 1;
      continue;
    }
    const block = ls.slice(i, i + 6);
    const labels = block.map((l) => /^\s*([A-Ga-g][#b]?)/.exec(l)?.[1]);
    if (!tuning && labels.every(Boolean)) tuning = readTuning([...labels].reverse().join(' ')) ?? undefined;
    const strings = tuning ?? STANDARD;
    // Blank out the labels so columns still line up across the block.
    const body = block.map((l) => l.replace(/^\s*[A-Ga-g][#b]?/, (m) => ' '.repeat(m.length)));
    const width = Math.max(...body.map((l) => l.length));

    const isBar = (c: number) => body.filter((l) => l[c] === '|').length >= 4;
    const bars: number[] = [];
    for (let c = 0; c < width; c++) if (isBar(c) && !isBar(c - 1)) bars.push(c);
    const start = Math.min(...body.map((l) => l.search(/[-0-9]/)));
    if (!bars.length || bars[0] > start) bars.unshift(start - 1);
    if (width - bars.at(-1)! > 3) bars.push(width);

    const above = i > 0 && isChordLine(ls[i - 1]) ? [...ls[i - 1].matchAll(/[^\s|]+/g)].filter((m) => parseChord(cleanChord(m[0]))) : [];
    for (let b = 0; b + 1 < bars.length; b++) {
      const [from, to] = [bars[b], bars[b + 1]];
      const marks = new Map<number, TabMark>();
      body.forEach((l, line) => {
        const s = 5 - line;
        for (const m of l.slice(0, to).matchAll(/([hpbrs\/\\~]?)(\d{1,2}|[xX])([~bv]?)/g)) {
          const col = m.index + m[1].length;
          if (col <= from) continue;
          // "12" is fret twelve, but "31" would be off the neck: two notes run together.
          const fret = /x/i.test(m[2]) ? 0 : Number(m[2]);
          if (fret > 24) continue;
          const dead = /x/i.test(m[2]);
          const tech = m[1] || m[3] || undefined;
          const mark = marks.get(col) ?? { col, notes: [] };
          mark.notes.push({ midi: strings[s] + capo + fret, string: s, fret, ...(tech && { tech }), ...(dead && { dead }) });
          marks.set(col, mark);
        }
      });
      const cols = [...marks.values()].sort((x, y) => x.col - y.col);
      // The tens digit of "10" can sit one column left of a "7" in the same chord.
      for (let k = cols.length - 1; k > 0; k--) {
        const [p, q] = [cols[k - 1], cols[k]];
        if (q.col - p.col === 1 && !p.notes.some((x) => q.notes.some((y) => x.string === y.string)) && p.notes.some((x) => x.fret! > 9)) {
          p.notes.push(...q.notes);
          cols.splice(k, 1);
        }
      }
      if (to - from < 3) continue;
      if (section) { sections.push({ at, name: section }); section = undefined; }
      placeInBar(cols, from, to, bar).forEach((t, k, all) => {
        const chord = above.find((m) => Math.abs(m.index - cols[k].col) <= 2 && m.index > from && m.index < to)?.[0];
        raw.push({ at: at + t, dur: (all[k + 1] ?? bar) - t, notes: cols[k].notes, ...(chord && { chord: cleanChord(chord) }) });
      });
      at += bar;
    }
    i += 5;
  }
  if (!raw.length) throw new ImportError('That looks like tab, but I couldn\'t find six lines together with numbers on them.');
  notices.push('Text tab only hints at rhythm through spacing. If you know the song, trust your ear over the timing shown here.');
  const { events } = arrange(raw, tuning ?? STANDARD, capo);
  return { format: 'Guitar tab', notices, song: makeSong({ ...head, title: title ?? 'Pasted tab', kind: 'notes', tuning: tuning ?? [...STANDARD], events, sections }) };
}

/** Turn column positions into beats, snapped to the coarsest grid that keeps notes apart. */
function placeInBar(cols: { col: number }[], from: number, to: number, bar: number): number[] {
  if (!cols.length) return [];
  const width = to - from;
  // Tabs pad the start of a bar with a dash or two. More than that is a rest.
  const pad = Math.min(cols[0].col - from, Math.max(2, Math.round(width * 0.12)));
  const spots = cols.map((c) => ((c.col - from - pad) / (width - pad)) * bar);
  for (const grid of [1, 0.5, 0.25, 0.125]) {
    const snapped = spots.map((s) => Math.min(bar - grid, Math.round(s / grid) * grid));
    const apart = snapped.every((s, i) => !i || s > snapped[i - 1]);
    const close = spots.every((s, i) => Math.abs(s - snapped[i]) <= Math.max(0.13, grid * 0.3));
    if (apart && (close || grid <= 0.25)) return snapped;
  }
  return cols.map((_, i) => (i * bar) / cols.length);
}

// ---------- ABC notation ----------

const KEY_FIFTHS: Record<string, number> = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7 };
const MODE_SHIFT: Record<string, number> = { maj: 0, ion: 0, m: -3, min: -3, aeo: -3, dor: -2, phr: -4, lyd: 1, mix: -1, loc: -5 };
/** Letter (C=0..B=6) to the sharp or flat a key signature puts on it. */
export function keyAccidentals(fifths: number): number[] {
  const acc = [0, 0, 0, 0, 0, 0, 0];
  const order = [3, 0, 4, 1, 5, 2, 6];
  for (let i = 0; i < Math.abs(fifths); i++) acc[fifths > 0 ? order[i] : order[6 - i]] = Math.sign(fifths);
  return acc;
}
export const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];

function importAbc(text: string): Imported {
  const head: Record<string, string> = {};
  const body: string[] = [];
  for (const l of lines(text)) {
    const m = /^([A-Za-z]):\s*(.*)$/.exec(l);
    if (m && m[1] !== 'w') head[m[1]] ??= m[2].split('%')[0].trim();
    else if (!m && !l.startsWith('%')) body.push(l.split('%')[0]);
  }
  const frac = (s: string | undefined, or: number) => { const m = /(\d+)\/(\d+)/.exec(s ?? ''); return m ? Number(m[1]) / Number(m[2]) : or; };
  const meterText = head.M === 'C' ? '4/4' : head.M === 'C|' ? '2/2' : head.M ?? '4/4';
  const mm = /(\d+)\/(\d+)/.exec(meterText);
  const meter: [number, number] = mm ? [Number(mm[1]), Number(mm[2])] : [4, 4];
  const unit = frac(head.L, meter[0] / meter[1] < 0.75 ? 1 / 16 : 1 / 8) * 4;
  const km = /^([A-G][#b]?)\s*([A-Za-z]*)/.exec(head.K ?? 'C');
  const mode = (km?.[2] ?? '').toLowerCase().slice(0, 3);
  const keyAcc = keyAccidentals((KEY_FIFTHS[km?.[1] ?? 'C'] ?? 0) + (MODE_SHIFT[mode] ?? 0));
  const tempo = Number(/=\s*(\d+)/.exec(head.Q ?? '')?.[1] ?? /^\d+$/.exec(head.Q ?? '')?.[0] ?? 0);

  const raw: RawEvent[] = [];
  let at = 0;
  let barAcc: Record<number, number> = {};
  let chord: string | undefined;
  let skew = 1;
  let tuplet = { left: 0, scale: 1 };
  let tie = false;
  const src = body.join('\n').replace(/![^!]*!|\{[^}]*\}|\[[A-Za-z]:[^\]]*\]/g, '');
  const re = /"([^"]*)"|\((\d)(?::(\d*))?(?::\d*)?|(\[)?((?:[_^=]*[A-Ga-g][,']*\/*\d*(?:\/\d*)?)+)(\])(\d*\/*\d*)|([_^=]*)([A-Ga-gzx])([,']*)(\d*)(\/*)(\d*)|([<>]+)|(-)|(:?\|[:|\]]?|::)/g;
  const length = (a: string, slash: string, b: string) => (Number(a) || 1) / (slash ? Number(b) || 2 ** slash.length : 1);
  const pitch = (acc: string, letter: string, oct: string) => {
    const i = 'CDEFGAB'.indexOf(letter.toUpperCase());
    let o = letter === letter.toLowerCase() ? 72 : 60;
    for (const c of oct) o += c === ',' ? -12 : 12;
    const key = i + o * 10;
    if (acc) barAcc[key] = acc[0] === '^' ? acc.length : acc[0] === '_' ? -acc.length : 0;
    return o + LETTER_PC[i] + (barAcc[key] ?? keyAcc[i]);
  };
  const push = (notes: RawNote[], len: number) => {
    let dur = len * unit * skew;
    skew = 1;
    if (tuplet.left > 0) { dur *= tuplet.scale; tuplet.left--; }
    const prev = raw.at(-1);
    if (tie && prev && notes.length && prev.notes[0]?.midi === notes[0].midi) prev.dur += dur;
    else if (notes.length || chord) raw.push({ at, dur, notes, ...(chord && { chord }) });
    tie = false;
    chord = undefined;
    at += dur;
  };
  for (const m of src.matchAll(re)) {
    if (m[1] !== undefined) { if (parseChord(m[1])) chord = m[1]; }
    else if (m[2]) { const n = Number(m[2]); tuplet = { left: n, scale: (Number(m[3]) || (n === 3 || n === 6 ? 2 * (n / 3) : 3)) / n }; }
    else if (m[4]) {
      const notes = [...m[5].matchAll(/([_^=]*)([A-Ga-g])([,']*)(\d*)(\/*)(\d*)/g)];
      const outer = /^(\d*)(\/*)(\d*)$/.exec(m[7])!;
      push(notes.map((n) => ({ midi: pitch(n[1], n[2], n[3]) })), length(notes[0][4], notes[0][5], notes[0][6]) * length(outer[1], outer[2], outer[3]));
    } else if (m[9]) {
      push(/[zx]/.test(m[9]) ? [] : [{ midi: pitch(m[8], m[9], m[10]) }], length(m[11], m[12], m[13]));
    } else if (m[14]) {
      const k = 2 ** -m[14].length;
      const [first, second] = m[14][0] === '>' ? [2 - k, k] : [k, 2 - k];
      const prev = raw.at(-1);
      if (prev) { at += prev.dur * (first - 1); prev.dur *= first; skew = second; }
    } else if (m[15]) tie = true;
    else if (m[16]) barAcc = {};
  }
  if (!raw.some((e) => e.notes.length)) throw new ImportError('That looks like ABC notation, but there were no notes in it.');
  return finishNotes(raw, { title: head.T || 'Pasted tune', artist: head.C, meter, ...(tempo && { tempo }) }, 'ABC notation', []);
}

// ---------- a list of note names ----------

function importNotes(text: string): Imported {
  const raw: RawEvent[] = [];
  const skipped: string[] = [];
  let at = 0;
  let prev = 67;
  for (const l of lines(text)) {
    const tokens = l.split(/[\s,|\-]+/).filter(Boolean);
    tokens.forEach((t, i) => {
      let midi = parsePitch(t);
      if (midi === null) {
        const pc = pitchClass(t);
        if (pc === null) { skipped.push(t); return; }
        // No octave given: take the nearest one, which is how tunes usually move.
        const up = mod12(pc - prev);
        midi = prev + (up > 6 ? up - 12 : up);
      }
      prev = midi;
      const dur = i === tokens.length - 1 ? 2 : 1;
      raw.push({ at, dur, notes: [{ midi }] });
      at += dur;
    });
  }
  if (!raw.length) throw new ImportError('I couldn\'t find any note names in that.');
  const notices = ['Note names carry no rhythm, so every note gets one beat and the last on each line gets two.'];
  if (skipped.length) notices.push(`Skipped ${skipped.slice(0, 5).join(', ')}.`);
  return finishNotes(raw, { title: 'Pasted notes' }, 'Note names', notices);
}

/** Shared by everything that starts from written pitches rather than fret numbers. */
export function finishNotes(raw: RawEvent[], head: Partial<Song>, format: string, notices: string[]): Imported {
  const tuning = head.tuning ?? [...STANDARD];
  const shift = bestOctave(raw, tuning, head.capo);
  const moved = raw.map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n, midi: n.midi + shift })) }));
  const { events, lost } = arrange(moved, tuning, head.capo);
  if (lost) notices.push(`${lost} ${lost === 1 ? 'note was' : 'notes were'} out of reach on one guitar and left out.`);
  if (shift !== -12 && shift !== 0) notices.push('Moved by an octave so it sits comfortably on a guitar.');
  const song = makeSong({ ...head, kind: 'notes', tuning, events, staffShift: shift });
  return { format, notices, song };
}
