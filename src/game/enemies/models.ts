import * as THREE from "three";
import type { EnemyId } from "../config";
import { Shape } from "../parts";
import { makeFoe } from "../characters/looks";
import { characterLight, surfaceMat } from "../textures";

export type BoneName = "hips" | "spine" | "head" | "jaw" | "armL" | "armR" | "foreL" | "foreR" | "legL" | "legR" | "shinL" | "shinR";
export type HumanId = Exclude<EnemyId, "drake" | "elder">;
export interface Dims { hip: number; torso: number; thigh: number; shin: number; upper: number; fore: number; shoulder: number; stance: number; head: number }
export interface Rig {
  root: THREE.Group;
  b: Record<BoneName, THREE.Object3D>;
  d: Dims;
  mats: THREE.MeshStandardMaterial[];
  eye: THREE.MeshBasicMaterial;
}
type Geo = Partial<Record<BoneName, Map<string, THREE.BufferGeometry>>>;
const cache = new Map<string, Geo>();

const DIMS: Record<HumanId, Dims> = {
  zombie: { hip: 0.96, torso: 0.48, thigh: 0.42, shin: 0.415, upper: 0.285, fore: 0.255, shoulder: 0.186, stance: 0.1, head: 0.16 },
  skeleton: { hip: 0.95, torso: 0.55, thigh: 0.46, shin: 0.46, upper: 0.31, fore: 0.3, shoulder: 0.21, stance: 0.1, head: 0.16 },
  archer: { hip: 0.95, torso: 0.55, thigh: 0.46, shin: 0.46, upper: 0.31, fore: 0.3, shoulder: 0.21, stance: 0.1, head: 0.16 },
  marauder: { hip: 0.96, torso: 0.48, thigh: 0.42, shin: 0.415, upper: 0.285, fore: 0.255, shoulder: 0.215, stance: 0.1, head: 0.17 },
  runner: { hip: 0.98, torso: 0.46, thigh: 0.48, shin: 0.5, upper: 0.3, fore: 0.36, shoulder: 0.21, stance: 0.1, head: 0.14 },
  stalker: { hip: 1.05, torso: 0.6, thigh: 0.52, shin: 0.52, upper: 0.36, fore: 0.36, shoulder: 0.27, stance: 0.12, head: 0.16 },
  brute: { hip: 1.2, torso: 0.98, thigh: 0.56, shin: 0.6, upper: 0.56, fore: 0.62, shoulder: 0.72, stance: 0.34, head: 0.22 },
};

const X90 = Math.PI / 2;

