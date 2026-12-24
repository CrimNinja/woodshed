// Chord boxes, as printed in songbooks: strings run down the page with the
// thickest on the left, frets run across, and the top line is the nut.

import type { Shape } from '../core/chords.ts';
import { FINGER_COLORS } from '../core/theory.ts';

export function chordBox(shape: Shape | null, { size = 1, fingers = true } = {}): SVGSVGElement {
  const [W, H, gx, gy, x0, y0] = [92, 112, 14, 19, 11, 20];
  const t = document.createElement('template');
  if (!shape) { t.innerHTML = `<svg class="box" viewBox="0 0 ${W} ${H}" width="${W * size}" height="${H * size}"><text x="46" y="60" text-anchor="middle" font-size="11">No shape</text></svg>`; return t.content.firstChild as SVGSVGElement; }
  const used = shape.frets.filter((f) => f > 0);
  const hi = Math.max(0, ...used);
  const base = hi > 4 ? Math.min(...used) : 1;
  let s = '';
  for (let i = 0; i < 6; i++) s += `<line x1="${x0 + i * gx}" y1="${y0}" x2="${x0 + i * gx}" y2="${y0 + 4 * gy}" stroke="currentColor" stroke-width="${1.7 - i * 0.18}"/>`;
  for (let i = 0; i <= 4; i++) s += `<line x1="${x0}" y1="${y0 + i * gy}" x2="${x0 + 5 * gx}" y2="${y0 + i * gy}" stroke="currentColor" stroke-width="${i === 0 && base === 1 ? 4 : 0.9}" stroke-linecap="square"/>`;
  if (base > 1) s += `<text x="${x0 + 5 * gx + 6}" y="${y0 + gy * 0.68}" font-size="9" fill="currentColor">${base}</text>`;
  for (let f = 1; f <= 4; f++) {
    const on = shape.fingers.flatMap((k, i) => (k === f ? [i] : []));
    if (on.length > 1) {
      const y = y0 + (shape.frets[on[0]] - base + 0.5) * gy;
      s += `<line x1="${x0 + on[0] * gx}" y1="${y}" x2="${x0 + on.at(-1)! * gx}" y2="${y}" stroke="${FINGER_COLORS[f]}" stroke-width="11" stroke-linecap="round"/>`;
    }
  }
  shape.frets.forEach((f, i) => {
    const x = x0 + i * gx;
    if (f < 0) s += `<path d="M${x - 3} 8l6 6m0-6l-6 6" stroke="currentColor" stroke-width="1.5" opacity=".6"/>`;
    else if (f === 0) s += `<circle cx="${x}" cy="11" r="3.4" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
    else {
      const y = y0 + (f - base + 0.5) * gy;
      s += `<circle cx="${x}" cy="${y}" r="6.2" fill="${FINGER_COLORS[shape.fingers[i]]}"/>`;
      if (fingers) s += `<text x="${x}" y="${y + 3.1}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">${shape.fingers[i]}</text>`;
    }
  });
  t.innerHTML = `<svg class="box" viewBox="0 0 ${W} ${H}" width="${W * size}" height="${H * size}" role="img" aria-label="Chord diagram">${s}</svg>`;
  return t.content.firstChild as SVGSVGElement;
}
