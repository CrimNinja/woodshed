import { navigate, type Screen } from '../app.ts';
import { engine } from '../audio/engine.ts';
import { chordsUsed, expandChart, type Song } from '../core/song.ts';
import { displayName } from '../core/chords.ts';
import { starters } from '../library.ts';
import { stage } from '../stage/stage.ts';
import { h, icon, isMac } from '../ui/dom.ts';
import { data, removeSong } from '../ui/store.ts';

const EXAMPLE = `G          D
Here comes a line of words
Em         C
and here's another one`;

export function homeScreen({ read, error }: { read: (what: File | string) => Promise<void>; error: string }): Screen {
  const box = h('textarea', { placeholder: `Paste chords, tab, or a picture of sheet music (${isMac ? '⌘V' : 'Ctrl+V'})`, spellcheck: false, 'aria-label': 'Paste music here' });
  const file = h('input', { type: 'file', hidden: true, accept: 'image/*,.pdf,.txt,.tab,.cho,.crd,.pro,.chordpro,.abc,.xml,.musicxml,.mxl,.gp,.gp3,.gp4,.gp5,.gpx,.gp7,.gp8', onchange: () => file.files?.[0] && void read(file.files[0]) });
  const wrong = h('p.error', { role: 'alert', hidden: !error }, error);
  const show = () => { if (box.value.trim()) void read(box.value); else { wrong.hidden = false; wrong.textContent = 'Paste something first, or try the example.'; box.focus(); } };
  const paste = h('section.panel.paste', null,
    h('h1', null, 'What do you want to play?'),
    box, wrong,
    h('div.row', null,
      h('button.btn.primary', { type: 'button', onclick: show }, 'Show me how'),
      h('button.btn', { type: 'button', onclick: () => file.click() }, 'Open a file'),
      h('button.btn.quiet', { type: 'button', onclick: () => { box.value = EXAMPLE; wrong.hidden = true; box.focus(); } }, 'Try an example'), file),
    h('p.small.soft', null, 'Reads chord sheets, tab, screenshots, PDFs, MusicXML and Guitar Pro files.'));

  const row = (song: Song, mine = false) => {
    const best = Math.max(0, ...Object.values(data.progress[song.id]?.best ?? {}));
    const what = song.kind === 'chords' ? chordsUsed(expandChart(song)).slice(0, 6).map(displayName).join('  ') : 'Melody';
    return h('div.song-wrap', null,
      mine && h('button.toggle.trash', { type: 'button', title: 'Delete this song', 'aria-label': `Delete ${song.title}`, onclick: (e: Event) => { removeSong(song.id); (e.currentTarget as HTMLElement).parentElement!.remove(); } }, icon('trash')),
      h('button.song-row', { type: 'button', class: mine ? 'mine' : '', onclick: () => navigate({ to: 'song', id: song.id }) },
        h('b', null, song.title), best > 0 && h('span.score', { title: 'Best play-along' }, `${best}%`),
        h('small', null, song.about ?? [song.artist, what].filter(Boolean).join(' · '))));
  };
  const own = data.songs.filter((s) => !starters.some((k) => k.id === s.id));
  const groups = [['First songs', 1], ['When those feel easy', 2], ['A real challenge', 3]] as const;
  const side = h('div.home-side', null, paste,
    !data.lessons.length && h('button.lesson-row', { type: 'button', onclick: () => navigate({ to: 'learn' }) }, h('span.dot', null, '1'), h('b', null, 'Never held a guitar? Start here'), h('small', null, 'Eleven short lessons that listen while you play.')),
    own.length > 0 && h('section.songs', null, h('h2', null, 'Your songs'), own.map((s) => row(s, true))),
    groups.map(([name, level]) => h('section.songs', null, h('h2', null, name), starters.filter((s) => s.level === level).map((s) => row(data.songs.find((k) => k.id === s.id) ?? s)))));

  const view = h('div');
  const el = h('div.screen', null, view, h('div.home', { style: 'height:100%;pointer-events:none' }, Object.assign(side, { style: 'pointer-events:auto' })));
  const st = stage();
  st.mount(view);
  st.setHand(false);
  st.setView('home', true);
  // The guitar on the front page is a real one: run the mouse across the strings.
  const strum = (s: number) => {
    const open = [40, 47, 52, 56, 59, 64];
    void engine.resume();
    engine.pluck(s, open[s], undefined, 0.5);
    st.pluck([{ string: s, fret: 0, finger: 0, midi: open[s] }]);
  };
  st.onString = strum;
  return { el, destroy: () => { st.onString = undefined; } };
}
