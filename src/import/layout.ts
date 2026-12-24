// Rebuilds lines of text from words with positions, keeping chords above the
// right syllables. Used for OCR results and for text inside PDFs.

export interface Word { text: string; x0: number; x1: number; y0: number; y1: number }

/** OCR's usual slips in chord names. */
const mend = (t: string) => {
  const fixed = t.replace(/^([A-G][#b]?)rn/, '$1m').replace(/^([A-G])[♯﹟]/, '$1#').replace(/^([A-G])[Il|]{1}$/, '$1').replace(/0(?=$)/, (z) => (/^[A-G]/.test(t) && t.length < 3 ? '' : z));
  return fixed || t;
};

export function layoutLines(words: Word[]): string {
  if (!words.length) return '';
  const rows: Word[][] = [];
  for (const w of [...words].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const mid = (w.y0 + w.y1) / 2;
    const row = rows.find((r) => r.some((o) => mid > o.y0 && mid < o.y1 && (o.y0 + o.y1) / 2 > w.y0 && (o.y0 + o.y1) / 2 < w.y1));
    if (row) row.push(w); else rows.push([w]);
  }
  rows.sort((a, b) => Math.min(...a.map((w) => w.y0)) - Math.min(...b.map((w) => w.y0)));
  const widths = words.filter((w) => w.text.length > 2).map((w) => (w.x1 - w.x0) / w.text.length).sort((a, b) => a - b);
  const cell = widths[widths.length >> 1] || 8;
  const left = Math.min(...words.map((w) => w.x0));

  const shortish = (r: Word[]) => r.every((w) => w.text.length < 8);
  return rows.map((row) => {
    const sorted = row.sort((a, b) => a.x0 - b.x0);
    const fix = shortish(sorted) && sorted.filter((w) => /^[A-G]/.test(w.text)).length > sorted.length * 0.6;
    let line = '';
    for (const w of sorted) {
      const col = Math.round((w.x0 - left) / cell);
      line = line.padEnd(Math.max(col, line ? line.length + 1 : 0)) + (fix ? mend(w.text) : w.text);
    }
    return line;
  }).join('\n');
}
