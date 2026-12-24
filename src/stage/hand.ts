// The fretting hand. Fingers are posed by inverse kinematics from where they need
// to press, then drawn as one smooth translucent surface by raymarching, so the
// strings and frets stay visible through them.

import * as THREE from 'three';
import type { Note } from '../core/song.ts';
import { FINGER_COLORS } from '../core/theory.ts';
import { STRING_Y, fretX, pressX, stringZ } from './guitar.ts';

const LENGTHS = [[4.1, 2.5, 2.1], [4.5, 2.9, 2.2], [4.2, 2.7, 2.2], [3.3, 2.1, 1.9]];
const RADII = [[0.86, 0.7, 0.6, 0.5], [0.88, 0.72, 0.62, 0.52], [0.84, 0.68, 0.59, 0.5], [0.74, 0.59, 0.51, 0.44]];
const SPREAD = 1.85;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

const vertex = /* glsl */ `
  varying vec3 vPos;
  void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragment = /* glsl */ `
  uniform vec4 uJ[30];
  uniform vec3 uTint[4];
  uniform float uPress[4];
  uniform vec3 uCam, uLight;
  uniform mat4 uMVP;
  uniform float uAlpha;
  varying vec3 vPos;

  // Distance to a tapered capsule (after Inigo Quilez).
  float cone(vec3 p, vec4 a, vec4 b) {
    vec3 ba = b.xyz - a.xyz; float l2 = dot(ba, ba); float rr = a.w - b.w; float a2 = l2 - rr * rr; float il2 = 1.0 / l2;
    vec3 pa = p - a.xyz; float y = dot(pa, ba); float z = y - l2; vec3 q = pa * l2 - ba * y; float x2 = dot(q, q);
    float y2 = y * y * l2; float z2 = z * z * l2; float k = sign(rr) * rr * rr * x2;
    if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - b.w;
    if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - a.w;
    return (sqrt(x2 * a2 * il2) + y * rr) * il2 - a.w;
  }
  float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }

  float map(vec3 p) {
    float palm = 1e5;
    for (int f = 0; f < 4; f++) palm = smin(palm, cone(p, uJ[24 + f], uJ[f * 4]), 1.5);
    palm = smin(palm, cone(p, uJ[28], uJ[29]), 1.6);
    float d = 1e5;
    for (int f = 0; f < 4; f++) {
      int i = f * 4;
      float k = cone(p, uJ[i], uJ[i + 1]);
      k = smin(k, cone(p, uJ[i + 1], uJ[i + 2]), 0.25);
      k = smin(k, cone(p, uJ[i + 2], uJ[i + 3]), 0.25);
      d = smin(d, k, 0.12);
    }
    float th = smin(cone(p, uJ[16], uJ[17]), cone(p, uJ[17], uJ[18]), 0.3);
    return smin(smin(d, palm, 0.9), th, 0.8);
  }

  void main() {
    vec3 ro = uCam; vec3 rd = normalize(vPos - uCam);
    float t = max(0.0, length(vPos - uCam) - 34.0); bool hit = false; vec3 p; float d;
    for (int i = 0; i < 64; i++) { p = ro + rd * t; d = map(p); if (d < 0.012) { hit = true; break; } t += d * 0.92; if (t > 140.0) break; }
    if (!hit) discard;
    vec2 e = vec2(0.03, -0.03);
    vec3 n = normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
    float rim = pow(1.0 - max(0.0, dot(n, -rd)), 2.2);
    float key = max(0.0, dot(n, uLight));
    float spec = pow(max(0.0, dot(reflect(rd, n), uLight)), 38.0);
    vec3 col = mix(vec3(0.34, 0.42, 0.42), vec3(0.98, 0.955, 0.91), 0.16 + 0.84 * key) * (0.82 + 0.18 * n.y);
    float paint = 0.0;
    for (int f = 0; f < 4; f++) {
      vec4 tip = uJ[f * 4 + 3];
      vec4 dip = uJ[f * 4 + 2];
      float w = 1.0 - smoothstep(0.75, 2.0, length(p - mix(tip.xyz, dip.xyz, 0.18)));
      w *= 0.35 + 0.65 * uPress[f];
      col = mix(col, uTint[f] * (0.55 + 0.6 * key), w * 0.92);
      paint = max(paint, w);
    }
    col += spec * 0.45;
    // The wrist fades out instead of ending in a stump.
    vec3 arm = uJ[29].xyz - uJ[4].xyz;
    float fade = 1.0 - smoothstep(0.3, 0.92, dot(p - uJ[4].xyz, arm) / dot(arm, arm));
    float a = clamp(mix(uAlpha, 0.96, rim) + paint * 0.18, 0.0, 1.0) * fade;
    if (a < 0.01) discard;
    vec4 clip = uMVP * vec4(p, 1.0);
    gl_FragDepth = (clip.z / clip.w) * 0.5 + 0.5;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

interface Finger { tip: THREE.Vector3; goal: THREE.Vector3; mcp: THREE.Vector3; flat: number; flatGoal: number; press: number; pressGoal: number }

export class Hand {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  private fingers: Finger[];
  private base = V(4, 0.2, -4.4);
  private baseGoal = V(4, 0.2, -4.4);
  private joints = Array.from({ length: 30 }, () => new THREE.Vector4(0, 0, 0, 0.5));
  private visible = 0;
  private showGoal = 1;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        uJ: { value: this.joints }, uCam: { value: V() }, uLight: { value: V(-0.35, 0.8, 0.45).normalize() }, uMVP: { value: new THREE.Matrix4() }, uAlpha: { value: 0.5 },
        uTint: { value: FINGER_COLORS.slice(1).map((c) => new THREE.Color(c)) }, uPress: { value: [0, 0, 0, 0] },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.fingers = [0, 1, 2, 3].map((i) => ({ tip: V(3 + i * 1.8, 2, -1), goal: V(3 + i * 1.8, 2, -1), mcp: V(), flat: 0, flatGoal: 0, press: 0, pressGoal: 0 }));
    this.pose([]);
  }

  set shown(on: boolean) { this.showGoal = on ? 1 : 0; }

  /** Aim the fingers at the notes they should hold. Unused ones hover close by. */
  pose(notes: Note[]) {
    const held = [1, 2, 3, 4].map((f) => notes.filter((n) => n.finger === f && n.fret > 0));
    const used = held.flatMap((h, i) => (h.length ? [{ i, x: pressX(h[0].fret), z: h.reduce((a, n) => a + stringZ(n.string, 5), 0) / h.length }] : []));
    if (used.length) {
      this.baseGoal.x = used.reduce((a, u) => a + u.x - (u.i - 1) * SPREAD * 0.9, 0) / used.length;
      const z = used.reduce((a, u) => a + u.z, 0) / used.length;
      const barre = held.some((h) => h.length > 1);
      this.baseGoal.z = barre ? -6.4 : Math.min(-4.1, Math.max(-6, z - 4.7));
      this.baseGoal.y = barre ? 0.9 : 0.3;
    }
    held.forEach((h, i) => {
      const f = this.fingers[i];
      if (h.length) {
        const x = pressX(h[0].fret);
        const reach = Math.max(...h.map((n) => stringZ(n.string, x)));
        f.flatGoal = h.length > 1 ? 1 : 0;
        f.goal.set(x, STRING_Y + RADII[i][3] * 0.82, reach + (h.length > 1 ? 0.35 : 0.05));
        f.pressGoal = 1;
      } else {
        const x = this.baseGoal.x + (i - 1) * SPREAD * 1.05;
        f.goal.set(x, 2.3 + i * 0.12, Math.min(-0.3, this.baseGoal.z + 4.4 - (i === 3 ? 0.7 : 0)));
        f.flatGoal = 0;
        f.pressGoal = 0;
      }
    });
  }

  update(dt: number, camera: THREE.Camera, root: THREE.Object3D) {
    const ease = 1 - Math.exp(-dt * 13);
    this.visible += (this.showGoal - this.visible) * Math.min(1, dt * 7);
    this.mesh.visible = this.visible > 0.02;
    this.base.lerp(this.baseGoal, ease);
    this.fingers.forEach((f, i) => {
      const far = Math.hypot(f.goal.x - f.tip.x, f.goal.z - f.tip.z);
      f.tip.x += (f.goal.x - f.tip.x) * ease;
      f.tip.z += (f.goal.z - f.tip.z) * ease;
      // Lift clear of the strings while travelling, then come down.
      f.tip.y += (f.goal.y + Math.min(1.5, far * 0.75) - f.tip.y) * Math.min(1, ease * 1.7);
      f.flat += (f.flatGoal - f.flat) * ease;
      f.press += (f.pressGoal - f.press) * ease;
      f.mcp.set(this.base.x + (i - 1) * SPREAD, this.base.y + [0, 0.25, 0.1, -0.35][i], this.base.z + [0.1, 0, 0.15, 0.6][i]);
      // Reaching for a near string, the knuckle draws back rather than the finger standing on end.
      const cramped = Math.max(0, 3.9 - Math.hypot(f.tip.x - f.mcp.x, f.tip.z - f.mcp.z));
      f.mcp.z -= cramped * 0.85;
      f.mcp.y -= cramped * 0.35;
      this.solve(f, i);
      this.mesh.material.uniforms.uPress.value[i] = f.press;
    });
    const b = this.base;
    const set = (k: number, x: number, y: number, z: number, r: number) => this.joints[k].set(x, y, z, r);
    for (let i = 0; i < 4; i++) set(24 + i, b.x + 1.6 + (i - 1.5) * 0.75, b.y - 6.2, b.z - 3.4, 1.15);
    set(28, b.x + 1.7, b.y - 6.4, b.z - 3.6, 2);
    set(29, b.x + 2.4, b.y - 13, b.z - 9, 2.3);
    set(16, b.x + 0.2, b.y - 5, b.z - 1.4, 1.15);
    set(17, b.x + 0.9, b.y - 4.2, b.z + 2.2, 0.85);
    set(18, b.x + 1.5, b.y - 3.3, b.z + 4.6, 0.72);

    // The box only has to contain the hand; rays start on its far faces and march in from the eye.
    this.mesh.position.set(0, 0, 0);
    this.mesh.scale.set(1, 1, 1);
    const geo = this.mesh.geometry;
    const [cx, cy, cz] = [b.x + 1, b.y - 2.5, b.z + 0.5];
    const p = geo.attributes.position as THREE.BufferAttribute;
    this.mesh.userData.unit ??= (p.array as Float32Array).slice();
    const unit = this.mesh.userData.unit as Float32Array;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, cx + unit[i * 3] * 19, cy + unit[i * 3 + 1] * 18, cz + unit[i * 3 + 2] * 19);
    p.needsUpdate = true;

    const u = this.mesh.material.uniforms;
    root.updateMatrixWorld();
    root.worldToLocal((u.uCam.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld));
    (u.uMVP.value as THREE.Matrix4).multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(root.matrixWorld);
    u.uAlpha.value = 0.46 * this.visible;
  }

  /** Bend one finger so its tip lands on the target, coming down as steeply as it can. */
  private solve(f: Finger, i: number) {
    const [l1, l2, l3] = LENGTHS[i];
    const m = f.mcp;
    const dir = V(f.tip.x - m.x, 0, f.tip.z - m.z);
    const u = Math.max(0.01, dir.length());
    dir.divideScalar(u);
    const v = f.tip.y - m.y;
    let du = 0, dv = 0;
    for (let deg = 78 - f.flat * 74; ; deg -= 3) {
      const a = (deg * Math.PI) / 180;
      du = u - l3 * Math.cos(a);
      dv = v + l3 * Math.sin(a);
      const d = Math.hypot(du, dv);
      if ((d < l1 + l2 - 0.02 && d > Math.abs(l1 - l2) + 0.05) || deg < -20) break;
    }
    const d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(du, dv)));
    const lift = Math.atan2(dv, du) + Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    const pip = V(m.x + dir.x * Math.cos(lift) * l1, m.y + Math.sin(lift) * l1, m.z + dir.z * Math.cos(lift) * l1);
    const dip = V(m.x + dir.x * du, m.y + dv, m.z + dir.z * du);
    [m, pip, dip, f.tip].forEach((q, k) => this.joints[i * 4 + k].set(q.x, q.y, q.z, RADII[i][k]));
  }
}
export const handSpan = (notes: Note[]) => {
  const fretted = notes.filter((n) => n.fret > 0).map((n) => n.fret);
  return fretted.length ? [fretX(Math.min(...fretted)), fretX(Math.max(...fretted))] : null;
};
