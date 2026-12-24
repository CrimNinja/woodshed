// Starter songs, all old enough to be in the public domain or plain progressions.

import type { Song } from './core/song.ts';
import { importText } from './import/text.ts';

interface Starter { id: string; level: number; about: string; text: string; set?: Partial<Song> }

const STARTERS: Starter[] = [
  { id: 'mary', level: 1, about: 'Three fingers, slow and forgiving. A good first tune.', text: `X:1
T:Mary Had a Little Lamb
C:Traditional
M:4/4
L:1/4
Q:1/4=90
K:C
EDCD|EEE2|DDD2|EGG2|EDCD|EEEE|DDED|C4|` },
  { id: 'ode', level: 1, about: 'Steps up and down the scale, almost all in one place.', text: `X:1
T:Ode to Joy
C:Ludwig van Beethoven
M:4/4
L:1/4
Q:1/4=100
K:C
EEFG|GFED|CCDE|E>DD2|EEFG|GFED|CCDE|D>CC2|DDEC|DE/F/EC|DE/F/ED|CDG,2|EEFG|GFED|CCDE|D>CC2|` },
  { id: 'two', level: 1, about: 'Two finger shapes and one strum a bar. Start here for chords.', text: '{title: Two chords, no rush}\n{artist: Practice loop}\n{tempo: 70}\n| Em | Em | Am | Am | Em | Em | Am | Em |' },
  { id: 'saints', level: 2, about: 'A tune with long notes, so you have time to find the next one.', text: `X:1
T:When the Saints Go Marching In
C:Traditional
M:4/4
L:1/4
Q:1/4=110
K:C
zCEF|G4|zCEF|G4|zCEF|G2E2|C2E2|D4|zEED|C3C|E2GG|F4|zEEF|G2E2|C2D2|C4|` },
  { id: 'grace', level: 2, about: 'Four open chords in waltz time, with words to follow.', text: `{title: Amazing Grace}
{artist: John Newton}
{time: 3/4}
{tempo: 80}
[G]Amazing [G]grace, how [C]sweet the [G]sound,
that [G]saved a [G]wretch like [D]me. [D]
I [G]once was [G]lost, but [C]now am [G]found,
was [Em]blind, but [D]now I [G]see. [G]` },
  { id: 'camp', level: 2, about: 'G, D, Em, C. Thousands of songs use exactly these.', set: { pattern: 'downs' }, text: '{title: The campfire four}\n{artist: Practice loop}\n{tempo: 76}\n| G | D | Em | C | G | D | C | G |' },
  { id: 'birthday', level: 2, about: 'You know how it goes, which helps more than you would think.', text: `X:1
T:Happy Birthday to You
C:Patty and Mildred Hill
M:3/4
L:1/4
Q:1/4=95
K:C
zzG/G/|AGc|B2G/G/|AGd|c2G/G/|gec|BAf/f/|ecd|c2z|` },
  { id: 'green', level: 3, about: 'A flowing melody with a few sharps to reach for.', text: `X:1
T:Greensleeves
C:Traditional
M:6/8
L:1/8
Q:1/4=95
K:Am
z4zA|c2d e>fe|d2B G>AB|c2A A>^GA|B2^G E2A|c2d e>fe|d2B G>AB|c>BA ^G>^F^G|A3A3|g3g>fe|d2B G>AB|c2A A>^GA|B2^G E3|g3g>fe|d2B G>AB|c>BA ^G>^F^G|A3A3|` },
  { id: 'rising', level: 3, about: 'Six chords, including your first barre chord, F.', text: '{title: House of the Rising Sun}\n{artist: Traditional}\n{time: 6/8}\n{tempo: 100}\n| Am | C | D | F | Am | C | E | E | Am | C | D | F | Am | E | Am | E |' },
];

export const starters: Song[] = STARTERS.map(({ id, level, about, text, set }) => {
  const { song } = importText(text);
  return { ...song, ...set, id, level, about, builtIn: true };
});
