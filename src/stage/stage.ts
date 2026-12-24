// The 3D scene: guitar, hand, markers, cameras. Screens tell it what to show.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Note } from '../core/song.ts';
import { FINGER_COLORS } from '../core/theory.ts';
import { SCALE, STRING_Y, buildGuitar, fretX, pressX, stringZ, type Guitar } from './guitar.ts';
import { Hand } from './hand.ts';

export type View = 'player' | 'front' | 'whole' | 'home' | 'head' | 'pick' | 'hand';
export interface Label { text: string; at: [number, number, number]; side?: 'up' | 'down' }

const INK = '#1c2321';
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------- markers ----------

const tokens = new Map<string, THREE.Texture>();
function token(text: string, fill: string | null, stroke: string, ink = '#fff'): THREE.Texture {
  const key = [text, fill, stroke, ink].join();
  let t = tokens.get(key);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.beginPath();
    g.arc(64, 64, 52, 0, 7);
    if (fill) { g.fillStyle = fill; g.fill(); }
    g.lineWidth = fill ? 6 : 10;
    g.strokeStyle = stroke;
    g.stroke();
    g.fillStyle = ink;
    g.font = '700 74px "Bricolage Grotesque Variable", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 64, 69);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    tokens.set(key, t);
  }
  return t;
}

class Marker {
  readonly sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  size = 1;
  goal = 0;
  pulse = 0;
  constructor() { this.sprite.renderOrder = 10; this.sprite.visible = false; }
  show(tex: THREE.Texture, x: number, y: number, z: number, size: number, opacity = 1) {
    const m = this.sprite.material;
    if (m.map !== tex) { const first = !m.map; m.map = tex; if (first) m.needsUpdate = true; }
    m.opacity = opacity;
    this.sprite.position.set(x, y, z);
    this.size = size;
    this.goal = 1;
    if (!this.sprite.visible) this.sprite.scale.setScalar(size * 0.3);
    this.sprite.visible = true;
  }
  hide() { this.goal = 0; }
  update(dt: number) {
    if (!this.sprite.visible) return;
    this.pulse *= Math.exp(-dt * 7);
    const s = this.sprite.scale.x + (this.size * this.goal * (1 + this.pulse * 0.45) - this.sprite.scale.x) * Math.min(1, dt * 18);
    this.sprite.scale.setScalar(Math.max(0.001, s));
    if (!this.goal && s < 0.05) this.sprite.visible = false;
  }
}

// ---------- the stage ----------

export class Stage {
  readonly el: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private root = new THREE.Group();
  private camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
  private inset = new THREE.PerspectiveCamera(34, 1, 1, 200);
  private guitar: Guitar;
  private hand = new Hand();
  private spots = Array.from({ length: 6 }, () => new Marker());
  private nexts = Array.from({ length: 6 }, () => new Marker());
  private rings = Array.from({ length: 6 }, () => new Marker());
  private bars: THREE.Mesh[] = [];
  private pick: THREE.Group;
  private pickFrom = V(0, 0, 0);
  private pickTo = V(0, 0, 0);
  private pickT = 1;
  private pickDur = 0.12;
  private eye = V(9, 24, 16);
  private look = V(9, 0, 0);
  private eyeGoal = V(9, 24, 16);
  private lookGoal = V(9, 0, 0);
  private view: View = 'player';
  private focus = 7.6;
  private zoom = 1;
  private orbit = { a: 0, b: 0, ga: 0, gb: 0 };
  private labels: { el: HTMLElement; at: THREE.Vector3; side: string }[] = [];
  private labelBox: HTMLElement;
  private insetEl: HTMLElement;
  private lefty = false;
  private pegTurn: { s: number; dir: number } | null = null;
  private lit: { s: number; color: THREE.Color } | null = null;
  private showInset = false;
  private slide = 0;
  /** Width in pixels covered by a panel on the left. */
  inPanel = 0;
  private notes: Note[] = [];
  private last = 0;
  private raf = 0;
  onFrame?: (dt: number) => void;
  /** Called when the mouse brushes across a string. */
  onString?: (string: number) => void;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'stage';
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.autoClear = false;
    this.labelBox = document.createElement('div');
    this.labelBox.className = 'stage-labels';
    this.insetEl = document.createElement('div');
    this.insetEl.className = 'stage-inset';
    this.insetEl.innerHTML = '<span></span>';
    this.el.append(this.renderer.domElement, this.insetEl, this.labelBox);

