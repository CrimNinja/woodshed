// Builds the guitar out of geometry and painted textures; there are no model
// files. Units are centimetres. The neck runs along +x from the nut at x = 0,
// the fretboard faces +y, and the thin strings are on the far side (-z), so from
// the default camera it looks like tab: nut on the left, high E at the top.

import * as THREE from 'three';
import { fretAt } from '../core/theory.ts';

export const SCALE = 64.8;
export const FRETS = 19;
const NUT_W = 4.4;
const BODY_FRET = 14;
export const fretX = (fret: number) => SCALE * fretAt(fret);
/** Where a finger presses: just behind the fret wire. */
export const pressX = (fret: number) => fretX(fret) - Math.min(0.75, (fretX(fret) - fretX(fret - 1)) * 0.3);
const halfWidth = (x: number) => (NUT_W + 1.2 * Math.min(1, x / fretX(12))) / 2;
/** String 0 is the thickest, nearest the player. */
export const stringZ = (s: number, x: number) => {
  const spread = x < fretX(12) ? halfWidth(x) - 0.42 : 2.38 + ((x - fretX(12)) / (SCALE - fretX(12))) * 0.35;
  return spread * (1 - (2 * s) / 5);
};
export const STRING_Y = 0.32;
const GAUGE = [0.068, 0.055, 0.043, 0.034, 0.024, 0.019];

// ---------- painted textures ----------

type Paint = (g: CanvasRenderingContext2D, w: number, h: number, rnd: () => number) => void;
function texture(w: number, h: number, paint: Paint, color = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  let seed = 7;
  paint(c.getContext('2d')!, w, h, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Long wavering streaks along x. */
const grain = (base: string, dark: string, light: string, lines: number, waver: number): Paint => (g, w, h, rnd) => {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < lines; i++) {
    const y = rnd() * h;
    const a = rnd() * 6;
    g.strokeStyle = rnd() < 0.6 ? dark : light;
    g.globalAlpha = 0.05 + rnd() * 0.22;
    g.lineWidth = 0.5 + rnd() * rnd() * 3;
    g.beginPath();
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x / (90 + a * 20) + a) * waver + Math.sin(x / 31 + a * 3) * waver * 0.2);
    g.stroke();
  }
  g.globalAlpha = 1;
};
const rosewood: Paint = (g, w, h, rnd) => {
  grain('#4a2c22', '#1f100c', '#7d4c38', 420, 5)(g, w, h, rnd);
  g.fillStyle = '#1a0c08';
  for (let i = 0; i < 1500; i++) { g.globalAlpha = 0.15 + rnd() * 0.35; g.fillRect(rnd() * w, rnd() * h, 4 + rnd() * 16, 0.8); } // pores
  g.globalAlpha = 1;
};
const spruce: Paint = (g, w, h, rnd) => {
  g.fillStyle = '#cf9450';
  g.fillRect(0, 0, w, h);
  // Even growth rings, closer together at the centre seam.
  for (let y = 0; y < h;) {
    const gap = 3 + 7 * Math.abs(y / h - 0.5) + rnd() * 2;
    g.fillStyle = '#8f5522';
    g.globalAlpha = 0.18 + rnd() * 0.2;
    g.fillRect(0, y, w, 1 + rnd() * 0.8);
    y += gap;
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = '#f3cf97'; g.globalAlpha = 0.05; g.fillRect(rnd() * w, rnd() * h, 3 + rnd() * 5, 20 + rnd() * 60); } // silk
  g.globalAlpha = 1;
};
const mahogany = grain('#7a4326', '#4b2413', '#a5653e', 300, 7);

