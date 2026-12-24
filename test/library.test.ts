import test from 'node:test';
import assert from 'node:assert/strict';
import { starters } from '../src/library.ts';
import { layoutLines } from '../src/import/layout.ts';
import { importText } from '../src/import/text.ts';
import { barLength, expandChart, songLength } from '../src/core/song.ts';

test('starter songs are complete and beginner-friendly', () => {
  for (const s of starters) {
    const song = expandChart(s);
    assert.ok(song.events.length > 5, s.title);
    assert.equal(songLength(song) % barLength(song), 0, s.title);
    // Every tune's bars add up: nothing starts inside the note before it.
    song.events.forEach((e, i) => assert.ok(!i || e.at >= song.events[i - 1].at + song.events[i - 1].dur - 1e-6, `${s.title} at ${e.at}`));
    if (song.kind === 'notes') {
      assert.equal(song.events.at(-1)!.at + song.events.at(-1)!.dur <= songLength(song), true);
      const high = Math.max(...song.events.flatMap((e) => e.notes.map((n) => n.fret)));
      assert.ok(high <= (s.level! < 3 ? 4 : 5), `${s.title} reaches fret ${high}`);
    }
  }
});

test('words with positions become lines with chords above the right syllable', () => {
  const w = (text: string, col: number, row: number) => ({ text, x0: col * 10, x1: (col + text.length) * 10, y0: row * 30, y1: row * 30 + 20 });
  const text = layoutLines([w('Here', 0, 1), w('is', 5, 1), w('a', 8, 1), w('line', 10, 1), w('G', 0, 0), w('Ern', 10, 0), w('D', 0, 2), w('C', 6, 2)]);
  assert.equal(text.split('\n')[0], 'G         Em');
  const { song } = importText(text);
  assert.deepEqual(song.chart!.map((s) => [s.chord, s.lyric]), [['G', 'Here is a'], ['Em', 'line'], ['D', undefined], ['C', undefined]]);
});
