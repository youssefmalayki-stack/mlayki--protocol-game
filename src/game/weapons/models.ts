import * as THREE from "three";
import type { sound } from "../audio";
import type { PoseName } from "../characters/hands";
import { WEAPONS, WEAPON_ORDER, type WeaponId } from "../config";
import { Shape } from "../parts";
import { surfaceMat } from "../textures";

export type V3 = [number, number, number];
export interface Grip { p: V3; r: V3; pose: PoseName }
export type ReloadCue = Parameters<typeof sound.reloadStep>[0];
export interface GunMeta {
  muzzle: V3;
  /** resting position from the hip */
  hip: V3;
  /** height of the sight line above the gun origin */
  sight: number;
  adsZ: number;
  right: Grip;
  left: Grip;
  /** normalised reload times that trigger a sound */
  cues: [number, ReloadCue][];
  flash: number;
}
export interface Gun extends GunMeta { id: WeaponId; root: THREE.Group; parts: Record<string, THREE.Group>; home: Record<string, { p: THREE.Vector3; r: THREE.Euler }> }
interface Spec { body: Shape; parts: Record<string, { s: Shape; at?: V3 }>; meta: GunMeta }

export function gunMats() {
  return {
    m: surfaceMat("metal", { vertexColors: true, metal: 0.72, rough: 0.55, bump: 0.35, env: 1.9, color: new THREE.Color(4, 4, 4) }),
    p: surfaceMat("metal", { vertexColors: true, metal: 0.06, rough: 0.9, bump: 0.25, env: 1, color: new THREE.Color(3.2, 3.2, 3.2) }),
    w: surfaceMat("wood", { vertexColors: true, rough: 0.62, bump: 0.7, color: new THREE.Color(1.9, 1.9, 1.9) }),
    g: new THREE.MeshStandardMaterial({ color: 0x0a1a22, metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.35 }),
  } as Record<string, THREE.Material>;
}
export const gunGlow = (id: WeaponId) => new THREE.MeshBasicMaterial({ color: new THREE.Color(WEAPONS[id].color).multiplyScalar(2.2) });
/** Applies an unlocked cosmetic: energy colour and plate tint. */
export function applyCamo(mats: Record<string, THREE.Material>, glows: Record<WeaponId, THREE.MeshBasicMaterial>, camo: { glow: number | null; tint: number } | null) {
  for (const id of WEAPON_ORDER) glows[id].color.set(camo?.glow ?? WEAPONS[id].color).multiplyScalar(2.2);
  const m = mats.m as THREE.MeshStandardMaterial;
  if (m) m.color.setRGB(4, 4, 4).multiply(new THREE.Color(camo?.tint ?? 0xffffff));
}

const rail = (s: Shape, z0: number, z1: number, y: number) => { for (let z = z0; z < z1; z += 0.018) s.box("m", 0x2a2f38, 0.022, 0.006, 0.0095, 0, y, z, [0, 0, 0], 0.0018); s.box("m", 0x23272f, 0.016, 0.005, z1 - z0, 0, y - 0.004, (z0 + z1) / 2, [0, 0, 0], 0.001); };
const screw = (s: Shape, x: number, y: number, z: number) => s.cyl("m", 0x8a929c, 0.0036, 0.0036, 0.0022, x, y, z, "x", 10).box("m", 0x0a0b0d, 0.0024, 0.0008, 0.005, x + Math.sign(x) * 0.0006, y, z, [0.6, 0, 0], 0.0002);
/** Textured pistol grip with finger swells and side panels. */
function pistol(s: Shape, y: number, z: number, tilt: number, color: number, panel: number) {
  s.box("p", color, 0.034, 0.104, 0.045, 0, y, z, [tilt, 0, 0], 0.013);
  for (let i = 0; i < 3; i++) s.ball("p", color, 0.0135, 0, y + 0.026 - i * 0.026 + 0.0, z - 0.0165 - (i * 0.026 - 0.026) * Math.sin(-tilt) * -1, [1.15, 0.85, 0.75], 10);
  for (const x of [-0.0168, 0.0168]) { s.box("p", panel, 0.0035, 0.074, 0.031, x, y, z, [tilt, 0, 0], 0.0015); for (let i = 0; i < 6; i++) s.box("p", 0x0c0e11, 0.0044, 0.0016, 0.027, x, y + 0.026 - i * 0.0105, z + (i * 0.0105 - 0.026) * Math.tan(-tilt), [tilt, 0, 0], 0.0005); }
}
function triggerGuard(s: Shape, y: number, z: number, c = 0x1d2229) {
  s.torus("m", c, 0.0245, 0.0036, 0, y, z, [0, Math.PI / 2, 0]).box("m", 0x9aa2ac, 0.0055, 0.021, 0.0055, 0, y + 0.004, z + 0.002, [-0.25, 0, 0], 0.002);
}
const PI = Math.PI, GUARD_R: V3 = [0.12, -0.92, PI], RIGHT = (y: number, z: number, tilt: number, x = 0.0315): Grip => ({ p: [x, y, z], r: [tilt, 0.05, -1.5], pose: "pistol" });

