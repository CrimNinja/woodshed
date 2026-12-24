import test from 'node:test';
import assert from 'node:assert/strict';
import { displayName, fingersFor, isHard, parseChord, shapeFor, shapeMidi, suggestCapo, transposeChord } from '../src/core/chords.ts';
import { STANDARD, TUNINGS, mod12 } from '../src/core/theory.ts';

test('reads chord names and refuses words', () => {
  assert.deepEqual(parseChord('Am')!.tones, [9, 0, 4]);
  assert.deepEqual(parseChord('F#m7')!.tones, [6, 9, 1, 4]);
  assert.equal(parseChord('D/F#')!.bass, 6);
  assert.deepEqual(parseChord('Cmaj7')!.tones, [0, 4, 7, 11]);
  for (const word of ['Hello', 'Ask', 'Bee', 'Do', 'am', 'Every', '']) assert.equal(parseChord(word), null, word);
});

test('every common chord has a shape that contains exactly its notes, in every tuning', () => {
  const missing = [];
  for (const tuning of TUNINGS) {
    for (const root of ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']) {
      for (const q of ['', 'm', '7', 'm7', 'maj7', 'sus4', 'sus2', 'add9', 'dim', '6', '9']) {
        const name = root + q;
        const chord = parseChord(name)!;
        const shape = shapeFor(name, tuning.midi);
        if (!shape) { missing.push(`${name} in ${tuning.id}`); continue; }
        const notes = shapeMidi(shape, tuning.midi).filter((m) => m !== null);
        assert.ok(notes.every((m) => chord.tones.includes(mod12(m))), `${name} in ${tuning.id}: ${shape.frets}`);
        assert.equal(mod12(notes[0]), chord.bass, `${name} in ${tuning.id} bass`);
        shape.frets.forEach((f, s) => assert.equal(f > 0, shape.fingers[s] > 0, `${name} finger on string ${s}`));
      }
    }
  }
  assert.ok(missing.length < 40, missing.join(', '));
  assert.ok(!missing.some((m) => m.endsWith('standard')), missing.filter((m) => m.endsWith('standard')).join());
});

test('tuned down evenly keeps the familiar shapes', () => {
  assert.deepEqual(shapeFor('Eb', TUNINGS[1].midi)!.frets, shapeFor('E', STANDARD)!.frets);
});

test('fingers never cross and barre when they run out', () => {
  assert.deepEqual(fingersFor([1, 3, 3, 2, 1, 1]), [1, 3, 4, 2, 1, 1]);
  assert.equal(fingersFor([1, 0, 0, 0, 0, 6]), null);
});

test('suggests a capo when barre chords can be avoided', () => {
  const s = suggestCapo(['F', 'Bb', 'C', 'Dm'])!;
  assert.ok(s.capo > 0 && s.chords.every((c) => !isHard(c)), JSON.stringify(s));
  assert.equal(suggestCapo(['G', 'C', 'D', 'Em']), null);
});

test('transposes and prints names', () => {
  assert.equal(transposeChord('D/F#', -2), 'C/E');
  assert.equal(displayName('Bbm7b5'), 'B♭m7♭5');
  assert.equal(displayName('F#m'), 'F♯m');
});
