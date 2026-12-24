import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPluck } from '../src/audio/string.ts';
import { Scorer, summarise } from '../src/core/judge.ts';
import { detectPitch } from '../src/core/listen.ts';
import { songLength, type Song } from '../src/core/song.ts';
import { freqToMidi } from '../src/core/theory.ts';
import { importText } from '../src/import/text.ts';
import { listen, pluck, rng, silence } from './synth.ts';

test('the synth plays in tune across the neck', () => {
  for (const midi of [38, 40, 45, 52, 59, 64, 71, 76, 81]) {
    const audio = renderPluck(midi, { seconds: 1 });
    const cents = (freqToMidi(detectPitch(audio.subarray(4800, 24000), { hi: 1000 })!) - midi) * 100;
    assert.ok(Math.abs(cents) < 4, `${midi}: ${cents.toFixed(1)} cents`);
  }
});

/** Perform a song through the whole chain: sound, listener, scorer. */
function perform(song: Song, change: (i: number, notes: number[]) => { notes: number[]; late?: number } | null = (_, notes) => ({ notes }), seed = 1) {
  const spb = 60 / song.tempo;
  const lead = 0.5;
  const rand = rng(seed);
  const audio = silence(songLength(song) * spb + 1.5, rand);
  song.events.forEach((e, i) => {
    const p = change(i, e.notes.map((n) => n.midi));
    const next = song.events[i + 1];
    p?.notes.forEach((m, k) => pluck(audio, m, lead + e.at * spb + k * 0.008 + (p.late ?? 0), { rand, gain: p.notes.length > 1 ? 0.035 : 0.05, until: next ? lead + next.at * spb + 0.02 : undefined }));
  });
  const scorer = new Scorer(song, spb, (b) => lead + b * spb, [0, Infinity]);
  listen(audio, { onset: (t) => scorer.onset(t), note: (e) => scorer.note(e.time, e.midi), strum: (e) => scorer.strum(e), level: (e) => scorer.sweep(e.time) });
  scorer.sweep(Infinity);
  return summarise(song, scorer.results.values());
}

const tune = importText('E E F G G F E D C C D E E D D').song;
tune.tempo = 110;
const chords = importText('| G | D | Em | C | G | D | C | G |').song;

test('a good performance scores well, melody and chords', () => {
  for (const seed of [1, 2]) {
    assert.ok(perform(tune, undefined, seed).percent >= 93, `tune ${perform(tune, undefined, seed).percent}`);
    assert.ok(perform(chords, undefined, seed).percent >= 87, `chords ${perform(chords, undefined, seed).percent}`);
  }
});

test('wrong and missing notes cost points and point at the right bar', () => {
  const s = perform(tune, (i, notes) => (i === 5 ? null : i === 6 ? { notes: notes.map((n) => n + 3) } : { notes }));
  assert.equal(s.total - s.right, 2, JSON.stringify(s));
  assert.match(s.trouble!.bars, /bars 1 and 2/);
});

test('a fumbled chord change is named', () => {
  const s = perform(chords, (i, notes) => (i === 2 ? null : { notes }));
  assert.match(s.advice[0], /D to Em/);
});

test('late playing is called late', () => {
  const s = perform(tune, (_, notes) => ({ notes, late: 0.12 }));
  assert.ok(s.drift > 0.08 && s.advice.some((a) => /after the beat/.test(a)), JSON.stringify(s));
});
