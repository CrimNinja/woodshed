// MusicXML and Guitar Pro files, read by alphaTab and flattened to one part.

import { model, importer, Settings } from '@coderline/alphatab';
import { arrange, type RawEvent, type RawNote } from '../core/arrange.ts';
import { makeSong, type Section, type Song } from '../core/song.ts';
import { STANDARD } from '../core/theory.ts';
import { parseChord } from '../core/chords.ts';
import { ImportError, finishNotes, type Imported } from './text.ts';

const QUARTER = 960;

export interface PartInfo { index: number; name: string; guitar: boolean; notes: number }
export interface ScoreImport extends Imported { parts: PartInfo[] }

export function loadScore(data: Uint8Array): model.Score {
  try {
    return importer.ScoreLoader.loadScoreFromBytes(data, new Settings());
  } catch {
    throw new ImportError('I couldn\'t open that file. Guitar Pro (.gp, .gp3 to .gpx), MusicXML and .mxl files work.');
  }
}

const isGuitar = (t: model.Track) => {
  const s = t.staves[0];
  return !s.isPercussion && s.tuning.length === 6;
};
const countNotes = (t: model.Track) => t.staves[0].bars.reduce((n, b) => n + b.voices[0].beats.reduce((m, x) => m + x.notes.length, 0), 0);

export function importScore(score: model.Score, part?: number): ScoreImport {
  const parts = score.tracks.map((t, index) => ({ index, name: t.name || `Part ${index + 1}`, guitar: isGuitar(t), notes: countNotes(t) }))
    .filter((p) => p.notes && !score.tracks[p.index].staves[0].isPercussion);
  if (!parts.length) throw new ImportError('That file has no notes a guitar could play.');
  const chosen = parts.find((p) => p.index === part) ?? parts.find((p) => p.guitar) ?? parts[0];
  const staff = score.tracks[chosen.index].staves[0];
  const notices: string[] = [];

  // alphaTab lists tunings from the thinnest string down.
  const fretted = chosen.guitar && staff.bars.some((b) => b.voices[0].beats.some((x) => x.notes.some((n) => n.isStringed)));
  const tuning = fretted ? [...staff.tuning].reverse() : [...STANDARD];
  const capo = fretted ? staff.capo : 0;
  const raw: RawEvent[] = [];
  const sections: Section[] = [];
  let at = 0;
  let voices = 1;
  for (const bar of staff.bars) {
    const mb = bar.masterBar;
    if (mb.section) sections.push({ at, name: mb.section.text || mb.section.marker });
    voices = Math.max(voices, bar.voices.filter((v) => !v.isEmpty).length);
    const byStart = new Map<number, RawEvent>();
    for (const voice of bar.voices) {
      for (const beat of voice.beats) {
        if (beat.graceType) continue;
        const start = beat.playbackStart / QUARTER;
        const dur = beat.playbackDuration / QUARTER;
        const notes: RawNote[] = [];
        for (const n of beat.notes) {
          if (n.isTieDestination) {
            // A tie is one longer note, not a second pick.
            const prev = raw.findLast((e) => e.notes.length) ?? [...byStart.values()].at(-1);
            if (prev && beat.notes.length === 1) prev.dur = Math.max(prev.dur, at + start + dur - prev.at);
            continue;
          }
          const midi = n.realValue;
          notes.push(fretted ? { midi, string: n.string - 1, fret: n.fret, ...(n.isDead && { dead: true }), ...(n.isHammerPullOrigin && { tech: 'h' }) } : { midi });
        }
        const chord = beat.chord?.name && parseChord(beat.chord.name) ? beat.chord.name : undefined;
        if (!notes.length && !chord) continue;
        const e = byStart.get(start) ?? { at: at + start, dur, notes: [] };
        e.notes.push(...notes);
        e.dur = Math.max(e.dur, dur);
        if (chord) e.chord = chord;
        if (beat.lyrics?.[0]) e.lyric = beat.lyrics[0];
        byStart.set(start, e);
      }
    }
    raw.push(...[...byStart.values()].sort((a, b) => a.at - b.at));
    at += mb.calculateDuration() / QUARTER;
  }
  // Long notes in one voice shouldn't run past the next pick in another.
  raw.forEach((e, i) => { if (raw[i + 1]) e.dur = Math.min(e.dur, raw[i + 1].at - e.at); });
  const first = score.masterBars[0];
  if (score.masterBars.some((m) => m.isRepeatStart || m.isRepeatEnd)) notices.push('Repeated sections are shown once.');
  if (score.masterBars.some((m) => m.timeSignatureNumerator !== first.timeSignatureNumerator || m.timeSignatureDenominator !== first.timeSignatureDenominator)) {
    notices.push('The time signature changes partway. Bar lines follow the first one.');
  }
  const head: Partial<Song> = {
    title: score.title || 'Opened score', ...(score.artist && { artist: score.artist }),
    tempo: Math.round(score.tempo) || 90, meter: [first.timeSignatureNumerator, first.timeSignatureDenominator], sections,
  };
  if (!fretted) return { ...finishNotes(raw, head, 'Music score', notices), parts };
  const { events } = arrange(raw, tuning, capo);
  return { format: 'Music score', notices, parts, song: makeSong({ ...head, kind: 'notes', tuning, capo, events, staffShift: -12 }) };
}
