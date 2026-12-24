import test from 'node:test';
import assert from 'node:assert/strict';
import { importer } from '@coderline/alphatab';
import { importScore, loadScore } from '../src/import/score.ts';

const xmlNote = (step: string, octave: number, dur: number, extra = '') =>
  `<note>${extra}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${dur}</duration><type>quarter</type></note>`;

test('MusicXML melody lands in first position with its rhythm', () => {
  const xml = `<?xml version="1.0"?><score-partwise version="3.1"><work><work-title>Scale</work-title></work>
<part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
<direction><sound tempo="100"/></direction>${xmlNote('C', 4, 2)}${xmlNote('E', 4, 2)}${xmlNote('G', 4, 2)}</measure>
<measure number="2">${xmlNote('C', 5, 4)}${xmlNote('B', 4, 2)}</measure></part></score-partwise>`;
  const { song } = importScore(loadScore(new TextEncoder().encode(xml)));
  assert.equal(song.title, 'Scale');
  assert.deepEqual(song.meter, [3, 4]);
  assert.equal(song.tempo, 100);
  assert.deepEqual(song.events.map((e) => [e.at, e.notes[0].midi]), [[0, 48], [1, 52], [2, 55], [3, 60], [5, 59]]);
  assert.ok(song.events.every((e) => e.notes[0].fret <= 3));
});

test('guitar scores keep their own strings and frets', () => {
  const score = importer.ScoreLoader.loadAlphaTex('\\title "Lick" \\tempo 120 . 3.6.8 5.6.8 (0.4 2.3).4 r.4 7.2.4 | 1.1.1');
  const { song } = importScore(score);
  assert.deepEqual(song.events.map((e) => e.notes.map((n) => [n.string, n.fret])), [[[0, 3]], [[0, 5]], [[2, 0], [3, 2]], [[4, 7]], [[5, 1]]]);
  assert.deepEqual(song.events.map((e) => e.at), [0, 0.5, 1, 3, 4]);
  assert.equal(song.events[0].notes[0].midi, 43);
});

test('explains a file it cannot open', () => {
  assert.throws(() => loadScore(new Uint8Array([1, 2, 3])), /couldn't open/);
});
