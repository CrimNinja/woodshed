// The teaching part: turns what was heard into something to do about it.

import type { Shape } from './chords.ts';
import { correlation, expectedChroma, matchChord, type Match, type StrumHeard } from './listen.ts';
import type { Note } from './song.ts';
import { FINGERS, STANDARD, mod12, noteName, stringLabel } from './theory.ts';

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** How to move between two shapes, worked out from the fingerings. */
export function transitionTips(a: Shape, b: Shape, tuning = STANDARD): string[] {
  const keep: number[] = [];
  const slide: { finger: number; s: number; fret: number }[] = [];
  for (let s = 0; s < 6; s++) {
    const finger = a.fingers[s];
    if (!finger || finger !== b.fingers[s]) continue;
    if (a.frets[s] === b.frets[s]) keep.push(finger);
    else slide.push({ finger, s, fret: b.frets[s] });
  }
  const tips: string[] = [];
  const kept = [...new Set(keep)].sort();
  if (kept.length) tips.push(`Keep your ${list(kept.map((f) => FINGERS[f]))} finger${kept.length > 1 ? 's' : ''} down. The spot is the same in both chords.`);
  const slid = new Set<number>();
  for (const { finger, s, fret } of slide) {
    if (slid.has(finger) || kept.includes(finger)) continue;
    slid.add(finger);
    tips.push(`Slide your ${FINGERS[finger]} finger along the ${stringLabel(s, tuning)} to fret ${fret} without lifting it off.`);
  }
  if (!tips.length) {
    // Fingers that move across the strings together, like E to Am.
    const groups = new Map<number, number[]>();
    a.fingers.forEach((finger, s) => {
      const t = finger ? b.fingers.indexOf(finger) : -1;
      if (t >= 0 && a.frets[s] === b.frets[t]) groups.set(t - s, [...(groups.get(t - s) ?? []), finger]);
    });
    const block = [...groups].find(([shift, fingers]) => shift && fingers.length > 1);
    if (block) {
      const [shift, fingers] = block;
      const n = Math.abs(shift);
      tips.push(`Move your ${list(fingers.sort().map((f) => FINGERS[f]))} fingers as one block, ${n} string${n > 1 ? 's' : ''} towards the ${shift > 0 ? 'floor' : 'ceiling'}. Their shape doesn't change.`);
    }
  }
  if (!tips.length) {
    // Lead with the finger on the lowest string: the strum reaches it first.
    const s = b.fingers.findIndex(Boolean);
    if (s >= 0) tips.push(`No fingers stay put here. Land your ${FINGERS[b.fingers[s]]} finger first, on fret ${b.frets[s]} of the ${stringLabel(s, tuning)}, then let the rest follow.`);
    else tips.push('Lift all your fingers. Nothing needs pressing here.');
  }
  return tips;
}

export interface Verdict { ok: boolean; hints: string[]; heard: string | null; strings: number[] }

/** Feedback on one strum of known notes. `strings` are the ones worth looking at. */
export function diagnoseStrum(notes: Note[], { chroma }: Pick<StrumHeard, 'chroma'>, tuning = STANDARD, capo = 0): Verdict {
  const midis = notes.filter((n) => !n.dead).map((n) => n.midi);
  const match: Match = midis.length > 2 ? matchChord(chroma, midis)
    : { ok: correlation(chroma, expectedChroma(midis)) > 0.55, score: 0, heard: null };
  const want = expectedChroma(midis);
  const wantMax = Math.max(...want);
  const gotMax = Math.max(...chroma) || 1;
  const hints: string[] = [];
  const strings: number[] = [];
  const label = (s: number) => stringLabel(s, tuning);

  for (let pc = 0; pc < 12; pc++) {
    const on = notes.filter((n) => mod12(n.midi) === pc);
    const got = chroma[pc] / gotMax;
    const expected = want[pc] / wantMax;
    if (on.length && got < expected * 0.35) {
      const open = on.every((n) => n.fret === 0);
      hints.push(`The ${noteName(pc)} is hard to hear. Check the ${on.map((n) => label(n.string)).join(' or ')}: ${open ? 'a finger may be touching it' : 'press harder, right behind the fret'}.`);
      strings.push(...on.map((n) => n.string));
    } else if (!on.length && got - expected > 0.35) {
      const s = tuning.findIndex((m, i) => mod12(m + capo) === pc && notes.find((n) => n.string === i)?.fret !== 0);
      if (s >= 0) {
        hints.push(notes.some((n) => n.string === s)
          ? `Extra ${noteName(pc)}: the ${label(s)} may be ringing open instead of pressed down.`
          : `Extra ${noteName(pc)}: you may be hitting the ${label(s)}, which this chord skips.`);
        strings.push(s);
      } else hints.push(`There's an extra ${noteName(pc)} in there. A finger may be one fret off.`);
    }
  }
  return { ok: match.ok, heard: match.ok ? null : match.heard, hints: hints.slice(0, 2), strings };
}

