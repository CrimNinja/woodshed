// Draws the app icon: a chord box on a green tile. Run: npx electron scripts/icon.cjs
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', path.join(app.getPath('temp'), 'woodshed-icon'));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const xs = [292, 402, 512, 622, 732];
const ys = [318, 462, 606, 750];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect x="64" y="64" width="896" height="896" rx="200" fill="#1f5a45"/><g stroke="#f7f8f5" stroke-linecap="round">${xs.map((x, i) => `<path d="M${x} 318V750" stroke-width="${22 - i * 3}"/>`).join('')}${ys.map((y, i) => `<path d="M292 ${y}H732" stroke-width="${i ? 12 : 44}"/>`).join('')}</g><circle cx="402" cy="678" r="68" fill="#1f8fa8"/><circle cx="512" cy="534" r="68" fill="#e2574c"/><circle cx="622" cy="390" r="68" fill="#e8a317"/></svg>`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 1024, height: 1024, useContentSize: true, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
  await w.loadURL('data:text/html,' + encodeURIComponent(`<body style="margin:0;overflow:hidden">${svg}`));
  await new Promise((r) => setTimeout(r, 500));
  const img = await w.webContents.capturePage();
  fs.writeFileSync('build/icon.png', img.toPNG());
  console.log(img.getSize());
  app.exit(0);
});
