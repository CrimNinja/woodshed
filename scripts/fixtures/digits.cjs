// Draws digits in common fonts and saves small bitmaps for the tab reader to
// compare against. Run: npx electron scripts/fixtures/digits.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const out = await win.webContents.executeJavaScript(`(async () => {
    const f = new FontFace('Bravura', 'url(../../node_modules/@coderline/alphatab/dist/font/Bravura.woff2)');
    document.fonts.add(await f.load());
    const W = 10, H = 14, out = [];
    const cv = Object.assign(document.createElement('canvas'), { width: 120, height: 120 });
    const g = cv.getContext('2d', { willReadFrequently: true });
    const fonts = ['Arial', 'bold Arial', 'Times New Roman', 'bold Times New Roman', 'Georgia', 'Courier New', 'bold Courier New', 'Consolas', 'Verdana', 'Bravura'];
    for (const font of fonts) for (const ch of font === 'Bravura' ? '0123456789' : '0123456789xTAB') {
      g.fillStyle = '#fff'; g.fillRect(0, 0, 120, 120); g.fillStyle = '#000';
      const [, b, name] = /^(bold )?(.*)$/.exec(font);
      g.font = (b ?? '') + '64px "' + name + '"';
      g.fillText(font === 'Bravura' ? String.fromCodePoint(0xe080 + Number(ch)) : ch, 30, 85);
      const d = g.getImageData(0, 0, 120, 120).data;
      const ink = (x, y) => 1 - d[(y * 120 + x) * 4] / 255;
      let x0 = 120, x1 = 0, y0 = 120, y1 = 0;
      for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (ink(x, y) > 0.5) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      let bits = '';
      for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
        let sum = 0, n = 0;
        for (let y = Math.floor(y0 + r * h / H); y < y0 + (r + 1) * h / H; y++) for (let x = Math.floor(x0 + c * w / W); x < x0 + (c + 1) * w / W; x++) { sum += ink(x, y); n++; }
        bits += Math.min(9, Math.round(sum / n * 9));
      }
      out.push([ch, Number((w / h).toFixed(2)), bits]);
    }
    return out;
  })()`);
  fs.writeFileSync(path.join(__dirname, '../../src/import/digits.json'), `[\n${out.map((o) => JSON.stringify(o)).join(',\n')}\n]\n`);
  console.log(out.length, 'glyphs');
  app.quit();
});
