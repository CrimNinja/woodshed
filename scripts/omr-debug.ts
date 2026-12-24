// Prints what the sheet music reader sees in an image: node scripts/omr-debug.ts file.png
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { findStaves, inspect, straighten, toInk } from '../src/import/omr.ts';

const png = PNG.sync.read(readFileSync(process.argv[2]));
const ink = straighten(toInk(png.data, png.width, png.height));
for (const s of findStaves(ink)) {
  console.log(`staff: ${s.lines.length} lines, gap ${s.gap.toFixed(1)}, x ${s.x0}-${s.x1}, y ${s.lines[0].y.toFixed(1)}`);
  console.log(inspect(ink, s));
}