function skeleton(archer: boolean, d: Dims): Geo {
  const bone = archer ? 0xcbbfa6 : 0xe6dcc2, dark = 0x7a6c54, cloth = archer ? 0x4a1838 : 0x18364a, iron = 0x59626c;
  const S = () => new Shape(3);
  const long = (s: Shape, len: number, r: number) => s.capsule("b", bone, r, len * 0.84, 0, -len / 2, 0, [0, 0, 0], 8).ball("b", bone, r * 1.75, 0, -0.012, 0, [1, 0.9, 1.05], 9).ball("b", bone, r * 1.65, 0, -len + 0.01, 0, [1.1, 0.9, 1], 9);
  const hips = S().ball("b", bone, 0.062, 0, 0, -0.02);
  for (const k of [-1, 1]) hips.ball("b", bone, 0.085, k * 0.075, 0.02, 0, [0.85, 0.75, 0.45]).ball("b", dark, 0.03, k * 0.06, -0.035, 0.02);
  for (let i = 0; i < 5; i++) hips.box("c", cloth, 0.066, 0.26 + (i % 2) * 0.09, 0.012, -0.12 + i * 0.06, -0.16, 0.08, [-0.05, 0, 0.05 * (i - 2)], 0.004).box("c", cloth, 0.066, 0.3 - (i % 2) * 0.09, 0.012, -0.12 + i * 0.06, -0.16, -0.08, [0.05, 0, 0.05 * (i - 2)], 0.004);
  hips.torus("c", 0x3a2a1c, 0.125, 0.018, 0, 0.03, 0, [X90, 0, 0]);
  const spine = S();
  for (let i = 0; i < 8; i++) spine.box("b", i % 2 ? bone : dark, 0.052, 0.042, 0.052, 0, 0.05 + i * 0.066, -0.045 + Math.sin(i * 0.45) * 0.016, [0, 0, 0], 0.014);
  for (let i = 0; i < 5; i++) {
    const r = 0.142 - Math.abs(i - 2.2) * 0.012;
    for (const k of [-1, 1]) spine.torus("b", bone, r, 0.0115, k * 0.008, 0.25 + i * 0.056, 0, [X90 - 0.24, 0, k > 0 ? -1.35 : 1.35 + Math.PI - 2.65], 2.65);
  }
  spine.box("b", bone, 0.036, 0.23, 0.018, 0, 0.36, 0.142, [-0.12, 0, 0], 0.008);
  for (const k of [-1, 1]) spine.capsule("b", bone, 0.0125, 0.17, k * 0.1, 0.545, 0.03, [0, 0, X90 + k * 0.1], 6).box("b", bone, 0.09, 0.11, 0.016, k * 0.1, 0.46, -0.085, [0, 0, k * 0.2], 0.006);
  if (archer) spine.box("c", cloth, 0.34, 0.5, 0.025, 0, 0.3, -0.12, [0.08, 0, 0], 0.01).cyl("c", 0x3a2a1c, 0.05, 0.045, 0.42, 0.09, 0.36, -0.17, "y", 10).torus("c", cloth, 0.13, 0.045, 0, 0.55, 0, [X90, 0, 0]);
  else for (const k of [-1, 1]) spine.ball("m", iron, 0.095, k * 0.2, 0.545, 0, [1.1, 0.7, 1], 12).torus("m", 0x8a7440, 0.092, 0.01, k * 0.2, 0.525, 0, [X90, 0, 0]);
  const head = S().ball("b", bone, 0.125, 0, 0.145, -0.012, [0.9, 0.98, 1.08], 18).box("b", bone, 0.125, 0.08, 0.09, 0, 0.085, 0.06, [0, 0, 0], 0.03).box("b", bone, 0.16, 0.024, 0.04, 0, 0.158, 0.1, [0, 0, 0], 0.011);
  for (const k of [-1, 1]) head.ball("b", 0x080605, 0.034, k * 0.046, 0.123, 0.098, [1, 0.95, 0.6], 10).ball("e", 0xffffff, 0.017, k * 0.046, 0.123, 0.112, [1, 1, 1], 8).ball("b", bone, 0.028, k * 0.075, 0.075, 0.075, [1, 0.7, 1], 8);
  head.add(new THREE.ConeGeometry(0.017, 0.035, 3), "b", 0x080605, [0, 0.083, 0.106], [0, 0, 0]);
  for (let i = 0; i < 6; i++) head.box("b", 0xf0e6c8, 0.0135, 0.024, 0.012, -0.036 + i * 0.0145, 0.044, 0.1, [0, 0, 0], 0.003);
  if (archer) head.add(new THREE.SphereGeometry(0.17, 16, 10, 0, Math.PI * 2, 0, 1.75), "c", cloth, [0, 0.13, -0.035], [-0.45, 0, 0]);
  else {
    head.add(new THREE.SphereGeometry(0.142, 16, 9, 0, Math.PI * 2, 0, 1.35), "m", iron, [0, 0.155, -0.014]).torus("m", 0x8a7440, 0.137, 0.012, 0, 0.182, -0.014, [X90, 0, 0]);
    for (const k of [-1, 1]) head.add(new THREE.ConeGeometry(0.026, 0.17, 8), "b", dark, [k * 0.15, 0.255, -0.02], [0, 0, k * -0.75]);
    head.box("m", iron, 0.02, 0.09, 0.02, 0, 0.13, 0.128, [0, 0, 0], 0.005);
  }
  const jaw = S().box("b", bone, 0.09, 0.028, 0.085, 0, -0.024, 0.05, [0, 0, 0], 0.012);
  for (let i = 0; i < 6; i++) jaw.box("b", 0xf0e6c8, 0.012, 0.02, 0.01, -0.033 + i * 0.0132, -0.004, 0.09, [0, 0, 0], 0.003);
  const arm = long(S(), d.upper, 0.0185);
  const fore = (k: number) => {
    const s = S();
    for (const j of [-1, 1]) s.capsule("b", bone, 0.0125, d.fore * 0.82, j * 0.017, -d.fore / 2, 0, [0, 0, j * 0.02], 6);
    s.ball("b", bone, 0.03, 0, -d.fore - 0.01, 0, [1.1, 0.8, 0.7], 8);
    for (let i = 0; i < 4; i++) s.capsule("b", bone, 0.007, 0.05, -0.024 + i * 0.016, -d.fore - 0.06, 0.012, [-0.6, 0, 0], 5);
    const y = -d.fore - 0.05;
    if (!archer && k > 0) {
      s.box("m", 0xa8b4c0, 0.052, 0.012, 0.86, 0, y, 0.54, [0, 0, 0], 0.005).add(new THREE.ConeGeometry(0.037, 0.13, 4), "m", 0xa8b4c0, [0, y, 1.03], [X90, X90 / 2, 0], [1, 1, 0.24]);
      s.box("e", 0xffffff, 0.012, 0.016, 0.76, 0, y, 0.52, [0, 0, 0], 0.003).box("m", 0x8a7440, 0.21, 0.034, 0.036, 0, y, 0.09, [0, 0, 0], 0.01).cyl("c", 0x2a1c12, 0.016, 0.016, 0.16, 0, y, -0.01).ball("m", 0x8a7440, 0.027, 0, y, -0.1);
    }
    if (!archer && k < 0) {
      s.add(new THREE.CylinderGeometry(0.31, 0.31, 0.03, 26), "c", 0x5a3a24, [-0.06, y + 0.12, 0.05], [0, 0, X90]).torus("m", iron, 0.31, 0.022, -0.06, y + 0.12, 0.05, [0, X90, 0]).ball("m", iron, 0.085, -0.08, y + 0.12, 0.05, [0.6, 1, 1]);
      for (let i = 0; i < 6; i++) s.box("m", iron, 0.014, 0.2, 0.024, -0.082, y + 0.12 + Math.cos((i * Math.PI) / 3) * 0.18, 0.05 + Math.sin((i * Math.PI) / 3) * 0.18, [(i * Math.PI) / 3, 0, 0], 0.004);
    }
    if (archer && k < 0) {
      for (const j of [-1, 1]) for (let i = 0; i < 5; i++) { const a = 0.13 + i * 0.13; s.capsule("c", 0x3a2418, 0.019 - i * 0.0025, 0.11, 0, y + j * Math.sin(a) * 0.75, 0.1 + Math.cos(a) * 0.42 - 0.42, [j * (a + 0.12), 0, 0], 7); }
      s.capsule("e", 0xffffff, 0.0025, 0.98, 0, y, -0.02, [0, 0, 0], 4);
    }
    return s;
  };
  const leg = long(S(), d.thigh, 0.0235), shin = long(S(), d.shin, 0.0205).box("b", bone, 0.062, 0.032, 0.18, 0, -d.shin + 0.018, 0.055, [0.06, 0, 0], 0.012);
  if (!archer) shin.cyl("m", iron, 0.045, 0.036, 0.24, 0, -d.shin * 0.45, 0.004, "y", 10);
  return pack({ hips, spine, head, jaw, armL: arm, armR: arm, foreL: fore(-1), foreR: fore(1), legL: leg, legR: leg, shinL: shin, shinR: shin });
}

