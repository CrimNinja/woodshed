// Which screen is showing, and the pieces every screen shares.

export interface Screen { el: HTMLElement; destroy?(): void; key?(e: KeyboardEvent): boolean | void }
export type Route =
  | { to: 'home' }
  | { to: 'song'; id: string; fresh?: import('./import/read.ts').Reading; mode?: 'watch' | 'step' | 'play'; rate?: number }
  | { to: 'tuner'; tuning?: number[]; back?: Route }
  | { to: 'chords'; chords?: string[]; pair?: [string, string]; tuning?: number[]; back?: Route }
  | { to: 'learn'; lesson?: string };

let go: (r: Route) => void = () => {};
export const navigate = (r: Route) => go(r);
export const onNavigate = (f: (r: Route) => void) => { go = f; };
