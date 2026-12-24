import { navigate, type Route, type Screen } from '../app.ts';
import { engine, mic } from '../audio/engine.ts';
import { Player } from '../audio/player.ts';
import { displayName, easierChord, isHard, parseChord, suggestCapo, transposeChord } from '../core/chords.ts';
import { describeNote, transitionTips } from '../core/coach.ts';
import { Scorer, judge, summarise, type Result } from '../core/judge.ts';
import { barLength, chordsUsed, expandChart, patternsFor, shapeIn, songLength, type Note, type Song, type SongEvent } from '../core/song.ts';
import { mod12, noteName, tuningFor } from '../core/theory.ts';
import { readScore, type Reading } from '../import/read.ts';
import { importText } from '../import/text.ts';
import { stage, type View } from '../stage/stage.ts';
import { chordBox } from '../ui/diagram.ts';
import { choice, fill, h, icon, plural, toggle } from '../ui/dom.ts';
import { Roll } from '../ui/roll.ts';
import { data, findSong, progressOf, putSong, recentlyTuned, save } from '../ui/store.ts';

type Mode = 'watch' | 'step' | 'play';

export function songScreen(route: Extract<Route, { to: 'song' }>): Screen {
  let song: Song = expandChart(findSong(route.id) ?? route.fresh!.song);
  let fresh: Reading | undefined = route.fresh;
  let mode: Mode = route.mode ?? 'watch';
  const player = new Player(song);
  const roll = new Roll(song);
  const st = stage();
  const progress = progressOf(song.id);
  player.rate = route.rate ?? 1;
  roll.names = data.settings.names;

  const nextPlayable = (i: number) => { for (let k = i + 1; k < song.events.length; k++) if (song.events[k].notes.length) return k; return -1; };
  const eventAt = (beat: number) => { let c = -1; song.events.forEach((e, i) => { if (e.notes.length && e.at <= beat + 1e-4) c = i; }); return c; };
  const sameHold = (a?: SongEvent, b?: SongEvent) => !!a && !!b && a.notes.every((n) => b.notes.some((m) => m.string === n.string && m.fret === n.fret) || b.stroke === 'up') && (a.chord === b.chord || !b.chord);
  const chordOf = (i: number) => { for (let k = i; k >= 0; k--) if (song.events[k]?.chord) return song.events[k].chord; return undefined; };
  /** The full shape for a chord event, since up-strokes only touch some strings. */
  const holdOf = (i: number): Note[] => {
    const e = song.events[i];
    if (!e) return [];
    if (song.kind !== 'chords') return e.notes;
    for (let k = i; k >= 0; k--) if (song.events[k].chord) return song.events[k].notes;
    return e.notes;
  };

  // ---------- what the guitar shows ----------

  let shown = -2;
  let index = Math.max(0, nextPlayable(-1)); // step mode target, and the event last sounded
  let wrong: number[] = [];

  const showEvent = (i: number, force = false) => {
    if (i === shown && !force) return;
    shown = i;
    const e = song.events[i];
    const notes = holdOf(i);
    const chord = song.kind === 'chords' ? chordOf(i) : undefined;
    const mute = chord ? shapeIn(song, chord)?.frets.flatMap((f, s) => (f < 0 ? [s] : [])) ?? [] : [];
    st.setNotes(notes, { muted: mute, wrong });
    // Frame a few notes at a time so the camera doesn't chase each one.
    const near = song.events.slice(Math.max(0, i - 2), i + 7).flatMap((x) => x.notes.map((n) => n.fret)).filter(Boolean);
    if (near.length) st.frameFrets(Math.min(...near), Math.max(...near));
    drawNow(i, e);
  };

  const card = h('section.panel.nowcard');
  const heard = h('p.heard', { role: 'status' });
  function drawNow(i: number, e: SongEvent | undefined) {
    if (!e) { card.hidden = true; return; }
    card.hidden = false;
    const next = song.events[nextPlayable(i)];
    if (song.kind === 'chords') {
      const name = chordOf(i) ?? '';
      const shape = shapeIn(song, name);
      let k = i + 1;
      while (k < song.events.length && (!song.events[k].chord || song.events[k].chord === name)) k++;
      const coming = song.events[k]?.chord;
      const to = coming ? shapeIn(song, coming) : null;
      fill(card, 
        h('div.head', null, h('span.big', null, displayName(name)), chordBox(shape, { size: 0.82 })),
        mode === 'step' ? heard : h('p', null, e.stroke === 'up' ? 'Strum up, just the thin strings.' : 'Strum down.'),
        coming && shape && to ? h('div.tip.small', null, h('b', null, `Next, ${displayName(coming)}. `), transitionTips(shape, to, song.tuning)[0]) : null);
    } else {
      fill(card, 
        h('div.head', null, h('span.big', null, e.notes.length > 1 ? 'Together' : e.notes[0].dead ? 'Muted' : noteName(e.notes[0].midi))),
        ...e.notes.slice(0, 4).map((n) => h('p', null, describeNote(n, song.tuning))),
        mode === 'step' ? heard : null,
        next ? h('p.tip.small', null, h('b', null, 'Next. '), next.notes.length > 1 ? plural(next.notes.length, 'string') + ' together.' : describeNote(next.notes[0], song.tuning)) : null);
    }
    if (mode === 'step') card.append(h('div.row', null, h('button.btn', { type: 'button', onclick: () => hear(e) }, icon('sound'), 'Hear it'), h('button.btn.quiet', { type: 'button', onclick: () => advance(false) }, 'Skip')));
  }

  // ---------- step by step: the song waits for you ----------

  let deafUntil = 0;
  let passed = 0; // strikes up to this moment belong to earlier notes
  let tries = 0;
  const hear = (e: SongEvent) => {
    void engine.resume();
    deafUntil = engine.now + 0.25 + Math.min(1.5, e.dur * 0.6);
    engine.play(e.notes, undefined, e.stroke);
    st.pluck(e.notes, e.stroke);
  };
  const say = (text: string, tone: '' | 'ok' | 'no' = '') => { heard.textContent = text; heard.className = `heard ${tone}`; };
  const aim = (i: number) => {
    index = i;
    wrong = [];
    tries = 0;
    roll.current = i;
    showEvent(i, true);
    const n = nextPlayable(i);
    if (n > 0 && !sameHold(song.events[i], song.events[n])) st.setNext(holdOf(n), 0.25); else st.setNext([], 0);
  };
  const advance = (ok: boolean) => {
    if (ok) roll.marks.set(index, 'good');
    const n = nextPlayable(index);
    if (n < 0 || (player.loop && song.events[n].at >= player.loop[1] - 1e-6)) {
      if (player.loop) { say('Once more from the top of the loop.', 'ok'); aim(eventAt(player.loop[0]) < 0 ? 0 : eventAt(player.loop[0])); return; }
      progress.stepped = true;
      save();
      say('That was the whole song. Try playing along slowly.', 'ok');
      drawPlan();
      togglePlan(true);
      return;
    }
    aim(n);
  };
  const accept = (time: number) => {
    const e = song.events[index];
    passed = time;
    st.pluck(e.notes, e.stroke);
    say('Yes.', 'ok');
    advance(true);
  };
  const reject = (hint: string | undefined, strings: number[]) => {
    tries++;
    wrong = strings;
    showEvent(index, true);
    say(tries >= 3 ? `${hint ?? 'Not quite.'} Press Hear it to compare.` : hint ?? 'Not quite. Check your fingers and try again.', 'no');
  };

  // ---------- play along: the song keeps going ----------

  let scorers: { s: Scorer; end: number }[] = [];
  const makeScorer = () => {
    const a = player.anchor;
    const spb = player.secondsPerBeat;
    const late = mic.delay + data.settings.latency / 1000;
    const to = player.loop?.[1] ?? player.length;
    scorers.push({ s: new Scorer(song, spb, (b) => a.time + (b - a.beat) * spb + late, [a.beat, to]), end: a.time + (to - a.beat) * spb + late });
  };
  const scorerFor = (time: number) => scorers.find((x) => time < x.end - 0.1) ?? scorers.at(-1);
  const markDown = (r: Result | null) => { if (r) roll.marks.set(r.index, r.mark); };
  const finish = (s: Scorer) => {
    s.sweep(Infinity).forEach(markDown);
    const whole = !player.loop;
    const sum = summarise(song, s.results.values(), player.rate);
    if (!sum.total) return;
    if (whole && s.results.size >= song.events.filter((e) => e.notes.length).length * 0.95) {
      const key = String(Math.round(player.rate * 100));
      progress.best[key] = Math.max(progress.best[key] ?? 0, sum.percent);
      progress.last = Date.now();
      save();
      drawPlan();
    }
    if (whole) showResult(sum);
    else toastResult(`${sum.percent}% on that pass.${sum.advice[0] ? ` ${sum.advice[0]}` : ''}`);
  };
  const toast = h('div.panel', { role: 'status', hidden: true, style: 'position:absolute;left:50%;translate:-50% 0;top:14px;padding:11px 18px;z-index:5;font-weight:620;max-width:460px' });
  let toastTimer = 0;
  const toastResult = (text: string) => { toast.textContent = text; toast.hidden = false; clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { toast.hidden = true; }, 5000); };

  let result: HTMLElement | null = null;
  const closeResult = () => { result?.remove(); result = null; };
  function showResult(sum: ReturnType<typeof summarise>) {
    closeResult();
    const { trouble } = sum;
    result = h('section.panel.result', { role: 'dialog', 'aria-label': 'How that went' },
      h('div.row', { style: 'align-items:end;gap:18px' }, h('span.pct', null, `${sum.percent}%`), h('div', null, h('b', null, `${sum.right} of ${sum.total} right`), h('div.soft', null, `${sum.onTime} of them on the beat, at ${Math.round(player.rate * 100)}% speed`))),
      h('ul', null, sum.advice.map((a) => h('li', null, a))),
      h('div.row', null,
        trouble && h('button.btn.primary', { type: 'button', onclick: () => { closeResult(); setLoop([trouble.from, Math.min(songLength(song), trouble.to)]); setRate(Math.max(0.5, player.rate - 0.2)); void begin(); } }, `Loop ${trouble.bars} slower`),
        h('button.btn', { type: 'button', class: trouble ? '' : 'primary', onclick: () => { closeResult(); player.seek(0); void begin(); } }, 'Play it again'),
        h('span.gap'), h('button.btn.quiet', { type: 'button', onclick: closeResult }, 'Close')));
    view.append(result);
  }

  // ---------- microphone ----------

  let stopMic: (() => void) | null = null;
  const openMic = () => {
    stopMic ??= mic.listen({
      onset: (t) => { if (mode === 'play' && player.playing) scorerFor(t)?.s.onset(t); },
      note: ({ time, midi }) => {
        if (mode === 'step') {
          if (engine.now < deafUntil || time <= passed + 0.02) return;
          const live = song.events[index].notes.filter((n) => !n.dead);
          if (live.length === 1 && mod12(midi - live[0].midi) === 0) accept(time);
        } else if (mode === 'play' && player.playing) { const r = scorerFor(time)?.s.note(time, midi); if (r) { markDown(r); st.pluck(song.events[r.index].notes); } }
      },
      strum: (s) => {
        if (mode === 'step') {
          if (engine.now < deafUntil || s.time <= passed + 0.02) return;
          const v = judge(song, song.events[index], s);
          if (v.ok) accept(s.time); else reject(v.hint, v.strings);
        } else if (mode === 'play' && player.playing) {
          const r = scorerFor(s.time)?.s.strum(s);
          if (r) { markDown(r); if (r.mark !== 'wrong') st.pluck(song.events[r.index].notes, song.events[r.index].stroke); else if (r.hint) say(r.hint, 'no'); }
        }
      },
    });
  };

  // ---------- transport ----------

  const playButton = h('button.playbtn', { type: 'button', onclick: () => (player.playing ? halt() : void begin()) });
  const drawPlay = () => { playButton.replaceChildren(icon(player.playing ? 'pause' : 'play')); playButton.setAttribute('aria-label', player.playing ? 'Pause' : 'Play'); };
  async function begin() {
    closeResult();
    if (mode === 'step') setMode('watch');
    if (mode === 'play') {
      await mic.start();
      if (mic.state !== 'on') { toastResult(mic.error); return; }
    }
    roll.marks.clear();
    scorers = [];
    await player.play();
    if (mode === 'play') makeScorer();
    drawPlay();
  }
  const halt = () => { player.pause(); scorers = []; drawPlay(); };
  player.onEnd = () => { drawPlay(); const s = scorers.pop(); scorers = []; if (mode === 'play' && s) finish(s.s); };
  player.onLoop = () => { if (mode === 'play') { makeScorer(); const old = scorers[0]; setTimeout(() => { if (scorers.length > 1 && scorers[0] === old) { scorers.shift(); finish(old.s); setTimeout(() => roll.marks.clear(), 300); } }, 650); } };

  const seek = (beat: number) => {
    closeResult();
    if (mode === 'step') { const i = eventAt(beat); aim(i < 0 ? nextPlayable(-1) : i); player.seek(song.events[index].at); return; }
    if (player.playing && mode === 'play') halt();
    player.seek(beat);
    shown = -2;
  };
  const stepBy = (d: number) => {
    const now = mode === 'step' ? index : eventAt(player.position);
    let k = now + d;
    while (song.events[k] && !song.events[k].notes.length) k += d;
    if (song.events[k]) { seek(song.events[k].at); if (!player.playing && mode === 'watch') hear(song.events[k]); }
  };
  const rateOut = h('output');
  const rate = h('input', { type: 'range', min: '30', max: '120', step: '5', 'aria-label': 'Speed', oninput: () => setRate(Number(rate.value) / 100) });
  const setRate = (r: number) => {
    if (player.playing && mode === 'play') halt();
    player.setRate(r);
    rate.value = String(Math.round(r * 100));
    rateOut.textContent = `${Math.round(r * 100)}%`;
  };
  const loopText = h('button.btn.quiet', { type: 'button', hidden: true, title: 'Remove the loop', onclick: () => setLoop(null) });
  const setLoop = (l: [number, number] | null) => {
    if (player.playing && mode === 'play') halt();
    player.loop = roll.loop = l;
    const bar = barLength(song);
    loopText.hidden = !l;
    if (l) {
      const [a, b] = [Math.round(l[0] / bar) + 1, Math.round(l[1] / bar)];
      loopText.replaceChildren(icon('loop'), a === b ? `Bar ${a}` : `Bars ${a} to ${b}`, icon('close'));
      if (player.position < l[0] || player.position >= l[1]) seek(l[0]);
    }
  };
  roll.onSeek = seek;
  roll.onLoop = setLoop;

  const click = toggle('Metronome', 'click', false, (v) => { player.clickOn = v; }, 'Metronome click');
  const guide = toggle('Guitar sound', 'sound', true, (v) => { player.guide = v; }, 'Play the guitar part');
  const setToggle = (b: HTMLButtonElement, on: boolean) => { if ((b.getAttribute('aria-pressed') === 'true') !== on) b.click(); };

  const modes = choice<Mode>('Mode', [
    { id: 'watch', name: 'Watch', title: 'See and hear it played' },
    { id: 'step', name: 'Step by step', title: 'It waits for you to play each note' },
    { id: 'play', name: 'Play along', title: 'Keep up with the song and get marked' },
  ], mode, (m) => setMode(m));
  function setMode(m: Mode) {
    mode = m;
    modes.set(m);
    halt();
    closeResult();
    roll.marks.clear();
    wrong = [];
    // The mic would hear the guide through your speakers, so it goes quiet while you play.
    setToggle(guide, m !== 'play');
    setToggle(click, m === 'play');
    if (m === 'watch') { stopMic?.(); stopMic = null; shown = -2; } else openMic();
    if (m === 'step') { const i = eventAt(player.position); say('Your turn. Play this.'); passed = engine.now; aim(i < 0 ? nextPlayable(-1) : i); } else shown = -2;
    st.setInset(m === 'watch', 'Picking hand');
  }

  // ---------- views ----------

  const views = choice<View>('View', [
    { id: 'player', name: 'Your view', title: 'As you see your own guitar' },
    { id: 'front', name: 'Facing you', title: 'As if a teacher sat opposite' },
    { id: 'hand', name: 'Close up', title: 'See how the fingers arch' },
  ], 'player', (v) => st.setView(v));

  // ---------- the learning plan ----------

  const plan = h('section.panel.sheet', { hidden: true, 'aria-label': 'Learning plan' });
  const togglePlan = (on = plan.hidden) => { plan.hidden = !on; if (on) { details.hidden = true; drawPlan(); } st.setInset(!on && mode === 'watch', 'Picking hand'); };
  function drawPlan() {
    const names = chordsUsed(song);
    const here: Route = { to: 'song', id: song.id };
    const bestAt = (r: number) => Math.max(0, ...Object.entries(progress.best).filter(([k]) => Number(k) >= r).map(([, v]) => v));
    const run = (r: number) => () => { togglePlan(false); setMode('play'); setLoop(null); setRate(r); player.seek(0); void begin(); };
    // The hardest change in the song is the one with the most travel between shapes.
    const pairs = song.kind === 'chords' ? song.chart!.slice(1).map((s, i) => [song.chart![i].chord, s.chord] as [string, string]).filter(([a, b]) => a !== b) : [];
    const hardness = ([a, b]: [string, string]) => { const [x, y] = [shapeIn(song, a), shapeIn(song, b)]; return x && y ? [0, 1, 2, 3, 4, 5].filter((s) => y.fingers[s] && (x.fingers[s] !== y.fingers[s] || x.frets[s] !== y.frets[s])).length + (isHard(b) ? 3 : 0) : 0; };
    const worst = [...pairs].sort((a, b) => hardness(b) - hardness(a))[0];
    const changeBest = worst ? data.changes[[...worst].sort().join('|')] ?? 0 : 0;
    const steps: { name: string; text: string; done: boolean; act: string; go: () => void }[] = [
      { name: 'Tune up', text: `${tuningFor(song.tuning).name} tuning${song.capo ? `, then put a capo on fret ${song.capo}` : ''}.`, done: recentlyTuned(song.tuning.join()), act: 'Tune', go: () => navigate({ to: 'tuner', tuning: song.tuning, back: here }) },
      ...(song.kind === 'chords' ? [
        { name: 'Learn the shapes', text: names.map(displayName).join(', '), done: !!progress.shapes, act: 'Practise', go: () => { progress.shapes = true; save(); navigate({ to: 'chords', chords: names, tuning: song.tuning, back: here }); } },
        ...(worst ? [{ name: `Smooth out ${displayName(worst[0])} to ${displayName(worst[1])}`, text: 'The hardest change in this song. Aim for 20 in a minute.', done: changeBest >= 20, act: 'Drill', go: () => navigate({ to: 'chords', chords: names, pair: worst, tuning: song.tuning, back: here }) }] : []),
      ] : []),
      { name: 'Walk through it', text: 'No clock. It waits until you get each one right.', done: !!progress.stepped, act: 'Start', go: () => { togglePlan(false); player.seek(0); setMode('step'); } },
      { name: 'Play along at 60%', text: 'Slow enough to think. Get 80% right.', done: bestAt(60) >= 80, act: 'Play', go: run(0.6) },
      { name: 'Play along at 80%', text: 'Nearly there. Get 80% right.', done: bestAt(80) >= 80, act: 'Play', go: run(0.8) },
      { name: 'Full speed', text: 'The real thing. Get 90% right.', done: bestAt(100) >= 90, act: 'Play', go: run(1) },
    ];
    const now = steps.findIndex((s) => !s.done);
    fill(plan, 
      h('header', null, h('h2', null, now < 0 ? 'You can play this' : 'Learn this song'), h('button.toggle', { type: 'button', 'aria-label': 'Close', onclick: () => togglePlan(false) }, icon('close'))),
      h('ul.plan', null, steps.map((s, i) => h('li', { class: s.done ? 'done' : i === now ? 'now' : '' }, h('span.dot', null, s.done ? icon('check') : String(i + 1)), h('b', null, s.name), h('button.btn', { type: 'button', class: i === now ? 'primary' : '', onclick: s.go }, s.act), h('p', null, s.text)))));
  }

  // ---------- details: what was read, and fixing it ----------

  const details = h('section.panel.sheet', { hidden: true, 'aria-label': 'Song details' });
  const toggleDetails = (on = details.hidden) => { details.hidden = !on; if (on) { plan.hidden = true; drawDetails(); } st.setInset(!on && mode === 'watch', 'Picking hand'); };
  const update = (part: Partial<Song>) => {
    halt();
    song = expandChart({ ...song, ...part });
    player.song = roll.song = song;
    if (player.loop && player.loop[1] > songLength(song)) setLoop(null);
    putSong(song);
    shown = -2;
    index = Math.min(index, song.events.length - 1);
    title();
    drawDetails();
    fit();
  };
  let picked = -1;
  function drawDetails() {
    const names = chordsUsed(song);
    const capo = song.kind === 'chords' && !song.capo ? suggestCapo(names) : null;
    const chart = song.chart;
    const swaps = names.filter((n) => isHard(n, song.tuning)).flatMap((n) => { const e = easierChord(n); return e && !isHard(e, song.tuning) ? [[n, e]] : []; });
    const num = (value: number, min: number, max: number, set: (n: number) => void) => h('input', { type: 'number', value: String(value), min: String(min), max: String(max), onchange: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); if (v >= min && v <= max) set(v); else drawDetails(); } });
    const slot = chart?.[picked];
    const edit = (change: (c: NonNullable<Song['chart']>) => void) => { const c = chart!.map((s) => ({ ...s })); change(c); update({ chart: c }); };
    fill(details, 
      h('header', null, h('h2', null, fresh ? `Read as: ${fresh.format.toLowerCase()}` : 'Song details'), h('button.toggle', { type: 'button', 'aria-label': 'Close', onclick: () => { fresh = undefined; toggleDetails(false); } }, icon('close'))),
      ...(fresh?.notices.length ? [h('ul.notices', null, fresh.notices.map((n) => h('li', null, n)))] : []),
      ...(fresh?.picture ? [h('img', { src: fresh.picture, alt: 'The picture you pasted' })] : []),
      ...(fresh?.text && (song.kind === 'notes') !== (importable(fresh.text, 'chords')) && importable(fresh.text, song.kind === 'notes' ? 'chords' : 'notes')
        ? [h('button.btn', { type: 'button', onclick: () => { const r = importText(fresh!.text!, song.kind === 'notes' ? 'chords' : 'notes'); r.song.id = song.id; fresh = { ...r, text: fresh!.text }; const { id: _id, ...rest } = r.song; update(rest); } }, song.kind === 'notes' ? 'These are chords, not notes' : 'These are single notes, not chords')] : []),
      ...(fresh?.score && fresh.score.parts.length > 1 ? [h('label.field', null, 'Part', h('select', { onchange: async (e: Event) => { const r = await readScore(fresh!.score!.data, Number((e.target as HTMLSelectElement).value)); r.song.id = song.id; fresh = r; update(r.song); } }, fresh.score.parts.map((p) => h('option', { value: String(p.index), selected: p.index === fresh!.score!.part }, p.name))))] : []),
      h('label.field', null, 'Title', h('input', { type: 'text', value: song.title, onchange: (e: Event) => update({ title: (e.target as HTMLInputElement).value.trim() || 'Untitled' }) })),
      h('div.grid2', null,
        h('label.field', null, 'Beats a minute', num(song.tempo, 30, 280, (tempo) => update({ tempo }))),
        h('label.field', null, 'Beats in a bar', h('select', { onchange: (e: Event) => update({ meter: (e.target as HTMLSelectElement).value.split('/').map(Number) as [number, number], pattern: undefined }) }, [...new Set(['4/4', '3/4', '2/4', '6/8', song.meter.join('/')])].map((m) => h('option', { selected: m === song.meter.join('/') }, m)))),
        chart && h('label.field', null, 'Capo on fret', num(song.capo, 0, 11, (c) => update({ capo: c }))),
        chart && patternsFor(song).length ? h('label.field', null, 'Strumming', h('select', { onchange: (e: Event) => update({ pattern: (e.target as HTMLSelectElement).value }) }, patternsFor(song).map((p) => h('option', { value: p.id, selected: p.id === song.pattern }, p.name)))) : null),
      ...(chart ? [
        h('p.small.soft', null, patternsFor(song).find((p) => p.id === song.pattern)?.hint ?? ''),
        capo && h('div.notices', null, h('li', null, h('p', null, `A capo on fret ${capo.capo} lets you play this with easier shapes: ${capo.chords.map(displayName).join(', ')}. It will sound the same.`), h('button.btn', { type: 'button', style: 'margin-top:8px', onclick: () => update({ capo: capo.capo, shapes: {}, chart: chart.map((s) => ({ ...s, chord: transposeChord(s.chord, -capo.capo) })) }) }, `Use a capo on fret ${capo.capo}`))),
        ...swaps.map(([n, e]) => h('button.btn', { type: 'button', onclick: () => update({ chart: chart.map((s) => (s.chord === n ? { ...s, chord: e } : s)) }) }, `Swap ${displayName(n)} for the easier ${displayName(e)}`)),
        h('h3', null, 'Chords and how long each lasts'),
        h('div.slots', null, chart.map((s, i) => h('button.slot', { type: 'button', 'aria-pressed': String(i === picked), style: i === picked ? 'border-color:var(--spruce);box-shadow:inset 0 0 0 1px var(--spruce)' : '', onclick: () => { picked = i === picked ? -1 : i; drawDetails(); } }, displayName(s.chord), h('small', null, plural(s.beats, 'beat'))))),
        slot && h('div.grid2', { style: 'align-items:end' },
          h('label.field', null, 'Chord', h('input', { type: 'text', value: slot.chord, onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); if (parseChord(v)) edit((c) => { c[picked].chord = v; }); else drawDetails(); } })),
          h('label.field', null, 'Beats', num(slot.beats, 1, 32, (b) => edit((c) => { c[picked].beats = b; }))),
          h('button.btn', { type: 'button', onclick: () => edit((c) => c.splice(picked, 0, { ...c[picked], section: undefined, lyric: undefined })) }, 'Add a copy'),
          chart.length > 1 && h('button.btn', { type: 'button', onclick: () => { const p = picked; picked = -1; edit((c) => c.splice(p, 1)); } }, 'Remove')),
        h('label.field', null, 'Set every chord to', h('select', { onchange: (e: Event) => { const b = Number((e.target as HTMLSelectElement).value); if (b) edit((c) => c.forEach((s) => { s.beats = b; })); } }, h('option', { value: '' }, 'Leave as they are'), [1, 2, 3, 4, 6, 8].map((b) => h('option', { value: String(b) }, plural(b, 'beat'))))),
      ] : []),
      ...(fresh ? [h('button.btn.primary.big', { type: 'button', onclick: () => { fresh = undefined; toggleDetails(false); void begin(); } }, 'Looks right, play it')] : []));
  }
  const importable = (text: string, as: 'chords' | 'notes') => { try { return importText(text, as).song.events.length > 0; } catch { return false; } };

  // ---------- put it together ----------

  const titleEl = h('div.title');
  const title = () => {
    const bits = [song.artist, song.capo ? `Capo ${song.capo}` : '', tuningFor(song.tuning).id !== 'standard' ? tuningFor(song.tuning).name : ''].filter(Boolean);
    titleEl.replaceChildren(h('b', null, song.title), h('span.small.soft', null, bits.join(' · ')));
  };
  const count = h('div.count', { hidden: true, 'aria-hidden': 'true' });
  const view = h('div.view', null, card, toast, count, plan, details, h('div.views', null, views));
  const strip = h('div.strip', null, roll.el);
  const fit = () => { strip.style.height = `${Roll.height(song)}px`; };
  const el = h('div.screen.play', null, view, strip, h('div.bar', null, titleEl,
    h('button.toggle', { type: 'button', title: 'Back to the start', 'aria-label': 'Back to the start', onclick: () => seek(player.loop?.[0] ?? 0) }, icon('start')),
    playButton, modes, h('label.tempo', null, rate, rateOut), click, guide,
    h('div.right', null, loopText, h('button.btn.quiet', { type: 'button', onclick: () => toggleDetails() }, 'Details'), h('button.btn', { type: 'button', onclick: () => togglePlan() }, 'Learn this song'))));

  st.mount(view);
  st.setView('player');
  title();
  fit();
  setRate(player.rate);
  drawPlay();
  setMode(mode);
  if (fresh) toggleDetails(true);

  let sounded = -1;
  st.onFrame = () => {
    if (mode === 'step') {
      const goal = song.events[index]?.at ?? 0;
      roll.position += (goal - roll.position) * 0.2;
      roll.draw();
      return;
    }
    const pos = player.position;
    roll.position = pos;
    if (mode === 'play' && player.playing) scorers.forEach((x) => x.s.sweep(engine.now - 0.35).forEach(markDown));
    const c = player.counting;
    count.hidden = !c;
    if (c) count.textContent = String(c);

    const now = eventAt(pos);
    if (player.playing && now !== sounded && !c) {
      if (now >= 0 && mode === 'watch') st.pluck(song.events[now].notes, song.events[now].stroke);
      sounded = now;
    }
    if (!player.playing) sounded = -1;
    roll.current = now;
    // Fingers set off for the next note before it is due, as a player's would.
    const base = now < 0 ? nextPlayable(-1) : now;
    const next = nextPlayable(now);
    const e = song.events[base];
    const n = song.events[next];
    let show = base;
    if (n && player.playing && now >= 0) {
      const lead = Math.min(0.3 / player.secondsPerBeat, (n.at - e.at) * 0.4);
      if (pos > n.at - lead) show = next;
    }
    showEvent(show);
    const after = show === next ? nextPlayable(next) : next;
    const a = song.events[after];
    // For chords, preview the next different one; for tunes, simply the next note.
    if (a && player.playing && after !== show) {
      let k = after;
      if (song.kind === 'chords') while (song.events[k] && !(song.events[k].chord && chordOf(show) !== song.events[k].chord)) { k++; }
      const t = song.events[k];
      const lead = song.kind === 'chords' ? 2 : Math.max(0.6, Math.min(2, a.at - song.events[show].at));
      if (t && t.at - pos < lead) st.setNext(holdOf(k), Math.max(0, Math.min(1, 1 - (t.at - pos) / lead))); else st.setNext([], 0);
    } else st.setNext([], 0);
    roll.draw();
  };

  return {
    el,
    destroy: () => { player.pause(); stopMic?.(); clearTimeout(toastTimer); },
    key: (e) => {
      if (e.key === ' ') { if (mode === 'step') hear(song.events[index]); else if (player.playing) halt(); else void begin(); return true; }
      if (e.key === 'ArrowRight') { stepBy(1); return true; }
      if (e.key === 'ArrowLeft') { stepBy(-1); return true; }
      if (e.key === 'Home') { seek(0); return true; }
      if (e.key === 'Escape') { closeResult(); plan.hidden = details.hidden = true; return true; }
    },
  };
}
