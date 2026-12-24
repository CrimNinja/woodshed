// Everything the app remembers, kept in this computer's local storage.

import type { Song } from '../core/song.ts';
import { starters } from '../library.ts';

export interface SongProgress { shapes?: boolean; stepped?: boolean; best: Record<string, number>; last?: number }
interface Data {
  songs: Song[];
  progress: Record<string, SongProgress>;
  lessons: string[];
  changes: Record<string, number>;
  tuned?: { at: number; tuning: string };
  settings: { lefty: boolean; volume: number; names: boolean; latency: number; hand: boolean };
}
const KEY = 'woodshed.v1';
const blank: Data = { songs: [], progress: {}, lessons: [], changes: {}, settings: { lefty: false, volume: 0.8, names: true, latency: 0, hand: true } };

function load(): Data {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Data>;
    return { ...blank, ...d, settings: { ...blank.settings, ...d.settings } };
  } catch { return structuredClone(blank); }
}
export const data = load();
export const save = () => localStorage.setItem(KEY, JSON.stringify(data));

export const findSong = (id: string) => data.songs.find((s) => s.id === id) ?? starters.find((s) => s.id === id);
export function putSong(song: Song) {
  const s = { ...song, builtIn: false };
  const i = data.songs.findIndex((x) => x.id === s.id);
  if (i >= 0) data.songs[i] = s; else data.songs.unshift(s);
  save();
}
export function removeSong(id: string) { data.songs = data.songs.filter((s) => s.id !== id); delete data.progress[id]; save(); }
export const progressOf = (id: string): SongProgress => (data.progress[id] ??= { best: {} });
/** Tuned within the last hour: strings drift, but not that fast. */
export const recentlyTuned = (tuning: string) => !!data.tuned && data.tuned.tuning === tuning && Date.now() - data.tuned.at < 3600e3;
