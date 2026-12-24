// The beginner course. Each step says something, shows it on the guitar, and
// where it can, listens for you to do it.

import type { Label, View } from './stage/stage.ts';

export type Check =
  | { kind: 'any' }
  | { kind: 'string'; string: number }
  | { kind: 'note'; string: number; fret: number; finger: number }
  | { kind: 'chord'; chord: string }
  | { kind: 'beats'; count: number; tempo: number };
export interface Step {
  text: string;
  view?: View;
  labels?: Label[];
  chord?: string;
  light?: number;
  hand?: boolean;
  figure?: 'tab' | 'box' | 'staff';
  check?: Check;
  go?: { name: string; route: 'tuner' | 'changes' | 'ode' };
}
export interface Lesson { id: string; name: string; about: string; steps: Step[] }

const on = (string: number, fret: number, finger: number, text: string): Step => ({ text, view: 'player', check: { kind: 'note', string, fret, finger } });

export const LESSONS: Lesson[] = [
  { id: 'meet', name: 'Meet your guitar', about: 'The parts, and which string is which', steps: [
    { text: 'This is an acoustic guitar. An electric has the same neck and strings, so everything here works for both. Drag to look around it.', view: 'whole', labels: [{ text: 'Tuning pegs', at: [-10, 1, -4] }, { text: 'Neck', at: [20, 0, -2.6] }, { text: 'Body', at: [70, 0, -17] }, { text: 'Sound hole', at: [50, 0, 5], side: 'down' }] },
    { text: 'The metal strips across the neck are frets. You press a string just behind one to change its note. "Fret 1" means the space between the nut and the first strip.', view: 'player', labels: [{ text: 'Nut', at: [-0.2, 0.3, -2.2] }, { text: 'Fret 1', at: [1.8, 0, -2.3] }, { text: 'Fret 2', at: [5.4, 0, -2.4] }, { text: 'Fret 3', at: [8.7, 0, -2.4] }] },
    { text: 'There are six strings. The thickest is the 6th, nearest your chin when you hold the guitar. It plays a low E. Here it is at the bottom, exactly as you see it looking down.', view: 'player', light: 0, labels: [{ text: '6th string, low E', at: [6, 0.4, 2.2], side: 'down' }] },
    { text: 'The thinnest is the 1st, nearest the floor. It also plays an E, much higher. From thick to thin the strings are E, A, D, G, B, E.', view: 'player', light: 5, labels: [{ text: '1st string, high E', at: [6, 0.4, -2] }] },
    { text: 'Pick any string and let it ring.', view: 'whole', check: { kind: 'any' } },
  ] },
  { id: 'hold', name: 'Hold it comfortably', about: 'Posture, both hands and the pick', steps: [
    { text: 'Sit on a chair without arms, with both feet on the floor. Rest the waist of the guitar on your right leg and keep its back against your stomach. Left-handed? Turn on "Left-handed guitar" in settings and swap the hands.', view: 'whole' },
    { text: 'Tip the neck up slightly, so the pegs are a little higher than the body. Your left hand should feel free, because it isn\'t holding the guitar up. If you let go, the guitar should stay put.', view: 'whole' },
    { text: 'Your left thumb rests on the back of the neck, roughly behind your middle finger. Leave a gap between your palm and the neck, and curl your fingers so only the tips touch.', view: 'hand', chord: 'C' },
    { text: 'Hold the pick between your thumb and the side of your index finger, with just the point showing. Grip it like a key: firm enough not to drop it, loose enough to bend.', view: 'pick' },
    { text: 'Rest your forearm on the body and swing from the wrist. Strum across all six strings, thick to thin.', view: 'pick', check: { kind: 'any' } },
  ] },
  { id: 'tune', name: 'Get in tune', about: 'Do this every time you play', steps: [
    { text: 'A guitar drifts out of tune in a day or less, and then even perfect playing sounds wrong. Each peg turns one string. Tightening raises the note, and loosening lowers it.', view: 'head', labels: [{ text: 'low E', at: [-5, 0, 5.6], side: 'down' }, { text: 'A', at: [-9.4, 0, 5.6], side: 'down' }, { text: 'D', at: [-13.8, 0, 5.6], side: 'down' }, { text: 'high E', at: [-5, 0, -5.6] }, { text: 'B', at: [-9.4, 0, -5.6] }, { text: 'G', at: [-13.8, 0, -5.6] }] },
    { text: 'Before turning a peg, follow its string with your finger to be sure it is the right one. Turn a little, pick, and listen. Never crank a string far above its note, because it can snap.', view: 'head' },
    { text: 'The tuner listens and tells you which way to turn. Come back here when all six are green.', view: 'head', go: { name: 'Open the tuner', route: 'tuner' } },
  ] },
  { id: 'pick', name: 'Pick single strings', about: 'Hit the string you mean to', steps: [
    { text: 'Rest the side of your hand near the bridge so you can feel where you are. Pick the 6th string, the thickest, with one small downward movement.', view: 'pick', check: { kind: 'string', string: 0 } },
    { text: 'Now the 5th string, A. Move the pick only as far as you need.', view: 'pick', check: { kind: 'string', string: 1 } },
    { text: '4th string, D.', view: 'pick', check: { kind: 'string', string: 2 } },
    { text: '3rd string, G.', view: 'pick', check: { kind: 'string', string: 3 } },
    { text: '2nd string, B.', view: 'pick', check: { kind: 'string', string: 4 } },
    { text: 'And the 1st string, high E. Try not to look at your picking hand.', view: 'pick', check: { kind: 'string', string: 5 } },
  ] },
  { id: 'fret', name: 'Press your first notes', about: 'Clean notes without squeezing', steps: [
    { text: 'Your fingers are numbered: index is 1, middle 2, ring 3, pinky 4. The colours stay the same everywhere in Woodshed.', view: 'hand', chord: 'Cmaj7' },
    on(5, 1, 1, 'Put finger 1 on the thinnest string, right behind fret 1. Close to the metal strip you need far less force. Press, then pick that string.'),
    { ...on(5, 3, 3, 'Now finger 3 on fret 3 of the same string. If it buzzes, move closer to the fret. If it sounds dull, press a bit harder or stand your finger up on its tip.') },
    on(4, 1, 1, 'Finger 1 on fret 1 of the 2nd string. Arch the finger, so it doesn\'t touch the string below.'),
    on(4, 3, 3, 'Finger 3 on fret 3 of the 2nd string. Sore fingertips are normal for the first two or three weeks. Stop when it hurts, and come back tomorrow.'),
  ] },
  { id: 'tab', name: 'Read tab', about: 'Six lines, one for each string', steps: [
    { text: 'Tab is a map of the strings. The top line is the thinnest string and the bottom line is the thickest, just as you see them looking down. Numbers are frets, and 0 means open.', view: 'player', figure: 'tab' },
    { text: 'Read left to right, like words. Numbers stacked on top of each other are played together. Play the first note in the picture: an open 1st string.', view: 'player', figure: 'tab', check: { kind: 'string', string: 5 } },
    { ...on(5, 1, 1, 'Next number: 1 on the top line. That is fret 1 of the thinnest string.'), figure: 'tab' },
    { ...on(5, 3, 3, 'Then 3 on the top line.'), figure: 'tab' },
    { ...on(4, 1, 1, 'Last one: 1 on the second line down, so the 2nd string.'), figure: 'tab' },
  ] },
  { id: 'chord', name: 'Your first chord', about: 'E minor, with two fingers', steps: [
    { text: 'A chord diagram shows the neck standing upright. The thick string is on the left, and the heavy line at the top is the nut. Dots show where each finger goes, O means open and × means don\'t play it.', view: 'player', chord: 'Em', figure: 'box' },
    { text: 'Place finger 2 on the A string and finger 3 on the D string, both behind fret 2. Everything else is open.', view: 'hand', chord: 'Em', figure: 'box' },
    { text: 'Strum all six strings slowly and listen for any that sound dead.', view: 'player', chord: 'Em', check: { kind: 'chord', chord: 'Em' } },
    { text: 'Take your hand off, shake it out, and make the shape again. Building it from nothing is the skill you need.', view: 'player', chord: 'Em', check: { kind: 'chord', chord: 'Em' } },
  ] },
  { id: 'change', name: 'Change chords', about: 'From E minor to A minor', steps: [
    { text: 'A minor uses three fingers, and leaves out the thickest string. Build it: finger 2 on the D string, finger 3 on the G string, then finger 1 on the B string.', view: 'player', chord: 'Am', check: { kind: 'chord', chord: 'Am' } },
    { text: 'From E minor, fingers 2 and 3 keep their shape and both move one string towards the floor. Go back to E minor and look for that.', view: 'hand', chord: 'Em', check: { kind: 'chord', chord: 'Em' } },
    { text: 'And A minor again, moving both fingers as one block.', view: 'hand', chord: 'Am', check: { kind: 'chord', chord: 'Am' } },
    { text: 'The best chord exercise there is: count how many clean changes you can make in a minute. Do it daily and watch the number climb.', view: 'player', chord: 'Em', go: { name: 'Try one minute of changes', route: 'changes' } },
  ] },
  { id: 'strum', name: 'Strum in time', about: 'Eight steady strums with a click', steps: [
    { text: 'Rhythm matters more than perfect notes. Tap your foot and keep your hand swinging like a pendulum, even when you don\'t touch the strings.', view: 'pick', chord: 'Em' },
    { text: 'Hold E minor. After four clicks, strum down once on every click, eight times. Headphones help, so the mic only hears you.', view: 'pick', chord: 'Em', check: { kind: 'beats', count: 8, tempo: 70 } },
  ] },
  { id: 'staff', name: 'Read music notes', about: 'What the dots on five lines mean', steps: [
    { text: 'Each dot is a note. The higher it sits, the higher it sounds, and every line or space is the next letter: A B C D E F G, then A again.', view: 'player', figure: 'staff' },
    { text: 'The shape says how long it lasts. A filled dot with a stem is one beat, a hollow one with a stem is two, and a hollow one alone is four. A tail or beam halves it.', view: 'player', figure: 'staff' },
    { text: 'You don\'t need to memorise it. When you paste sheet music, Woodshed prints the tab right under each note and shows your finger on the neck. Play this one: E, the open 1st string.', view: 'player', figure: 'staff', check: { kind: 'string', string: 5 } },
  ] },
  { id: 'song', name: 'Play a real tune', about: 'Ode to Joy, at your own pace', steps: [
    { text: 'You know enough to play a melody. Step by step mode waits until you get each note right, so there is no rush and no way to fail.', view: 'player', go: { name: 'Play Ode to Joy', route: 'ode' } },
  ] },
];
