import * as THREE from "three";
import { Shape } from "../parts";
import type { Bone, MatSet, SkinBuilder, W } from "./skin";

export interface HandStyle {
  skin: number;
  glove: "none" | "half" | "full";
  gloveColor: number;
  plate: number;
  sleeve: number;
  cuff: number;
  /** 0 = bare forearm */
  sleeveOn: boolean;
  marks?: number;
  wrap?: number;
  chrono?: boolean;
}
type Curl = [number, number, number];
export interface HandPose { f: [Curl, Curl, Curl, Curl]; /** thumb base x,y,z and bend */ t: [number, number, number, number]; spread: number }
const all = (c: Curl): HandPose["f"] => [c, c, c, c];
/** Joint angles in radians, index to little finger. */
export const POSES = {
  pistol: { f: [[0.42, 0.62, 0.3], [1.12, 1.32, 0.62], [1.18, 1.34, 0.62], [1.2, 1.3, 0.6]], t: [-0.6, -0.34, 0, 0.42], spread: 0 },
  trigger: { f: [[0.5, 0.98, 0.5], [1.12, 1.32, 0.62], [1.18, 1.34, 0.62], [1.2, 1.3, 0.6]], t: [-0.6, -0.34, 0, 0.42], spread: 0 },
  guard: { f: [[0.78, 0.92, 0.45], [0.84, 0.95, 0.45], [0.86, 0.98, 0.48], [0.88, 0.95, 0.45]], t: [-0.24, 0.62, 0, 0.14], spread: 0.05 },
  vertical: { f: all([1.1, 1.3, 0.6]), t: [-0.62, -0.34, 0, 0.46], spread: 0 },
  mag: { f: [[0.62, 0.72, 0.3], [0.68, 0.76, 0.32], [0.72, 0.78, 0.34], [0.76, 0.78, 0.34]], t: [-0.5, -0.22, 0, 0.3], spread: 0.05 },
  pinch: { f: [[0.75, 0.95, 0.5], [0.8, 1, 0.5], [1, 1.2, 0.6], [1.1, 1.2, 0.6]], t: [-0.8, 0.1, 0, 0.5], spread: 0 },
  open: { f: [[0.05, 0.12, 0.06], [0.02, 0.1, 0.05], [0.05, 0.12, 0.06], [0.1, 0.16, 0.08]], t: [-0.2, 0.75, 0, 0.1], spread: 0.17 },
  claw: { f: [[0.12, 0.75, 0.5], [0.1, 0.72, 0.5], [0.12, 0.75, 0.5], [0.16, 0.8, 0.5]], t: [-0.4, 0.6, 0, 0.45], spread: 0.16 },
  seal: { f: [[0.04, 0.05, 0.03], [0.06, 0.05, 0.03], [1.25, 1.45, 0.7], [1.3, 1.45, 0.7]], t: [-0.95, -0.25, 0, 0.6], spread: 0 },
  fist: { f: all([1.4, 1.55, 0.85]), t: [-1.15, -0.2, 0, 0.7], spread: 0 },
  relax: { f: [[0.3, 0.42, 0.22], [0.36, 0.5, 0.26], [0.42, 0.55, 0.28], [0.48, 0.55, 0.28]], t: [-0.45, 0.28, 0, 0.25], spread: 0.04 },
} satisfies Record<string, HandPose>;
export type PoseName = keyof typeof POSES;

// Right hand, palm facing -y and fingers along -z. x mirrors for the left hand.
const BASE = [[-0.0285, -0.0385], [-0.0095, -0.043], [0.0095, -0.0395], [0.0272, -0.0315]];
const SEG = [[0.043, 0.026, 0.0215], [0.047, 0.0295, 0.0225], [0.0435, 0.0275, 0.022], [0.0345, 0.0205, 0.0195]];
const RAD = [0.0092, 0.0094, 0.0089, 0.0079];
const THUMB = { p: [-0.027, -0.006, 0.02] as [number, number, number], s: [0.037, 0.031, 0.025], r: 0.0112 };
export const WRIST_Z = 0.056;