const materials = () => {
  const wood = (t: THREE.Texture, rough: number, coat = 0) => new THREE.MeshPhysicalMaterial({ map: t, roughness: rough, clearcoat: coat, clearcoatRoughness: 0.18 });
  const board = texture(2048, 256, rosewood);
  const top = texture(1024, 1024, spruce);
  top.repeat.set(1 / 40, 1 / 40);
  const side = texture(1024, 256, mahogany);
  side.repeat.set(1 / 40, 1 / 12);
  return {
    board: wood(board, 0.55),
    top: wood(top, 0.42, 0.7),
    side: wood(side, 0.4, 0.6),
    neck: wood(texture(1024, 256, mahogany), 0.45, 0.35),
    ebony: new THREE.MeshStandardMaterial({ color: '#191513', roughness: 0.5 }),
    bone: new THREE.MeshStandardMaterial({ color: '#efe6d2', roughness: 0.4 }),
    binding: new THREE.MeshStandardMaterial({ color: '#f1e4c6', roughness: 0.45 }),
    pearl: new THREE.MeshPhysicalMaterial({ color: '#f4f1ea', roughness: 0.2, iridescence: 1, iridescenceIOR: 1.6, clearcoat: 1 }),
    metal: new THREE.MeshStandardMaterial({ color: '#dfe3e6', metalness: 1, roughness: 0.22 }),
    bronze: new THREE.MeshStandardMaterial({ color: '#d9a066', metalness: 0.95, roughness: 0.42 }),
    dark: new THREE.MeshBasicMaterial({ color: '#120b08' }),
    guard: new THREE.MeshPhysicalMaterial({ color: '#3a1a10', roughness: 0.25, clearcoat: 1 }),
  };
};
type Mats = ReturnType<typeof materials>;

// ---------- strings that move ----------

/** Bends a thin tube into a standing wave between the finger and the bridge. */
export class GuitarString {
  readonly mesh: THREE.Mesh;
  readonly index: number;
  private uniforms = { uAmp: { value: 0 }, uFrom: { value: 0 }, uPhase: { value: 0 }, uGlow: { value: new THREE.Color(0, 0, 0) } };
  private amp = 0;
  private decay = 1;
  private glow = 0;
  private tint = new THREE.Color();

