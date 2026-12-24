import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importer } from '@coderline/alphatab';
import { PNG } from 'pngjs';
import { readMusic, toInk } from '../src/import/omr.ts';

const scores: Record<string, { tex: string }> = JSON.parse(readFileSync(new URL('../scripts/fixtures/scores.json', import.meta.url), 'utf8'));

/** What was actually engraved, from the same source the picture was drawn from. */
function truth(name: string) {
  const score = importer.ScoreLoader.loadAlphaTex(scores[name].tex);
  const staff = score.tracks[0].staves[0];
  let at = 0;
  return staff.bars.flatMap((b) => {
    const out = b.voices[0].beats.filter((x) => x.notes.length).map((x) => ({
      at: at + x.playbackStart / 960,
      dur: x.playbackDuration / 960,
      notes: x.notes.map((n) => (n.isStringed ? `${n.string - 1}:${n.fret}` : String(n.realValue))).sort(),
    }));
    at += b.masterBar.calculateDuration() / 960;
    return out;
  });
}

type Tweak = (rgba: Buffer, w: number, h: number) => void;
function read(name: string, tweak?: Tweak) {
  const png = PNG.sync.read(readFileSync(new URL(`fixtures/${name}.png`, import.meta.url)));
  tweak?.(png.data, png.width, png.height);
  const r = readMusic(toInk(png.data, png.width, png.height));
  assert.ok(r, `${name}: no staves found`);
  return r;
}
const seen = (r: ReturnType<typeof read>) => r.events.map((e) => ({ at: e.at, dur: e.dur, notes: e.notes.map((n) => (n.fret !== undefined ? `${n.string}:${n.fret}` : String(n.midi))).sort() }));

for (const name of ['ode', 'mixed', 'flats', 'small', 'sixteenths', 'both', 'black', 'blacksmall']) {
  test(`reads ${name}.png exactly`, () => {
    const r = read(name);
    assert.deepEqual(seen(r).map((e) => `${e.at}+${e.dur} ${e.notes}`), truth(name).map((e) => `${e.at}+${e.dur} ${e.notes}`));
    assert.deepEqual(r.doubtful, []);
  });
}

test('reads tab.png: every string and fret', () => {
  const r = read('tab');
  assert.equal(r.kind, 'tab');
  assert.deepEqual(seen(r).map((e) => e.notes), truth('tab').map((e) => e.notes));
  assert.equal(r.barCount, 4);
});

test('reads a screenshot of plain-text tab', () => {
  const r = read('asciitab');
  assert.deepEqual(seen(r).map((e) => `${e.at} ${e.notes}`), [
    '0 1:3', '0.5 3:0', '1 4:0', '2 1:3,3:0', '2.5 4:1', '3.5 3:0', '4 0:3', '4.5 2:2', '5 3:0', '6 4:3', '7 3:0,4:0',
  ], JSON.stringify(seen(r)));
});

test('copes with dark mode, and with a dim, tilted, noisy photo', () => {
  const want = truth('ode').map((e) => e.notes.join());
  const dark = read('ode', (d) => { for (let i = 0; i < d.length; i++) if (i % 4 < 3) d[i] = 255 - d[i]; });
  assert.deepEqual(seen(dark).map((e) => e.notes.join()), want);

  const photo = read('ode', (d, w, h) => {
    const src = Buffer.from(d);
    let seed = 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sy = Math.min(h - 1, Math.max(0, Math.round(y + (x - w / 2) * 0.012)));
      seed = (seed * 16807) % 2147483647;
      const shade = 0.55 + 0.35 * (x / w);
      for (let c = 0; c < 3; c++) d[(y * w + x) * 4 + c] = Math.min(255, Math.max(0, src[(sy * w + x) * 4 + c] * shade + ((seed % 21) - 10)));
    }
  });
  const got = seen(photo).map((e) => e.notes.join());
  const right = want.filter((n, i) => got[i] === n).length;
  assert.ok(right >= want.length * 0.9, `${right}/${want.length}: ${got}`);
});

test('says there is no music in a picture without any', () => {
  assert.equal(readMusic(toInk(new Uint8Array(400 * 300 * 4).fill(255), 400, 300)), null);
});
