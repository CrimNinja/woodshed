// Checks the packaged app for this Mac: the signature is valid and the home screen
// really appears. Run on a Mac after npm run dist:mac: npm run check:mac
import { execFileSync, spawn } from 'node:child_process';

const bundle = `release/${process.arch === 'arm64' ? 'mac-arm64' : 'mac'}/Woodshed.app`;
execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', bundle], { stdio: 'inherit' });

const PORT = 9333;
const app = spawn(`${bundle}/Contents/MacOS/Woodshed`, [`--remote-debugging-port=${PORT}`], { stdio: 'inherit' });
app.on('exit', (code, signal) => { console.error(`The app quit early (${signal ?? code})`); process.exit(1); });

/** Runs an expression in the page through the DevTools protocol. */
async function evaluate(expression) {
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = pages.find((p) => p.url.startsWith('app://woodshed/'));
  if (!page) return undefined;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise((done, fail) => {
      socket.onerror = () => fail(new Error('DevTools connection failed'));
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } }));
      socket.onmessage = (e) => done(JSON.parse(e.data).result?.result?.value);
    });
  } finally { socket.close(); }
}

let seen;
for (const end = Date.now() + 45_000; Date.now() < end;) {
  seen = await evaluate(`document.querySelector('h1')?.textContent + ' | ' + document.querySelector('.paste textarea')?.placeholder + ' | canvas: ' + !!document.querySelector('canvas')`).catch(() => undefined);
  if (seen?.includes('⌘V') && seen.endsWith('canvas: true')) break;
  await new Promise((r) => setTimeout(r, 500));
}
const ok = seen?.includes('⌘V') && seen.endsWith('canvas: true');
console.log(ok ? 'Home screen is up:' : 'Home screen never appeared:', seen);
app.removeAllListeners('exit');
app.kill();
process.exit(ok ? 0 : 1);
