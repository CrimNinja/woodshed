// The front door: takes whatever was pasted, dropped or opened and finds the
// right reader. Everything runs on this computer.

import { arrange } from '../core/arrange.ts';
import { makeSong } from '../core/song.ts';
import { STANDARD } from '../core/theory.ts';
import { layoutLines, type Word } from './layout.ts';
import { readMusic, toInk, type OmrResult } from './omr.ts';
import { ImportError, finishNotes, importText, type Imported } from './text.ts';

export type Progress = (message: string) => void;
/** What came back, plus the picture it came from for checking against. */
export interface Reading extends Imported { picture?: string; text?: string; score?: { data: Uint8Array; parts: { index: number; name: string }[]; part?: number } }

const SCORE = /\.(gp|gp3|gp4|gp5|gpx|gp7|gp8|mxl|musicxml|xml|capx)$/i;

export async function readFile(file: File, say: Progress = () => {}): Promise<Reading> {
  const name = file.name ?? '';
  if (file.type.startsWith('image/')) return readImage(file, say);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) return readPdf(file, say);
  if (SCORE.test(name)) return readScore(new Uint8Array(await file.arrayBuffer()));
  if (file.size > 2e6) throw new ImportError('That file is too big to be a chord sheet or tab.');
  return readText(await file.text());
}

export async function readText(text: string): Promise<Reading> {
  if (/<score-(partwise|timewise)/.test(text)) return readScore(new TextEncoder().encode(text));
  return { ...importText(text), text };
}

export async function readScore(data: Uint8Array, part?: number): Promise<Reading> {
  const { importScore, loadScore } = await import('./score.ts');
  const { parts, ...rest } = importScore(loadScore(data), part);
  return { ...rest, score: { data, parts, part } };
}

// ---------- pictures ----------

type Canvas = HTMLCanvasElement;
function canvas(w: number, h: number): [Canvas, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  return [c, g];
}

async function readImage(file: Blob, say: Progress): Promise<Reading> {
  const bmp = await createImageBitmap(file).catch(() => { throw new ImportError('I couldn\'t open that picture. PNG, JPEG and WebP work.'); });
  // Phone photos are far larger than needed.
  const k = Math.min(1, 2600 / Math.max(bmp.width, bmp.height));
  const [c, g] = canvas(bmp.width * k, bmp.height * k);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  say('Looking for staves and tab lines');
  await new Promise((r) => setTimeout(r, 30));
  return readPages([c], say);
}

async function readPages(pages: Canvas[], say: Progress, words?: Word[][]): Promise<Reading> {
  const reads: OmrResult[] = [];
  for (const [i, c] of pages.entries()) {
    if (pages.length > 1) say(`Reading page ${i + 1} of ${pages.length}`);
    await new Promise((r) => setTimeout(r, 0));
    const r = readMusic(toInk(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height));
    if (r?.events.length) reads.push(r);
  }
  const picture = pages[0].toDataURL('image/jpeg', 0.8);
  if (reads.length) return { ...fromMusic(reads), picture };

  // No staves, so it must be words and chord names.
  const text = [];
  for (const [i, c] of pages.entries()) {
    say('Reading the chords and words');
    text.push(layoutLines(words?.[i]?.length ? words[i] : await ocr(c, say)));
  }
  const all = text.join('\n');
  try {
    const got = importText(all, 'chords');
    if (!words) got.notices.unshift('I read this from a picture, so check the chord names against the original.');
    return { ...got, picture, text: all };
  } catch {
    throw new ImportError('I couldn\'t find chords, tab or staff lines in that picture. A straight, sharp screenshot works best.');
  }
}

