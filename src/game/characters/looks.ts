import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { HeroId } from "../config";
import { attachHand, type HandStyle, type PoseName } from "./hands";
import { SkinBuilder, bodyMats, instantiate, joints, ring, type Bone, type MatSet, type SkinGeo, type SkinRig, type W } from "./skin";

type V3 = [number, number, number];
const rb = (w: number, h: number, d: number, r = 0.008) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w * 0.45, h * 0.45, d * 0.45));
const cyl = (a: number, b: number, h: number, n = 20) => new THREE.CylinderGeometry(a, b, h, n);
const G = (v: number, c: number, s: number) => Math.exp(-(((v - c) / s) ** 2));
const HEAD_Y = 1.695;

export interface Body { shoulder: number; chest: number; waist: number; arm: number; leg: number; tall: number }
export const HERO_BODY: Record<HeroId, Body> = {
  kairo: { shoulder: 0.192, chest: 1, waist: 0.95, arm: 1, leg: 1, tall: 1.05 },
  ragna: { shoulder: 0.222, chest: 1.17, waist: 1.06, arm: 1.3, leg: 1.12, tall: 1.03 },
  noct: { shoulder: 0.184, chest: 0.95, waist: 0.9, arm: 0.95, leg: 0.95, tall: 1 },
  epoch: { shoulder: 0.19, chest: 1, waist: 0.96, arm: 1, leg: 1, tall: 1 },
};
export const HERO_HAND: Record<HeroId, HandStyle> = {
  kairo: { skin: 0xd6a088, glove: "none", gloveColor: 0x14171f, plate: 0x39424f, sleeve: 0x1a2136, cuff: 0x232c46, sleeveOn: true },
  ragna: { skin: 0xb67c5c, glove: "none", gloveColor: 0x120c0e, plate: 0x3a2024, sleeve: 0x1a1214, cuff: 0x1a1214, sleeveOn: false, marks: 0x150608, wrap: 0x2c2224 },
  noct: { skin: 0xcb9a80, glove: "full", gloveColor: 0x1b1822, plate: 0x4a3f66, sleeve: 0x17151f, cuff: 0x2a2140, sleeveOn: true },
  epoch: { skin: 0xa06c4a, glove: "half", gloveColor: 0x2b2f36, plate: 0xb08a3a, sleeve: 0x39414b, cuff: 0x22272e, sleeveOn: true, chrono: true },
};

// --- anatomy ---------------------------------------------------------------
const TORSO_W: [number, W][] = [[0.86, { hips: 1 }], [0.98, { hips: 1 }], [1.06, { hips: 0.45, spine: 0.55 }], [1.15, { spine: 1 }], [1.24, { spine: 0.6, chest: 0.4 }], [1.33, { chest: 1 }], [1.5, { chest: 1 }], [1.54, { chest: 0.5, neck: 0.5 }]];
function tw(y: number): W {
  for (let i = 0; i < TORSO_W.length - 1; i++) {
    const [a, wa] = TORSO_W[i], [b, wb] = TORSO_W[i + 1];
    if (y > b && i < TORSO_W.length - 2) continue;
    const t = THREE.MathUtils.clamp((y - a) / (b - a), 0, 1), o: W = {};
    for (const k of Object.keys(wa) as Bone[]) o[k] = (o[k] ?? 0) + wa[k]! * (1 - t);
    for (const k of Object.keys(wb) as Bone[]) o[k] = (o[k] ?? 0) + wb[k]! * t;
    return o;
  }
  return { chest: 1 };
}
/** Torso cross-sections; `off` pushes clothing away from the skin. */
function torso(B: Body, y0: number, y1: number, off: number) {
  const P: [number, number, number, number][] = [[0.88, 0.15, 0.104, -0.004], [0.96, 0.158 * B.waist ** 0.4, 0.108, -0.006], [1.04, 0.146 * B.waist, 0.098, 0], [1.12, 0.138 * B.waist, 0.094, 0.004], [1.2, 0.15 * (B.waist + B.chest) / 2, 0.102, 0.004], [1.29, 0.168 * B.chest, 0.114 * B.chest, 0.004], [1.37, 0.176 * B.chest, 0.117 * B.chest, 0.002], [1.425, 0.174 * B.chest, 0.108, -0.004], [1.458, 0.158 * B.chest, 0.094, -0.008], [1.49, 0.118 * B.chest, 0.077, -0.012], [1.52, 0.077, 0.064, -0.012], [1.55, 0.058, 0.056, -0.01]];
  const at = (y: number) => { let i = 0; while (i < P.length - 2 && y > P[i + 1][0]) i++; const a = P[i], b = P[i + 1], t = THREE.MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1); return [y, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]; };
  return [y0, ...P.map((p) => p[0]).filter((y) => y > y0 + 0.012 && y < y1 - 0.012), y1].map((y) => { const q = at(y); return ring(y, 0, q[3], q[1] + off, q[2] + off, tw(y), 2.45); });
}
const pecs = (a: number, y: number) => 0.075 * G(y, 1.345, 0.05) * (G(a, 1.05, 0.42) + G(a, 2.09, 0.42)) - 0.05 * G(y, 1.33, 0.07) * G(a, 1.571, 0.13) - 0.035 * G(y, 1.27, 0.018) * G(a, 1.571, 0.9) + 0.022 * Math.sin(y * 78) * G(a, 1.571, 0.42) * G(y, 1.13, 0.09) - 0.04 * G(a, 4.712, 0.13) * G(y, 1.28, 0.2) + 0.05 * G(y, 1.36, 0.08) * (G(a, 4.1, 0.4) + G(a, 5.3, 0.4));
function arm(k: number, B: Body, y0: number, y1: number, off: number) {
  const s = B.shoulder, A = k < 0 ? "armL" : "armR", F = k < 0 ? "foreL" : "foreR", H = k < 0 ? "handL" : "handR", m = B.arm;
  const P: [number, number, number, number, number, W][] = [
    [1.512, s * 0.74, 0.04, 0.046, -0.008, { chest: 0.85, [A]: 0.15 }], [1.485, s * 0.9, 0.056, 0.058, -0.006, { chest: 0.5, [A]: 0.5 }], [1.445, s * 1.0, 0.063 * m, 0.064 * m, 0, { [A]: 0.88, chest: 0.12 }], [1.39, s * 1.035, 0.058 * m, 0.061 * m, 0, { [A]: 1 }], [1.32, s * 1.03, 0.05 * m, 0.055 * m, 0.003, { [A]: 1 }], [1.24, s * 1.01, 0.044 * m, 0.047 * m, 0.002, { [A]: 0.95, [F]: 0.05 }], [1.18, s, 0.04 * m, 0.04 * m, 0, { [A]: 0.65, [F]: 0.35 }], [1.13, s, 0.0405 * m, 0.0395 * m, 0, { [A]: 0.2, [F]: 0.8 }], [1.08, s, 0.043 * m, 0.0415 * m, 0.002, { [F]: 1 }], [1.0, s, 0.0355 * m, 0.036 * m, 0, { [F]: 1 }], [0.93, s, 0.0268, 0.029, 0, { [F]: 0.95, [H]: 0.05 }], [0.89, s, 0.0225, 0.0275, 0, { [F]: 0.45, [H]: 0.55 }]];
  const at = (y: number) => { let i = 0; while (i < P.length - 2 && y < P[i + 1][0]) i++; const a = P[i], b = P[i + 1], t = THREE.MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1), w: W = {}; for (const q of Object.keys(a[5]) as Bone[]) w[q] = a[5][q]! * (1 - t); for (const q of Object.keys(b[5]) as Bone[]) w[q] = (w[q] ?? 0) + b[5][q]! * t; const f = (n: 1 | 2 | 3 | 4) => a[n] + (b[n] - a[n]) * t; return ring(y, k * f(1), f(4), f(2) + off, f(3) + off, w); };
  return [y1, ...P.map((p) => p[0]).filter((y) => y > y0 + 0.012 && y < y1 - 0.012), y0].map(at);
}
function leg(k: number, B: Body, y0: number, y1: number, off: number, loose = 0) {
  const L = k < 0 ? "legL" : "legR", S = k < 0 ? "shinL" : "shinR", F = k < 0 ? "footL" : "footR", m = B.leg;
  const P: [number, number, number, number, number, W][] = [
    [0.955, 0.074, 0.088, 0.1, -0.006, { hips: 0.8, [L]: 0.2 }], [0.89, 0.088, 0.09 * m, 0.1 * m, -0.004, { hips: 0.4, [L]: 0.6 }], [0.8, 0.097, 0.083 * m, 0.09 * m, 0, { [L]: 1 }], [0.68, 0.1, 0.071 * m, 0.077 * m, 0.003, { [L]: 1 }], [0.57, 0.1, 0.058 * m, 0.062 * m, 0.004, { [L]: 0.85, [S]: 0.15 }], [0.5, 0.1, 0.054 * m, 0.058 * m, 0.006, { [L]: 0.5, [S]: 0.5 }], [0.44, 0.1, 0.053 * m, 0.057 * m, -0.002, { [L]: 0.12, [S]: 0.88 }], [0.36, 0.1, 0.054 * m, 0.06 * m, -0.012, { [S]: 1 }], [0.24, 0.1, 0.042, 0.047, -0.008, { [S]: 1 }], [0.12, 0.1, 0.035, 0.04, -0.004, { [S]: 0.9, [F]: 0.1 }], [0.07, 0.1, 0.036, 0.042, 0, { [S]: 0.3, [F]: 0.7 }]];
  const at = (y: number) => { let i = 0; while (i < P.length - 2 && y < P[i + 1][0]) i++; const a = P[i], b = P[i + 1], t = THREE.MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1), w: W = {}; for (const q of Object.keys(a[5]) as Bone[]) w[q] = a[5][q]! * (1 - t); for (const q of Object.keys(b[5]) as Bone[]) w[q] = (w[q] ?? 0) + b[5][q]! * t; const f = (n: 1 | 2 | 3 | 4) => a[n] + (b[n] - a[n]) * t, ex = off + loose * G(y, 0.34, 0.24); return ring(y, k * f(1), f(4), f(2) + ex, f(3) + ex, w); };
  return [y1, ...P.map((p) => p[0]).filter((y) => y > y0 + 0.012 && y < y1 - 0.012), y0].map(at);
}
function boot(b: SkinBuilder, k: number, color: number, sole: number, trim: number, top: number, slot = "l") {
  const S = (k < 0 ? "shinL" : "shinR") as Bone, F = (k < 0 ? "footL" : "footR") as Bone, x = k * 0.1, w: W = { [F]: 1 };
  b.loft(slot, color, [ring(top + 0.006, x, -0.006, 0.056, 0.061, { [S]: 1 }), ring(top - 0.02, x, -0.007, 0.0535, 0.0585, { [S]: 1 }), ring(0.18, x, -0.004, 0.0455, 0.0525, { [S]: 0.95, [F]: 0.05 }), ring(0.12, x, 0, 0.045, 0.054, { [S]: 0.6, [F]: 0.4 }), ring(0.075, x, 0.004, 0.047, 0.062, w), ring(0.03, x, 0.006, 0.048, 0.07, w)], { seg: 22, fold: 0.012 });
  // Foot: lofted heel to toe
  const m = new THREE.Matrix4().makeTranslation(x, 0, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), fr = (z: number, h: number, rx: number, ry: number) => ring(z, 0, -h, rx, ry, w, 2.7);
  b.loft(slot, color, [fr(-0.082, 0.045, 0.014, 0.018), fr(-0.072, 0.05, 0.036, 0.034), fr(-0.03, 0.054, 0.042, 0.042), fr(0.03, 0.055, 0.043, 0.041), fr(0.09, 0.043, 0.047, 0.031), fr(0.14, 0.036, 0.046, 0.025), fr(0.172, 0.031, 0.034, 0.018), fr(0.183, 0.029, 0.014, 0.008)], { seg: 20, m });
  b.loft("l", sole, [fr(-0.088, 0.011, 0.018, 0.009), fr(-0.078, 0.011, 0.04, 0.011), fr(-0.02, 0.011, 0.044, 0.011), fr(0.03, 0.01, 0.044, 0.01), fr(0.1, 0.01, 0.051, 0.01), fr(0.155, 0.011, 0.045, 0.01), fr(0.187, 0.013, 0.02, 0.009)], { seg: 16, m });
  for (let i = 0; i < 5; i++) b.rigid("c", trim, rb(0.052, 0.005, 0.007), w, [x, 0.098 - i * 0.0085, 0.034 + i * 0.0185], [0.62, 0, 0]);
  b.rigid("l", trim, new THREE.TorusGeometry(0.0555, 0.0045, 6, 24), S, [x, top - 0.004, -0.006], [Math.PI / 2, 0, 0], [1, 1.07, 1]);
}

