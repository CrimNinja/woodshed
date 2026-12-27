type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown>;

/** Small element builder: h('button.primary', { onclick }, 'Play') */
export function h<K extends keyof HTMLElementTagNameMap = 'div'>(spec: K | `${K}.${string}`, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className += ` ${v}`;
    else if (k === 'style') el.style.cssText = String(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k in el && k !== 'list') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}
function append(el: Node, children: Child[]) {
  for (const c of children) {
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else if (c !== null && c !== undefined && c !== false) el.appendChild(document.createTextNode(String(c)));
  }
}

/** Swap an element's contents, skipping anything empty. */
export function fill(el: HTMLElement, ...children: Child[]) { el.replaceChildren(); append(el, children); }

const PATHS: Record<string, string> = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z" fill="currentColor" stroke="none"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  start: '<path d="M6 5v14M19 5l-9 7 9 7z"/>',
  loop: '<path d="M4 11a6 6 0 0 1 6-6h8m-3-3 3 3-3 3M20 13a6 6 0 0 1-6 6H6m3 3-3-3 3-3"/>',
  click: '<path d="M8.5 3h7L19 21H5zM12 16l5-10M6.5 15h11"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  hand: '<path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6.500a1.500 1.500 0 0 1 3 0V11m0-4.500a1.500 1.500 0 0 1 3 0V14c0 4-2 7-6 7-3 0-4.500-1.500-6-4.500L4 13.500c-.6-1.300 1-2.300 2-1.200l2 2.200"/>',
  sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
  trash: '<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
};
export function icon(name: string): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return t.content.firstChild as SVGSVGElement;
}

/** A row of choices where one is on. */
export function choice<T extends string>(label: string, options: { id: T; name: string; title?: string }[], value: T, pick: (id: T) => void) {
  const el = h('div.choice', { role: 'radiogroup', 'aria-label': label });
  const draw = (now: T) => el.replaceChildren(...options.map((o) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(o.id === now), title: o.title,
    onclick: () => { draw(o.id); pick(o.id); (el.children[options.indexOf(o)] as HTMLElement).focus(); },
  }, o.name)));
  draw(value);
  return Object.assign(el, { set: draw });
}
export function toggle(name: string, ico: string, on: boolean, change: (on: boolean) => void, title = name) {
  const b = h('button.toggle', { type: 'button', 'aria-pressed': String(on), title, 'aria-label': name, onclick: () => { on = !on; b.setAttribute('aria-pressed', String(on)); change(on); } }, icon(ico));
  return b;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const isMac = navigator.platform.startsWith('Mac');