/** One finger bone: a tapered, slightly flattened form that swells at the joints. */
function phalanx(len: number, r0: number, r1: number, tip: boolean) {
  const p: THREE.Vector2[] = [], n = 14, end = tip ? len : len + r1 * 0.35;
  for (let i = 0; i <= 4; i++) p.push(new THREE.Vector2(r0 * Math.sin((i / 4) * 1.5708), -r0 * Math.cos((i / 4) * 1.5708)));
  for (let i = 1; i <= n; i++) {
    const t = i / n, base = r0 + (r1 - r0) * t, waist = 1 - 0.09 * Math.sin(t * Math.PI), y = t * end;
    const round = tip ? Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (t - 0.6) / 0.4), 2.4))) : 1;
    p.push(new THREE.Vector2(Math.max(0.0001, base * waist * round), y));
  }
  const g = new THREE.LatheGeometry(p, 14);
  g.rotateX(-Math.PI / 2);
  g.scale(1, 0.94, 1);
  return g;
}
function fingerShape(st: HandStyle, r: number, len: number, seg: number, scale = 1) {
  const s = new Shape(9), glove = st.glove === "full" || (st.glove === "half" && seg < 2), slot = glove ? "l" : "s", col = glove ? st.gloveColor : st.skin, pad = (glove ? 1.13 : 1) * scale;
  const r0 = r * (1 - seg * 0.075) * pad, r1 = r * (1 - (seg + 1) * 0.075) * pad;
  s.add(phalanx(len, r0, r1, seg === 2), slot, col);
  if (glove) {
    // Seams, a stitched back panel and a finger pad
    s.torus("l", new THREE.Color(st.gloveColor).multiplyScalar(0.55).getHex(), r0 * 0.99, 0.0008, 0, 0, -len * 0.1);
    s.box("l", new THREE.Color(st.gloveColor).multiplyScalar(1.5).getHex(), r * 1.15, 0.003, len * 0.62, 0, r0 * 0.88, -len * 0.5, [0.04, 0, 0], 0.0014);
    if (seg === 1 && st.glove === "half") s.torus("l", new THREE.Color(st.gloveColor).multiplyScalar(0.7).getHex(), r1 * 1.04, 0.0014, 0, 0, -len * 0.98);
  } else {
    // Knuckle creases
    for (const k of [-0.05, 0.05]) s.torus("s", new THREE.Color(st.skin).multiplyScalar(0.72).getHex(), r0 * 0.985, 0.0005, 0, 0.0004, -len * k);
    if (seg === 2) s.ball("o", new THREE.Color(st.skin).lerp(new THREE.Color(0xffe4dc), 0.5).getHex(), r * 0.62, 0, r1 * 0.72, -len * 0.7, [0.95, 0.28, 1.25], 10).ball("s", st.skin, r1 * 0.95, 0, -r1 * 0.16, -len * 0.62, [0.9, 0.85, 1.2], 10);
  }
  return s;
}
function palmShape(st: HandStyle, left: boolean) {
  const s = new Shape(9), k = left ? -1 : 1, g = st.glove !== "none", slot = g ? "l" : "s", col = g ? st.gloveColor : st.skin, t = g ? 1.07 : 1;
  // Palm: a lofted slab, narrow at the wrist and broad across the knuckles
  const P: [number, number, number, number][] = [[0.062, 0.0255, 0.0185, 0], [0.044, 0.0275, 0.0182, 0], [0.022, 0.0345, 0.0168, 0.001], [0, 0.0395, 0.0152, 0.002], [-0.02, 0.0405, 0.0138, 0.002], [-0.036, 0.0385, 0.0118, 0.001], [-0.046, 0.034, 0.008, 0]];
  const seg = 24, pos: number[] = [], idx: number[] = [];
  P.forEach(([z, rx, ry, cy]) => { for (let j = 0; j < seg; j++) { const a = (j / seg) * 6.2832, c = Math.cos(a), n = Math.sin(a); pos.push(Math.sign(c) * Math.pow(Math.abs(c), 0.72) * rx * t, cy + Math.sign(n) * Math.pow(Math.abs(n), 0.8) * ry * t, z); } });
  for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); idx.push(a, a + seg, b, b, a + seg, b + seg); }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  pg.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  // Reverse winding so faces point outward
  for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  pg.setIndex(idx);
  pg.computeVertexNormals();
  s.add(pg, slot, col);
  // Thumb mound, heel and knuckles
  s.ball(slot, col, 0.0185 * t, -k * 0.0235, -0.0055, 0.018, [0.92, 0.78, 1.5]).ball(slot, col, 0.017 * t, k * 0.021, -0.006, 0.022, [0.85, 0.7, 1.7]);
  BASE.forEach(([x, z], i) => {
    s.ball(slot, col, RAD[i] * 1.24 * t, k * x, 0.0022, z + 0.001, [1, 0.96, 1.2], 12);
    if (!g) s.capsule("s", new THREE.Color(st.skin).multiplyScalar(1.03).getHex(), 0.0032, 0.045, k * x * 0.86, 0.0118 - Math.abs(x) * 0.09, z + 0.036, [Math.PI / 2 + 0.05, 0, k * x * 3], 8);
  });
  // Web between thumb and index
  s.ball(slot, col, 0.0125 * t, -k * 0.029, -0.001, -0.012, [0.8, 0.62, 1.7]);
  if (g) {
    const dark = new THREE.Color(st.gloveColor).multiplyScalar(0.6).getHex();
    s.box("l", new THREE.Color(st.gloveColor).multiplyScalar(1.45).getHex(), 0.058, 0.004, 0.044, 0, 0.0172, 0.004, [-0.05, 0, 0], 0.002);
    s.box("m", st.plate, 0.044, 0.005, 0.026, 0, 0.0196, 0.004, [-0.05, 0, 0], 0.0022);
    BASE.forEach(([x, z]) => s.box("m", st.plate, 0.0145, 0.0065, 0.0165, k * x, 0.0125, z + 0.003, [-0.32, 0, 0], 0.003));
    s.box("l", dark, 0.058, 0.0405, 0.018, 0, 0, 0.05, [0, 0, 0], 0.009).box("m", st.plate, 0.017, 0.004, 0.0125, k * 0.012, 0.021, 0.05, [0, 0, 0], 0.0015);
    for (const x of [-0.026, 0.026]) s.box("l", dark, 0.0011, 0.0012, 0.05, x, 0.0165, 0.004);
  }
  if (st.marks) for (const z of [0.034, 0.045]) s.add(new THREE.TorusGeometry(0.0268, 0.0011, 6, 28), "l", st.marks, [0, 0.0004, z], [0, 0, 0], [1.05, 0.71, 1.7]);
  return s;
}