const SPECS: Record<WeaponId, () => Spec> = {
  rifle() {
    const a = 0x3c4654, d = 0x1d2229, b = new Shape(5), mag = new Shape(5), bolt = new Shape(5);
    b.box("m", a, 0.05, 0.05, 0.3, 0, 0.022, -0.06, [0, 0, 0], 0.009).box("m", d, 0.045, 0.042, 0.22, 0, -0.018, -0.045, [0, 0, 0], 0.007).box("m", 0x4a5564, 0.0515, 0.006, 0.29, 0, 0.0065, -0.06, [0, 0, 0], 0.002);
    b.box("m", d, 0.038, 0.036, 0.075, 0, -0.045, -0.106, [0.12, 0, 0], 0.006);
    // Free-floating handguard with cooling slots
    b.box("p", 0x2a313b, 0.05, 0.056, 0.25, 0, 0.012, -0.325, [0, 0, 0], 0.013);
    for (const x of [-0.0268, 0.0268]) { b.box("e", 0xffffff, 0.0024, 0.0035, 0.19, x, 0.0125, -0.325, [0, 0, 0], 0.001); for (let i = 0; i < 6; i++) b.box("p", 0x0a0c0f, 0.003, 0.012, 0.022, x, 0.028, -0.235 - i * 0.035, [0.45, 0, 0], 0.001).box("p", 0x0a0c0f, 0.003, 0.009, 0.022, x, -0.004, -0.235 - i * 0.035, [0.45, 0, 0], 0.001); screw(b, x * 0.95, 0.036, 0.055); screw(b, x * 0.94, -0.012, 0.045); }
    b.cyl("m", 0x23272d, 0.0098, 0.0098, 0.2, 0, 0.018, -0.52).cyl("m", 0x14171b, 0.0155, 0.0155, 0.06, 0, 0.018, -0.6).cyl("m", 0x3a4048, 0.0165, 0.0165, 0.007, 0, 0.018, -0.572);
    for (let i = 0; i < 3; i++) b.box("m", 0x050607, 0.034, 0.005, 0.008, 0, 0.018, -0.587 - i * 0.015, [0, 0, 0], 0.001).box("m", 0x050607, 0.005, 0.034, 0.008, 0, 0.018, -0.587 - i * 0.015, [0, 0, 0], 0.001);
    pistol(b, -0.085, 0.06, -0.32, d, 0x2c333d);
    triggerGuard(b, -0.05, 0.012);
    // Adjustable stock
    b.cyl("m", 0x2a2f37, 0.0145, 0.0145, 0.14, 0, 0.012, 0.14).box("p", 0x2a313b, 0.04, 0.034, 0.13, 0, 0.026, 0.225, [0, 0, 0], 0.012).box("p", d, 0.036, 0.075, 0.08, 0, -0.008, 0.245, [0.12, 0, 0], 0.011).box("p", 0x0c0e11, 0.042, 0.112, 0.016, 0, -0.004, 0.296, [0.05, 0, 0], 0.006);
    for (let i = 0; i < 5; i++) b.box("p", 0x1a1e24, 0.043, 0.003, 0.0175, 0, 0.034 - i * 0.019, 0.296, [0.05, 0, 0], 0.001);
    rail(b, -0.43, 0.07, 0.051);
    // Reflex sight
    b.box("m", d, 0.032, 0.011, 0.062, 0, 0.0595, -0.12, [0, 0, 0], 0.003);
    for (const x of [-0.0175, 0.0175]) b.box("m", a, 0.0035, 0.034, 0.034, x, 0.082, -0.13, [0, 0, 0], 0.0015);
    b.box("m", a, 0.0385, 0.0035, 0.036, 0, 0.1, -0.13, [0, 0, 0], 0.0015).box("g", 0xffffff, 0.032, 0.033, 0.0014, 0, 0.083, -0.135, [0, 0, 0], 0.0004).ball("e", 0xffffff, 0.00085, 0, 0.083, -0.137).torus("e", 0xffffff, 0.0058, 0.0004, 0, 0.083, -0.137);
    b.box("m", 0x0a0b0d, 0.003, 0.016, 0.05, 0.0258, 0.026, -0.035, [0, 0, 0], 0.001);
    mag.box("m", 0x2c343f, 0.027, 0.09, 0.054, 0, -0.04, 0, [0.12, 0, 0], 0.005).box("m", 0x2c343f, 0.027, 0.075, 0.054, 0, -0.108, -0.014, [0.3, 0, 0], 0.005).box("m", 0x14181d, 0.031, 0.014, 0.06, 0, -0.143, -0.025, [0.3, 0, 0], 0.004);
    for (let i = 0; i < 4; i++) for (const x of [-0.0138, 0.0138]) mag.box("m", 0x1c2229, 0.002, 0.0035, 0.044, x, -0.03 - i * 0.022, -0.001 - i * 0.0035, [0.18, 0, 0], 0.0008);
    mag.box("e", 0xffffff, 0.0285, 0.045, 0.004, 0, -0.06, 0.024, [0.12, 0, 0], 0.001);
    bolt.box("m", 0x15181c, 0.026, 0.008, 0.013, -0.036, 0.03, 0.02, [0, 0, 0], 0.003).box("m", 0x8a939e, 0.004, 0.012, 0.05, -0.0255, 0.03, 0, [0, 0, 0], 0.001);
    return { body: b, parts: { mag: { s: mag, at: [0, -0.035, -0.105] }, bolt: { s: bolt, at: [0, 0, -0.03] } }, meta: { muzzle: [0, 0.018, -0.645], hip: [0.155, -0.145, -0.4], sight: 0.083, adsZ: -0.3, right: RIGHT(-0.082, 0.0725, -0.32), left: { p: [-0.004, -0.033, -0.3], r: GUARD_R, pose: "guard" }, cues: [[0.2, "out"], [0.58, "in"], [0.8, "rack"]], flash: 1 } };
  },
  shotgun() {
    const d = 0x24262a, wood = 0x9a6a48, b = new Shape(5), pump = new Shape(6), shell = new Shape(5);
    b.box("m", 0x3a3d42, 0.05, 0.076, 0.24, 0, 0, -0.02, [0, 0, 0], 0.011).box("m", 0x4a4e55, 0.0515, 0.004, 0.23, 0, 0.022, -0.02, [0, 0, 0], 0.001);
    // Short, wide barrel with breaching muzzle
    b.cyl("m", 0x2e3136, 0.0195, 0.0195, 0.4, 0, 0.028, -0.32, "z", 22).cyl("m", 0x1c1e22, 0.0145, 0.0145, 0.34, 0, -0.014, -0.29).cyl("m", 0x3a3e45, 0.0245, 0.0245, 0.06, 0, 0.028, -0.525, "z", 22).cyl("m", 0x040404, 0.0165, 0.0165, 0.004, 0, 0.028, -0.555);
    for (let i = 0; i < 8; i++) b.add(new THREE.ConeGeometry(0.0055, 0.013, 6), "m", 0x565b63, [Math.cos(i * 0.785) * 0.0205, 0.028 + Math.sin(i * 0.785) * 0.0205, -0.559], [-PI / 2, 0, 0]);
    for (const z of [-0.2, -0.45]) b.box("m", d, 0.029, 0.062, 0.014, 0, 0.007, z, [0, 0, 0], 0.003);
    for (let i = 0; i < 9; i++) b.box("m", d, 0.01, 0.005, 0.02, 0, 0.051, -0.17 - i * 0.034, [0, 0, 0], 0.001);
    b.ball("e", 0xffffff, 0.0042, 0, 0.06, -0.505).box("m", d, 0.004, 0.008, 0.008, 0, 0.054, -0.505, [0, 0, 0], 0.001);
    rail(b, -0.1, 0.07, 0.043);
    for (const x of [-0.011, 0.011]) b.box("m", d, 0.007, 0.015, 0.011, x, 0.054, 0.045, [0, 0, 0], 0.002);
    b.box("w", wood, 0.038, 0.068, 0.11, 0, -0.03, 0.142, [-0.42, 0, 0], 0.014).box("w", wood, 0.04, 0.088, 0.19, 0, -0.054, 0.26, [-0.14, 0, 0], 0.016).box("p", 0x101113, 0.043, 0.104, 0.018, 0, -0.067, 0.362, [-0.12, 0, 0], 0.006);
    triggerGuard(b, -0.048, 0.05);
    for (const x of [-0.0258, 0.0258]) { screw(b, x, 0.018, 0.075); screw(b, x, -0.02, -0.1); }
    b.box("p", d, 0.006, 0.026, 0.13, -0.0285, -0.002, -0.05, [0, 0, 0], 0.002);
    for (let i = 0; i < 5; i++) b.cyl("p", 0xc8301c, 0.0088, 0.0088, 0.042, -0.0375, 0.004, -0.1 + i * 0.0225, "y", 12).cyl("m", 0xd8a850, 0.0094, 0.0094, 0.012, -0.0375, -0.02, -0.1 + i * 0.0225, "y", 12);
    pump.cyl("w", wood, 0.0275, 0.0275, 0.14, 0, -0.012, 0, "z", 18);
    for (let i = 0; i < 7; i++) pump.torus("p", 0x3a2415, 0.027, 0.0026, 0, -0.012, -0.055 + i * 0.0185);
    shell.cyl("p", 0xc8301c, 0.0105, 0.0105, 0.045).cyl("m", 0xd8a850, 0.0112, 0.0112, 0.014, 0, 0, 0.025);
    return { body: b, parts: { pump: { s: pump, at: [0, 0, -0.31] }, shell: { s: shell, at: [0, -0.2, -0.1] } }, meta: { muzzle: [0, 0.028, -0.57], hip: [0.16, -0.145, -0.37], sight: 0.062, adsZ: -0.28, right: RIGHT(-0.034, 0.135, -0.42, 0.034), left: { p: [-0.004, -0.0535, -0.31], r: GUARD_R, pose: "guard" }, cues: [], flash: 1.7 } };
  },
  sniper() {
    const a = 0x59604e, d = 0x1c1f22, steel = 0x59616b, b = new Shape(5), bolt = new Shape(5), mag = new Shape(5);
    b.box("p", a, 0.045, 0.055, 0.46, 0, -0.012, -0.13, [0, 0, 0], 0.015).box("m", 0x3a4048, 0.036, 0.036, 0.32, 0, 0.027, -0.05, [0, 0, 0], 0.011);
    // Fluted long barrel and brake
    b.cyl("m", steel, 0.0105, 0.0145, 0.62, 0, 0.03, -0.55, "z", 20);
    for (let i = 0; i < 6; i++) b.box("m", 0x24282e, 0.0026, 0.003, 0.34, Math.cos(i * 1.047) * 0.0115, 0.03 + Math.sin(i * 1.047) * 0.0115, -0.55, [0, 0, i * 1.047], 0.0008);
    b.box("m", d, 0.036, 0.025, 0.075, 0, 0.03, -0.89, [0, 0, 0], 0.006);
    for (let i = 0; i < 3; i++) b.box("m", 0x050505, 0.0385, 0.015, 0.0095, 0, 0.03, -0.868 - i * 0.021, [0, 0, 0], 0.001);
    // Magnified optic
    b.cyl("m", d, 0.0165, 0.0165, 0.2, 0, 0.092, -0.05, "z", 24).cyl("m", d, 0.0262, 0.0168, 0.06, 0, 0.092, -0.175, "z", 28).cyl("m", d, 0.0262, 0.0262, 0.055, 0, 0.092, -0.23, "z", 28).cyl("m", d, 0.0215, 0.0175, 0.05, 0, 0.092, 0.07, "z", 24).cyl("m", 0x2e3238, 0.0225, 0.0225, 0.014, 0, 0.092, 0.1, "z", 24);
    b.cyl("g", 0xffffff, 0.0238, 0.0238, 0.003, 0, 0.092, -0.256, "z", 28).cyl("g", 0xffffff, 0.019, 0.019, 0.002, 0, 0.092, 0.108, "z", 24).torus("m", steel, 0.0262, 0.0014, 0, 0.092, -0.257);
    b.cyl("m", 0x3a3e44, 0.0095, 0.0095, 0.018, 0, 0.115, -0.05, "y", 18).cyl("m", 0x3a3e44, 0.0095, 0.0095, 0.018, 0.024, 0.092, -0.05, "x", 18);
    for (let i = 0; i < 10; i++) b.box("m", 0x15181b, 0.0018, 0.013, 0.0018, Math.cos(i * 0.628) * 0.0096, 0.116, -0.05 + Math.sin(i * 0.628) * 0.0096, [0, 0, 0], 0.0004);
    for (const z of [-0.12, 0.02]) b.box("m", 0x30343a, 0.024, 0.04, 0.02, 0, 0.061, z, [0, 0, 0], 0.004).torus("m", 0x30343a, 0.0185, 0.0035, 0, 0.092, z);
    pistol(b, -0.078, 0.1, -0.3, d, 0x3c4236);
    triggerGuard(b, -0.05, 0.048);
    b.box("p", a, 0.036, 0.045, 0.16, 0, -0.012, 0.21, [0, 0, 0], 0.014).box("p", a, 0.038, 0.1, 0.11, 0, -0.03, 0.315, [0, 0, 0], 0.016).box("p", 0x101113, 0.042, 0.11, 0.018, 0, -0.03, 0.377, [0, 0, 0], 0.005).box("p", d, 0.034, 0.022, 0.12, 0, 0.03, 0.27, [0, 0, 0], 0.009);
    for (const x of [-1, 1]) b.cyl("m", d, 0.0052, 0.0052, 0.19, x * 0.0175, -0.044, -0.39).box("p", d, 0.012, 0.012, 0.026, x * 0.0175, -0.044, -0.49, [0, 0, 0], 0.004);
    b.box("e", 0xffffff, 0.0465, 0.0028, 0.16, 0, 0.01, -0.26, [0, 0, 0], 0.001);
    bolt.cyl("m", 0xaab2ba, 0.0085, 0.0085, 0.1).cyl("m", 0xaab2ba, 0.0046, 0.0046, 0.046, 0.026, -0.004, 0.035, "x").ball("m", 0x15171a, 0.0105, 0.051, -0.008, 0.035);
    mag.box("m", 0x2a2d31, 0.029, 0.065, 0.08, 0, -0.032, 0, [0.06, 0, 0], 0.005).box("m", 0x15171a, 0.032, 0.011, 0.085, 0, -0.064, -0.002, [0.06, 0, 0], 0.003);
    return { body: b, parts: { bolt: { s: bolt, at: [0.01, 0.032, 0.08] }, mag: { s: mag, at: [0, -0.04, -0.06] } }, meta: { muzzle: [0, 0.03, -0.935], hip: [0.155, -0.155, -0.33], sight: 0.092, adsZ: -0.24, right: RIGHT(-0.076, 0.1125, -0.3), left: { p: [-0.004, -0.0525, -0.25], r: GUARD_R, pose: "guard" }, cues: [[0.12, "rack"], [0.3, "out"], [0.6, "in"], [0.85, "rack"]], flash: 1.5 } };
  },
  smg() {
    const a = 0x43464c, y = 0xc8a21c, d = 0x1a1b1f, b = new Shape(6), mag = new Shape(6), bolt = new Shape(5);
    b.box("m", a, 0.043, 0.064, 0.22, 0, 0.014, -0.05, [0, 0, 0], 0.012).box("p", y, 0.0445, 0.014, 0.11, 0, 0.03, -0.07, [0, 0, 0], 0.004).box("p", d, 0.04, 0.044, 0.1, 0, 0.012, -0.205, [0, 0, 0], 0.01);
    b.cyl("m", d, 0.0178, 0.0178, 0.12, 0, 0.018, -0.3, "z", 20);
    for (let i = 0; i < 5; i++) for (let k = 0; k < 4; k++) b.ball("m", 0x030303, 0.0037, Math.cos(k * 1.57 + i * 0.5) * 0.0168, 0.018 + Math.sin(k * 1.57 + i * 0.5) * 0.0168, -0.258 - i * 0.02, [1, 1, 1], 7);
    pistol(b, -0.068, 0.03, -0.22, d, 0x2a2c31);
    triggerGuard(b, -0.041, -0.014, d);
    // Folding wire stock
    for (const x of [-0.0175, 0.0175]) b.cyl("m", 0x5a6068, 0.0036, 0.0036, 0.17, x, 0.03, 0.145);
    b.box("p", d, 0.041, 0.064, 0.013, 0, 0.012, 0.232, [0, 0, 0], 0.005);
    rail(b, -0.15, 0.05, 0.0475);
    b.torus("m", a, 0.0135, 0.0024, 0, 0.069, 0.02).box("m", a, 0.024, 0.008, 0.024, 0, 0.0525, 0.02, [0, 0, 0], 0.002).ball("e", 0xffffff, 0.0013, 0, 0.069, -0.185).box("m", a, 0.0034, 0.02, 0.005, 0, 0.058, -0.185, [0, 0, 0], 0.001);
    b.box("e", 0xffffff, 0.0445, 0.0026, 0.08, 0, -0.004, -0.07, [0, 0, 0], 0.001);
    // Vertical foregrip
    b.box("m", d, 0.028, 0.013, 0.05, 0, -0.0145, -0.215, [0, 0, 0], 0.003).box("p", d, 0.028, 0.085, 0.032, 0, -0.06, -0.216, [0.06, 0, 0], 0.012);
    for (let i = 0; i < 5; i++) b.torus("p", 0x2e3035, 0.0152, 0.0014, 0, -0.034 - i * 0.0135, -0.215, [PI / 2, 0, 0]);
    mag.box("m", 0x2a2c30, 0.0225, 0.12, 0.036, 0, -0.056, 0, [0.08, 0, 0], 0.004).box("m", 0x2a2c30, 0.0225, 0.085, 0.036, 0, -0.143, -0.013, [0.2, 0, 0], 0.004).box("p", y, 0.0265, 0.015, 0.042, 0, -0.187, -0.022, [0.2, 0, 0], 0.004);
    for (let i = 0; i < 6; i++) mag.box("m", 0xd8a850, 0.0235, 0.0045, 0.012, 0, -0.035 - i * 0.019, 0.004 - i * 0.002, [0.12, 0, 0], 0.001);
    bolt.box("m", 0x9aa0a8, 0.019, 0.0105, 0.018, -0.0275, 0.03, 0, [0, 0, 0], 0.003);
    return { body: b, parts: { mag: { s: mag, at: [0, -0.02, -0.1] }, bolt: { s: bolt, at: [0, 0, -0.1] } }, meta: { muzzle: [0, 0.018, -0.365], hip: [0.145, -0.13, -0.4], sight: 0.069, adsZ: -0.32, right: RIGHT(-0.0655, 0.0425, -0.22), left: { p: [-0.0305, -0.062, -0.2055], r: [0.06, 0, 1.52], pose: "vertical" }, cues: [[0.16, "out"], [0.5, "in"], [0.74, "rack"]], flash: 0.75 } };
  },
  hmg() {
    const a = 0x4a4d46, d = 0x1e1f1d, r = 0x8a2a1a, b = new Shape(4), box = new Shape(4), lid = new Shape(4), barrel = new Shape(4);
    b.box("m", a, 0.078, 0.092, 0.31, 0, 0, 0, [0, 0, 0], 0.01).box("m", d, 0.084, 0.05, 0.17, 0, -0.016, 0.01, [0, 0, 0], 0.008);
    for (const x of [-0.0405, 0.0405]) { for (const z of [-0.12, -0.04, 0.06, 0.13]) screw(b, x, 0.03, z); b.box("m", r, 0.003, 0.014, 0.11, x, 0.012, 0.055, [0, 0, 0], 0.001); }
    // Perforated cooling shroud around the barrel
    b.cyl("m", 0x34372f, 0.036, 0.036, 0.36, 0, 0.012, -0.33, "z", 28).cyl("m", d, 0.041, 0.041, 0.022, 0, 0.012, -0.165, "z", 28).cyl("m", d, 0.0395, 0.0395, 0.018, 0, 0.012, -0.505, "z", 28);
    for (let i = 0; i < 9; i++) for (let k = 0; k < 8; k++) { const q = k * 0.785 + (i % 2) * 0.39; b.add(new THREE.CylinderGeometry(0.0066, 0.0066, 0.003, 12), "m", 0x050505, [Math.cos(q) * 0.0355, 0.012 + Math.sin(q) * 0.0355, -0.2 - i * 0.034], [0, 0, q - PI / 2]); }
    barrel.cyl("m", 0x23241f, 0.0145, 0.0145, 0.2, 0, 0, 0, "z", 18).cyl("m", 0x3a3d36, 0.0235, 0.0165, 0.05, 0, 0, -0.105, "z", 20).cyl("m", 0x040404, 0.0125, 0.0125, 0.003, 0, 0, -0.131);
    b.box("m", d, 0.07, 0.074, 0.09, 0, -0.006, 0.2, [0, 0, 0], 0.012).box("p", d, 0.046, 0.12, 0.1, 0, -0.012, 0.285, [0, 0, 0], 0.016).box("p", 0x0c0d0c, 0.05, 0.13, 0.016, 0, -0.012, 0.34, [0, 0, 0], 0.005);
    // Carry handle and tall sights
    b.cyl("p", d, 0.0095, 0.0095, 0.12, 0.046, 0.082, -0.09, "z", 14);
    for (const z of [-0.14, -0.04]) b.box("m", d, 0.012, 0.045, 0.012, 0.043, 0.062, z, [0, 0, -0.25], 0.003);
    b.box("m", d, 0.004, 0.05, 0.007, 0, 0.074, -0.49, [0, 0, 0], 0.001).ball("e", 0xffffff, 0.0017, 0, 0.1, -0.49).torus("m", d, 0.0125, 0.0025, 0, 0.1, 0.1).box("m", d, 0.009, 0.034, 0.008, 0, 0.072, 0.1, [0, 0, 0], 0.002);
    for (const x of [-1, 1]) b.cyl("m", 0x2a2c27, 0.0056, 0.0056, 0.2, x * 0.022, -0.036, -0.38).box("p", d, 0.013, 0.012, 0.03, x * 0.022, -0.036, -0.485, [0, 0, 0], 0.004);
    pistol(b, -0.09, 0.13, -0.2, d, 0x2f322c);
    triggerGuard(b, -0.062, 0.082, d);
    b.box("m", d, 0.034, 0.014, 0.05, 0, -0.03, -0.22, [0, 0, 0], 0.004).box("p", d, 0.031, 0.1, 0.036, 0, -0.082, -0.222, [0.05, 0, 0], 0.013);
    b.box("e", 0xffffff, 0.0795, 0.003, 0.15, 0, -0.038, 0, [0, 0, 0], 0.001);
    // Linked belt from the ammo box to the feed tray
    for (let i = 0; i < 11; i++) { const k = i / 10, x = -0.044 - Math.sin(k * PI) * 0.03 - k * 0.018, y = 0.038 - k * 0.115; b.cyl("m", 0xd8a850, 0.0053, 0.0053, 0.05, x, y, -0.02, "z", 10).add(new THREE.ConeGeometry(0.005, 0.014, 10), "m", 0xb0603a, [x, y, -0.052], [-PI / 2, 0, 0]).box("m", 0x1a1a18, 0.012, 0.007, 0.011, x, y, -0.012, [0, 0, 0.4], 0.002); }
    box.box("m", 0x4c5238, 0.086, 0.11, 0.165, 0, -0.056, 0, [0, 0, 0], 0.008).box("m", 0x3a3f2c, 0.09, 0.012, 0.169, 0, 0, 0, [0, 0, 0], 0.004).box("m", 0x2c3022, 0.02, 0.03, 0.006, 0, -0.018, 0.085, [0, 0, 0], 0.002).box("e", 0xffffff, 0.0875, 0.007, 0.05, 0, -0.05, 0, [0, 0, 0], 0.001);
    for (const z of [-0.055, 0.055]) box.box("m", 0x5a6144, 0.088, 0.1, 0.008, 0, -0.056, z, [0, 0, 0], 0.002);
    lid.box("m", 0x55584e, 0.074, 0.018, 0.19, 0, 0.008, -0.095, [0, 0, 0], 0.006).box("m", d, 0.022, 0.012, 0.022, 0, 0.02, -0.165, [0, 0, 0], 0.003);
    return { body: b, parts: { barrel: { s: barrel, at: [0, 0.012, -0.55] }, box: { s: box, at: [-0.066, -0.076, -0.01] }, lid: { s: lid, at: [0, 0.046, 0.12] } }, meta: { muzzle: [0, 0.012, -0.69], hip: [0.17, -0.175, -0.36], sight: 0.1, adsZ: -0.3, right: RIGHT(-0.0865, 0.1425, -0.2), left: { p: [-0.0315, -0.086, -0.2115], r: [0.05, 0, 1.52], pose: "vertical" }, cues: [[0.1, "lid"], [0.26, "out"], [0.58, "in"], [0.76, "lid"], [0.9, "rack"]], flash: 1.3 } };
  },
  blaster() {
    const a = 0x8c95a8, d = 0x23202c, b = new Shape(5), coil = new Shape(5), vent = new Shape(5), gauge = new Shape(5), core = new Shape(5);
    b.box("m", a, 0.052, 0.042, 0.25, 0, 0.032, -0.05, [0, 0, 0], 0.018).box("m", d, 0.044, 0.044, 0.23, 0, -0.01, -0.04, [0, 0, 0], 0.012).box("m", 0x6a7286, 0.054, 0.005, 0.22, 0, 0.0125, -0.05, [0, 0, 0], 0.002);
    // Split accelerator rails around an exposed core
    for (const x of [-1, 1]) b.box("m", a, 0.0095, 0.037, 0.23, x * 0.0265, 0.024, -0.285, [0, x * -0.05, 0], 0.004).box("m", d, 0.008, 0.017, 0.08, x * 0.0215, 0.02, -0.435, [0, x * 0.14, 0], 0.003).box("e", 0xffffff, 0.0018, 0.0028, 0.2, x * 0.0322, 0.024, -0.285, [0, x * -0.05, 0], 0.0008);
    b.cyl("e", 0xffffff, 0.0062, 0.0062, 0.28, 0, 0.022, -0.28).box("m", d, 0.024, 0.014, 0.25, 0, -0.0115, -0.27, [0, 0, 0], 0.004);
    pistol(b, -0.074, 0.055, -0.3, d, 0x3a3648);
    triggerGuard(b, -0.045, 0.006, d);
    b.box("m", a, 0.04, 0.054, 0.11, 0, 0.012, 0.13, [0.08, 0, 0], 0.017).box("p", d, 0.042, 0.074, 0.036, 0, 0.002, 0.2, [0, 0, 0], 0.012);
    b.box("m", d, 0.012, 0.017, 0.045, 0, 0.0595, -0.02, [0, 0, 0], 0.003).torus("e", 0xffffff, 0.0102, 0.0011, 0, 0.079, -0.03).torus("m", d, 0.0138, 0.0028, 0, 0.079, -0.03).ball("e", 0xffffff, 0.0009, 0, 0.079, -0.03);
    // Heat gauge recessed in the left cheek
    b.box("m", 0x0c0b10, 0.003, 0.011, 0.096, -0.0258, 0.034, 0.005, [0, 0, 0], 0.001);
    for (let i = 0; i <= 8; i++) b.box("m", 0x6a7286, 0.0035, 0.0125, 0.0012, -0.0258, 0.034, -0.041 + i * 0.0115, [0, 0, 0], 0.0003);
    gauge.box("e", 0xffffff, 0.0024, 0.0074, 0.092, 0, 0, -0.046, [0, 0, 0], 0.0006);
    for (let i = 0; i < 4; i++) coil.torus("m", 0x9a6038, 0.0212, 0.0042, 0, 0, -i * 0.046).torus("e", 0xffffff, 0.0172, 0.0018, 0, 0, -0.023 - i * 0.046);
    core.cyl("e", 0xffffff, 0.0135, 0.0135, 0.058, 0, 0, 0, "y", 20).cyl("m", d, 0.0175, 0.0175, 0.012, 0, 0.032, 0, "y", 20).cyl("m", d, 0.0185, 0.0185, 0.014, 0, -0.034, 0, "y", 20);
    for (let i = 0; i < 3; i++) core.box("m", d, 0.003, 0.058, 0.005, Math.cos(i * 2.09) * 0.0145, 0, Math.sin(i * 2.09) * 0.0145, [0, -i * 2.09, 0], 0.001);
    vent.box("m", a, 0.056, 0.008, 0.09, 0, 0.003, -0.045, [0, 0, 0], 0.003);
    for (let i = 0; i < 4; i++) vent.box("m", d, 0.036, 0.0095, 0.005, 0, 0.0035, -0.02 - i * 0.017, [0, 0, 0], 0.001);
    return { body: b, parts: { coil: { s: coil, at: [0, 0.022, -0.2] }, core: { s: core, at: [0, -0.046, -0.1] }, vent: { s: vent, at: [0, 0.052, 0.03] }, gauge: { s: gauge, at: [-0.0268, 0.034, 0.051] } }, meta: { muzzle: [0, 0.022, -0.48], hip: [0.155, -0.14, -0.39], sight: 0.079, adsZ: -0.31, right: RIGHT(-0.0715, 0.0675, -0.3), left: { p: [-0.004, -0.0365, -0.25], r: GUARD_R, pose: "guard" }, cues: [[0.06, "lid"], [0.62, "charge"]], flash: 0.9 } };
  },
  launcher() {
    const a = 0x4c4a3e, d = 0x1e1d1b, o = 0xb8481c, b = new Shape(4.5), drum = new Shape(4.5), shell = new Shape(5);
    // Wide-bore barrel and vented blast shield
    b.cyl("m", a, 0.0315, 0.0315, 0.28, 0, 0.03, -0.32, "z", 28).cyl("m", d, 0.0375, 0.0375, 0.045, 0, 0.03, -0.455, "z", 28).cyl("m", o, 0.0382, 0.0382, 0.008, 0, 0.03, -0.43, "z", 28).cyl("m", 0x040404, 0.027, 0.027, 0.004, 0, 0.03, -0.477, "z", 24);
    for (let i = 0; i < 5; i++) b.torus("m", d, 0.0325, 0.0022, 0, 0.03, -0.21 - i * 0.04);
    b.box("m", d, 0.03, 0.034, 0.33, 0, -0.02, -0.2, [0, 0, 0], 0.008).box("m", a, 0.056, 0.022, 0.14, 0, 0.099, -0.1, [0, 0, 0], 0.007);
    b.box("m", a, 0.062, 0.12, 0.03, 0, 0.038, -0.175, [0, 0, 0], 0.012).box("m", a, 0.062, 0.12, 0.036, 0, 0.034, 0.0, [0, 0, 0], 0.012);
    b.box("m", d, 0.046, 0.056, 0.12, 0, 0.01, 0.07, [0, 0, 0], 0.012);
    pistol(b, -0.072, 0.082, -0.26, d, 0x34322b);
    triggerGuard(b, -0.043, 0.034, d);
    b.cyl("m", 0x2a2a28, 0.0165, 0.0165, 0.14, 0, 0.012, 0.18).box("p", d, 0.044, 0.1, 0.1, 0, -0.004, 0.265, [0.04, 0, 0], 0.016).box("p", 0x0c0c0b, 0.049, 0.116, 0.02, 0, -0.004, 0.32, [0.04, 0, 0], 0.008);
    b.box("p", d, 0.03, 0.095, 0.035, 0, -0.08, -0.3, [0.05, 0, 0], 0.013).box("m", d, 0.034, 0.014, 0.05, 0, -0.034, -0.298, [0, 0, 0], 0.004);
    // Leaf sight
    b.box("m", d, 0.022, 0.009, 0.05, 0, 0.114, -0.1, [0, 0, 0], 0.003);
    for (const x of [-0.0135, 0.0135]) b.box("m", d, 0.003, 0.034, 0.005, x, 0.134, -0.11, [0, 0, 0], 0.001);
    b.box("m", d, 0.03, 0.003, 0.005, 0, 0.151, -0.11, [0, 0, 0], 0.001).box("e", 0xffffff, 0.0016, 0.012, 0.002, 0, 0.128, -0.11, [0, 0, 0], 0.0004).box("e", 0xffffff, 0.014, 0.0014, 0.002, 0, 0.134, -0.11, [0, 0, 0], 0.0004);
    drum.cyl("m", 0x3a3930, 0.056, 0.056, 0.125, 0, 0, 0, "z", 34).cyl("m", d, 0.0145, 0.0145, 0.15, 0, 0, 0, "z", 16);
    for (let i = 0; i < 6; i++) { const q = i * 1.047; drum.cyl("m", 0x15140f, 0.0185, 0.0185, 0.128, Math.cos(q) * 0.0345, Math.sin(q) * 0.0345, 0, "z", 18).cyl("m", o, 0.0155, 0.0155, 0.131, Math.cos(q) * 0.0345, Math.sin(q) * 0.0345, 0, "z", 18).box("m", d, 0.008, 0.014, 0.11, Math.cos(q + 0.52) * 0.0555, Math.sin(q + 0.52) * 0.0555, 0, [0, 0, q + 0.52], 0.002); }
    shell.cyl("m", 0xc8a860, 0.017, 0.017, 0.05, 0, 0, 0.015, "z", 18).cyl("m", o, 0.0165, 0.0165, 0.02, 0, 0, -0.02, "z", 18).ball("m", o, 0.0163, 0, 0, -0.03, [1, 1, 1.1], 16);
    return { body: b, parts: { drum: { s: drum, at: [0, 0.03, -0.088] }, shell: { s: shell, at: [0, -0.2, -0.05] } }, meta: { muzzle: [0, 0.03, -0.49], hip: [0.17, -0.165, -0.37], sight: 0.134, adsZ: -0.3, right: RIGHT(-0.0695, 0.0945, -0.26), left: { p: [-0.0305, -0.082, -0.2895], r: [0.05, 0, 1.52], pose: "vertical" }, cues: [[0.1, "lid"], [0.3, "shell"], [0.45, "shell"], [0.6, "shell"], [0.8, "lid"]], flash: 1.9 } };
  },
};
interface Baked { body: Map<string, THREE.BufferGeometry>; parts: Record<string, { g: Map<string, THREE.BufferGeometry>; at?: V3 }>; meta: GunMeta }
const cache = new Map<WeaponId, Baked>();
export function buildGun(id: WeaponId, mats: Record<string, THREE.Material>, glow: THREE.Material): Gun {
  let c = cache.get(id);
  if (!c) {
    const s = SPECS[id]();
    c = { body: s.body.bake(), parts: Object.fromEntries(Object.entries(s.parts).map(([k, v]) => [k, { g: v.s.bake(), at: v.at }])), meta: s.meta };
    cache.set(id, c);
  }
  const mesh = (g: Map<string, THREE.BufferGeometry>) => { const r = new THREE.Group(); for (const [k, x] of g) r.add(new THREE.Mesh(x, k === "e" ? glow : mats[k])); return r; };
  const root = new THREE.Group(), parts: Gun["parts"] = {}, home: Gun["home"] = {};
  root.add(mesh(c.body));
  for (const [k, p] of Object.entries(c.parts)) {
    const g = mesh(p.g);
    if (p.at) g.position.set(...p.at);
    root.add(g);
    parts[k] = g;
    home[k] = { p: g.position.clone(), r: g.rotation.clone() };
  }
  return { id, root, parts, home, ...c.meta };
}
