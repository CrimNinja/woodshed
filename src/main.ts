import '@fontsource-variable/bricolage-grotesque';
import { stage } from './stage/stage.ts';
import { chordNotes, makeSong } from './core/song.ts';
const s = stage();
document.body.style.cssText = 'margin:0;background:linear-gradient(#dfe5e1,#b9c4be);height:100vh';
s.el.style.cssText = 'position:fixed;inset:0';
s.mount(document.body);
Object.assign(window, { s, chordNotes, song: makeSong({ kind: 'chords' }) });
s.setNotes(chordNotes(makeSong({ kind: 'chords' }), 'C'), { muted: [0] });