/** First-person hand with fifteen independently posed finger joints. */
export class Hand {
  root = new THREE.Group();
  private j: THREE.Group[][] = [];
  private cur: HandPose;
  constructor(readonly left: boolean, st: HandStyle, mats: MatSet) {
    this.root.rotation.order = "YXZ";
    this.root.add(palmShape(st, left).build(mats));
    const k = left ? -1 : 1;
    const chain = (p: [number, number, number], seg: number[], r: number, mul: number) => {
      const out: THREE.Group[] = [];
      let par: THREE.Object3D = this.root;
      seg.forEach((len, i) => {
        const g = fingerShape(st, r, len, i, mul).build(mats);
        g.rotation.order = "YXZ";
        g.position.set(...(i === 0 ? p : ([0, 0, -seg[i - 1]] as [number, number, number])));
        par.add(g);
        out.push(g);
        par = g;
      });
      this.j.push(out);
    };
    BASE.forEach(([x, z], i) => chain([k * x, 0.001, z], SEG[i], RAD[i], 1));
    chain([k * THUMB.p[0], THUMB.p[1], THUMB.p[2]], THUMB.s, THUMB.r, 1);
    this.cur = structuredClone(POSES.relax) as HandPose;
    this.apply();
  }
  /** Eases every joint toward a pose. */
  pose(name: PoseName, k: number) {
    const t = POSES[name] as HandPose, c = this.cur;
    for (let f = 0; f < 4; f++) for (let i = 0; i < 3; i++) c.f[f][i] += (t.f[f][i] - c.f[f][i]) * k;
    for (let i = 0; i < 4; i++) c.t[i] += (t.t[i] - c.t[i]) * k;
    c.spread += (t.spread - c.spread) * k;
    this.apply();
  }
  private apply() {
    const m = this.left ? -1 : 1, c = this.cur;
    c.f.forEach((a, f) => {
      const g = this.j[f];
      g[0].rotation.set(-a[0], m * -(f - 1.5) * c.spread, 0);
      g[1].rotation.x = -a[1];
      g[2].rotation.x = -a[2];
    });
    const t = this.j[4];
    t[0].rotation.set(c.t[0], m * (0.28 + c.t[1]), m * -0.4);
    t[1].rotation.x = -c.t[3];
    t[2].rotation.x = -c.t[3] * 0.85;
  }
}