  constructor(index: number) {
    this.index = index;
    const r = GAUGE[index];
    const wound = index < 4;
    const N = 160;
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const [a, b] = [-0.35, SCALE];
    for (let i = 0; i <= N; i++) {
      const x = a + ((b - a) * i) / N;
      const lift = STRING_Y + Math.max(0, x / SCALE) * 0.42;
      for (let k = 0; k <= 8; k++) {
        const t = (k / 8) * Math.PI * 2;
        pos.push(x, lift + Math.cos(t) * r, stringZ(index, Math.max(0, x)) + Math.sin(t) * r);
        nor.push(0, Math.cos(t), Math.sin(t));
        uv.push(x, k / 8);
        if (i < N && k < 8) { const q = i * 9 + k; idx.push(q, q + 1, q + 9, q + 1, q + 10, q + 9); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = new THREE.MeshStandardMaterial({ color: wound ? '#d9a066' : '#e4e8ea', metalness: 0.95, roughness: wound ? 0.42 : 0.25 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = `uniform float uAmp, uFrom, uPhase; varying float vX;\n${s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vX = position.x;
        float t = clamp((position.x - uFrom) / (${SCALE.toFixed(1)} - uFrom), 0.0, 1.0) * step(uFrom, position.x);
        float wave = sin(t * 3.14159) * cos(uPhase) + 0.35 * sin(t * 6.28318) * cos(uPhase * 1.9 + 1.0);
        transformed.z += wave * uAmp;
        transformed.y += wave * uAmp * 0.35;`)}`;
      s.fragmentShader = `uniform vec3 uGlow; uniform float uFrom; varying float vX;\n${s.fragmentShader.replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += uGlow * step(uFrom, vX);
        ${wound ? 'diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - sin(vX * 90.0)) * (1.0 - smoothstep(0.02, 0.06, fwidth(vX)));' : ''}`)}`;
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }

  pluck(fret: number, strength: number, color: string, dead = false) {
    this.uniforms.uFrom.value = fret > 0 ? fretX(fret) : 0;
    this.amp = 0.2 * strength * (1.2 - this.index * 0.08);
    this.decay = dead ? 14 : 1.5 + this.index * 0.22;
    this.glow = 1;
    this.tint.set(color);
  }
  damp() { this.decay = Math.max(this.decay, 18); }
  update(dt: number) {
    this.amp *= Math.exp(-dt * this.decay);
    this.glow *= Math.exp(-dt * Math.max(1.6, this.decay));
    // Fast enough to blur, slow enough that the thick strings look heavier.
    this.uniforms.uPhase.value += dt * (70 + this.index * 14);
    this.uniforms.uAmp.value = this.amp < 0.002 ? 0 : this.amp;
    this.uniforms.uGlow.value.copy(this.tint).multiplyScalar(this.glow * 0.8);
  }
}

// ---------- the instrument ----------

export interface Guitar { group: THREE.Group; strings: GuitarString[]; pegs: THREE.Group[]; soundHole: THREE.Vector3; mats: Mats }

export function buildGuitar(): Guitar {
  const m = materials();
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = group) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const boardEnd = fretX(FRETS) + 1.1;

  // Fretboard: a tapered slab with its grain running along the neck.
  const outline = (inset: number, from: number, to: number) => {
    const s = new THREE.Shape();
    s.moveTo(from, -(halfWidth(from) - inset));
    s.lineTo(fretX(12), -(halfWidth(fretX(12)) - inset));
    s.lineTo(to, -(halfWidth(to) - inset));
    s.lineTo(to, halfWidth(to) - inset);
    s.lineTo(fretX(12), halfWidth(fretX(12)) - inset);
    s.lineTo(from, halfWidth(from) - inset);
    return s;
  };
  const slab = (shape: THREE.Shape, depth: number, bevel = 0) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 48 });
    g.rotateX(-Math.PI / 2);
    return g;
  };
  m.board.map!.repeat.set(1 / 50, 1 / 6);
  add(slab(outline(0, 0, boardEnd), 0.62), m.board, 0, -0.62);
  for (let f = 1; f <= FRETS; f++) {
    const w = halfWidth(fretX(f)) * 2 - 0.08;
    const wire = add(new THREE.CapsuleGeometry(0.075, w, 4, 10), m.metal, fretX(f), 0.03);
    wire.rotation.x = Math.PI / 2;
    wire.scale.set(1.25, 1, 1);
  }
  const dot = new THREE.CircleGeometry(0.34, 32).rotateX(-Math.PI / 2);
  for (const f of [3, 5, 7, 9, 12, 15, 17]) {
    const x = (fretX(f) + fretX(f - 1)) / 2;
    for (const z of f === 12 ? [-1.25, 1.25] : [0]) add(dot, m.pearl, x, 0.006, z).castShadow = false;
  }
  add(new THREE.BoxGeometry(0.5, 0.75, NUT_W), m.bone, -0.25, -0.12);

  // Neck: a half-round profile swept from the nut to the body.
  const bodyX = fretX(BODY_FRET);
  const neckPos: number[] = [];
  const neckIdx: number[] = [];
  const neckUv: number[] = [];
  const K = 20;
  for (let i = 0; i <= 40; i++) {
    const x = -0.4 + ((bodyX + 3.4) * i) / 40;
    const hw = halfWidth(Math.max(0, x)) - 0.02;
    const heel = Math.max(0, (x - bodyX + 6) / 6) ** 2;
    const depth = 1.75 + x * 0.01 + heel * 5;
    for (let k = 0; k <= K; k++) {
      const t = (k / K) * Math.PI;
      neckPos.push(x, -0.6 - Math.sin(t) ** 0.85 * depth, Math.cos(t) * hw);
      neckUv.push(x / 40, k / K);
      if (i < 40 && k < K) { const q = i * (K + 1) + k; neckIdx.push(q, q + K + 1, q + 1, q + 1, q + K + 1, q + K + 2); }
    }
  }
  const neck = new THREE.BufferGeometry();
  neck.setAttribute('position', new THREE.Float32BufferAttribute(neckPos, 3));
  neck.setAttribute('uv', new THREE.Float32BufferAttribute(neckUv, 2));
  neck.setIndex(neckIdx);
  neck.computeVertexNormals();
  m.neck.side = THREE.DoubleSide;
  add(neck, m.neck);