// --- face --------------------------------------------------------------------
export interface FaceLook { skin: number; iris: number; brow: number; lips: number; marks?: number; stubble?: number; browTilt: number; undead?: boolean; glowEye: boolean }
const warp = (s: number) => Math.PI * (0.5 * s + 0.5 * s * s * s);
function unwarp(az: number) { let s = az / 1.75; for (let i = 0; i < 6; i++) s -= (warp(s) - az) / (Math.PI * (0.5 + 1.5 * s * s)); return s; }
function headPoint(az: number, el: number, out: THREE.Vector3) {
  const sy = Math.sin(el), c = Math.cos(el), low = el < 0, ce = Math.pow(Math.max(0, c), low ? 0.62 : 0.86), front = Math.max(0, Math.cos(az));
  let x = Math.sin(az) * 0.0765 * Math.pow(Math.max(0, c), low ? 0.78 : 0.86), y = sy * 0.12, z = Math.cos(az) * (Math.cos(az) > 0 ? 0.092 : 0.103) * ce;
  // Jaw taper, temples and the back of the skull
  if (low) { const t = -sy; x *= 1 - 0.36 * Math.pow(t, 1.5) * (0.55 + 0.45 * front); if (z < 0) z *= 1 - 0.5 * t; }
  x *= 1 - 0.05 * G(y, 0.03, 0.02) * front;
  if (front > 0.05) {
    const f = Math.min(1, front * 2), ax = Math.abs(x);
    z += f * (0.0052 * G(ax, 0.027, 0.02) * G(y, 0.0185, 0.0075) - 0.0115 * G(ax, 0.0305, 0.0155) * G(y, -0.001, 0.0105)
      + 0.0125 * G(x, 0, 0.0075) * G(y, -0.013, 0.021) + 0.018 * G(x, 0, 0.0095) * G(y, -0.036, 0.0105) + 0.0065 * G(ax, 0.0115, 0.0055) * G(y, -0.041, 0.0058)
      - 0.0032 * G(x, 0, 0.018) * G(y, -0.0535, 0.005) + 0.0052 * G(x, 0, 0.019) * G(y, -0.0635, 0.0042) + 0.006 * G(x, 0, 0.0165) * G(y, -0.0728, 0.0046) - 0.0034 * G(x, 0, 0.022) * G(y, -0.0683, 0.0019)
      - 0.003 * G(x, 0, 0.018) * G(y, -0.083, 0.005) + 0.0068 * G(x, 0, 0.0185) * G(y, -0.1, 0.013) + 0.0034 * G(ax, 0.045, 0.016) * G(y, -0.02, 0.013) - 0.003 * G(ax, 0.046, 0.013) * G(y, -0.056, 0.02));
  }
  return out.set(x, y, z);
}
function facePaint(L: FaceLook) {
  const N = 1024, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!, hex = (h: number, a = 1) => `rgba(${(h >> 16) & 255},${(h >> 8) & 255},${h & 255},${a})`;
  g.fillStyle = hex(L.skin);
  g.fillRect(0, 0, N, N);
  // Face coordinates in metres (x right, y up) to texture pixels
  const P = (x: number, y: number): [number, number] => { const el = Math.asin(THREE.MathUtils.clamp(y / 0.12, -0.999, 0.999)), rx = 0.0765 * Math.pow(Math.cos(el), el < 0 ? 0.78 : 0.86) * (el < 0 ? 1 - 0.36 * Math.pow(-Math.sin(el), 1.5) : 1); return [((unwarp(Math.asin(THREE.MathUtils.clamp(x / rx, -0.98, 0.98))) + 1) / 2) * N, (0.5 - el / Math.PI) * N]; };
  const soft = (x: number, y: number, r: number, col: string, sx = 1) => { const [px, py] = P(x, y); g.save(); g.translate(px, py); g.scale(sx, 1); const q = g.createRadialGradient(0, 0, 0, 0, 0, r); q.addColorStop(0, col); q.addColorStop(1, col.replace(/[\d.]+\)$/, "0)")); g.fillStyle = q; g.fillRect(-r, -r, r * 2, r * 2); g.restore(); };
  for (let i = 0; i < 5000; i++) { g.fillStyle = Math.random() > 0.5 ? "rgba(90,30,20,.05)" : "rgba(255,240,230,.05)"; g.fillRect(Math.random() * N, Math.random() * N, 2, 2); }
  const line = (pts: [number, number][], w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath(); pts.forEach((p, i) => { const q = P(...p); if (i) g.lineTo(...q); else g.moveTo(...q); }); g.stroke(); };
  for (const s of [-1, 1]) {
    soft(s * 0.031, 0, 46, "rgba(70,30,30,.34)", 1.5);
    soft(s * 0.045, -0.03, 60, "rgba(200,80,70,.16)", 1.2);
    soft(s * 0.012, -0.043, 14, "rgba(60,20,18,.4)");
    // Eyebrow: many short strokes
    if (!L.undead) for (let i = 0; i < 60; i++) { const t = i / 60, x = 0.0125 + t * 0.034, y = 0.0165 + Math.sin(t * 2.4) * 0.0045 + L.browTilt * (t - 0.35), h = 0.0032 * (1 - t * 0.6); line([[s * x, y - h], [s * (x + 0.0028), y + h * 0.7]], 3, hex(L.brow, 0.75)); }
    line([[s * 0.0185, 0.0015], [s * 0.026, 0.0078], [s * 0.035, 0.0082], [s * 0.0445, 0.002]], 4, "rgba(20,10,10,.75)");
  }
  soft(0, -0.036, 26, "rgba(200,80,60,.16)");
  // Lips
  g.fillStyle = hex(L.lips, 0.8);
  g.beginPath();
  ([[-0.0235, -0.0683], [-0.012, -0.0628], [-0.004, -0.0608], [0, -0.0622], [0.004, -0.0608], [0.012, -0.0628], [0.0235, -0.0683], [0.013, -0.0757], [0, -0.0778], [-0.013, -0.0757]] as [number, number][]).forEach((p, i) => { const q = P(...p); if (i) g.lineTo(...q); else g.moveTo(...q); });
  g.fill();
  line([[-0.0235, -0.0683], [-0.008, -0.0678], [0, -0.0686], [0.008, -0.0678], [0.0235, -0.0683]], 3, "rgba(50,10,12,.8)");
  if (L.stubble) for (let i = 0; i < 5200; i++) { const x = (Math.random() - 0.5) * 0.125, y = -0.05 - Math.random() * 0.066; if (Math.abs(x) < 0.02 && y > -0.079 && y < -0.059) continue; const q = P(x, y); g.fillStyle = `rgba(30,18,14,${L.stubble * (0.3 + Math.random() * 0.5)})`; g.fillRect(q[0], q[1], 1.8, 2.6); }
  if (L.marks !== undefined) {
    const m = hex(L.marks, 0.95);
    for (const s of [-1, 1]) {
      line([[s * 0.017, -0.0135], [s * 0.03, -0.0175], [s * 0.047, -0.013]], 8, m);
      line([[s * 0.02, -0.0215], [s * 0.034, -0.0255], [s * 0.052, -0.019]], 6, m);
      line([[s * 0.058, -0.03], [s * 0.05, -0.054], [s * 0.034, -0.088]], 9, m);
      line([[s * 0.05, -0.033], [s * 0.04, -0.055], [s * 0.03, -0.078]], 5, m);
      line([[s * 0.0125, 0.034], [s * 0.021, 0.05], [s * 0.014, 0.066]], 9, m);
      line([[s * 0.033, 0.034], [s * 0.043, 0.045], [s * 0.05, 0.042]], 7, m);
    }
    line([[0, 0.028], [0, 0.06]], 10, m);
    line([[0, -0.034], [0, -0.012]], 6, m);
    line([[-0.012, -0.095], [0, -0.108], [0.012, -0.095]], 8, m);
  }
  if (L.undead) for (let i = 0; i < 40; i++) soft((Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.2, 12 + Math.random() * 40, ["rgba(60,30,50,.35)", "rgba(40,50,24,.35)", "rgba(90,30,24,.4)"][i % 3]);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function head(b: SkinBuilder, L: FaceLook, hero: boolean) {
  const U = hero ? 84 : 40, Vn = hero ? 68 : 32, pos: number[] = [], uv: number[] = [], idx: number[] = [], p = new THREE.Vector3();
  for (let j = 0; j <= Vn; j++) for (let i = 0; i <= U; i++) { headPoint(warp((i / U) * 2 - 1), (0.5 - j / Vn) * Math.PI, p); pos.push(p.x, p.y, p.z); uv.push(i / U, 1 - j / Vn); }
  for (let j = 0; j < Vn; j++) for (let i = 0; i < U; i++) { const q = j * (U + 1) + i; idx.push(q, q + U + 1, q + 1, q + 1, q + U + 1, q + U + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.rigid("f", 0xffffff, g, "head", [0, HEAD_Y, 0]);
  const n = hero ? 20 : 10, E = 0.0122;
  for (const s of [-1, 1]) {
    const at: V3 = [s * 0.0305, HEAD_Y - 0.0012, 0.0702], lid = new THREE.Color(L.skin).multiply(new THREE.Color(0.8, 0.7, 0.68)).getHex();
    b.rigid("o", L.undead ? 0xd8d8a8 : 0xf4f1ee, new THREE.SphereGeometry(E, n, n), "head", at);
    const cap = (r: number, th: number, slot: string, col: number) => b.rigid(slot, col, new THREE.SphereGeometry(r, n, 6, 0, 6.2832, 0, th), "head", at, [Math.PI / 2, 0, -s * 0.05]);
    cap(E * 1.012, 0.52, L.glowEye ? "e" : "o", L.iris);
    if (!L.undead) { cap(E * 1.022, 0.22, "o", 0x08080a); }
    // Lids and lash line
    const up = L.undead ? 0.95 : 1.14;
    b.rigid("s", lid, new THREE.SphereGeometry(E * 1.13, n, 10, 0, 6.2832, 0, up), "head", at, [0.3, 0, s * -0.1]);
    b.rigid("s", lid, new THREE.SphereGeometry(E * 1.1, n, 8, 0, 6.2832, 0, 0.92), "head", at, [Math.PI - 0.32, 0, 0]);
    if (hero) b.rigid("h", 0x140c0c, new THREE.TorusGeometry(E * 1.13 * Math.sin(up), 0.0009, 5, 24), "head", [at[0], at[1] + E * 1.13 * Math.cos(up) * Math.cos(0.3), at[2] + E * 1.13 * Math.cos(up) * Math.sin(0.3)], [Math.PI / 2 + 0.3, 0, 0]);
    // Ear
    b.rigid("s", L.skin, new THREE.SphereGeometry(0.0175, 12, 10), "head", [s * 0.0755, HEAD_Y - 0.008, -0.008], [0, s * 0.35, s * 0.08], [0.32, 1.45, 0.92]);
    b.rigid("s", new THREE.Color(L.skin).multiplyScalar(0.72).getHex(), new THREE.SphereGeometry(0.0095, 10, 8), "head", [s * 0.0795, HEAD_Y - 0.006, -0.004], [0, s * 0.35, 0], [0.3, 1.5, 0.8]);
  }
  b.loft("s", L.skin, [ring(1.47, 0, -0.014, 0.066, 0.058, { chest: 0.7, neck: 0.3 }), ring(1.515, 0, -0.014, 0.05, 0.05, { neck: 0.9, chest: 0.1 }), ring(1.57, 0, -0.013, 0.0455, 0.049, { neck: 0.6, head: 0.4 }), ring(1.62, 0, -0.012, 0.047, 0.053, { head: 1 })], { seg: 22, cap: false, bulge: (a, y) => 0.05 * G(y, 1.55, 0.05) * (G(a, 1.1, 0.25) + G(a, 2.04, 0.25)) + 0.04 * G(y, 1.545, 0.014) * G(a, 1.571, 0.18) });
}

// --- hair --------------------------------------------------------------------
/** A lock of hair: flattened tapering strand along a bend. */
function lock(len: number, wd: number, bend: number, twist: number) {
  const n = 7, seg = 6, pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, r = wd * Math.pow(1 - t, 0.72) * (0.75 + 0.55 * Math.sin(Math.min(1, t * 2.2) * 1.57)), a = bend * t, y = len * t * (1 - 0.18 * Math.abs(bend) * t), z = len * bend * 0.5 * t * t;
    for (let j = 0; j < seg; j++) { const q = (j / seg) * 6.283 + twist * t; pos.push(Math.cos(q) * r, y - Math.sin(q) * r * 0.42 * Math.sin(a), z + Math.sin(q) * r * 0.42 * Math.cos(a)); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); idx.push(a, a + seg, b, b, a + seg, b + seg); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
interface HairOpt { root: number; tip: number; count: number; len: number; width: number; line: number; side: number; back: number; flow: (d: THREE.Vector3) => THREE.Vector3; vary?: number; bend?: number; seed: number }
function hair(b: SkinBuilder, o: HairOpt) {
  let sd = o.seed;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const limit = (az: number) => { const a = Math.abs(az); return a < 0.8 ? o.line - 0.12 * Math.cos(a * 4) : a < 1.75 ? THREE.MathUtils.lerp(o.line, o.side, (a - 0.8) / 0.95) : THREE.MathUtils.lerp(o.side, o.back, (a - 1.75) / 1.4); };
  // Scalp shell under the locks
  const U = 48, V = 26, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= V; j++) for (let i = 0; i <= U; i++) { const az = (i / U) * 6.2832 - Math.PI, el = 1.5708 + (limit(az) - 1.5708) * (j / V); headPoint(az, el, p).multiplyScalar(1.045); pos.push(p.x, p.y + 0.002, p.z - 0.001); }
  for (let j = 0; j < V; j++) for (let i = 0; i < U; i++) { const q = j * (U + 1) + i; idx.push(q, q + U + 1, q + 1, q + 1, q + U + 1, q + U + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.rigid("h", o.root, g, "head", [0, HEAD_Y, 0]);
  const cr = new THREE.Color(o.root), ct = new THREE.Color(o.tip), c = new THREE.Color();
  for (let i = 0; i < o.count; i++) {
    const t = (i + 0.5) / o.count, az = ((i * 2.39996) % 6.2832) - Math.PI, lo = limit(az), el = Math.asin(1 - t * (1 - Math.sin(lo + 0.05)));
    headPoint(az, el, p);
    const d = p.clone().normalize(), dir = o.flow(d).normalize(), len = o.len * (1 - (o.vary ?? 0.3) + rnd() * (o.vary ?? 0.3) * 2);
    const l = lock(len, o.width * (0.8 + rnd() * 0.5), (o.bend ?? 0.6) * (rnd() - 0.25), (rnd() - 0.5) * 1.2), n = l.attributes.position.count, col = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { c.copy(cr).lerp(ct, Math.floor(k / 6) / 7).multiplyScalar(0.86 + rnd() * 0.06 + (i % 5) * 0.05); col.set([c.r, c.g, c.b], k * 3); }
    l.setAttribute("color", new THREE.BufferAttribute(col, 3));
    dir.x += (rnd() - 0.5) * 0.3; dir.y += (rnd() - 0.5) * 0.2; dir.z += (rnd() - 0.5) * 0.3;
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
    b.raw("h", null, l, { head: 1 }, new THREE.Matrix4().compose(p.multiplyScalar(0.99).add(new THREE.Vector3(0, HEAD_Y, 0)), q, new THREE.Vector3(1, 1, 1)));
  }
}

// --- outfits -------------------------------------------------------------------
function belt(b: SkinBuilder, y: number, color: number, buckle: number, B: Body, off = 0.02) {
  const r = torso(B, y - 0.022, y + 0.022, off);
  b.loft("l", color, r, { seg: 36, gap: 0.01 });
  b.rigid("m", buckle, rb(0.05, 0.036, 0.012, 0.004), tw(y), [0, y, r[0].z + r[0].rz + 0.002]).rigid("l", 0x0a0a0c, rb(0.034, 0.02, 0.014, 0.003), tw(y), [0, y, r[0].z + r[0].rz + 0.003]);
}
function collar(b: SkinBuilder, color: number, h: number, flare: number, open: number, slot = "c") {
  const w: W = { chest: 0.55, neck: 0.45 }, a: [number, number] = [Math.PI / 2 + open, Math.PI / 2 + Math.PI * 2 - open];
  for (const o of [0, -0.0055]) b.loft(slot, o ? new THREE.Color(color).multiplyScalar(0.7).getHex() : color, [ring(1.478, 0, -0.012, 0.088 + o, 0.078 + o, { chest: 1 }), ring(1.51, 0, -0.01, 0.075 + o, 0.071 + o, w), ring(1.51 + h * 0.55, 0, -0.006, 0.071 + flare * 0.4 + o, 0.072 + flare * 0.4 + o, w), ring(1.51 + h, 0, -0.004, 0.074 + flare + o, 0.076 + flare + o, w)], { seg: 36, arc: a, gap: 0.01, fold: 0.006 });
}
const HERO_GEO: Record<HeroId, (b: SkinBuilder, pose: PoseName) => void> = {
  // Tall, spiky white hair, high-collar midnight uniform with cyan spatial piping
  kairo(b, pose) {
    const B = HERO_BODY.kairo, navy = 0x1a2136, deep = 0x10141f, trim = 0x2c3858;
    b.loft("c", navy, torso(B, 0.86, 1.53, 0.017), { seg: 40, fold: 0.013, bulge: (a, y) => pecs(a, y) * 0.55 });
    b.loft("c", trim, torso(B, 0.852, 0.872, 0.021), { seg: 40, gap: 0.008 });
    collar(b, navy, 0.082, 0.012, 0.16);
    b.loft("e", 0xffffff, torso(B, 0.9, 1.47, 0.0195).map((r) => ({ ...r })), { arc: [Math.PI / 2 - 0.022, Math.PI / 2 + 0.022], seg: 7, bulge: (a, y) => pecs(a, y) * 0.55 + 0.012 });
    // Asymmetric chest panel and shoulder yoke
    b.loft("c", trim, torso(B, 1.18, 1.49, 0.021), { arc: [Math.PI / 2 + 0.06, Math.PI / 2 + 1.05], seg: 18, bulge: (a, y) => pecs(a, y) * 0.55 });
    for (const k of [-1, 1]) {
      b.loft("c", navy, arm(k, B, 0.905, 1.512, 0.0125), { seg: 26, fold: 0.03 });
      b.loft("c", trim, arm(k, B, 0.902, 0.945, 0.0165), { seg: 26, gap: 0.01 });
      b.loft("e", 0xffffff, arm(k, B, 0.952, 0.957, 0.0162), { seg: 26, gap: 0.004 });
      b.loft("c", deep, leg(k, B, 0.2, 0.955, 0.014, 0.02), { seg: 28, fold: 0.035 });
      b.rigid("e", 0xffffff, rb(0.004, 0.17, 0.004, 0.001), { chest: 0.4, [k < 0 ? "armL" : "armR"]: 0.6 } as W, [k * (B.shoulder + 0.012), 1.476, 0.0], [Math.PI / 2, 0, 0], [1, 0.5, 1]);
      boot(b, k, 0x15181f, 0x08090c, 0x2c3858, 0.27);
      b.loft("e", 0xffffff, leg(k, B, 0.285, 0.29, 0.034), { seg: 24, gap: 0.004 });
    }
    belt(b, 0.985, 0x0d0f14, 0x8fb4c8, B, 0.024);
    head(b, { ...FACES.kairo }, true);
    hair(b, { root: 0xc8d4e4, tip: 0xffffff, count: 190, len: 0.098, width: 0.0102, line: 0.47, side: 0.06, back: -0.42, seed: 77, vary: 0.32, bend: 0.5, flow: (d) => new THREE.Vector3(d.x * 1.15, 0.75 + d.y * 0.85, d.z * 0.85 + 0.16) });
    for (const k of [-1, 1]) attachHand(b, k as -1 | 1, [k * B.shoulder, 0.9, 0], HERO_HAND.kairo, pose);
  },
  // Broad, bare-armed and marked, layered dark wrap robe with a crimson sash
  ragna(b, pose) {
    const B = HERO_BODY.ragna, skin = HERO_HAND.ragna.skin, ink = 0x150608, dark = 0x1a1214, robe = 0x241619, crim = 0x7e0f1c;
    b.loft("s", skin, torso(B, 0.94, 1.54, 0), { seg: 48, gap: 0.012, bulge: (a, y) => pecs(a, y) * 1.25 });
    // Open robe: two overlapping fronts that leave the chest bare
    b.loft("c", robe, torso(B, 0.87, 1.5, 0.016), { arc: [Math.PI / 2 + 0.52, Math.PI / 2 + 6.2832 - 0.52], seg: 44, fold: 0.018 });
    for (const k of [-1, 1]) for (let i = 0; i < 12; i++) { const t = i / 11, y = 1.485 - t * 0.43; b.rigid("c", i % 6 === 5 ? crim : 0x3a2024, rb(0.034, 0.05, 0.012, 0.004), tw(y), [k * (0.074 + 0.045 * Math.sin(t * 2.2) - t * 0.038), y, 0.082 + 0.052 * Math.sin(Math.min(1, t * 1.7) * 1.4)], [-0.35 + t * 0.55, k * 0.55, k * (0.32 - t * 0.55)]); }
    // Chest and shoulder markings
    for (const k of [-1, 1]) {
      const A = (k < 0 ? "armL" : "armR") as Bone;
      b.loft("s", skin, arm(k, B, 0.89, 1.512, 0), { seg: 28, bulge: (a, y) => 0.09 * G(y, 1.33, 0.05) * G(a, 1.571, 0.7) + 0.07 * G(y, 1.31, 0.06) * G(a, 4.71, 0.7) + 0.05 * G(y, 1.07, 0.04) - 0.03 * G(y, 1.395, 0.012) });
      for (const y of [1.375, 1.352]) b.loft("l", ink, arm(k, B, y - 0.006, y + 0.006, 0.0016), { seg: 28, gap: 0.004, cap: false, bulge: () => 0.012 });
      for (const y of [0.95, 0.932]) b.loft("l", ink, arm(k, B, y - 0.004, y + 0.004, 0.0016), { seg: 28, gap: 0.004, cap: false });
      for (let i = 0; i < 8; i++) b.loft("c", i % 3 === 1 ? crim : 0x2c2224, arm(k, B, 0.99 + i * 0.0125, 1.0035 + i * 0.0125, 0.0055 + (i % 2) * 0.0015), { seg: 24, gap: 0.004, cap: false });
      b.rigid("l", ink, new THREE.TorusGeometry(0.052, 0.0032, 6, 26, 4.2), { chest: 0.7, [A]: 0.3 } as W, [k * 0.112, 1.4, 0.118], [-0.28, k * 0.5, k * 0.6], [1, 1, 0.4]);
      // Wide layered trousers bound at the shin
      b.loft("c", dark, leg(k, B, 0.23, 0.955, 0.024, 0.044), { seg: 30, fold: 0.04 });
      for (let i = 0; i < 5; i++) b.loft("c", i === 2 ? crim : 0x2c2224, leg(k, B, 0.15 + i * 0.027, 0.18 + i * 0.027, 0.012 + (i % 2) * 0.002), { seg: 24, gap: 0.01, cap: false });
      boot(b, k, 0x161012, 0x090607, 0x7e0f1c, 0.17);
    }
    b.loft("c", crim, torso(B, 0.95, 1.055, 0.026), { seg: 40, fold: 0.02 });
    b.loft("l", 0x120c0e, torso(B, 0.985, 1.005, 0.034), { seg: 40, gap: 0.008 });
    b.rigid("c", crim, new THREE.SphereGeometry(0.034, 14, 10), "hips", [0.1, 1.0, 0.115], [0, 0, 0.3], [1.2, 0.8, 0.6]);
    // Sash tails and hip panels
    for (const [x, l, c] of [[0.082, 0.4, crim], [0.122, 0.3, 0x5a0a14]] as const) b.loft("c", c, [ring(1.0, x, 0.122, 0.02, 0.004, { hips: 1 }), ring(1.0 - l * 0.5, x + 0.012, 0.145, 0.03, 0.004, { hips: 0.5, coatR: 0.5 }), ring(1.0 - l, x + 0.02, 0.15, 0.036, 0.004, { coatR: 1 })], { seg: 10, fold: 0.04 });
    b.loft("c", robe, [ring(0.97, 0, -0.005, 0.186, 0.142, { hips: 1 }), ring(0.8, 0, -0.012, 0.205, 0.165, { hips: 0.55, coatL: 0.225, coatR: 0.225 }), ring(0.6, 0, -0.02, 0.228, 0.19, { coatL: 0.5, coatR: 0.5 })], { arc: [Math.PI / 2 + 0.85, Math.PI / 2 + 6.2832 - 0.85], seg: 40, fold: 0.03 });
    head(b, { ...FACES.ragna }, true);
    hair(b, { root: 0x1c0a0e, tip: 0x6e1826, count: 180, len: 0.066, width: 0.0088, line: 0.52, side: 0.18, back: -0.22, seed: 31, vary: 0.28, bend: 0.8, flow: (d) => new THREE.Vector3(d.x * 0.85, 0.85 + d.y * 0.55, d.z * 0.6 - 0.62) });
    for (const k of [-1, 1]) attachHand(b, k as -1 | 1, [k * B.shoulder, 0.9, 0], HERO_HAND.ragna, pose);
  },
  // Lean silhouette in a long tailored coat over tactical layers
  noct(b, pose) {
    const B = HERO_BODY.noct, coat = 0x17151f, lining = 0x3a2468, shirt = 0x0d0c12;
    b.loft("c", shirt, torso(B, 0.88, 1.53, 0.009), { seg: 36, fold: 0.008, bulge: (a, y) => pecs(a, y) * 0.6 });
    for (let i = 0; i < 4; i++) b.rigid("l", 0x24202e, rb(0.15, 0.016, 0.01, 0.004), tw(1.1 + i * 0.062), [0, 1.1 + i * 0.062, 0.106 + i * 0.006], [0, 0, 0.16 * (i % 2 ? -1 : 1)]);
    const open: [number, number] = [Math.PI / 2 + 0.4, Math.PI / 2 + 6.2832 - 0.4];
    b.loft("c", coat, torso(B, 0.93, 1.5, 0.026), { arc: open, seg: 44, fold: 0.014 });
    b.loft("c", lining, torso(B, 0.93, 1.5, 0.0215), { arc: open, seg: 40 });
    const tail = (o: number, y0: number): Parameters<SkinBuilder["loft"]>[2] => [ring(0.985, 0, -0.004, 0.17 + o, 0.128 + o, { hips: 1 }), ring(0.85, 0, -0.01, 0.188 + o, 0.15 + o, { hips: 0.6, coatL: 0.2, coatR: 0.2 }), ring(0.62, 0, -0.022, 0.22 + o, 0.185 + o, { coatL: 0.5, coatR: 0.5 }), ring(y0, 0, -0.035, 0.262 + o, 0.222 + o, { coatL: 0.5, coatR: 0.5 })];
    // Each half of the skirt follows its own bone so the coat swings with the stride
    for (const k of [-1, 1]) {
      const C = (k < 0 ? "coatL" : "coatR") as Bone, fix = (r: ReturnType<typeof ring>[]) => r.map((q) => ({ ...q, w: (q.w.coatL ? { hips: q.w.hips ?? 0, [C]: 1 - (q.w.hips ?? 0) } : q.w) as W }));
      const arc: [number, number] = k < 0 ? [Math.PI / 2 + 0.4, Math.PI * 1.5 - 0.03] : [Math.PI * 1.5 + 0.03, Math.PI * 2.5 - 0.4];
      b.loft("c", coat, fix(tail(0.004, 0.36)), { arc, seg: 24, fold: 0.024 });
      b.loft("c", lining, fix(tail(-0.0015, 0.365)), { arc, seg: 22, fold: 0.024 });
      b.loft("e", 0xffffff, fix(tail(0.0065, 0.36)).slice(-2).map((r, i) => (i ? r : { ...r, y: 0.372, rx: 0.2645, rz: 0.2245, z: -0.0345 })), { arc, seg: 24, gap: 0.004, fold: 0.024 });
      // Broad lapel
      for (let i = 0; i < 10; i++) { const t = i / 9, y = 1.485 - t * 0.33; b.rigid("l", 0x241f33, rb(0.05 - t * 0.02, 0.042, 0.009, 0.003), tw(y), [k * (0.062 + 0.024 * Math.sin(t * 2.6)), y, 0.088 + 0.044 * Math.sin(Math.min(1, t * 1.8) * 1.4)], [-0.3 + t * 0.42, k * 0.42, k * (0.3 - t * 0.25)]); }
      b.loft("c", coat, arm(k, B, 0.91, 1.512, 0.0155), { seg: 26, fold: 0.03 });
      b.loft("l", 0x2a2140, arm(k, B, 0.905, 0.965, 0.0205), { seg: 24, gap: 0.012 });
      b.loft("e", 0xffffff, arm(k, B, 0.972, 0.976, 0.0195), { seg: 24, gap: 0.004 });
      // Layered shoulder guard
      for (let i = 0; i < 3; i++) b.rigid("m", [0x2c2838, 0x37314a, 0x453b60][i], new THREE.SphereGeometry(0.076 - i * 0.004, 18, 8, 0, 6.2832, 0, 1.15), { chest: 0.45, [k < 0 ? "armL" : "armR"]: 0.55 } as W, [k * (B.shoulder - 0.006 + i * 0.013), 1.425 + i * 0.011 - i * 0.012, 0], [0, 0, k * (-0.55 - i * 0.2)], [1.02, 0.82, 1.12]);
      b.loft("c", 0x121118, leg(k, B, 0.2, 0.955, 0.009), { seg: 26, fold: 0.022 });
      for (const y of [0.74, 0.7]) b.loft("l", 0x2a2636, leg(k, B, y, y + 0.02, 0.0135), { seg: 24, gap: 0.01 });
      boot(b, k, 0x13111a, 0x08070b, 0x4a3f66, 0.4);
      for (const y of [0.18, 0.25, 0.32]) b.rigid("m", 0x6a5c94, rb(0.022, 0.014, 0.008, 0.003), (k < 0 ? "shinL" : "shinR") as Bone, [k * 0.146, y, 0.018], [0, k * 1.2, 0]);
    }
    collar(b, coat, 0.075, 0.02, 0.62);
    belt(b, 0.985, 0x1c1826, 0x8a78c0, B, 0.016);
    head(b, { ...FACES.noct }, true);
    hair(b, { root: 0x08070c, tip: 0x2a2540, count: 200, len: 0.08, width: 0.0092, line: 0.44, side: -0.08, back: -0.62, seed: 913, vary: 0.3, bend: 1.1, flow: (d) => new THREE.Vector3(d.x * 1.05 + 0.12, d.z > 0.3 && d.y < 0.85 ? -0.35 : 0.12 + d.y * 0.4, d.z * 0.7 + (d.z > 0.1 ? 0.62 : -0.3)) });
    for (const k of [-1, 1]) attachHand(b, k as -1 | 1, [k * B.shoulder, 0.9, 0], HERO_HAND.noct, pose);
  },
  // Modern tactical rig with brass chronograph hardware
  epoch(b, pose) {
    const B = HERO_BODY.epoch, jacket = 0x39414b, dark = 0x1d2127, brass = 0xb88a34, steel = 0x7d8894;
    b.loft("c", jacket, torso(B, 0.9, 1.52, 0.015), { seg: 40, fold: 0.014, bulge: (a, y) => pecs(a, y) * 0.5 });
    collar(b, dark, 0.05, 0.004, 0.24);
    // Plate carrier
    b.loft("c", dark, torso(B, 1.09, 1.42, 0.034), { seg: 40, gap: 0.014, fold: 0.004 });
    b.rigid("c", 0x2a3038, rb(0.2, 0.22, 0.034, 0.014), "chest", [0, 1.29, 0.136], [-0.04, 0, 0]);
    for (let r = 0; r < 3; r++) b.rigid("c", 0x161a1f, rb(0.196, 0.011, 0.006, 0.002), "chest", [0, 1.225 + r * 0.04, 0.156], [-0.04, 0, 0]);
    for (const x of [-0.07, 0, 0.07]) { b.rigid("c", 0x232931, rb(0.054, 0.092, 0.034, 0.008), { spine: 0.6, chest: 0.4 }, [x, 1.15, 0.148]).rigid("c", 0x30373f, rb(0.056, 0.03, 0.037, 0.006), { spine: 0.6, chest: 0.4 }, [x, 1.186, 0.149]).rigid("m", 0x14171b, rb(0.03, 0.03, 0.02, 0.004), { spine: 0.6, chest: 0.4 }, [x, 1.208, 0.146]); }
    // Chrono core: a brass dial set in the chest plate
    b.rigid("m", brass, new THREE.TorusGeometry(0.036, 0.0055, 10, 36), "chest", [0.045, 1.362, 0.152], [-0.1, 0, 0]).rigid("m", steel, new THREE.TorusGeometry(0.0285, 0.0026, 8, 32), "chest", [0.045, 1.362, 0.156], [-0.1, 0, 0]).rigid("o", 0x07161b, cyl(0.034, 0.034, 0.006, 32), "chest", [0.045, 1.362, 0.15], [Math.PI / 2 - 0.1, 0, 0]);
    for (let i = 0; i < 12; i++) b.rigid("e", 0xffffff, rb(0.0022, 0.0065, 0.002, 0.0008), "chest", [0.045 + Math.sin(i * 0.5236) * 0.0228, 1.362 + Math.cos(i * 0.5236) * 0.0228, 0.1545], [-0.1, 0, -i * 0.5236]);
    b.rigid("e", 0xffffff, rb(0.0028, 0.022, 0.002, 0.001), "chest", [0.045, 1.371, 0.155], [-0.1, 0, 0]).rigid("e", 0xffffff, rb(0.0028, 0.015, 0.002, 0.001), "chest", [0.051, 1.359, 0.155], [-0.1, 0, 1.9]);
    // Back unit with twin coils
    b.rigid("m", 0x343b44, rb(0.2, 0.24, 0.07, 0.02), "chest", [0, 1.3, -0.152]);
    for (const x of [-0.055, 0.055]) { b.rigid("m", steel, cyl(0.026, 0.026, 0.2, 20), "chest", [x, 1.3, -0.196]); for (let i = 0; i < 5; i++) b.rigid(i % 2 ? "m" : "e", i % 2 ? brass : 0xffffff, new THREE.TorusGeometry(0.0275, 0.0035, 7, 22), "chest", [x, 1.225 + i * 0.037, -0.196], [Math.PI / 2, 0, 0]); }
    for (const k of [-1, 1]) {
      const A = (k < 0 ? "armL" : "armR") as Bone, F = (k < 0 ? "foreL" : "foreR") as Bone, L = (k < 0 ? "legL" : "legR") as Bone, S = (k < 0 ? "shinL" : "shinR") as Bone;
      b.loft("c", jacket, arm(k, B, 0.91, 1.512, 0.0115), { seg: 26, fold: 0.03 });
      b.loft("c", dark, arm(k, B, 0.905, 0.945, 0.0155), { seg: 24, gap: 0.012 });
      b.rigid("c", dark, rb(0.056, 0.05, 0.1, 0.014), "chest", [k * 0.098, 1.478, -0.006], [0, 0, k * -0.32]);
      // Shoulder plate with brass edge
      b.rigid("m", steel, new THREE.SphereGeometry(0.075, 20, 9, 0, 6.2832, 0, 1.2), { chest: 0.4, [A]: 0.6 } as W, [k * (B.shoulder + 0.004), 1.418, 0], [0, 0, k * -0.62], [1, 0.82, 1.1]).rigid("m", brass, new THREE.TorusGeometry(0.0705, 0.0038, 7, 32), { chest: 0.4, [A]: 0.6 } as W, [k * (B.shoulder + 0.017), 1.436, 0], [Math.PI / 2, k * -0.62, 0], [1, 1.1, 1]);
      b.rigid("m", brass, new THREE.TorusGeometry(0.0465, 0.0052, 9, 30), F, [k * B.shoulder, 1.035, 0], [Math.PI / 2, 0, 0]).rigid("m", steel, new THREE.TorusGeometry(0.0475, 0.0036, 8, 30), F, [k * B.shoulder, 1.012, 0], [Math.PI / 2, 0, 0]);
      b.rigid("m", 0x2a2f38, cyl(0.022, 0.022, 0.012, 24), F, [k * (B.shoulder + 0.047), 1.024, 0], [0, 0, Math.PI / 2]).rigid("e", 0xffffff, cyl(0.015, 0.015, 0.003, 20), F, [k * (B.shoulder + 0.054), 1.024, 0], [0, 0, Math.PI / 2]);
      b.loft("c", 0x2b3037, leg(k, B, 0.2, 0.955, 0.013, 0.012), { seg: 28, fold: 0.034 });
      b.rigid("c", 0x30373f, rb(0.03, 0.13, 0.1, 0.012), L, [k * 0.192, 0.72, 0.004]).rigid("c", dark, rb(0.034, 0.03, 0.104, 0.008), L, [k * 0.192, 0.775, 0.004]);
      b.rigid("m", steel, rb(0.088, 0.11, 0.03, 0.016), { [L]: 0.4, [S]: 0.6 } as W, [k * 0.1, 0.495, 0.07], [0.06, 0, 0]).rigid("m", brass, rb(0.05, 0.008, 0.012, 0.003), { [L]: 0.4, [S]: 0.6 } as W, [k * 0.1, 0.5, 0.087]);
      boot(b, k, 0x24282e, 0x0c0d10, 0xb88a34, 0.25);
    }
    belt(b, 0.985, 0x15181c, brass, B, 0.024);
    b.rigid("l", 0x15181c, rb(0.05, 0.13, 0.04, 0.012), { hips: 0.4, legL: 0.6 }, [-0.195, 0.84, 0.02], [0, 0, 0.05]).rigid("m", 0x202429, rb(0.024, 0.05, 0.036, 0.008), { hips: 0.4, legL: 0.6 }, [-0.198, 0.925, 0.018], [0.25, 0, 0]);
    head(b, { ...FACES.epoch }, true);
    hair(b, { root: 0x1c1410, tip: 0x5a4230, count: 190, len: 0.052, width: 0.0085, line: 0.5, side: 0.24, back: -0.12, seed: 5150, vary: 0.24, bend: 0.9, flow: (d) => new THREE.Vector3(d.x * 0.5 + 0.55, 0.62 + d.y * 0.35, d.z * 0.5 - 0.32) });
    // Chrono monocle
    b.rigid("m", brass, new THREE.TorusGeometry(0.0185, 0.0024, 8, 30), "head", [-0.0315, HEAD_Y, 0.0925]).rigid("m", steel, rb(0.052, 0.006, 0.006, 0.002), "head", [-0.068, HEAD_Y + 0.004, 0.062], [0, 1.05, 0]).rigid("m", steel, cyl(0.013, 0.013, 0.012, 20), "head", [-0.082, HEAD_Y + 0.002, 0.012], [0, 0, Math.PI / 2]);
    for (const k of [-1, 1]) attachHand(b, k as -1 | 1, [k * B.shoulder, 0.9, 0], HERO_HAND.epoch, pose);
  },
};
const FACES: Record<HeroId, FaceLook> = {
  kairo: { skin: 0xd6a088, iris: 0xffffff, brow: 0xb8c4d4, lips: 0xc27a6e, browTilt: 0.006, glowEye: true },
  ragna: { skin: 0xb67c5c, iris: 0xffffff, brow: 0x1c0a0c, lips: 0x9a5a4c, marks: 0x150608, stubble: 0.35, browTilt: 0.012, glowEye: true },
  noct: { skin: 0xcb9a80, iris: 0xffffff, brow: 0x0a080e, lips: 0xb0716a, browTilt: 0.009, glowEye: true },
  epoch: { skin: 0xa06c4a, iris: 0x4fb8b0, brow: 0x1c1410, lips: 0x9e6454, stubble: 0.6, browTilt: 0.005, glowEye: false },
};
const EYE: Record<HeroId, number> = { kairo: 0x4fd8ff, ragna: 0xff2a3a, noct: 0x9a5cff, epoch: 0x5fe8ea };

export interface HumanMats extends MatSet { f: THREE.MeshStandardMaterial }
const faceTex = new Map<string, THREE.Texture>();
function mats(key: string, L: FaceLook, glow: number, power: number): HumanMats {
  const m = bodyMats(glow, power) as HumanMats;
  let t = faceTex.get(key);
  if (!t) faceTex.set(key, (t = facePaint(L)));
  m.f = m.s.clone();
  m.f.onBeforeCompile = m.s.onBeforeCompile;
  m.f.map = t;
  m.f.normalMap = null;
  return m;
}
const heroGeo = new Map<string, SkinGeo>();
export interface HeroRig extends SkinRig { mats: HumanMats; id: HeroId; body: Body }
export function makeHero(id: HeroId, pose: PoseName = "vertical"): HeroRig {
  const key = id + pose;
  let g = heroGeo.get(key);
  if (!g) { const b = new SkinBuilder(1); HERO_GEO[id](b, pose); heroGeo.set(key, (g = b.bake())); }
  const m = mats(id, FACES[id], EYE[id], 2.6), r = instantiate(g, m, HERO_BODY[id].shoulder);
  r.root.scale.setScalar(HERO_BODY[id].tall);
  return { ...r, mats: m, id, body: HERO_BODY[id] };
}
/** A plain-coloured copy used for afterimages and shadow soldiers. */
export function makeGhost(id: HeroId, mat: THREE.Material): SkinRig {
  const rig = makeHero(id), keep = new Set<string>(["c", "s", "l", "f", "h", "m"]), geo = heroGeo.get(id + "vertical")!;
  Object.values(rig.mats).forEach((m) => m.dispose());
  const g: SkinGeo = new Map([...geo].filter(([k]) => keep.has(k)));
  const r = instantiate(g, Object.fromEntries([...g.keys()].map((k) => [k, mat])), HERO_BODY[id].shoulder);
  r.meshes.forEach((m) => { m.castShadow = m.receiveShadow = false; });
  r.root.scale.setScalar(HERO_BODY[id].tall);
  return r;
}

// --- hostile humans ------------------------------------------------------------
const FOE_BODY: Body = { shoulder: 0.186, chest: 0.98, waist: 0.92, arm: 0.92, leg: 0.95, tall: 1 };
const RAID_BODY: Body = { shoulder: 0.215, chest: 1.12, waist: 1.05, arm: 1.2, leg: 1.1, tall: 1 };
const foeGeo = new Map<string, SkinGeo>();
export function makeFoe(kind: "zombie" | "marauder", variant: number, glow: number): SkinRig & { mats: HumanMats } {
  const key = kind + variant, Z = kind === "zombie", B = Z ? FOE_BODY : RAID_BODY;
  const skin = Z ? [0x8d9a72, 0x9a9c86, 0x84908a][variant] : 0xb08a70;
  const L: FaceLook = { skin, iris: 0xffffff, brow: 0x201812, lips: Z ? 0x5a3a34 : 0x8a5a4c, browTilt: 0.01, undead: Z, glowEye: true };
  let g = foeGeo.get(key);
  if (!g) {
    const b = new SkinBuilder(1.7), hand: HandStyle = { skin, glove: Z ? "none" : "half", gloveColor: 0x231f1c, plate: 0x5a4a40, sleeve: 0, cuff: 0, sleeveOn: false };
    if (Z) {
      const shirt = [0x5a4436, 0x3d5060, 0x5c5a3a][variant], pants = [0x30364a, 0x453a2c, 0x2c322c][variant], wound = 0x4a1512, bone = 0xd6caa8;
      b.loft("s", skin, torso(B, 0.9, 1.54, 0), { seg: 34, bulge: (a, y) => pecs(a, y) * 0.5 - 0.02 * Math.sin(y * 170) * G(y, 1.24, 0.07) });
      // Ragged shirt: hem and one side torn open
      b.loft("c", (y, a, c) => c.set(shirt).multiplyScalar(0.75 + 0.35 * Math.sin(a * 3 + y * 20) ** 2 - 0.35 * G(y, 1.28, 0.06) * G(a, 1.1, 0.35)), torso(B, 0.95 + variant * 0.03, 1.5, 0.014), { arc: [Math.PI / 2 - 0.05 + (variant === 1 ? 0.55 : 0), Math.PI / 2 + 6.2832 - 0.6], seg: 40, fold: 0.04 });
      for (let i = 0; i < 4; i++) b.rigid("s", bone, new THREE.CapsuleGeometry(0.0075, 0.1, 4, 8), "chest", [0.066, 1.2 + i * 0.034, 0.108 + i * 0.002], [0, 0.45, Math.PI / 2 - 0.22]);
      b.rigid("l", wound, new THREE.SphereGeometry(0.06, 14, 10), "chest", [0.068, 1.25, 0.088], [0, 0.4, 0], [1, 1.25, 0.42]);
      for (const k of [-1, 1]) {
        b.loft("s", skin, arm(k, B, 0.89, 1.512, 0), { seg: 22 });
        const cut = k < 0 ? 1.1 : 1.3;
        b.loft("c", shirt, arm(k, B, cut, 1.512, 0.0125), { seg: 24, fold: 0.045 });
        b.loft("s", skin, leg(k, B, 0.08, 0.6, 0), { seg: 22 });
        b.loft("c", pants, leg(k, B, k < 0 ? 0.33 : 0.13, 0.955, 0.013, 0.01), { seg: 24, fold: 0.05 });
        boot(b, k, 0x2a211a, 0x0e0b09, 0x4a3c30, 0.16);
        attachHand(b, k as -1 | 1, [k * B.shoulder, 0.9, 0], hand, "claw");
      }
      b.rigid("l", wound, new THREE.SphereGeometry(0.03, 10, 8), "foreR", [B.shoulder + 0.012, 1.04, 0.024], [0, 0, 0], [0.9, 1.9, 0.6]);
      head(b, L, false);
      b.rigid("l", 0x1c0806, new THREE.SphereGeometry(0.022, 12, 8), "head", [0, HEAD_Y - 0.073, 0.078], [0, 0, 0], [1.05, 0.62, 0.55]);
      for (const y of [-0.064, -0.083]) for (let i = 0; i < 6; i++) b.rigid("o", 0xc8b888, rb(0.0052, 0.007, 0.004, 0.0015), y < -0.07 ? "jaw" : "head", [-0.015 + i * 0.006, HEAD_Y + y, 0.0895 - Math.abs(i - 2.5) * 0.0016]);
      b.rigid("l", wound, new THREE.SphereGeometry(0.026, 12, 8), "head", [0.045, HEAD_Y + 0.045, 0.054], [0, 0, 0], [1, 0.8, 0.7]);
      if (variant !== 1) hair(b, { root: 0x17120e, tip: 0x3a3026, count: 34, len: 0.08, width: 0.009, line: 0.75, side: 0.4, back: -0.2, seed: 5 + variant, bend: 1.2, flow: (d) => new THREE.Vector3(d.x, d.y * 0.3 - 0.1, d.z * 0.9 + 0.1) });
    } else {
      const plate = 0x6e4030, under = 0x2b2724, rust = 0x8a5234, strap = 0x1a1715;
      b.loft("c", under, torso(B, 0.88, 1.53, 0.013), { seg: 34, fold: 0.02 });
      b.loft("m", plate, torso(B, 1.17, 1.46, 0.036), { seg: 34, bulge: (a, y) => pecs(a, y) * 0.9 + 0.015 * G(y, 1.19, 0.012) });
      for (let i = 0; i < 3; i++) b.loft("m", i % 2 ? rust : plate, torso(B, 1.02 + i * 0.05, 1.062 + i * 0.05, 0.03 - i * 0.002), { arc: [0.25, Math.PI - 0.25], seg: 24, gap: 0.014 });
      b.rigid("e", 0xffffff, cyl(0.026, 0.026, 0.012, 20), "chest", [0, 1.335, 0.163], [Math.PI / 2, 0, 0]).rigid("m", 0x241f1c, new THREE.TorusGeometry(0.032, 0.007, 8, 24), "chest", [0, 1.335, 0.163]);
      for (const k of [-1, 1]) {
        const A = (k < 0 ? "armL" : "armR") as Bone, F = (k < 0 ? "foreL" : "foreR") as Bone, Lg = (k < 0 ? "legL" : "legR") as Bone, S = (k < 0 ? "shinL" : "shinR") as Bone;
        b.loft("c", under, arm(k, B, 0.92, 1.512, 0.0105), { seg: 22, fold: 0.03 });
        for (let i = 0; i < 3; i++) b.rigid("m", i % 2 ? rust : plate, new THREE.SphereGeometry(0.098 - i * 0.006, 18, 8, 0, 6.2832, 0, 1.2), { chest: 0.35, [A]: 0.65 } as W, [k * (B.shoulder + 0.006 + i * 0.014), 1.425 - i * 0.022, 0], [0, 0, k * (-0.5 - i * 0.24)], [1, 0.8, 1.1]);
        b.rigid("m", 0x9a8c80, new THREE.ConeGeometry(0.016, 0.075, 10), { chest: 0.35, [A]: 0.65 } as W, [k * (B.shoulder + 0.055), 1.525, 0], [0, 0, k * -0.55]);
        b.loft("m", plate, arm(k, B, 0.93, 1.1, 0.017), { seg: 22 });
        b.loft("l", strap, arm(k, B, 0.985, 1.0, 0.0205), { seg: 22, gap: 0.01 });
        b.rigid("m", 0x9a8c80, rb(0.075, 0.03, 0.046, 0.01), (k < 0 ? "handL" : "handR") as Bone, [k * B.shoulder, 0.815, 0.004]).rigid("m", rust, new THREE.SphereGeometry(0.044, 12, 8), F, [k * B.shoulder, 1.155, -0.03], [0, 0, 0], [0.9, 1.1, 0.7]);
        b.loft("c", 0x35302a, leg(k, B, 0.2, 0.955, 0.014, 0.012), { seg: 24, fold: 0.035 });
        b.rigid("m", plate, rb(0.12, 0.23, 0.05, 0.02), Lg, [k * 0.112, 0.74, 0.07], [0.04, 0, 0]).rigid("m", rust, new THREE.SphereGeometry(0.066, 14, 10), { [Lg]: 0.4, [S]: 0.6 } as W, [k * 0.1, 0.495, 0.038], [0, 0, 0], [0.95, 1.1, 0.7]).rigid("m", plate, rb(0.1, 0.24, 0.05, 0.02), S, [k * 0.1, 0.32, 0.045], [-0.05, 0, 0]);
        boot(b, k, 0x221d1a, 0x0c0a09, 0x6e4030, 0.22);
        attachHand(b, k as -1 | 1, [k * B.shoulder, 0.9, 0], hand, "fist");
      }
      belt(b, 0.98, strap, 0x9a8c80, B, 0.024);
      head(b, L, false);
      // Riveted half-helm and breather mask
      b.rigid("m", plate, new THREE.SphereGeometry(0.108, 26, 14, 0, 6.2832, 0, 1.42), "head", [0, HEAD_Y + 0.016, -0.004], [0.1, 0, 0], [0.86, 1.06, 1.08]).rigid("m", rust, rb(0.026, 0.03, 0.2, 0.01), "head", [0, HEAD_Y + 0.124, 0], [0.08, 0, 0]).rigid("m", 0x241f1c, rb(0.128, 0.05, 0.075, 0.02), "head", [0, HEAD_Y - 0.066, 0.064]);
      for (const k of [-1, 1]) b.rigid("m", 0x4a433d, cyl(0.022, 0.024, 0.036, 18), "head", [k * 0.05, HEAD_Y - 0.074, 0.094], [Math.PI / 2, 0, k * 0.5]);
    }
    foeGeo.set(key, (g = b.bake()));
  }
  const m = mats(key, L, glow, 3.2);
  return { ...instantiate(g, m, B.shoulder), mats: m };
}
export { joints };