function fromMusic(reads: OmrResult[]): Imported {
  const { meter } = reads[0];
  const bar = (meter[0] * 4) / meter[1];
  let shift = 0;
  let bars = 0;
  const doubtful: number[] = [];
  const events = reads.flatMap((r) => {
    const out = r.events.map((e) => ({ ...e, at: e.at + shift }));
    doubtful.push(...r.doubtful.map((b) => b + bars));
    shift += r.barCount * bar;
    bars += r.barCount;
    return out;
  });
  const notices: string[] = [];
  if (doubtful.length) {
    const list = doubtful.length > 6 ? `${doubtful.slice(0, 6).join(', ')} and ${doubtful.length - 6} more` : doubtful.join(', ');
    notices.push(`The note lengths in bar${doubtful.length > 1 ? 's' : ''} ${list} didn't add up, so the rhythm there is a guess. Compare with the original.`);
  }
  const head = { title: 'Pasted music', meter };
  const tab = reads.some((r) => r.kind !== 'staff');
  if (!tab) return finishNotes(events, head, 'Sheet music', notices);
  if (reads.every((r) => r.kind === 'tab')) notices.push('This tab shows where to play but not how long. I spaced the notes the way they are printed.');
  const fretted = events.map((e) => ({ ...e, notes: e.notes.map((n) => (n.fret === undefined ? { midi: n.midi - 12 } : { ...n, midi: STANDARD[n.string!] + n.fret })) }));
  const { events: placed } = arrange(fretted, STANDARD, 0);
  return { format: reads[0].kind === 'both' ? 'Sheet music with tab' : 'Guitar tab', notices, song: makeSong({ ...head, kind: 'notes', events: placed, staffShift: -12 }) };
}

async function ocr(source: Canvas, say: Progress): Promise<Word[]> {
  const { createWorker, PSM } = await import('tesseract.js');
  const dir = new URL('vendor/tesseract/', document.baseURI).href;
  // Small screenshots read far better enlarged.
  const k = Math.min(3, Math.max(1, 2000 / source.width));
  const [c, g] = canvas(source.width * k, source.height * k);
  g.imageSmoothingQuality = 'high';
  g.drawImage(source, 0, 0, c.width, c.height);
  const worker = await createWorker('eng', 1, {
    workerPath: `${dir}worker.min.js`, corePath: dir, langPath: dir, workerBlobURL: false, cacheMethod: 'none',
    logger: (m) => { if (m.status === 'recognizing text') say(`Reading the chords and words, ${Math.round(m.progress * 100)}%`); },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(c, {}, { blocks: true });
    return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
      .filter((w) => w.confidence > 25 && w.text.trim())
      .map((w) => ({ text: w.text.trim(), x0: w.bbox.x0, x1: w.bbox.x1, y0: w.bbox.y0, y1: w.bbox.y1 }));
  } finally {
    await worker.terminate();
  }
}

// ---------- PDF ----------

async function readPdf(file: Blob, say: Progress): Promise<Reading> {
  say('Opening the PDF');
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise.catch(() => { throw new ImportError('I couldn\'t open that PDF. It may be damaged or locked with a password.'); });
  const pages: Canvas[] = [];
  const words: Word[][] = [];
  for (let i = 1; i <= Math.min(doc.numPages, 12); i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const view = page.getViewport({ scale: Math.min(3, 1800 / base.width) });
    const [c] = canvas(view.width, view.height);
    await page.render({ canvas: c, viewport: view }).promise;
    pages.push(c);
    const { items } = await page.getTextContent();
    words.push(items.flatMap((it) => {
      if (!('str' in it) || !it.str.trim()) return [];
      const h = Math.abs(it.transform[3]) || 10;
      const y = base.height - it.transform[5];
      // One run of text can hold several words; share its width out by letters.
      const per = it.width / it.str.length;
      return [...it.str.matchAll(/\S+/g)].map((m) => ({ text: m[0], x0: it.transform[4] + m.index * per, x1: it.transform[4] + (m.index + m[0].length) * per, y0: y - h, y1: y }));
    }));
  }
  const r = await readPages(pages, say, words);
  if (doc.numPages > 12) r.notices.push('Only the first 12 pages were read.');
  return r;
}