/** Forearm from wrist (origin) toward the elbow along +z, with sleeve folds, cuff and trim. */
export function forearm(st: HandStyle, glow: boolean, mats: MatSet) {
  const s = new Shape(4), tube = (slot: string, color: number, P: [number, number, number][], fold: number) => {
    const seg = 30, pos: number[] = [], idx: number[] = [], rows: [number, number, number][] = [];
    for (let i = 0; i < P.length - 1; i++) { const n = Math.max(1, Math.round((P[i + 1][0] - P[i][0]) / 0.006)); for (let k = 0; k < n + (i === P.length - 2 ? 1 : 0); k++) { const t = k / n; rows.push([0, 1, 2].map((q) => P[i][q] + (P[i + 1][q] - P[i][q]) * t) as [number, number, number]); } }
    rows.forEach(([z, rx, ry]) => { for (let j = 0; j <= seg; j++) { const a = (j / seg) * 6.2832, f = 1 + fold * (Math.sin(z * 150 + Math.sin(a * 2 + z * 14) * 2.4) * 0.5 + Math.sin(z * 83 - a * 3) * 0.4 + Math.sin(a * 4 + z * 30) * 0.3); pos.push(Math.cos(a) * rx * f, Math.sin(a) * ry * f, z); } });
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    s.add(g, slot, color);
  };
  tube("s", st.skin, [[-0.012, 0.0262, 0.0195], [0.02, 0.0268, 0.0205], [0.09, 0.034, 0.0285], [0.18, 0.0425, 0.0385], [0.28, 0.045, 0.043], [0.36, 0.044, 0.044]], 0);
  if (st.sleeveOn) {
    tube("c", st.sleeve, [[0.014, 0.0355, 0.0305], [0.05, 0.0375, 0.0335], [0.12, 0.0445, 0.0405], [0.22, 0.053, 0.05], [0.38, 0.059, 0.057]], 0.045);
    tube("c", st.cuff, [[0.006, 0.0372, 0.032], [0.012, 0.0392, 0.0342], [0.036, 0.0398, 0.035], [0.042, 0.0375, 0.0328]], 0.006);
    s.torus("c", new THREE.Color(st.cuff).multiplyScalar(0.6).getHex(), 0.0368, 0.0011, 0, 0, 0.03, [0, 0, 0]);
    if (glow) s.box("e", 0xffffff, 0.0035, 0.0025, 0.2, 0, 0.0505, 0.17, [-0.09, 0, 0], 0.001);
  }
  if (st.marks) for (const z of [0.03, 0.045, 0.11, 0.128]) s.add(new THREE.TorusGeometry(0.0275 + z * 0.088, 0.0022, 6, 36), "l", st.marks, [0, 0, z], [0, 0, 0], [1, 0.8 + z * 0.55, 2.2]);
  if (st.wrap) for (let i = 0; i < 9; i++) s.add(new THREE.TorusGeometry(0.036 + i * 0.0013, 0.0062, 7, 30), "c", st.wrap, [0, 0, 0.165 + i * 0.0125], [0.09 * (i % 2 ? 1 : -1), 0.07, 0], [1.08, 1, 1.25]);
  if (st.chrono) {
    s.torus("m", 0xc89a3c, 0.0425, 0.0052, 0, 0, 0.07).torus("m", 0x7a828c, 0.0435, 0.0036, 0, 0, 0.094).cyl("m", 0x2a2f38, 0.0225, 0.0225, 0.011, 0, 0.043, 0.081, "y", 28).torus("m", 0xc89a3c, 0.0215, 0.0022, 0, 0.0495, 0.081, [Math.PI / 2, 0, 0]);
    s.cyl("o", 0x06161c, 0.019, 0.019, 0.002, 0, 0.0493, 0.081, "y", 24).box("e", 0xffffff, 0.0017, 0.0012, 0.014, 0, 0.0508, 0.076).box("e", 0xffffff, 0.0095, 0.0012, 0.0017, 0.004, 0.0508, 0.081);
    for (let i = 0; i < 12; i++) s.box("e", 0xffffff, 0.001, 0.001, 0.0024, Math.sin(i * 0.5236) * 0.0168, 0.0508, 0.081 + Math.cos(i * 0.5236) * 0.0168, [0, i * 0.5236, 0]);
  }
  return s.build(mats);
}

