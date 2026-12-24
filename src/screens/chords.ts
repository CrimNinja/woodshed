import { navigate, type Route, type Screen } from '../app.ts';
import { engine, mic } from '../audio/engine.ts';
import { diagnoseStrum, judgeNote, transitionTips } from '../core/coach.ts';
import { displayName, easierChord, parseChord, shapeFor } from '../core/chords.ts';
import { matchChord } from '../core/listen.ts';
import { chordNotes, makeSong, type Note } from '../core/song.ts';
import { STANDARD, stringLabel } from '../core/theory.ts';
import { stage } from '../stage/stage.ts';
import { chordBox } from '../ui/diagram.ts';
import { choice, fill, h, icon } from '../ui/dom.ts';
import { data, save } from '../ui/store.ts';

const COMMON = ['Em', 'Am', 'E', 'A', 'D', 'G', 'C', 'Dm', 'E7', 'A7', 'D7', 'G7', 'B7', 'C7', 'Em7', 'Am7', 'Cadd9', 'Dsus4', 'Asus2', 'Fmaj7', 'Cmaj7', 'F', 'Bm', 'B', 'F#m', 'Gm', 'Cm', 'Bb'];

export function chordsScreen({ chords, pair, tuning = STANDARD, back }: Extract<Route, { to: 'chords' }>): Screen {
  const frame = makeSong({ kind: 'chords', tuning: [...tuning] });
  let current = pair?.[0] ?? chords?.[0] ?? 'Em';
  let other = pair?.[1] ?? chords?.[1] ?? 'Am';
  if (other === current) other = current === 'Am' ? 'Em' : 'Am';
  let mode: 'shape' | 'change' = pair ? 'change' : 'shape';
  let probe = -1; // position in the string-by-string check
  let results: Record<number, { result: string; text: string }> = {};
  let deaf = 0;
  const st = stage();
  const notesOf = (name: string): Note[] => chordNotes(frame, name);
  const muted = (name: string) => shapeFor(name, tuning)?.frets.flatMap((f, s) => (f < 0 ? [s] : [])) ?? [];

  // ---------- the book ----------
  const list = h('div.list');
  const find = h('input.wide', { type: 'text', placeholder: 'Any chord, like F#m7 or C/G', 'aria-label': 'Find a chord', oninput: () => { const c = parseChord(find.value.trim()); if (c && shapeFor(c.name, tuning)) select(c.name); drawList(); } });
  const drawList = () => {
    const typed = parseChord(find.value.trim())?.name;
    const names = [...new Set([...(typed ? [typed] : []), ...(chords ?? []), ...(chords ? [] : COMMON)])];
    list.replaceChildren(...names.map((n) => h('button.chip', { type: 'button', 'aria-pressed': String(n === current || (mode === 'change' && n === other)), onclick: () => select(n) }, displayName(n), chordBox(shapeFor(n, tuning), { size: 0.78, fingers: false }))));
  };
  const select = (n: string) => {
    if (mode === 'change' && n !== current) { other = current; current = n; stopRun(); } else current = n;
    probe = -1;
    results = {};
    show();
  };

  // ---------- coaching ----------
  const panel = h('section.panel.coach');
  const status = h('p', { role: 'status', style: 'font-weight:620' });
  const hold = (name: string, wrong: number[] = []) => { st.setNotes(notesOf(name), { muted: muted(name), wrong }); const f = notesOf(name).map((n) => n.fret).filter(Boolean); st.frameFrets(Math.min(...f, 1), Math.max(...f, 4)); };
  const hear = (name = current) => { void engine.resume(); deaf = engine.now + 1.8; engine.play(notesOf(name)); st.pluck(notesOf(name)); };

  const drawStrings = () => h('div.strings', null, [0, 1, 2, 3, 4, 5].map((s) => {
    const n = notesOf(current).find((k) => k.string === s);
    const r = results[s];
    return h('div', { class: !n ? 'skip' : r ? r.result : probe >= 0 && notesOf(current)[probe]?.string === s ? 'now' : '' },
      h('b', null, stringLabel(s, tuning).split(' string')[0]), !n ? 'Not played' : r ? r.text : n.fret ? `Fret ${n.fret}` : 'Open');
  }));

  function drawShape() {
    const easy = easierChord(current);
    const strings = drawStrings();
    fill(panel, 
      h('div.row', null, h('h2', null, displayName(current)), modes, h('span.gap'),
        easy && h('button.btn.quiet', { type: 'button', onclick: () => select(easy) }, `Too hard? Use ${displayName(easy)}`),
        h('button.btn', { type: 'button', onclick: () => hear() }, icon('sound'), 'Hear it'),
        h('button.btn.primary', { type: 'button', onclick: () => { probe = 0; results = {}; point(); } }, 'Check each string')),
      status, strings);
  }
  const point = () => {
    const n = notesOf(current)[probe];
    st.lightString(n?.string ?? null);
    if (n) status.textContent = `Hold ${displayName(current)} and pick just the ${stringLabel(n.string, tuning)}.`;
    drawShape();
  };
  const idle = () => { st.lightString(null); status.textContent = `Hold the shape and strum${muted(current).length ? ', skipping the strings marked ×' : ' all six strings'}.`; };

  // ---------- one-minute changes ----------
  const RUN = 60;
  let running = false;
  let endsAt = 0;
  let count = 0;
  let target = '';
  let streak = 0;
  let struck = 0;
  const bigCount = h('span.big-num', null, '0');
  const clock = h('span.big-num.soft', null, String(RUN));
  const key = () => [current, other].sort().join('|');
  const stopRun = () => { running = false; };
  const startRun = async () => {
    await mic.start();
    if (mic.state !== 'on') { status.textContent = mic.error; return; }
    running = true;
    count = 0;
    target = current;
    struck = Infinity;
    endsAt = engine.now + RUN + 3;
    engine.click(engine.now + 0.05, true); engine.click(engine.now + 1.05, false); engine.click(engine.now + 2.05, false);
    drawChange();
    aim();
  };
  const aim = () => { hold(target); st.setNext(notesOf(target === current ? other : current), 0.4); streak = 0; };
  const finishRun = () => {
    running = false;
    const best = data.changes[key()] ?? 0;
    if (count > best) { data.changes[key()] = count; save(); }
    drawChange();
    status.textContent = count > best && best ? `${count} changes, a new best. Your last best was ${best}.`
      : count < 15 ? `${count} changes. Don't strum fast: land all your fingers together, then strum.`
      : count < 30 ? `${count} changes. At 30 a minute you can keep up with a slow song.` : `${count} changes. That is quick enough for most songs.`;
  };
  function drawChange() {
    const [a, b] = [shapeFor(current, tuning), shapeFor(other, tuning)];
    const names = chords ?? COMMON;
    const pickOther = h('select', { 'aria-label': 'Change to', onchange: (e: Event) => { other = (e.target as HTMLSelectElement).value; stopRun(); show(); } }, [...new Set([other, ...names])].filter((n) => n !== current).map((n) => h('option', { value: n, selected: n === other }, displayName(n))));
    const best = data.changes[key()];
    fill(panel, 
      h('div.row', null, h('h2', null, `${displayName(current)} to`), pickOther, modes, h('span.gap'),
        running ? h('button.btn', { type: 'button', onclick: finishRun }, 'Stop') : h('button.btn.primary', { type: 'button', onclick: () => void startRun() }, 'Start one minute')),
      running ? h('div.row', { style: 'gap:34px' }, h('div', null, bigCount, h('div.small.soft', null, 'clean changes')), h('div', null, clock, h('div.small.soft', null, 'seconds left')), status)
        : h('div', { style: 'display:grid;gap:8px' }, status, a && b && transitionTips(a, b, [...tuning]).map((t) => h('p', null, t)), best ? h('p.small.soft', null, `Best so far: ${best} in a minute.`) : null));
  }

  const modes = choice('Practise', [{ id: 'shape', name: 'Shape' }, { id: 'change', name: 'Changes' }], mode, (m) => { mode = m; probe = -1; stopRun(); show(); });
  const show = () => {
    st.setNext([], 0);
    hold(current);
    drawList();
    if (mode === 'shape') { drawShape(); if (probe < 0) idle(); } else { status.textContent = 'Switch between the two shapes, one strum each. Only clean chords count.'; st.setNext(notesOf(other), 0.4); drawChange(); st.lightString(null); }
  };

  const stopMic = mic.listen({
    onset: (t) => { struck = t; },
    strum: (e) => {
      if (engine.now < deaf || mode !== 'shape') return;
      const notes = notesOf(current);
      if (probe >= 0) {
        const n = notes[probe];
        const v = judgeNote(n, e.note, e.sustain, [...tuning]);
        results[n.string] = v;
        st.pluck([n]);
        if (v.result === 'clean') probe++;
        if (probe >= notes.length) {
          probe = -1;
          st.lightString(null);
          status.textContent = 'Every string rings. Now strum them all together.';
          hold(current);
          drawShape();
        } else { hold(current, v.result === 'clean' ? [] : [n.string]); point(); if (v.result !== 'clean') status.textContent = v.text; }
        return;
      }
      const v = diagnoseStrum(notes, e, [...tuning]);
      st.pluck(notes);
      hold(current, v.ok ? [] : v.strings);
      status.textContent = v.ok ? (v.hints[0] ? `That's ${displayName(current)}. One thing: ${v.hints[0]}` : `That's a clean ${displayName(current)}.`)
        : v.hints[0] ?? (v.heard ? `That sounded more like ${displayName(v.heard)}. Check your fingers against the picture.` : 'Not quite. Check each string to find the culprit.');
    },
    frame: (e) => {
      if (!running || engine.now < endsAt - RUN || e.time < struck + 0.1) return;
      streak = matchChord(e.chroma, notesOf(target).map((n) => n.midi)).ok ? streak + 1 : 0;
      if (streak < 2) return;
      count++;
      bigCount.textContent = String(count);
      target = target === current ? other : current;
      struck = Infinity;
      aim();
    },
  });
  const tick = setInterval(() => {
    if (!running) return;
    const left = endsAt - engine.now;
    clock.textContent = String(Math.max(0, Math.min(RUN, Math.ceil(left))));
    status.textContent = left > RUN ? `Get ready with ${displayName(current)}` : `Now ${displayName(target)}`;
    if (left <= 0) finishRun();
  }, 100);

  const view = h('div');
  const el = h('div.screen', null, view,
    h('section.panel.book', null, h('div.row', null, h('h2', null, chords ? 'Chords in this song' : 'Chords'), h('span.gap'), back && h('button.btn', { type: 'button', onclick: () => navigate(back) }, back.to === 'learn' ? 'Back to lessons' : 'Back to song')), find, list), panel);
  st.mount(view);
  st.inPanel = 440;
  st.setView('player');
  show();
  return { el, destroy: () => { stopMic(); clearInterval(tick); }, key: (e) => { if (e.key === ' ') { hear(); return true; } } };
}
