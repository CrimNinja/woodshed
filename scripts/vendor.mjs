// Copies runtime assets that must be served as plain files, so the app works offline.
import { cpSync, mkdirSync } from 'node:fs';

const out = 'public/vendor';
mkdirSync(`${out}/tesseract`, { recursive: true });
cpSync('node_modules/@coderline/alphatab/dist/font/Bravura.woff2', `${out}/Bravura.woff2`);
cpSync('node_modules/@coderline/alphatab/dist/font/Bravura-OFL.txt', `${out}/Bravura-OFL.txt`);
cpSync('node_modules/tesseract.js/dist/worker.min.js', `${out}/tesseract/worker.min.js`);
for (const kind of ['', '-simd', '-relaxedsimd']) {
  cpSync(`node_modules/tesseract.js-core/tesseract-core${kind}-lstm.wasm.js`, `${out}/tesseract/tesseract-core${kind}-lstm.wasm.js`);
}
cpSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', `${out}/tesseract/eng.traineddata.gz`);