export interface StringVerdict { result: 'clean' | 'dull' | 'wrong'; text: string }

/** Feedback on one picked string while holding a chord, or on a single note of a tune. */
export function judgeNote(want: Note, heard: number | null, sustain: number, tuning = STANDARD, capo = 0): StringVerdict {
  const { string: s, fret, midi } = want;
  if (heard === null || sustain < 0.12) {
    return { result: 'dull', text: fret === 0 ? 'Muted. Arch your fingers so none of them touch this open string.' : 'Dull or buzzing. Press harder, right behind the fret.' };
  }
  if (mod12(heard - midi) === 0) return { result: 'clean', text: `Clean ${noteName(midi)}.` };
  const played = heard - tuning[s] - capo;
  if (fret > 0 && played === 0) return { result: 'wrong', text: 'That string rang open. Your finger isn\'t holding it down.' };
  const off = heard - midi;
  if (Math.abs(off) <= 2) return { result: 'wrong', text: `That was ${noteName(heard)}. Go ${Math.abs(off)} fret${Math.abs(off) > 1 ? 's' : ''} ${off > 0 ? 'lower, towards the tuning pegs' : 'higher, towards the body'}.` };
  const other = tuning.findIndex((m) => heard - m - capo === fret);
  if (other >= 0 && other !== s) return { result: 'wrong', text: `Right fret, wrong string. You played the ${stringLabel(other, tuning)}; you want the ${stringLabel(s, tuning)}.` };
  return { result: 'wrong', text: `Heard ${noteName(heard)}, but this one is ${noteName(midi)}: ${fret ? `fret ${fret} on` : 'open'} ${fret ? 'the ' : ''}${stringLabel(s, tuning)}.` };
}

/** Where to put your hand for one note, in words. */
export function describeNote(n: Note, tuning = STANDARD): string {
  if (n.dead) return `Rest a finger lightly on the ${stringLabel(n.string, tuning)} and pick it for a muffled click.`;
  return n.fret === 0 ? `Pick the ${stringLabel(n.string, tuning)} open. No fingers needed.`
    : `${FINGERS[n.finger][0].toUpperCase()}${FINGERS[n.finger].slice(1)} finger on fret ${n.fret} of the ${stringLabel(n.string, tuning)}.`;
}

// ---------- tuner ----------

export interface TuneReading { string: number; cents: number; state: 'in' | 'low' | 'high' | 'far'; text: string }

/** Read a pitch against a tuning. `only` pins it to one string. */
export function readTune(midi: number, tuning: number[], only: number | null = null): TuneReading {
  const string = only ?? tuning.reduce((b, m, s) => (Math.abs(m - midi) < Math.abs(tuning[b] - midi) ? s : b), 0);
  const cents = (midi - tuning[string]) * 100;
  const abs = Math.abs(cents);
  if (abs <= 5) return { string, cents, state: 'in', text: 'In tune. Leave it there.' };
  if (cents > 350) return { string, cents, state: 'far', text: 'Far too high. Loosen it now, before the string snaps.' };
  if (cents < -500) return { string, cents, state: 'far', text: 'Very loose. Tighten it a full turn at a time and keep picking.' };
  const amount = abs < 15 ? 'a hair' : abs < 50 ? 'a little' : abs < 150 ? 'a quarter turn' : 'a half turn or more';
  return cents < 0
    ? { string, cents, state: 'low', text: `Too low. Tighten ${amount}.` }
    : { string, cents, state: 'high', text: `Too high. Loosen ${amount}, then come back up to the note.` };
}
