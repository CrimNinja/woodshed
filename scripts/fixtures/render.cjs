// Draws the scores in scores.json to PNG with alphaTab, as test images for the
// sheet music reader. Run: npx electron scripts/fixtures/render.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const scores = require('./scores.json');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1000, height: 1200, show: false, useContentSize: true, webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, 'page.html'));
  for (const [name, s] of Object.entries(scores)) {
    if (process.argv[2] && !process.argv.slice(2).includes(name)) continue;
    if (s.text) {
      await win.webContents.executeJavaScript(`document.getElementById('s').innerHTML = '<pre style="font:16px/1.25 Consolas;margin:20px">' + ${JSON.stringify(s.text)} + '</pre>'; new Promise((r) => setTimeout(r, 300))`);
      const image = await win.webContents.capturePage({ x: 0, y: 0, width: 420, height: 170 });
      fs.writeFileSync(path.join(__dirname, '../../test/fixtures', `${name}.png`), image.toPNG());
      continue;
    }
    const size = await win.webContents.executeJavaScript(`new Promise((done, fail) => {
      window.api?.destroy(); document.getElementById('s').innerHTML = '';
      const el = document.createElement('div'); document.getElementById('s').append(el);
      el.style.width = '${s.width ?? 1000}px';
      window.api = new alphaTab.AlphaTabApi(el, {
        core: { useWorkers: false, enableLazyLoading: false, fontDirectory: '../../node_modules/@coderline/alphatab/dist/font/' },
        display: { scale: ${s.scale ?? 1}, staveProfile: '${s.profile ?? 'score'}', barsPerRow: ${s.bars ?? 4}${s.black ? ", resources: { staffLineColor: '#000000' }" : ''} },
        notation: { elements: { effectTempo: false, guitarTuning: false, trackNames: false } },
      });
      api.error.on((e) => fail(String(e)));
      api.postRenderFinished.on(() => setTimeout(() => { const r = el.getBoundingClientRect(); done([Math.ceil(r.width), Math.ceil(r.height)]); }, 400));
      api.tex(${JSON.stringify(s.tex)});
    })`);
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: size[0], height: Math.min(1200, size[1]) });
    fs.writeFileSync(path.join(__dirname, '../../test/fixtures', `${name}.png`), image.toPNG());
    console.log(name, size.join('x'));
  }
  app.quit();
});