  // Headstock, tilted back, with three pegs a side.
  const head = new THREE.Group();
  head.position.set(-0.4, -0.55, 0);
  head.rotation.z = 0.2;
  group.add(head);
  const hs = new THREE.Shape();
  hs.moveTo(0, -2.2);
  hs.bezierCurveTo(-1.6, -2.3, -2.2, -3.4, -3.6, -3.6);
  hs.lineTo(-16.5, -3.9);
  hs.bezierCurveTo(-17.6, -2.4, -17.2, -1.2, -18.2, 0);
  hs.bezierCurveTo(-17.2, 1.2, -17.6, 2.4, -16.5, 3.9);
  hs.lineTo(-3.6, 3.6);
  hs.bezierCurveTo(-2.2, 3.4, -1.6, 2.3, 0, 2.2);
  add(slab(hs, 1.3, 0.12), m.neck, 0, -1.42, 0, head);
  add(slab(hs, 0.1, 0.06), m.ebony, 0, 0, 0, head);
  const pegs: THREE.Group[] = [];
  const strings: GuitarString[] = [];
  for (let s = 0; s < 6; s++) {
    const near = s < 3 ? 1 : -1;
    // Low E and high E use the pegs closest to the nut.
    const px = -4.6 - (s < 3 ? s : 5 - s) * 4.4;
    const pz = near * 2.5;
    const peg = new THREE.Group();
    peg.position.set(px, 0, pz);
    head.add(peg);
    pegs.push(peg);
    add(new THREE.CylinderGeometry(0.55, 0.62, 0.16, 28), m.metal, 0, 0.16, 0, peg);
    add(new THREE.CylinderGeometry(0.3, 0.32, 1.5, 20), m.metal, 0, 0.85, 0, peg);
    const shaft = add(new THREE.CylinderGeometry(0.2, 0.2, 2.4, 12), m.metal, 0, -0.75, near * 1.9, peg);
    shaft.rotation.x = Math.PI / 2;
    const button = new THREE.Group();
    button.position.set(0, -0.75, near * 3.3);
    button.name = 'button';
    peg.add(button);
    add(new THREE.SphereGeometry(0.95, 24, 16), m.bone, 0, 0, 0, button).scale.set(1.05, 0.42, 0.85);
    // The bit of string between nut and post.
    const from = head.worldToLocal(new THREE.Vector3(-0.35, STRING_Y - 0.05, stringZ(s, 0)));
    const to = new THREE.Vector3(px, 0.75, pz - near * 0.32);
    const tail = new THREE.TubeGeometry(new THREE.LineCurve3(from, to), 1, GAUGE[s], 6);
    add(tail, s < 4 ? m.bronze : m.metal, 0, 0, 0, head);
    for (let k = 0; k < 3; k++) add(new THREE.TorusGeometry(0.33, GAUGE[s], 6, 24), s < 4 ? m.bronze : m.metal, 0, 0.62 + k * 0.13, 0, peg).rotation.x = Math.PI / 2;
    const str = new GuitarString(s);
    strings.push(str);
    group.add(str.mesh);
  }

