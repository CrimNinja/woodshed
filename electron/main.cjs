// Desktop shell. Serves the built app from app://woodshed/ so that audio
// worklets, web workers and localStorage behave as they do on a real origin.
const { app, BrowserWindow, Menu, net, protocol, session, shell, systemPreferences } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', 'dist');
const DEV_URL = app.isPackaged ? null : process.env.WOODSHED_DEV_URL;
const MAC = process.platform === 'darwin';
const HOME = DEV_URL ?? 'app://woodshed/index.html';
const isOurs = (url) => url.startsWith('app://woodshed/') || (DEV_URL && url.startsWith(DEV_URL));

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

function serveApp() {
  protocol.handle('app', (request) => {
    const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(request.url).pathname)));
    if (!file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
}

function lockDown() {
  // The microphone is the only permission the app ever needs.
  session.defaultSession.setPermissionRequestHandler(async (contents, permission, done, details) => {
    const allowed = isOurs(contents.getURL()) && (permission === 'media' ? !details.mediaTypes?.includes('video') : permission === 'fullscreen');
    // macOS has its own microphone prompt on top of ours. Ask when the app first
    // listens, so the reason is obvious and startup never waits for an answer.
    done(allowed && (!MAC || permission !== 'media' || await systemPreferences.askForMediaAccess('microphone')));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) =>
    isOurs(`${origin.replace(/\/$/, '')}/`) && ['media', 'fullscreen', 'clipboard-read', 'clipboard-sanitized-write'].includes(permission));
  // Nothing leaves the computer: a packaged build cannot make web requests at all.
  if (!DEV_URL) {
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, done) => done({ cancel: true }));
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#d5dcd8',
    title: 'Woodshed',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!isOurs(url)) e.preventDefault(); });
  win.loadURL(HOME);
}

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  serveApp();
  lockDown();
  // macOS shortcuts only exist if a menu item has them: Edit gives paste, File
  // gives Cmd+W and Window gives Cmd+M.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(MAC ? [{ role: 'appMenu' }, { role: 'fileMenu' }] : []),
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
    ...(MAC ? [{ role: 'windowMenu' }] : []),
  ]));
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (!MAC) app.quit(); });