function mech(id: HumanId, d: Dims): Geo {
  const P = {
    runner: { a: 0xa07a1a, b: 0x1c1c20, w: 0.72, bulk: 0.68 },
    stalker: { a: 0x4a3a6a, b: 0x17151f, w: 0.84, bulk: 0.8 }, brute: { a: 0x6a2420, b: 0x26221f, w: 2.15, bulk: 1.95 },
  }[id as "runner" | "stalker" | "brute"];
  const S = () => new Shape(1.6), k = P.bulk, T = d.torso, big = id === "brute";
  const hips = S().box("m", P.b, 0.3 * P.w, 0.18 * k, 0.22 * k, 0, 0, 0).box("m", P.a, 0.16 * P.w, 0.2 * k, 0.05, 0, -0.03, 0.11 * k);
  const spine = S().cyl("m", P.b, 0.11 * k, 0.13 * k, T * 0.4, 0, T * 0.18, 0, "y", 12).box("m", P.a, 0.42 * P.w, T * 0.56, 0.28 * k, 0, T * 0.66, 0, [0.05, 0, 0], 0.05 * k).box("m", P.b, 0.32 * P.w, T * 0.4, 0.1, 0, T * 0.64, -0.18 * k, [0, 0, 0], 0.03);
  spine.cyl("e", 0xffffff, 0.045 * k, 0.045 * k, 0.03, 0, T * 0.7, 0.145 * k).torus("m", P.b, 0.058 * k, 0.014 * k, 0, T * 0.7, 0.15 * k);
  for (const s of [-1, 1]) {
    spine.box("m", P.a, 0.15 * P.w, 0.05 * k, 0.07, s * 0.11 * P.w, T * 0.5, 0.14 * k, [0, 0, s * 0.4]);
    spine.box("m", P.b, 0.02, T * 0.3, 0.04, s * 0.17 * P.w, T * 0.66, 0.145 * k).cyl("m", P.b, 0.03 * k, 0.03 * k, 0.24 * k, s * 0.09 * P.w, T * 0.95, -0.2 * k, "y", 10).cyl("e", 0xffffff, 0.022 * k, 0.022 * k, 0.012, s * 0.09 * P.w, T * 0.95 + 0.122 * k, -0.2 * k, "y", 10);
    if (big) for (let i = 0; i < 3; i++) spine.add(new THREE.ConeGeometry(0.05, 0.24, 6), "m", 0x9a9088, [s * (0.45 + i * 0.13), T * 0.98, -0.05], [0, 0, s * -0.4]);
  }
  const hs = d.head / 0.16;
  const head = S().box("m", P.a, 0.2 * hs, 0.2 * hs, 0.24 * hs, 0, 0.12 * hs, 0, [0, 0, 0], 0.05 * hs).box("m", P.b, 0.15 * hs, 0.08 * hs, 0.06 * hs, 0, 0.05 * hs, 0.11 * hs);
  if (id === "stalker") head.add(new THREE.ConeGeometry(0.13, 0.32, 8), "m", P.b, [0, 0.24, -0.05], [-0.35, 0, 0]).ball("e", 0xffffff, 0.034, 0, 0.13, 0.12).torus("m", P.b, 0.042, 0.012, 0, 0.13, 0.125);
  else if (id === "runner") { head.box("e", 0xffffff, 0.13, 0.016, 0.02, 0, 0.12, 0.105); for (const s of [-1, 1]) head.box("m", P.a, 0.014, 0.05, 0.24, s * 0.085, 0.2, -0.08, [0.4, s * 0.15, 0]); }
  else for (const s of [-1, 1]) { head.box("e", 0xffffff, 0.055 * hs, 0.02 * hs, 0.02, s * 0.048 * hs, 0.13 * hs, 0.12 * hs, [0, 0, s * 0.25]); if (big) head.add(new THREE.ConeGeometry(0.05, 0.34, 8), "m", 0x9a9088, [s * 0.19, 0.26, 0], [0, 0, s * -0.9]); }
  const jaw = S().box("m", P.b, 0.12 * hs, 0.04 * hs, 0.1 * hs, 0, 0, 0.06 * hs);
  const pad = (s: number) => {
    const g = S().ball("m", P.b, 0.075 * k, 0, 0, 0).capsule("m", P.b, 0.05 * k, d.upper * 0.66, 0, -d.upper / 2, 0).box("m", P.a, 0.17 * k, 0.15 * k, 0.21 * k, s * 0.045 * k, 0.03, 0, [0, 0, s * -0.3], 0.05 * k).box("e", 0xffffff, 0.012, 0.03 * k, 0.12 * k, s * 0.133 * k, 0.005, 0);
    return g;
  };
  const fore = (s: number) => {
    const g = S().ball("m", P.b, 0.056 * k, 0, 0, 0, [1, 1, 1], 10).box("m", P.a, 0.11 * k, d.fore * 0.74, 0.12 * k, 0, -d.fore * 0.46, 0, [0, 0, 0], 0.03 * k);
    if (id === "runner") for (const j of [-1, 0, 1]) g.box("m", 0xb8c0c8, 0.012, 0.36, 0.034, j * 0.03, -d.fore - 0.17, 0.04, [-0.32, 0, 0], 0.004);
    else if (id === "stalker" && s > 0) g.cyl("m", P.b, 0.07, 0.055, 0.46, 0, -d.fore - 0.08, 0.02, "y", 12).cyl("e", 0xffffff, 0.045, 0.045, 0.02, 0, -d.fore - 0.315, 0.02, "y", 12).torus("e", 0xffffff, 0.066, 0.008, 0, -d.fore - 0.05, 0.02, [X90, 0, 0]);
    else {
      g.box("m", P.b, 0.115 * k, 0.12 * k, 0.12 * k, 0, -d.fore - 0.04 * k, 0, [0, 0, 0], 0.03 * k);
      for (let i = 0; i < 3; i++) g.add(new THREE.ConeGeometry(0.018 * k, 0.07 * k, 6), "m", 0xa8a098, [(-0.035 + i * 0.035) * k, -d.fore - 0.06 * k, 0.08 * k], [X90, 0, 0]);
      if (big) g.torus("e", 0xffffff, 0.125, 0.014, 0, -d.fore * 0.75, 0, [X90, 0, 0]);
    }
    return g;
  };
  const leg = S().capsule("m", P.b, 0.07 * k, d.thigh * 0.62, 0, -d.thigh / 2, 0).box("m", P.a, 0.13 * k, d.thigh * 0.66, 0.1 * k, 0, -d.thigh * 0.45, 0.045 * k, [0, 0, 0], 0.03 * k);
  const shin = S().ball("m", P.a, 0.07 * k, 0, 0, 0.03 * k, [1, 1, 0.8], 10).box("m", P.a, 0.12 * k, d.shin * 0.74, 0.13 * k, 0, -d.shin * 0.48, 0.01, [0, 0, 0], 0.035 * k).box("m", P.b, 0.14 * k, 0.085 * k, 0.28 * k, 0, -d.shin + 0.04 * k, 0.05 * k, [0, 0, 0], 0.03 * k);
  return pack({ hips, spine, head, jaw, armL: pad(-1), armR: pad(1), foreL: fore(-1), foreR: fore(1), legL: leg, legR: leg, shinL: shin, shinR: shin });
}

