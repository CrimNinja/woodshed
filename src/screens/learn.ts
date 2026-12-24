import { navigate, type Route, type Screen } from '../app.ts';
import { engine, mic } from '../audio/engine.ts';
import { shapeFor } from '../core/chords.ts';
import { describeNote, diagnoseStrum, judgeNote } from '../core/coach.ts';
import type { StrumHeard } from '../core/listen.ts';
import { chordNotes, makeSong, type Note } from '../core/song.ts';
import { STANDARD, mod12, stringLabel } from '../core/theory.ts';
import { LESSONS, type Lesson, type Step } from '../lessons.ts';
import { stage } from '../stage/stage.ts';
import { chordBox } from '../ui/diagram.ts';
import { h, icon } from '../ui/dom.ts';
import { data, save } from '../ui/store.ts';

const frame = makeSong({ kind: 'chords' });

function figure(kind: Step['figure'], chord?: string): Element | null {
  if (kind === 'box') return h('div.figure', null, chordBox(shapeFor(chord ?? 'Em'), { size: 1.35 }));
  const t = document.createElement('template');
  if (kind === 'tab') {
    const names = ['E', 'B', 'G', 'D', 'A', 'E'];
    const notes: [number, number, string][] = [[0, 0, '#53605b'], [0, 1, '#e8a317'], [0, 3, '#1f8fa8'], [1, 1, '#e8a317']];
    t.innerHTML = `<svg viewBox="0 0 400 124" width="100%" role="img" aria-label="Tab showing 0, 1 and 3 on the top line, then 1 on the second">${names.map((n, i) => `<text x="8" y="${20 + i * 18}" font-size="13" font-weight="600" fill="#53605b">${n}</text><line x1="30" x2="392" y1="${16 + i * 18}" y2="${16 + i * 18}" stroke="#8b9692" stroke-width="${0.9 + i * 0.25}"/>`).join('')}${notes.map(([l, f, c], i) => `<circle cx="${80 + i * 84}" cy="${16 + l * 18}" r="11" fill="${c}"/><text x="${80 + i * 84}" y="${20.500 + l * 18}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${f}</text>`).join('')}</svg>`;
  } else if (kind === 'staff') {
    const names = ['E', 'F', 'G', 'A', 'B', 'C', 'D', 'E'];
    t.innerHTML = `<svg viewBox="0 0 400 132" width="100%" role="img" aria-label="Notes E to E climbing the staff">${[0, 1, 2, 3, 4].map((i) => `<line x1="6" x2="394" y1="${26 + i * 13}" y2="${26 + i * 13}" stroke="#8b9692"/>`).join('')}<text x="12" y="65" font-family="Bravura" font-size="52" fill="#1c2321">\ue050</text>${names.map((n, i) => { const x = 82 + i * 41, y = 78 - i * 6.5; return `<g fill="${i === 7 ? '#c42f26' : '#1c2321'}"><ellipse cx="${x}" cy="${y}" rx="8.200" ry="6" transform="rotate(-18 ${x} ${y})"/>${i < 4 ? `<path d="M${x + 6.6} ${y}v-38h1.600v38z"/>` : `<path d="M${x - 8} ${y}v38h1.600v-38z"/>`}<text x="${x}" y="124" text-anchor="middle" font-size="14" font-weight="650">${n}</text></g>`; }).join('')}</svg>`;
  } else return null;
  return h('div.figure', null, t.content.firstChild as Element);
}