/** Bakes a posed hand onto an avatar's hand bone (fingers along -y in the bind pose). */
export function attachHand(b: SkinBuilder, side: -1 | 1, wrist: [number, number, number], st: HandStyle, pose: PoseName) {
  // side -1 is the anatomical right hand because the body faces +z
  const left = side > 0, bone = (side < 0 ? "handL" : "handR") as Bone, w: W = { [bone]: 1 }, p = POSES[pose] as HandPose, m = left ? -1 : 1;
  const X = left ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, -1, 0), Y = new THREE.Vector3(0, 0, 1), Z = X.clone().cross(Y);
  const toBone = new THREE.Matrix4().makeBasis(X, Y, Z).transpose();
  const root = new THREE.Matrix4().makeTranslation(...wrist).multiply(toBone).multiply(new THREE.Matrix4().makeTranslation(0, 0, -WRIST_Z));
  const put = (s: Shape, mat: THREE.Matrix4) => { for (const [slot, g] of s.bake()) b.raw(slot, null, g, w, mat); };
  put(palmShape(st, left), root);
  const chain = (at: [number, number, number], seg: number[], r: number, rot: [number, number, number][]) => {
    const mat = root.clone();
    seg.forEach((len, i) => {
      mat.multiply(new THREE.Matrix4().compose(new THREE.Vector3(...(i === 0 ? at : ([0, 0, -seg[i - 1]] as [number, number, number]))), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot[i], "YXZ")), new THREE.Vector3(1, 1, 1)));
      put(fingerShape(st, r, len, i), mat);
    });
  };
  BASE.forEach(([x, z], f) => chain([m * x, 0.001, z], SEG[f], RAD[f], [[-p.f[f][0], m * -(f - 1.5) * p.spread, 0], [-p.f[f][1], 0, 0], [-p.f[f][2], 0, 0]]));
  chain([m * THUMB.p[0], THUMB.p[1], THUMB.p[2]], THUMB.s, THUMB.r, [[p.t[0], m * (0.28 + p.t[1]), m * -0.4], [-p.t[3], 0, 0], [-p.t[3] * 0.85, 0, 0]]);
}
/** Rotation taking an avatar hand bone into the first-person hand's axes. */
export function handBasis(left: boolean) {
  const X = left ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, -1, 0), Y = new THREE.Vector3(0, 0, 1);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, X.clone().cross(Y)));
}
