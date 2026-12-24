import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, importText, readTuning } from '../src/import/text.ts';
import { barCount, chordsUsed } from '../src/core/song.ts';

test('chords over lyrics', () => {
  const { song } = importText(`My Song by Someone
Capo 2

[Verse 1]
G              D
Here is a line of words
Em        C
Here is another

[Chorus]
G  D  C`);
  assert.equal(song.title, 'My Song');
  assert.equal(song.artist, 'Someone');
  assert.equal(song.capo, 2);
  assert.deepEqual(song.chart!.map((s) => s.chord), ['G', 'D', 'Em', 'C', 'G', 'D', 'C']);
  assert.equal(song.chart![0].lyric, 'Here is a line');
  assert.equal(song.chart![1].lyric, 'of words');
  assert.deepEqual(song.sections.map((s) => s.name), ['Verse 1', 'Chorus']);
  assert.equal(song.events[0].notes[0].midi, 45); // G shape, capo 2
});

test('ChordPro, bar charts and simple lists', () => {
  const pro = importText('{title: Test}\n{tempo: 100}\n[Am]Hello [F]world [C]again');
  assert.equal(pro.song.tempo, 100);
  assert.deepEqual(pro.song.chart!.map((s) => s.lyric), ['Hello', 'world', 'again']);

  const bars = importText('| G | C D | % | Em / / D |');
  assert.deepEqual(bars.song.chart, [
    { chord: 'G', beats: 4 }, { chord: 'C', beats: 2 }, { chord: 'D', beats: 2 }, { chord: 'D', beats: 4 }, { chord: 'Em', beats: 3 }, { chord: 'D', beats: 1 },
  ]);
  assert.equal(barCount(bars.song), 4);

  assert.deepEqual(chordsUsed(importText('G - D - Em - C').song), ['G', 'D', 'Em', 'C']);
  assert.deepEqual(chordsUsed(importText('G D Em C').song), ['G', 'D', 'Em', 'C']);
});

test('uses the fingering the sheet gives', () => {
  const { song } = importText('G: 320033\nG  C');
  assert.deepEqual(song.events[0].notes.map((n) => n.fret), [3, 2, 0, 0, 3, 3]);
});

test('ASCII tab: pitches, timing, double digits and bars', () => {
  const { song, format } = importText(`Riff
e|-----------------|-----------------|
B|-----------------|--------------10-|
G|-----------------|-----------0-----|
D|-------0-2-------|-----2-----------|
A|---0h2-----------|-2---2-----------|
E|-0-----------3---|-0---------------|`);
  assert.equal(format, 'Guitar tab');
  const e = song.events;
  assert.deepEqual(e.slice(0, 6).map((x) => [x.notes[0].string, x.notes[0].fret, x.at]), [[0, 0, 0], [1, 0, 0.5], [1, 2, 1], [2, 0, 1.5], [2, 2, 2], [0, 3, 3]]);
  assert.equal(e[2].notes[0].tech, 'h');
  assert.equal(e[6].notes.length, 2);
  assert.equal(e.at(-1)!.notes[0].fret, 10);
  assert.equal(barCount(song), 2);
});

test('tab in another tuning', () => {
  const { song } = importText(['D', 'A', 'G', 'D', 'A', 'D'].map((n) => `${n}|--0--0--2--0--|`).join('\n'));
  assert.deepEqual(song.tuning, [38, 45, 50, 55, 57, 62]);
  assert.deepEqual(readTuning('Eb Ab Db Gb Bb Eb'), [39, 44, 49, 54, 58, 63]);
});

test('ABC notation: key, lengths, chords, ties and bars', () => {
  const { song } = importText('X:1\nT:Tune\nM:3/4\nL:1/8\nQ:1/4=90\nK:G\n"G"G2 A2 B2|"D"f2- f2 =f2|(3ABc d>e z2|');
  assert.equal(song.title, 'Tune');
  assert.equal(song.tempo, 90);
  const written = song.events.map((e) => e.notes[0].midi - song.staffShift!);
  assert.deepEqual(written, [67, 69, 71, 78, 77, 69, 71, 72, 74, 76]);
  assert.equal(song.events[3].dur, 2);
  assert.equal(song.events[8].dur, 0.75);
  assert.deepEqual(chordsUsed(song), ['G', 'D']);
});

test('a list of note names becomes a first-position tune', () => {
  assert.equal(detect('E E F G G F E D C C D E E D D'), 'notes');
  assert.equal(detect('G D Em C'), 'chords');
  const { song } = importText('E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4');
  assert.ok(song.events.every((e) => e.notes[0].fret <= 3), JSON.stringify(song.events.map((e) => e.notes[0])));
  const { finger, fret } = song.events[2].notes[0];
  assert.equal(finger, fret); // first position: finger n on fret n
});

test('says so when there is nothing to read', () => {
  assert.throws(() => importText('hello there, how are you today'), /couldn't find any chords/);
});

test('chords typed slightly off a word keep the word whole', () => {
  const { song } = importText('G            D\nWalking down the evening road\nEm           C\nEvery light is turning gold');
  assert.deepEqual(song.chart!.map((s) => s.lyric), ['Walking down', 'the evening road', 'Every light', 'is turning gold']);
});
