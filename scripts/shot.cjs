// Drives the built app and saves screenshots, for checking the interface.
//   npx electron scripts/shot.cjs steps.json
// Steps: [{ "js": "...", "wait": ms, "shot": "name" }]. Add "mic": "file.wav" to the
// first step to feed that recording to the app as its microphone.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const steps = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// Always a pretend microphone, never the real one.
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
if (steps[0].mic) {
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', path.resolve(steps[0].mic));
}
app.setPath('userData', path.join(app.getPath('temp'), `woodshed-shot-${process.pid}`));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
require('../electron/main.cjs');
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (e) => { if (e.level === 'warning' || e.level === 'error' || e.message.startsWith('LOG')) console.log(`[${e.level}] ${e.message.slice(0, 1500)}`); });
  win.webContents.once('did-finish-load', async () => {
    win.webContents.setAudioMuted(true);
    if (steps[0].size) win.setContentSize(...steps[0].size);
    fs.mkdirSync('.shots', { recursive: true });
    for (const s of steps) {
      try { if (s.js) { const r = await win.webContents.executeJavaScript(`(async()=>{${s.js}})()`); if (r !== undefined) console.log(JSON.stringify(r)); } } catch (e) { console.log('STEP FAILED', s.js.slice(0, 80), e.message); }
      await new Promise((r) => setTimeout(r, s.wait ?? 300));
      if (s.shot) fs.writeFileSync(`.shots/${s.shot}.png`, (await win.webContents.capturePage()).toPNG());
    }
    app.exit(0);
  });
});