export function learnScreen({ lesson: start }: Extract<Route, { to: 'learn' }>): Screen {
  const st = stage();
  const view = h('div');
  const body = h('div');
  const el = h('div.screen', null, view, body);
  let stopMic: (() => void) | null = null;
  let timer = 0;
  let lesson: Lesson | null = null;
  let at = 0;
  const quiet = () => { stopMic?.(); stopMic = null; clearTimeout(timer); clearInterval(timer); };

  function menu() {
    quiet();
    lesson = null;
    st.reset();
    st.setHand(false);
    st.setView('home');
    const next = LESSONS.find((l) => !data.lessons.includes(l.id));
    body.replaceChildren(h('div.lessons', null,
      h('div', null, h('h1', null, 'From nothing to your first tune'), h('p.soft', { style: 'margin-top:10px' }, 'Short lessons, best done in order with the guitar in your hands. Turn the microphone on and they will listen and wait for you.')),
      next && h('div', null, h('button.btn.primary.big', { type: 'button', onclick: () => open(next) }, data.lessons.length ? `Continue: ${next.name}` : 'Start the first lesson')),
      h('div.songs', null, LESSONS.map((l, i) => h('button.lesson-row', { type: 'button', class: data.lessons.includes(l.id) ? 'done' : '', onclick: () => open(l) }, h('span.dot', null, data.lessons.includes(l.id) ? icon('check') : String(i + 1)), h('b', null, l.name), h('small', null, l.about))))));
  }
  function open(l: Lesson) { lesson = l; at = 0; draw(); }
  function finish() {
    if (lesson && !data.lessons.includes(lesson.id)) { data.lessons.push(lesson.id); save(); }
    const next = LESSONS[LESSONS.indexOf(lesson!) + 1];
    if (next) open(next); else menu();
  }

  function draw() {
    quiet();
    const l = lesson!;
    const step = l.steps[at];
    const last = at === l.steps.length - 1;
    const c = step.check;
    let notes: Note[] = [];
    if (step.chord) notes = chordNotes(frame, step.chord);
    if (c?.kind === 'note') notes = [{ string: c.string, fret: c.fret, finger: c.finger, midi: STANDARD[c.string] + c.fret }];
    if (c?.kind === 'string') notes = [{ string: c.string, fret: 0, finger: 0, midi: STANDARD[c.string] }];
    st.reset();
    st.inPanel = step.view === 'whole' ? 560 : 640;
    st.setView(step.view ?? 'player');
    st.setHand(data.settings.hand && notes.some((n) => n.fret > 0));
    const mute = step.chord ? shapeFor(step.chord)!.frets.flatMap((f, s) => (f < 0 ? [s] : [])) : [];
    st.setNotes(notes, { muted: mute });
    st.setLabels(step.labels ?? []);
    st.lightString(step.light ?? (c?.kind === 'string' ? c.string : null));

    const next = h('button.btn', { type: 'button', class: c || step.go ? '' : 'primary', onclick: () => (last ? finish() : (at++, draw())) }, c ? 'Skip' : last ? 'Finish lesson' : 'Next');
    const box = h('div.listen', { role: 'status' });
    const say = (text: string, tone = '') => { box.className = `listen ${tone}`; box.replaceChildren(icon(tone === 'ok' ? 'check' : 'mic'), h('span', null, text)); };
    let passed = false;
    const pass = (text: string) => {
      if (passed) return;
      passed = true;
      say(text, 'ok');
      next.textContent = last ? 'Finish lesson' : 'Next';
      next.classList.add('primary');
      next.focus();
    };
    let deaf = 0;
    const hear = () => { void engine.resume(); deaf = engine.now + 1.8; engine.play(notes); st.pluck(notes); };

    body.replaceChildren(h('section.panel.step', null,
      h('div.row', null, h('button.btn.quiet', { type: 'button', style: 'margin-left:-12px', onclick: menu }, icon('back'), 'Lessons'), h('span.gap'), h('b', null, l.name)),
      h('div.ticks', { 'aria-label': `Step ${at + 1} of ${l.steps.length}` }, l.steps.map((_, i) => h('i', { class: i <= at ? 'on' : '' }))),
      figure(step.figure, step.chord), h('p', null, step.text),
      c && box,
      h('div.row', null, at > 0 && h('button.btn.quiet', { type: 'button', onclick: () => { at--; draw(); } }, 'Back'),
        c && c.kind !== 'any' && c.kind !== 'beats' && h('button.btn', { type: 'button', onclick: hear }, icon('sound'), 'Hear it'),
        c?.kind === 'beats' && h('button.btn', { type: 'button', onclick: () => beats() }, 'Start the clicks'),
        h('span.gap'),
        step.go && h('button.btn.primary', { type: 'button', onclick: () => leave(step.go!.route) }, step.go.name), next)));

    if (!c) return;
    const waiting = c.kind === 'any' ? 'Listening' : c.kind === 'string' ? `Listening for the ${stringLabel(c.string)}` : c.kind === 'note' ? describeNote(notes[0]) : c.kind === 'chord' ? `Listening for ${c.chord}` : 'Ready when you are';
    const micState = () => { if (mic.state === 'error') say(mic.error, 'no'); else if (!passed) say(mic.state === 'on' ? waiting : 'Turning on the microphone'); };
    let hits: number[] = [];
    let clicks: number[] = [];
    function beats() {
      if (c!.kind !== 'beats') return;
      passed = false;
      hits = [];
      const gap = 60 / c!.tempo;
      const t0 = engine.now + 0.3;
      for (let i = 0; i < 4 + c!.count; i++) engine.click(t0 + i * gap, i % 4 === 0);
      clicks = Array.from({ length: c!.count }, (_, i) => t0 + (4 + i) * gap);
      say('Four clicks, then strum');
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const late = mic.delay + data.settings.latency / 1000;
        const offs = clicks.flatMap((t) => { const near = hits.map((x) => x - t - late).sort((a, b) => Math.abs(a) - Math.abs(b))[0]; return near !== undefined && Math.abs(near) < 0.2 ? [near] : []; });
        const mean = offs.reduce((a, b) => a + b, 0) / (offs.length || 1);
        if (offs.length >= c!.count - 1) pass(Math.abs(mean) < 0.06 ? `${offs.length} of ${c!.count}, right on the click.` : `${offs.length} of ${c!.count}. You lean a little ${mean > 0 ? 'late' : 'early'}, which is fine for now.`);
        else say(offs.length ? `I heard ${offs.length} of ${c!.count} on the click. Try again.` : 'I didn\'t hear strums on the click. Is the microphone near the guitar?', 'no');
      }, (4 + c!.count) * gap * 1000 + 700);
    }
    const judgeStrum = (e: StrumHeard) => {
      if (passed || engine.now < deaf) return;
      if (c.kind === 'any') { st.pluck([0, 1, 2, 3, 4, 5].map((s) => ({ string: s, fret: 0, finger: 0, midi: 0 }))); pass('I can hear you.'); return; }
      if (c.kind === 'string' || c.kind === 'note') {
        const v = judgeNote(notes[0], e.note, e.sustain);
        st.pluck(notes);
        if (v.result === 'clean') pass('That\'s it.'); else say(v.text, 'no');
      }
      if (c.kind === 'chord') {
        const v = diagnoseStrum(notes, e);
        st.pluck(notes);
        st.setNotes(notes, { muted: mute, wrong: v.ok ? [] : v.strings });
        if (v.ok) pass(v.hints[0] ? `That's ${c.chord}. ${v.hints[0]}` : `A clean ${c.chord}.`); else say(v.hints[0] ?? (v.heard ? `That sounded more like ${v.heard}. Check each finger.` : 'Not quite. Check each finger.'), 'no');
      }
    };
    stopMic = mic.listen({
      onset: (t) => hits.push(t),
      note: (e) => { if (!passed && engine.now >= deaf && (c.kind === 'string' || c.kind === 'note') && mod12(e.midi - notes[0].midi) === 0) { st.pluck(notes); pass('That\'s it.'); } },
      strum: judgeStrum,
    });
    micState();
    void mic.start().then(micState);
  }

  function leave(to: 'tuner' | 'changes' | 'ode') {
    if (lesson && !data.lessons.includes(lesson.id)) { data.lessons.push(lesson.id); save(); }
    if (to === 'tuner') navigate({ to: 'tuner', back: { to: 'learn' } });
    else if (to === 'changes') navigate({ to: 'chords', chords: ['Em', 'Am'], pair: ['Em', 'Am'], back: { to: 'learn' } });
    else navigate({ to: 'song', id: 'ode', mode: 'step' });
  }

  st.mount(view);
  const first = LESSONS.find((l) => l.id === start);
  if (first) open(first); else menu();
  return { el, destroy: quiet };
}
