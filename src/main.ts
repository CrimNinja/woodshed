import '@fontsource-variable/bricolage-grotesque';
import './style.css';
import { navigate, onNavigate, type Route, type Screen } from './app.ts';
import { engine, mic } from './audio/engine.ts';
import { readFile, readText, type Reading } from './import/read.ts';
import { ImportError } from './import/text.ts';
import { chordsScreen } from './screens/chords.ts';
import { homeScreen } from './screens/home.ts';
import { learnScreen } from './screens/learn.ts';
import { songScreen } from './screens/song.ts';
import { tunerScreen } from './screens/tuner.ts';
import { stage } from './stage/stage.ts';
import { h, icon } from './ui/dom.ts';
import { data, putSong, save } from './ui/store.ts';

const app = document.getElementById('app')!;
const main = h('main');
let screen: Screen | null = null;

const tabs: [Route['to'], string][] = [['home', 'Songs'], ['learn', 'Learn'], ['tuner', 'Tuner'], ['chords', 'Chords']];
const nav = h('nav', { 'aria-label': 'Sections' }, tabs.map(([to, name]) => h('button', { type: 'button', 'data-to': to, onclick: () => navigate({ to } as Route) }, name)));

// ---------- microphone and settings ----------

const level = h('b');
const micText = h('span');
const micButton = h('button.mic', { type: 'button', title: 'Microphone and settings', 'aria-expanded': 'false', onclick: () => togglePop() }, icon('mic'), micText, h('i', null, level), icon('gear'));
const drawMic = () => {
  micText.textContent = mic.state === 'on' ? '' : mic.state === 'error' ? 'Mic problem' : mic.state === 'starting' ? 'Opening mic' : 'Mic off';
  micButton.classList.toggle('bad', mic.state === 'error');
  micButton.querySelector('i')!.hidden = mic.state !== 'on';
};
mic.onState.push(drawMic);
setInterval(() => { level.style.transform = `scaleX(${Math.min(1, Math.sqrt(mic.level) * 2.4).toFixed(3)})`; }, 60);

let pop: HTMLElement | null = null;
async function togglePop(open = !pop) {
  pop?.remove();
  pop = null;
  micButton.setAttribute('aria-expanded', String(open));
  if (!open) return;
  const s = data.settings;
  const devices = mic.state === 'on' ? await mic.devices() : [];
  const check = (name: string, on: boolean, set: (v: boolean) => void) =>
    h('label.check', null, h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); save(); applySettings(); } }), name);
  const lat = h('output', null, `${s.latency} ms`);
  pop = h('div.panel.pop', { role: 'dialog', 'aria-label': 'Settings' },
    h('h2', null, 'Settings'),
    mic.state === 'on'
      ? h('label.field', null, 'Microphone', h('select.wide', { onchange: (e: Event) => void mic.choose((e.target as HTMLSelectElement).value) },
        devices.map((d) => h('option', { value: d.deviceId, selected: d.deviceId === mic.deviceId }, d.label || 'Microphone'))),
        h('button.btn', { type: 'button', style: 'margin-top:6px;justify-self:start', onclick: () => { mic.stop(); void togglePop(true); } }, 'Turn off'))
      : h('div', null, mic.error && h('p.error.small', { style: 'margin-bottom:8px' }, mic.error), h('button.btn', { type: 'button', onclick: async () => { await mic.start(); void togglePop(true); } }, icon('mic'), 'Turn on the microphone')),
    h('p.small.soft', null, 'Sound is analysed on this computer as it arrives. Nothing is recorded or sent anywhere.'),
    h('label.field', null, 'Guitar volume', h('input.wide', { type: 'range', min: '0', max: '1', step: '0.05', value: String(s.volume), oninput: (e: Event) => { s.volume = Number((e.target as HTMLInputElement).value); save(); applySettings(); } })),
    h('label.field', null, h('span.row', null, 'Timing correction', h('span.gap'), lat), h('input.wide', { type: 'range', min: '-100', max: '300', step: '5', value: String(s.latency), oninput: (e: Event) => { s.latency = Number((e.target as HTMLInputElement).value); lat.textContent = `${s.latency} ms`; save(); } })),
    h('p.small.soft', null, 'Bluetooth headphones add delay. If you play on the beat but are marked late, raise this.'),
    check('Left-handed guitar', s.lefty, (v) => { s.lefty = v; }),
    check('Show the fretting hand', s.hand, (v) => { s.hand = v; }),
    check('Print note names inside notes', s.names, (v) => { s.names = v; }));
  app.append(pop);
}
addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target as Node) && !micButton.contains(e.target as Node)) void togglePop(false); });

function applySettings() {
  engine.volume = data.settings.volume;
  stage().setLefty(data.settings.lefty);
  stage().setHand(data.settings.hand);
}

// ---------- screens ----------

onNavigate((r) => {
  screen?.destroy?.();
  engine.hush();
  stage().unmount();
  stage().setHand(data.settings.hand);
  screen = r.to === 'home' ? homeScreen({ read, error: lastError }) : r.to === 'song' ? songScreen(r) : r.to === 'tuner' ? tunerScreen(r) : r.to === 'chords' ? chordsScreen(r) : learnScreen(r);
  lastError = '';
  main.replaceChildren(screen!.el);
  const tab = r.to === 'song' ? 'home' : r.to;
  nav.querySelectorAll('button').forEach((b) => (b.dataset.to === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
});

// ---------- anything pasted or dropped, anywhere ----------

let lastError = '';
let reading = false;
async function read(what: File | string) {
  if (reading) return;
  reading = true;
  const note = h('div.panel', { role: 'status' }, 'Reading');
  const busy = h('div.busy', null, note);
  const timer = setTimeout(() => main.append(busy), 150);
  try {
    const got: Reading = typeof what === 'string' ? await readText(what) : await readFile(what, (m) => { note.textContent = m; });
    putSong(got.song);
    navigate({ to: 'song', id: got.song.id, fresh: got });
  } catch (e) {
    if (!(e instanceof ImportError)) console.error(e);
    lastError = e instanceof ImportError ? e.message : 'Something went wrong while reading that. Try a cleaner copy, or paste it as text.';
    navigate({ to: 'home' });
  } finally {
    clearTimeout(timer);
    busy.remove();
    reading = false;
  }
}
addEventListener('paste', (e) => {
  const file = [...(e.clipboardData?.files ?? [])][0];
  const typing = (e.target as HTMLElement)?.matches?.('input, textarea, select');
  if (file) { e.preventDefault(); void read(file); return; }
  const text = e.clipboardData?.getData('text/plain');
  if (!typing && text?.trim()) { e.preventDefault(); void read(text); }
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files[0];
  const text = e.dataTransfer?.getData('text/plain');
  if (file) void read(file); else if (text) void read(text);
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && pop) { void togglePop(false); return; }
  if ((e.target as HTMLElement).matches('input:not([type=range]), textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (screen?.key?.(e)) e.preventDefault();
});

app.append(h('header.top', null, h('button.brand', { type: 'button', onclick: () => navigate({ to: 'home' }) }, 'Woodshed'), nav, h('span.gap'), micButton), main);
drawMic();
applySettings();
void document.fonts.load('17px Bravura');
void document.fonts.load('700 74px "Bricolage Grotesque Variable"').then(() => navigate({ to: 'home' }));
