import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeFor } from '../src/core/chords.ts';
import { diagnoseStrum, judgeNote, readTune, transitionTips } from '../src/core/coach.ts';
import { chordMidis, detectPitch, matchChord, type StrumHeard } from '../src/core/listen.ts';
import { chordNotes, makeSong } from '../src/core/song.ts';
import { STANDARD, freqToMidi } from '../src/core/theory.ts';
import { listen, pluck, rng, silence, strum } from './synth.ts';

const CHORDS = ['Em', 'E', 'Am', 'A', 'D', 'Dm', 'G', 'C', 'A7', 'E7', 'D7', 'G7', 'C7', 'B7', 'Fmaj7', 'F', 'Bm', 'Em7', 'Cadd9', 'Dsus4', 'F#m', 'Bb'];
const song = makeSong({ kind: 'chords' });
const notesOf = (name: string) => chordNotes(song, name);

const cache = new Map<string, StrumHeard>();
function strumOnce(chord: string | number[], seed: number): StrumHeard {
  const key = `${chord}/${seed}`;
  if (!cache.has(key)) {
    const rand = rng(seed);
    const audio = silence(1, rand);
    strum(audio, chord, 0.4, { rand });
    const heard: StrumHeard[] = [];
    listen(audio, { strum: (s) => heard.push(s) });
    assert.equal(heard.length, 1, 'one strum should give one event');
    cache.set(key, heard[0]);
  }
  return cache.get(key)!;
}
const SEEDS = 10;

test('accepts the right chord', () => {
  const misses = [];
  for (const name of CHORDS) for (let s = 1; s <= SEEDS; s++) {
    const m = matchChord(strumOnce(name, s).chroma, chordMidis(name));
    if (!m.ok) misses.push(`${name}->${m.heard}`);
  }
  assert.ok(misses.length <= CHORDS.length * SEEDS * 0.05, `${misses.length}: ${misses.join(' ')}`);
});

test('rejects a different chord', () => {
  const pairs = [['Em', 'Am'], ['G', 'D'], ['C', 'Am'], ['D', 'A'], ['E', 'Em'], ['G', 'Em'], ['F', 'C'], ['Dm', 'D'], ['F', 'Dm'], ['A', 'Am']];
  const wrong = [];
  for (const [a, b] of pairs) for (const [played, target] of [[a, b], [b, a]]) for (let s = 1; s <= SEEDS; s++) {
    if (matchChord(strumOnce(played, s).chroma, chordMidis(target)).ok) wrong.push(`${played} as ${target}`);
  }
  assert.ok(wrong.length <= pairs.length * 2 * SEEDS * 0.03, `${wrong.length}: ${wrong.join(', ')}`);
});

test('names the string that is silent, and stays quiet on good chords', () => {
  let named = 0;
  let noisy = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const missing = chordMidis('Am').filter((m) => m !== 60);
    if (diagnoseStrum(notesOf('Am'), strumOnce(missing, s)).hints.some((h) => /The C .*B string/.test(h))) named++;
    for (const name of CHORDS) noisy += diagnoseStrum(notesOf(name), strumOnce(name, s)).hints.length;
  }
  assert.ok(named >= SEEDS * 0.8, `${named}/${SEEDS}`);
  assert.ok(noisy <= CHORDS.length * SEEDS * 0.1, `${noisy} false hints`);
});

test('follows a tune picked in quavers', () => {
  const tune = [64, 62, 60, 62, 64, 65, 67, 64, 55, 57, 59, 60, 52, 50, 48, 45, 43, 40, 67, 69, 71, 72];
  let right = 0, quick = 0, heardOnsets = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const rand = rng(seed);
    const audio = silence(tune.length * 0.3 + 1, rand, seed % 2 ? 0.0005 : 0.003); // quiet room, then a noisy one
    tune.forEach((m, i) => pluck(audio, m, 0.4 + i * 0.3, { rand, until: 0.4 + i * 0.3 + 0.32 }));
    const at = (t: number) => Math.round((t - 0.4) / 0.3);
    const got: (number | null)[] = [];
    const early: number[] = [];
    listen(audio, { onset: () => heardOnsets++, strum: (e) => (got[at(e.time)] = e.note), note: (e) => (early[at(e.time)] = e.midi) });
    tune.forEach((m, i) => {
      if (early[i] === m) quick++;
      if (got[i] === m || early[i] === m) right++;
    });
  }
  const total = tune.length * 4;
  assert.ok(heardOnsets >= total * 0.97 && heardOnsets <= total * 1.03, `onsets ${heardOnsets}/${total}`);
  assert.ok(right >= total * 0.95, `right ${right}/${total}`);
  assert.ok(quick >= total * 0.7, `quick ${quick}/${total}`);
});

test('one strum is one onset, and a ringing chord is none', () => {
  for (const noise of [0.0005, 0.003]) {
    const rand = rng(9);
    const audio = silence(6, rand, noise);
    ['G', 'G', 'Em', 'C', 'D'].forEach((c, i) => strum(audio, c, 0.5 + i, { rand }));
    const onsets: number[] = [];
    listen(audio, { onset: (t) => onsets.push(t) });
    assert.equal(onsets.length, 5, onsets.join(' '));
    onsets.forEach((t, i) => assert.ok(Math.abs(t - 0.5 - i) < 0.05, `${t}`));
  }
});

test('string check catches open, dead and wrong strings', () => {
  const b = notesOf('C').find((n) => n.string === 4)!;
  const one = (midi: number, decay = 1.5) => {
    const rand = rng(3);
    const audio = silence(1, rand);
    pluck(audio, midi, 0.4, { rand, decay });
    let e: StrumHeard;
    listen(audio, { strum: (x) => (e = x) });
    return judgeNote(b, e!.note, e!.sustain);
  };
  assert.equal(one(60).result, 'clean');
  assert.match(one(59).text, /rang open/);
  assert.match(one(61).text, /1 fret lower/);
  assert.equal(one(60, 0.04).result, 'dull');
});

test('tuner is accurate to a couple of cents and says which way to turn', () => {
  for (const midi of [38, 40, 45, 50, 55, 59, 64]) for (const cents of [-40, 0, 25]) {
    const rand = rng(midi);
    const audio = silence(0.5, rand);
    pluck(audio, midi, 0, { rand, cents });
    const got = (freqToMidi(detectPitch(audio)!) - midi) * 100;
    // Real strings ring a touch sharp of their fundamental, and so does the synth.
    assert.ok(Math.abs(got - cents) < 4, `${midi} ${cents}: ${got}`);
  }
  assert.equal(readTune(45.02, STANDARD).state, 'in');
  assert.match(readTune(44.7, STANDARD).text, /Tighten/);
  assert.match(readTune(50.4, STANDARD).text, /Loosen/);
  assert.match(readTune(69, STANDARD, 5).text, /snaps/);
});

test('change tips come from the fingerings', () => {
  const tip = (a: string, b: string) => transitionTips(shapeFor(a)!, shapeFor(b)!)[0];
  assert.match(tip('C', 'Am'), /Keep your index and middle fingers down/);
  assert.match(tip('E', 'Am'), /as one block, 1 string towards the floor/);
  assert.match(tip('D', 'A'), /./);
});