    const { scene, root } = this;
    scene.add(root);
    const pm = new THREE.PMREMGenerator(this.renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = 0.62;
    const key = new THREE.DirectionalLight('#fff1dc', 2.6);
    key.position.set(-14, 46, 26);
    key.target.position.set(24, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(4096, 2048);
    Object.assign(key.shadow.camera, { left: -48, right: 62, top: 34, bottom: -34, near: 5, far: 110 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 5;
    const rim = new THREE.DirectionalLight('#cfe6ff', 0.9);
    rim.position.set(30, 20, -40);
    scene.add(key, key.target, rim);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.2, color: INK }));
    floor.position.y = -12.6;
    floor.receiveShadow = true;
    root.add(floor);

    this.guitar = buildGuitar();
    root.add(this.guitar.group, this.hand.mesh);
    for (const m of [...this.spots, ...this.nexts, ...this.rings]) root.add(m.sprite);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1, 6, 16), new THREE.MeshBasicMaterial({ color: FINGER_COLORS[i + 1], transparent: true, opacity: 0.85, depthTest: false, toneMapped: false }));
      b.rotation.x = Math.PI / 2;
      b.renderOrder = 9;
      b.visible = false;
      this.bars.push(b);
      root.add(b);
    }
    this.pick = this.makePick();
    root.add(this.pick);
    this.applyView(true);
    new ResizeObserver(() => this.resize()).observe(this.el);
    this.bindDrag();
  }

  private makePick() {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.bezierCurveTo(0.5, 0.5, 1.5, 1.7, 1.25, 2.5);
    s.bezierCurveTo(1, 3, -1, 3, -1.25, 2.5);
    s.bezierCurveTo(-1.5, 1.7, -0.5, 0.5, 0, 0);
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03 }), new THREE.MeshPhysicalMaterial({ color: '#e2574c', roughness: 0.25, clearcoat: 1 }));
    m.position.z = -0.035;
    m.castShadow = true;
    g.add(m);
    const c = this.guitar?.soundHole ?? V(SCALE * 0.72, 0, 0);
    g.position.set(c.x + 1, 1.6, 3.4);
    this.pickFrom.copy(g.position);
    this.pickTo.copy(g.position);
    return g;
  }

  mount(parent: HTMLElement) {
    parent.prepend(this.el);
    this.resize();
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  }
  unmount() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.onFrame = undefined;
    this.el.remove();
    this.reset();
  }
  reset() {
    this.setNotes([]);
    this.setNext([], 0);
    this.setLabels([]);
    this.tunePeg(null);
    this.lightString(null);
    this.setInset(false);
    this.inPanel = 0;
    this.zoom = 1;
    this.orbit.ga = this.orbit.gb = 0;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.el;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyView();
  }

  private bindDrag() {
    let from: { x: number; y: number; a: number; b: number } | null = null;
    const c = this.renderer.domElement;
    c.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY, a: this.orbit.ga, b: this.orbit.gb }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      if (!from) { this.brush(e); return; }
      this.orbit.ga = Math.max(-1.2, Math.min(1.2, from.a - (e.clientX - from.x) * 0.004));
      this.orbit.gb = Math.max(-0.5, Math.min(0.75, from.b + (e.clientY - from.y) * 0.004));
    });
    c.addEventListener('pointerup', () => { from = null; });
    c.addEventListener('dblclick', () => { this.orbit.ga = this.orbit.gb = 0; this.zoom = 1; this.applyView(); });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.max(0.5, Math.min(2.2, this.zoom * Math.exp(e.deltaY * 0.0012))); this.applyView(); }, { passive: false });
  }

  private brushAt: THREE.Vector3 | null = null;
  private brush(e: PointerEvent) {
    if (!this.onString) return;
    const { clientWidth: w, clientHeight: hgt } = this.el;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((e.offsetX / w) * 2 - 1, 1 - (e.offsetY / hgt) * 2), this.camera);
    const p = ray.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), -0.6), V(0, 0, 0));
    if (!p) return;
    this.root.worldToLocal(p);
    const was = this.brushAt;
    this.brushAt = p;
    if (!was || p.x < 1 || p.x > SCALE) return;
    for (let s = 0; s < 6; s++) { const z = stringZ(s, p.x); if ((was.z - z) * (p.z - z) < 0) this.onString(s); }
  }

  // ---------- what screens can ask for ----------

  setView(view: View, snap = false) {
    this.view = view;
    this.orbit.ga = this.orbit.gb = 0;
    this.applyView(snap);
  }
  get currentView() { return this.view; }

  private applyView(snap = false) {
    const f = this.focus;
    // Keep the same stretch of neck in frame however wide the window is.
    const fit = Math.max(1, 2.1 / this.camera.aspect) * this.zoom;
    const at = (look: THREE.Vector3, offset: THREE.Vector3) => { this.lookGoal.copy(look); this.eyeGoal.copy(look).addScaledVector(offset, fit); };
    if (this.view === 'player') at(V(f, 0, -0.6), V(0, 19, 11.5));
    else if (this.view === 'front') at(V(f, 0, -0.2), V(0, 20, -10));
    else if (this.view === 'whole') at(V(32, -2, 0), V(-6, 92, 62));
    else if (this.view === 'home') at(V(28, -2, -1), V(-10, 88, 70));
    else if (this.view === 'head') at(V(-8.6, 0, 0), V(-1, 34, 17));
    else if (this.view === 'pick') at(V(this.guitar.soundHole.x, 0, 0), V(-3, 27, 19));
    else at(V(f - 0.6, 0.5, -1.4), V(-11, 9, 13));
    if (snap) { this.eye.copy(this.eyeGoal); this.look.copy(this.lookGoal); }
  }

  setLefty(on: boolean) { this.lefty = on; this.root.scale.x = on ? -1 : 1; this.applyView(true); }
  setHand(on: boolean) { this.hand.shown = on; }
  setInset(on: boolean, text = '') {
    this.showInset = on;
    this.insetEl.classList.toggle('on', on);
    this.insetEl.firstElementChild!.textContent = text;
  }

  /** Keep these frets comfortably in view. */
  frameFrets(lo: number, hi: number) {
    const mid = (fretX(Math.max(0, lo - 1)) + fretX(Math.max(4, hi))) / 2;
    const x = Math.max(7.6, mid);
    if (Math.abs(x - this.focus) > 1.2) { this.focus = x; this.applyView(); }
  }

  /** Show what to hold now. `muted` strings get a cross by the nut. */
  setNotes(notes: Note[], { muted = [], wrong = [], quiet = false }: { muted?: number[]; wrong?: number[]; quiet?: boolean } = {}) {
    this.notes = notes;
    this.hand.pose(notes);
    this.bars.forEach((b) => { b.visible = false; });
    for (let s = 0; s < 6; s++) {
      const n = notes.find((k) => k.string === s);
      const m = this.spots[s];
      if (!n && !muted.includes(s)) { m.hide(); continue; }
      if (!n) { m.show(token('×', '#ffffff', '#b9c2be', '#7c8884'), -1.3, 0.9, stringZ(s, 0), 0.74, 0.9); continue; }
      const bad = wrong.includes(s);
      if (n.fret === 0) m.show(token(n.dead ? '×' : 'O', bad ? '#fff' : '#f7f8f5', bad ? '#d8342a' : INK, bad ? '#d8342a' : INK), -1.3, 0.9, stringZ(s, 0), 0.78, quiet ? 0.55 : 1);
      else m.show(token(String(n.finger || '•'), FINGER_COLORS[n.finger], bad ? '#d8342a' : '#ffffff'), pressX(n.fret), STRING_Y + 0.5, stringZ(s, pressX(n.fret)), bad ? 1.05 : 0.9, quiet ? 0.6 : 1);
    }
    for (let f = 1; f <= 4; f++) {
      const held = notes.filter((n) => n.finger === f && n.fret > 0);
      if (held.length < 2) continue;
      const x = pressX(held[0].fret);
      const zs = held.map((n) => stringZ(n.string, x));
      const b = this.bars[f - 1];
      b.position.set(x, STRING_Y + 0.35, (Math.max(...zs) + Math.min(...zs)) / 2);
      b.scale.set(1, (Math.max(...zs) - Math.min(...zs) + 0.72) / 1.72, 0.2);
      b.visible = true;
    }
  }

  /** Preview the following notes; `t` runs 0 to 1 as their moment approaches. */
  setNext(notes: Note[], t: number) {
    for (let s = 0; s < 6; s++) {
      const n = notes.find((k) => k.string === s);
      const same = this.notes.find((k) => k.string === s);
      if (!n || (same && same.fret === n.fret && same.finger === n.finger)) { this.nexts[s].hide(); this.rings[s].hide(); continue; }
      const c = n.fret === 0 ? '#eef2ef' : FINGER_COLORS[n.finger];
      const x = n.fret === 0 ? -1.3 : pressX(n.fret);
      const z = stringZ(s, Math.max(0, x));
      this.nexts[s].show(token(n.fret === 0 ? 'O' : String(n.finger || ''), null, c, c), x, STRING_Y + 0.45, z, 0.72, 0.35 + 0.5 * t);
      this.rings[s].show(token('', null, c), x, STRING_Y + 0.4, z, 0.8 + 1.9 * (1 - t), 0.15 + 0.5 * t);
    }
  }

  /** Shake the strings and swing the pick. */
  pluck(notes: Note[], stroke: 'down' | 'up' = 'down', strength = 1) {
    const order = [...notes].sort((a, b) => (stroke === 'up' ? b.string - a.string : a.string - b.string));
    if (!order.length) return;
    order.forEach((n, i) => setTimeout(() => {
      this.guitar.strings[n.string].pluck(n.fret, strength, n.fret ? FINGER_COLORS[n.finger] : '#dfe8e2', n.dead);
      this.spots[n.string].pulse = 1;
    }, i * 14));
    const x = this.guitar.soundHole.x + 1;
    const dir = stroke === 'up' ? 1 : -1;
    const [z0, z1] = [stringZ(order[0].string, x), stringZ(order.at(-1)!.string, x)];
    this.pickFrom.set(x, 1.05, z0 - dir * 0.55);
    this.pickTo.set(x, 1.05, z1 + dir * 0.7);
    this.pickDur = 0.07 + order.length * 0.016;
    this.pickT = 0;
  }
  damp() { this.guitar.strings.forEach((s) => s.damp()); }

  /** Highlight one string end to end, for the tuner and lessons. */
  lightString(s: number | null, color = '#e8a317') { this.lit = s === null ? null : { s, color: new THREE.Color(color) }; }
  /** Turn a tuning peg: +1 tightens, -1 loosens, 0 just points it out. */
  tunePeg(s: number | null, dir = 0) { this.pegTurn = s === null ? null : { s, dir }; }

  setLabels(labels: Label[]) {
    this.labelBox.replaceChildren();
    this.labels = labels.map((l) => {
      const el = document.createElement('div');
      el.className = `stage-label ${l.side ?? 'up'}`;
      el.textContent = l.text;
      this.labelBox.append(el);
      return { el, at: V(...l.at), side: l.side ?? 'up' };
    });
  }

  // ---------- every frame ----------

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.onFrame?.(dt);
    this.update(dt);
    this.draw();
  };

  private update(dt: number) {
    const k = 1 - Math.exp(-dt * 5);
    this.eye.lerp(this.eyeGoal, k);
    this.look.lerp(this.lookGoal, k);
    this.orbit.a += (this.orbit.ga - this.orbit.a) * k * 1.6;
    this.orbit.b += (this.orbit.gb - this.orbit.b) * k * 1.6;
    const off = this.eye.clone().sub(this.look);
    const sph = new THREE.Spherical().setFromVector3(off);
    sph.theta += this.orbit.a;
    sph.phi = Math.max(0.12, Math.min(1.45, sph.phi + this.orbit.b));
    off.setFromSpherical(sph);
    const m = this.lefty ? -1 : 1;
    this.camera.position.set((this.look.x + off.x) * m, this.look.y + off.y, this.look.z + off.z);
    this.camera.lookAt(this.look.x * m, this.look.y, this.look.z);
    // Slide the picture right to clear the panel on the left.
    const { clientWidth: w, clientHeight: hgt } = this.el;
    const shift = this.view === 'home' ? Math.min(760, w * 0.5) : this.view === 'head' ? Math.min(470, w * 0.34) : this.inPanel;
    this.slide += (shift - this.slide) * k;
    if (w && hgt) this.camera.setViewOffset(w, hgt, -this.slide / 2, 0, w, hgt);
    this.camera.updateMatrixWorld();

    this.guitar.strings.forEach((s) => s.update(dt));
    if (this.lit) this.guitar.strings[this.lit.s].pluck(0, 0.0001, `#${this.lit.color.getHexString()}`);
    for (const mk of this.spots) mk.update(dt);
    for (const mk of [...this.nexts, ...this.rings]) mk.update(dt);
    this.guitar.pegs.forEach((p, s) => {
      const b = p.getObjectByName('button')!;
      const on = this.pegTurn?.s === s;
      if (on) b.rotation.z += this.pegTurn!.dir * dt * 2.2 * (s < 3 ? 1 : -1);
      const mesh = b.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      if (on && mesh.material === this.guitar.mats.bone) { mesh.material = mesh.material.clone(); mesh.material.color.set('#e8a317'); }
      if (!on && mesh.material !== this.guitar.mats.bone) mesh.material = this.guitar.mats.bone;
      b.scale.setScalar(on ? 1.2 + Math.sin(performance.now() / 180) * 0.06 : 1);
    });

    // The pick swings through, then drifts back to wait above the first string.
    this.pickT = Math.min(1, this.pickT + dt / this.pickDur);
    const t = this.pickT;
    if (t < 1) {
      this.pick.position.lerpVectors(this.pickFrom, this.pickTo, t);
      this.pick.rotation.x = (this.pickTo.z < this.pickFrom.z ? 0.42 : -0.42) * Math.sin(t * Math.PI);
    } else {
      this.pick.position.y += (1.9 - this.pick.position.y) * Math.min(1, dt * 6);
      this.pick.rotation.x *= Math.exp(-dt * 6);
    }
    this.hand.update(dt, this.camera, this.root);
  }

  private draw() {
    const { renderer: r } = this;
    const { clientWidth: w, clientHeight: h } = this.el;
    if (!w || !h) return;
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.clear();
    r.render(this.scene, this.camera);

    const p = V(0, 0, 0);
    for (const l of this.labels) {
      p.copy(l.at);
      this.root.localToWorld(p).project(this.camera);
      const [x, y] = [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
      l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      l.el.style.opacity = p.z > 1 || x < 0 || x > w || y < 0 || y > h ? '0' : '1';
    }

    if (this.showInset) {
      // A second camera on the picking hand, in the corner.
      const box = this.insetEl.getBoundingClientRect();
      const host = this.el.getBoundingClientRect();
      const [ix, iw, ih] = [box.left - host.left, box.width, box.height];
      const iy = host.bottom - box.bottom;
      const c = this.guitar.soundHole;
      const m = this.lefty ? -1 : 1;
      this.inset.aspect = iw / ih;
      this.inset.position.set((c.x - 2) * m, 17, 11.5);
      this.inset.lookAt((c.x + 0.6) * m, 0, -0.3);
      this.inset.updateProjectionMatrix();
      r.setScissorTest(true);
      r.setScissor(ix, iy, iw, ih);
      r.setViewport(ix, iy, iw, ih);
      r.clear();
      const vis = this.hand.mesh.visible;
      this.hand.mesh.visible = false;
      r.render(this.scene, this.inset);
      this.hand.mesh.visible = vis;
      r.setScissorTest(false);
    }
  }
}

let shared: Stage | null = null;
/** One WebGL scene, moved between screens, so nothing reloads. */
export const stage = () => (shared ??= new Stage());
