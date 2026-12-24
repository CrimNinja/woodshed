import { navigate, type Route, type Screen } from '../app.ts';
import { engine, mic } from '../audio/engine.ts';
import { readTune } from '../core/coach.ts';
import { detectPitch } from '../core/listen.ts';
import { TUNINGS, freqToMidi, noteName, stringLabel, tuningFor } from '../core/theory.ts';
import { stage } from '../stage/stage.ts';
import { h, icon } from '../ui/dom.ts';
import { data, save } from '../ui/store.ts';

const WHICH = ['the thickest, closest to your chin', 'second from the top', 'third from the top', 'third from the bottom', 'second from the bottom', 'the thinnest, closest to the floor'];

export function tunerScreen({ tuning: want, back }: Extract<Route, { to: 'tuner' }>): Screen {
  let tuning = want ? tuningFor(want) : TUNINGS[0];
  let target = 0;
  let auto = false;
  const done = new Set<number>();
  const recent: number[] = [];
  let quietUntil = 0;
  let steady = 0;
  let lastHeard = 0;
  const st = stage();

  const dial = h('div.dial');
  const ticks = Array.from({ length: 21 }, (_, i) => {
    const a = ((i - 10) / 10) * 62;
    const main = i % 5 === 0;
    return `<line x1="178" y1="${main ? 14 : 20}" x2="178" y2="32" transform="rotate(${a} 178 168)" stroke="${i === 10 ? '#1f7a4d' : '#8b9692'}" stroke-width="${i === 10 ? 5 : main ? 2.4 : 1.4}" stroke-linecap="round"/>`;
  }).join('');
  dial.innerHTML = `<svg viewBox="0 0 356 176" aria-hidden="true">${ticks}<text x="14" y="112" font-size="13" fill="#53605b">low</text><text x="318" y="112" font-size="13" fill="#53605b">high</text><g class="needle"><path d="M175.500 100L178 38l2.500 62z" fill="#1c2321"/></g></svg><div class="note"></div>`;
  const needle = dial.querySelector<SVGGElement>('.needle')!;
  const note = dial.querySelector<HTMLElement>('.note')!;
  const say = h('p.say', { role: 'status' });
  const strings = h('div.six');
  const finish = h('div');

  const drawStrings = () => {
    strings.replaceChildren(...tuning.midi.map((m, s) => h('button', { type: 'button', class: done.has(s) ? 'ok' : '', 'aria-pressed': String(s === target), title: stringLabel(s, tuning.midi), onclick: () => { auto = false; setTarget(s); hear(); } }, noteName(m), h('small', null, `${6 - s}`))));
  };
  const needleTo = (cents: number) => { needle.style.transform = `rotate(${Math.max(-62, Math.min(62, (cents / 50) * 62))}deg)`; };
  const setTarget = (s: number) => {
    target = s;
    steady = 0;
    recent.length = 0;
    needleTo(-60);
    note.textContent = noteName(tuning.midi[s]);
    say.className = 'say';
    say.textContent = `Pick the ${stringLabel(s, tuning.midi)}: ${WHICH[s]}.`;
    st.lightString(s);
    st.tunePeg(s, 0);
    drawStrings();
  };
  const hear = () => { void engine.resume(); quietUntil = engine.now + 1.7; engine.pluck(target, tuning.midi[target], undefined, 0.8); st.pluck([{ string: target, fret: 0, finger: 0, midi: 0 }]); };

  const complete = () => {
    data.tuned = { at: Date.now(), tuning: tuning.midi.join() };
    save();
    st.lightString(null);
    st.tunePeg(null);
    note.textContent = '';
    say.className = 'say in';
    say.textContent = 'All six strings are in tune. New strings slip, so check again between songs.';
    engine.play([0, 1, 2, 3, 4, 5].map((s) => ({ string: s, fret: 0, finger: 0, midi: tuning.midi[s] })), engine.now + 0.1);
    finish.replaceChildren(h('button.btn.primary.big.wide', { type: 'button', onclick: () => navigate(back ?? { to: 'home' }) }, back ? 'Back to where you were' : 'Pick a song'));
  };

  const listen = () => {
    if (mic.state === 'error') { say.className = 'say far'; say.textContent = mic.error; return; }
    if (mic.state !== 'on' || engine.now < quietUntil || done.size === 6) return;
    if (!mic.active) { if (engine.now - lastHeard > 2.5 && steady === 0) st.tunePeg(target, 0); return; }
    const f = detectPitch(mic.listener.samples, { lo: 55, hi: 460, clarity: 0.88 });
    if (!f) return;
    lastHeard = engine.now;
    recent.push(freqToMidi(f));
    if (recent.length > 5) recent.shift();
    const midi = [...recent].sort((a, b) => a - b)[recent.length >> 1];
    const free = readTune(midi, tuning.midi);
    // Someone picking another string clearly wants that one, or picked it by mistake.
    if (free.string !== target && Math.abs(free.cents) < 60 && Math.abs(midi - tuning.midi[target]) > 2.5) {
      if (auto) { setTarget(free.string); return; }
      say.className = 'say';
      say.textContent = `That is the ${stringLabel(free.string, tuning.midi)}. Pick the ${stringLabel(target, tuning.midi)}: ${WHICH[target]}.`;
      return;
    }
    const r = readTune(midi, tuning.midi, target);
    needleTo(r.cents);
    say.className = `say ${r.state}`;
    say.textContent = r.text;
    st.tunePeg(target, r.state === 'in' ? 0 : r.cents < 0 ? 1 : -1);
    st.lightString(target, r.state === 'in' ? '#1f9d5f' : '#e8a317');
    steady = r.state === 'in' ? steady + 1 : 0;
    if (steady >= 9) {
      done.add(target);
      const next = [0, 1, 2, 3, 4, 5].map((k) => (target + 1 + k) % 6).find((s) => !done.has(s));
      engine.click(engine.now + 0.02, true);
      if (next === undefined) { drawStrings(); complete(); } else setTarget(next);
    }
  };

  const hint = h('p.small.soft', null, tuning.hint);
  const view = h('div');
  const el = h('div.screen', null, view, h('section.panel.tuner', null,
    h('div.row', null, h('h2', null, 'Tune your guitar'), h('span.gap'),
      h('select', { 'aria-label': 'Tuning', onchange: (e: Event) => { tuning = TUNINGS.find((t) => t.id === (e.target as HTMLSelectElement).value) ?? tuning; hint.textContent = tuning.hint; done.clear(); finish.replaceChildren(); setTarget(0); } },
        (tuning.id === 'custom' ? [tuning, ...TUNINGS] : TUNINGS).map((t) => h('option', { value: t.id, selected: t.id === tuning.id }, t.name)))),
    dial, say, strings,
    h('div.row', null, h('button.btn', { type: 'button', onclick: hear }, icon('sound'), 'Hear the note'), h('label.check.small', null, h('input', { type: 'checkbox', onchange: (e: Event) => { auto = (e.target as HTMLInputElement).checked; } }), 'Follow any string I pick')),
    finish,
    h('p.small.soft', null, 'Turn the glowing peg slowly while the string rings. If you go too high, drop below the note and come back up, so the string stays put.'),
    hint));
  st.mount(view);
  st.setHand(false);
  st.setView('head');
  setTarget(0);
  const stop = mic.listen({});
  const timer = setInterval(listen, 90);
  return { el, destroy: () => { clearInterval(timer); stop(); }, key: (e) => { if (e.key === ' ') { hear(); return true; } } };
}