  // Body: a dreadnought outline.
  const half: [number, number][] = [[0, 0], [0, 8.6], [2.8, 13.4], [9.5, 14.7], [16.5, 13.3], [21, 13.6], [28, 17.2], [36, 19.6], [44, 18.4], [49, 13], [50.5, 5], [50.8, 0]];
  const curve = new THREE.CatmullRomCurve3([...half.slice(1, -1).map(([x, z]) => new THREE.Vector3(x, -z, 0)), new THREE.Vector3(50.8, 0, 0), ...half.slice(1, -1).reverse().map(([x, z]) => new THREE.Vector3(x, z, 0))], true, 'centripetal');
  const bodyShape = new THREE.Shape(curve.getPoints(140).map((p) => new THREE.Vector2(p.x, p.y)));
  const holeX = 14.2;
  const hole = new THREE.Path();
  hole.absarc(holeX, 0, 5.1, 0, Math.PI * 2, true);
  const topShape = bodyShape.clone();
  topShape.holes.push(hole);
  const body = new THREE.Group();
  body.position.set(bodyX, -0.62, 0);
  group.add(body);
  add(slab(topShape, 0.3), m.top, 0, -0.3, 0, body);
  const shellGeo = new THREE.ExtrudeGeometry(bodyShape, { depth: 10.4, bevelEnabled: true, bevelSize: -0.25, bevelThickness: 0.25, bevelSegments: 2, curveSegments: 48 });
  shellGeo.rotateX(-Math.PI / 2);
  add(shellGeo, m.side, 0, -11.2, 0, body);
  const edge = curve.getPoints(220).map((p) => new THREE.Vector3(p.x, 0, -p.y));
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 300, 0.2, 8, true), m.binding, 0, -0.12, 0, body);
  add(new THREE.CircleGeometry(5.2, 48).rotateX(-Math.PI / 2), m.dark, holeX, -0.32, 0, body);
  for (const [r0, r1, mat] of [[5.5, 5.62, m.ebony], [5.75, 6.2, m.pearl], [6.33, 6.45, m.ebony]] as const) add(new THREE.RingGeometry(r0, r1, 72).rotateX(-Math.PI / 2), mat, holeX, 0.012, 0, body).castShadow = false;
  // Pickguard on the thin-string side, where a down-strum ends.
  const pg = new THREE.Shape();
  pg.absarc(holeX, 0, 6.6, Math.PI * 0.93, Math.PI * 0.12, true);
  pg.bezierCurveTo(holeX + 11, 5, holeX + 10, 12, holeX + 5, 11.6);
  pg.bezierCurveTo(holeX - 1, 11, holeX - 4, 8, holeX - 6.4, 1.6);
  add(slab(pg, 0.06), m.guard, 0, 0.01, 0, body);
  // Bridge, saddle and pins.
  const bx = SCALE - bodyX;
  const bridge = new THREE.Shape();
  bridge.moveTo(bx - 1.4, -7.8);
  bridge.bezierCurveTo(bx - 1.6, -3, bx - 1.6, 3, bx - 1.4, 7.8);
  bridge.lineTo(bx + 1.4, 7.8);
  bridge.bezierCurveTo(bx + 2.9, 4, bx + 2.9, -4, bx + 1.4, -7.8);
  add(slab(bridge, 0.7, 0.1), m.ebony, 0, 0.05, 0, body);
  add(new THREE.BoxGeometry(0.3, 0.75, 7.2), m.bone, bx, 1.0, 0, body);
  for (let s = 0; s < 6; s++) {
    const z = stringZ(s, SCALE);
    add(new THREE.SphereGeometry(0.28, 14, 10), m.bone, bx + 1.7, 0.88, z, body);
    const down = new THREE.LineCurve3(new THREE.Vector3(bx, 1.34, z), new THREE.Vector3(bx + 1.6, 0.8, z));
    add(new THREE.TubeGeometry(down, 1, GAUGE[s], 6), s < 4 ? m.bronze : m.metal, 0, 0, 0, body);
  }
  return { group, strings, pegs, soundHole: new THREE.Vector3(bodyX + holeX, 0, 0), mats: m };
}