function pack(p: Record<BoneName, Shape>): Geo {
  const done = new Map<Shape, Map<string, THREE.BufferGeometry>>(), out: Geo = {};
  for (const k of Object.keys(p) as BoneName[]) {
    let g = done.get(p[k]);
    if (!g) done.set(p[k], (g = p[k].bake()));
    out[k] = g;
  }
  return out;
}

export function makeRig(id: HumanId, color: string, scale = 1): Rig {
  const d = DIMS[id], key = id;
  if (id === "zombie" || id === "marauder") {
    const f = makeFoe(id, id === "zombie" ? Math.floor(Math.random() * 3) : 0, new THREE.Color(color).getHex());
    f.root.scale.setScalar(scale);
    return { root: f.root, b: f.b, d, mats: [f.mats.s, f.mats.f, f.mats.c, f.mats.l, f.mats.m, f.mats.h, f.mats.o], eye: f.mats.e };
  }
  let geo = cache.get(key);
  if (!geo) {
    geo = id === "skeleton" || id === "archer" ? skeleton(id === "archer", d) : mech(id, d);
    cache.set(key, geo);
  }
  const tint = 0.85 + Math.random() * 0.25, undead = id === "skeleton" || id === "archer";
  const body = surfaceMat("flesh", { vertexColors: true, rough: 0.95, bump: 0.9, color: new THREE.Color(tint * 1.7, tint * 1.7, tint * 1.65) });
  const cloth = surfaceMat("concrete", { vertexColors: true, rough: 1, bump: 0.8, side: THREE.DoubleSide, color: new THREE.Color(4.6, 4.6, 4.6) });
  const metal = surfaceMat("metal", { vertexColors: true, metal: 0.4, rough: 0.7, bump: 0.8, env: 1.3, color: new THREE.Color(3.6, 3.6, 3.6) });
  const eye = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(undead ? 3.4 : 3) });
  [body, cloth, metal].forEach(characterLight);
  const mats: Record<string, THREE.Material> = { b: body, c: cloth, m: metal, e: eye };
  const b = {} as Rig["b"];
  const bone = (n: BoneName, parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    for (const [slot, bg] of geo[n] ?? []) {
      const m = new THREE.Mesh(bg, mats[slot]);
      m.castShadow = slot !== "e";
      m.receiveShadow = slot !== "e";
      g.add(m);
    }
    parent.add(g);
    b[n] = g;
    return g;
  };
  const root = new THREE.Group();
  root.scale.setScalar(scale);
  const hips = bone("hips", root, 0, d.hip), spine = bone("spine", hips, 0, 0.06);
  const head = bone("head", spine, 0, d.torso + (id === "brute" ? -0.02 : 0.02), id === "brute" ? 0.16 : 0);
  bone("jaw", head, 0, 0.035, 0.02);
  const sy = d.torso - 0.02;
  const aL = bone("armL", spine, -d.shoulder, sy), aR = bone("armR", spine, d.shoulder, sy);
  bone("foreL", aL, 0, -d.upper);
  bone("foreR", aR, 0, -d.upper);
  const lL = bone("legL", hips, -d.stance, -0.03), lR = bone("legR", hips, d.stance, -0.03);
  bone("shinL", lL, 0, -d.thigh);
  bone("shinR", lR, 0, -d.thigh);
  return { root, b, d, mats: [body, cloth, metal], eye };
}

// ---------------------------------------------------------------------------
export interface DragonRig {
  root: THREE.Group;
  body: THREE.Group;
  neck: THREE.Group[];
  head: THREE.Group;
  jaw: THREE.Group;
  mouth: THREE.Object3D;
  tail: THREE.Group[];
  wings: { inner: THREE.Group; outer: THREE.Group; side: number }[];
  legs: { hip: THREE.Group; knee: THREE.Group }[];
  mats: THREE.MeshStandardMaterial[];
  glow: THREE.MeshBasicMaterial;
}

/** Flat membrane panel between finger bones, slightly scalloped on its trailing edge. */
function membrane(pts: [number, number][]) {
  const s = new THREE.Shape();
  s.moveTo(...pts[0]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    if (i >= 3) s.quadraticCurveTo((ax + bx) / 2 , (ay + by) / 2 + 0.22, bx, by);
    else s.lineTo(bx, by);
  }
  s.closePath();
  const g = new THREE.ShapeGeometry(s, 6);
  g.rotateX(X90);
  return g;
}

export function makeDragon(elder: boolean): DragonRig {
  const hide = surfaceMat("scales", { vertexColors: true, rough: 0.62, metal: 0.18, bump: 1.7, color: elder ? new THREE.Color(1.9, 1.7, 1.7) : new THREE.Color(2.5, 2.2, 2) });
  const horn = surfaceMat("flesh", { vertexColors: true, rough: 0.55, bump: 0.6 });
  const wing = surfaceMat("flesh", { vertexColors: true, rough: 0.7, bump: 1.2, side: THREE.DoubleSide, color: elder ? 0xb84a3a : 0xe07a3a });
  wing.emissive.set(elder ? 0x5a0c04 : 0x6a2404);
  wing.emissiveIntensity = 0.55;
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(elder ? 0xff3a10 : 0xff8a20).multiplyScalar(3) });
  [hide, horn, wing].forEach(characterLight);
  const mats: Record<string, THREE.Material> = { b: hide, h: horn, w: wing, e: glow };
  const main = elder ? 0x6a2a26 : 0xa04c28, belly = elder ? 0x9a6a4a : 0xe0b070, bone = elder ? 0x1e1816 : 0xd8c8a0;
  const S = () => new Shape(1.5);
  const G = (s: Shape, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const g = s.build(mats);
    g.position.set(x, y, z);
    g.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== glow) { o.castShadow = true; o.receiveShadow = true; } });
    parent.add(g);
    return g;
  };
  const root = new THREE.Group();
  const spike = (s: Shape, h: number, y: number, z: number, tilt = -0.6, x = 0) => s.add(new THREE.ConeGeometry(h * 0.28, h, 6), "h", bone, [x, y + h * 0.35, z], [tilt, 0, 0], [0.55, 1, 1]);
  // Body
  const bs = S().ball("b", main, 0.5, 0, 0, 0.12, [0.92, 0.95, 1.35], 22).ball("b", main, 0.4, 0, 0.02, -0.55, [0.85, 0.85, 1.3], 18).ball("b", belly, 0.44, 0, -0.12, 0.1, [0.78, 0.86, 1.42], 18);
  for (let i = 0; i < 7; i++) spike(bs, 0.27 - Math.abs(i - 2) * 0.022, 0.42 - Math.max(0, i - 3) * 0.05, 0.55 - i * 0.24);
  for (let i = 0; i < 4; i++) for (const k of [-1, 1]) bs.box("e", 0xffffff, 0.012, 0.12, 0.03, k * (0.435 - i * 0.015), -0.08, 0.35 - i * 0.2, [0.5, 0, k * 0.2], 0.005);
  for (const k of [-1, 1]) bs.ball("b", main, 0.23, k * 0.36, 0.17, 0.32, [1, 0.9, 1.25], 14);
  const body = G(bs, root, 0, 0, 0);
  // Neck
  const neck: THREE.Group[] = [];
  let par: THREE.Object3D = body;
  for (let i = 0; i < 6; i++) {
    const r = 0.25 - i * 0.021, s = S().ball("b", main, r, 0, 0, 0.1, [0.92, 1, 1.35], 14).ball("b", belly, r * 0.9, 0, -r * 0.24, 0.1, [0.8, 0.92, 1.35], 12);
    spike(s, 0.19 - i * 0.012, r * 0.75, 0.08);
    const g = G(s, par, 0, i === 0 ? 0.14 : 0, i === 0 ? 0.62 : 0.24);
    neck.push(g);
    par = g;
  }
  // Head
  const hs = S().ball("b", main, 0.19, 0, 0.03, 0.08, [0.95, 0.8, 1.2], 16).box("b", main, 0.22, 0.12, 0.42, 0, 0.01, 0.38, [0.06, 0, 0], 0.05).box("b", main, 0.18, 0.05, 0.3, 0, 0.09, 0.33, [0.12, 0, 0], 0.02);
  for (const k of [-1, 1]) {
    hs.add(new THREE.ConeGeometry(0.05, 0.46, 8), "h", bone, [k * 0.13, 0.2, -0.17], [-1.15, 0, k * -0.25]).add(new THREE.ConeGeometry(0.03, 0.24, 7), "h", bone, [k * 0.18, 0.06, -0.09], [-1.4, 0, k * -0.6]);
    hs.box("b", main, 0.04, 0.045, 0.2, k * 0.1, 0.105, 0.2, [0.1, k * 0.2, k * -0.3], 0.015).ball("e", 0xffffff, 0.032, k * 0.118, 0.065, 0.2, [0.6, 0.8, 1.2], 10).ball("b", 0x120a08, 0.017, k * 0.06, 0.055, 0.58, [1, 0.7, 1], 8);
    for (let i = 0; i < 6; i++) hs.add(new THREE.ConeGeometry(0.0135, 0.066 - (i % 2) * 0.02, 5), "h", 0xf0e6cc, [k * 0.095, -0.075, 0.56 - i * 0.06], [Math.PI, 0, 0]);
  }
  const head = G(hs, par, 0, 0.02, 0.26);
  const js = S().box("b", belly, 0.18, 0.055, 0.42, 0, -0.03, 0.22, [0, 0, 0], 0.025).box("e", 0xffffff, 0.11, 0.012, 0.3, 0, 0.004, 0.19, [0, 0, 0], 0.004);
  for (const k of [-1, 1]) for (let i = 0; i < 5; i++) js.add(new THREE.ConeGeometry(0.012, 0.055, 5), "h", 0xf0e6cc, [k * 0.078, 0.018, 0.4 - i * 0.065]);
  const jaw = G(js, head, 0, -0.07, 0.17);
  const mouth = new THREE.Object3D();
  mouth.position.set(0, -0.04, 0.68);
  head.add(mouth);
  // Tail
  const tail: THREE.Group[] = [];
  par = body;
  for (let i = 0; i < 9; i++) {
    const r = 0.25 * Math.pow(0.8, i) + 0.02, s = S().ball("b", main, r, 0, 0, -0.13, [0.95, 0.95, 1.7 + i * 0.1], 12);
    spike(s, 0.2 * Math.pow(0.88, i), r * 0.72, -0.1);
    if (i === 8) s.add(new THREE.ConeGeometry(0.15, 0.4, 4), "h", bone, [0, 0, -0.36], [-X90, X90 / 2, 0], [1, 1, 0.3]).box("e", 0xffffff, 0.02, 0.03, 0.2, 0, 0, -0.32);
    const g = G(s, par, 0, i === 0 ? 0.02 : 0, i === 0 ? -0.95 : -0.29);
    tail.push(g);
    par = g;
  }
  // Wings: shoulder panel and folding outer panel
  const wings = [-1, 1].map((side) => {
    const m = (p: [number, number][]) => membrane(p.map(([x, y]) => [x * side, y] as [number, number]));
    const inner = S().add(m([[0, 0.28], [1.15, 0.42], [1.3, -1.1], [0.62, -0.95], [0, -0.85]]), "w", 0xffffff);
    inner.add(new THREE.CylinderGeometry(0.055, 0.085, 1.18, 8), "b", main, [side * 0.58, 0, 0.35], [0, 0, X90]).ball("b", main, 0.08, side * 1.15, 0, 0.42);
    const out = S().add(m([[0, 0], [1.55, 0.05], [1.9, -0.55], [1.25, -0.95], [0.68, -1.4], [0.15, -1.52]]), "w", 0xffffff);
    const finger = (x: number, z: number) => { const len = Math.hypot(x, z); out.add(new THREE.CylinderGeometry(0.016, 0.042, len, 6).applyMatrix4(new THREE.Matrix4().makeRotationZ(-X90)), "b", main, [(side * x) / 2, 0.012, z / 2], [0, Math.atan2(-z, side * x), 0]); };
    finger(1.9, -0.55); finger(1.25, -0.95); finger(0.68, -1.4); finger(1.55, 0.05);
    out.add(new THREE.ConeGeometry(0.03, 0.22, 6), "h", bone, [0, 0.06, 0.12], [0.8, 0, 0]);
    const ig = G(inner, body, side * 0.32, 0.26, 0.2), og = G(out, ig, side * 1.15, 0, 0.42);
    return { inner: ig, outer: og, side };
  });
  // Legs
  const legs = [[-0.32, -0.2, 0.34], [0.32, -0.2, 0.34], [-0.28, -0.16, -0.6], [0.28, -0.16, -0.6]].map(([x, y, z], i) => {
    const back = i > 1, hip = G(S().capsule("b", main, back ? 0.13 : 0.1, 0.3, 0, -0.18, 0), body, x, y, z);
    const f = S().capsule("b", main, back ? 0.075 : 0.062, 0.26, 0, -0.17, 0).box("b", main, 0.15, 0.07, 0.2, 0, -0.35, 0.05, [0, 0, 0], 0.03);
    for (const k of [-1, 0, 1]) f.add(new THREE.ConeGeometry(0.022, 0.13, 6), "h", bone, [k * 0.055, -0.375, 0.2], [X90 + 0.35, 0, 0]);
    return { hip, knee: G(f, hip, 0, -0.38, 0) };
  });
  return { root, body, neck, head, jaw, mouth, tail, wings, legs, mats: [hide, horn, wing], glow };
}
