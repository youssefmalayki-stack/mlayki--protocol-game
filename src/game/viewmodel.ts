import * as THREE from "three";
import { sound } from "./audio";
import { Hand, WRIST_Z, forearm, type PoseName } from "./characters/hands";
import { HERO_HAND } from "./characters/looks";
import { bodyMats, type MatSet } from "./characters/skin";
import { HEROES, WEAPONS, WEAPON_ORDER, type HeroId, type WeaponId } from "./config";
import { flashTexture, glowTexture } from "./textures";
import { applyCamo, buildGun, gunGlow, gunMats, type Gun, type V3 } from "./weapons/models";
import { getCamo } from "./progression";

const { damp, clamp, lerp } = THREE.MathUtils;
const ss = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
/** Rises a→b, holds, falls c→d. */
const hump = (x: number, a: number, b: number, c: number, d: number) => ss(x, a, b) * (1 - ss(x, c, d));
export type CastKind = "dash" | "palm" | "seal" | "slash" | "slam" | "raise";

export interface ViewState {
  dt: number; t: number; speed: number; sprint: boolean; grounded: boolean; vy: number;
  strafe: number; mdx: number; mdy: number; ads: number; bob: number; dash: number;
  crouch: number; prone: number; slide: number; /** 0..1 while changing stance */ shift: number; heat: number; trigger: boolean;
}
const Q = () => new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, "YXZ"), _p = new THREE.Vector3(), _q = Q(), _up = new THREE.Vector3(), _tp = new THREE.Vector3(), _tq = Q();

/** First-person weapon, hands and forearms. Everything is posed in camera space each frame. */
export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(56, 1, 0.01, 10);
  id: WeaponId = "rifle";
  reloadT = -1;
  /** off-hand placement in gun space; the third-person avatar mirrors it */
  readonly off = { p: new THREE.Vector3(), q: Q() };
  readonly castState = { kind: null as CastKind | null, u: 0, color: new THREE.Color() };
  private reloadDur = 1;
  private sinceShot = 9;
  private guns = {} as Record<WeaponId, Gun>;
  private mats = gunMats();
  private glow = {} as Record<WeaponId, THREE.MeshBasicMaterial>;
  private skin: MatSet;
  private R: Hand; private L: Hand; private fR: THREE.Group; private fL: THREE.Group;
  private flash: THREE.Mesh; private flashMat: THREE.MeshBasicMaterial; private flashGlow: THREE.Sprite; private orb: THREE.Sprite;
  private light = new THREE.PointLight(0xffc070, 0, 3, 1.6);
  private kick = 0; private kickV = 0; private rise = 0; private riseV = 0; private roll = 0;
  private swayX = 0; private swayY = 0; private swayVX = 0; private swayVY = 0; private lift = 1; private pending: WeaponId | null = null;
  private sprintK = 0; private airK = 0; private strafeK = 0; private evt = 0; private drum = 0; private drumTo = 0; private trig = 0;
  private flashT = 0; private shellPhase = 0; private shellMode = false; private castDur = 1;

  constructor(light: { color: number; intensity: number }, hero: HeroId) {
    const st = HERO_HAND[hero], info = HEROES.find((h) => h.id === hero)!;
    this.skin = bodyMats(info.color, 2.4);
    const key = new THREE.DirectionalLight(light.color, light.intensity * 1.7);
    key.position.set(-1.5, 3, 1.5);
    this.scene.add(new THREE.HemisphereLight(0xc8d4f0, 0x50403a, 1.7), key, this.light);
    this.flashMat = new THREE.MeshBasicMaterial({ map: flashTexture(), color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), this.flashMat);
    const spr = (o: number) => new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: o }));
    this.flashGlow = spr(0.7);
    this.orb = spr(0);
    this.flash.visible = this.flashGlow.visible = this.orb.visible = false;
    for (const id of WEAPON_ORDER) {
      this.glow[id] = gunGlow(id);
      this.guns[id] = buildGun(id, this.mats, this.glow[id]);
      this.guns[id].root.visible = false;
      this.scene.add(this.guns[id].root);
    }
    applyCamo(this.mats, this.glow, getCamo());
    this.R = new Hand(false, st, this.skin);
    this.L = new Hand(true, st, this.skin);
    this.fR = forearm(st, st.sleeveOn, this.skin);
    this.fL = forearm(st, st.sleeveOn, this.skin);
    this.scene.add(this.R.root, this.L.root, this.fR, this.fL, this.orb);
    this.equip("rifle");
    this.lift = 0;
  }
  get gun() { return this.guns[this.id]; }

  // --- actions --------------------------------------------------------------
  equip(id: WeaponId) {
    this.gun.root.visible = false;
    this.id = id;
    const g = this.gun;
    g.root.visible = true;
    g.root.add(this.flash, this.flashGlow);
    this.flash.position.set(...g.muzzle);
    this.flashGlow.position.set(...g.muzzle);
    this.flash.scale.setScalar(g.flash);
    this.flashGlow.scale.setScalar(0.75 * g.flash);
    const c = id === "blaster" ? 0xc070ff : id === "sniper" ? 0xffe0a8 : 0xffc070;
    this.flashMat.color.set(c).multiplyScalar(4);
    this.flashGlow.material.color.set(c);
    this.light.color.set(c);
    this.cancelReload();
    this.sinceShot = 9;
  }
  switchTo(id: WeaponId) { this.pending = id; this.cancelReload(); }
  get switching() { return this.pending !== null || this.lift > 0.25; }
  fire() {
    const w = WEAPONS[this.id];
    this.kickV += w.kick * 1.15;
    this.riseV += w.kick * 1.5;
    this.roll += (Math.random() - 0.5) * 0.05 * w.kick;
    this.sinceShot = 0;
    this.flashT = 0.045;
    this.flash.visible = this.flashGlow.visible = true;
    this.flash.rotation.z = Math.random() * 6.28;
    this.light.intensity = 7;
    this.drumTo += Math.PI / 3;
  }
  startReload(dur: number) { this.reloadT = 0; this.reloadDur = dur; this.evt = 0; }
  /** Shotgun loads one shell at a time; phase runs 0→1 per shell. */
  setShell(active: boolean, phase: number) { this.shellMode = active; this.shellPhase = phase; }
  cancelReload() { this.reloadT = -1; this.shellMode = false; }
  cast(kind: CastKind, dur: number, color: THREE.ColorRepresentation) {
    this.castState.kind = kind;
    this.castState.u = 0;
    this.castState.color.set(color);
    this.castDur = dur;
  }
  muzzleNDC(out: THREE.Vector3) {
    const g = this.gun;
    g.root.updateWorldMatrix(true, false);
    return out.set(...g.muzzle).applyMatrix4(g.root.matrixWorld).project(this.camera);
  }
  setEnvironment(t: THREE.Texture | null, i: number) {
    this.scene.environment = t;
    this.scene.environmentIntensity = Math.max(0.7, i * 1.3);
  }

  update(s: ViewState) {
    const { dt, t } = s, g = this.gun, p = g.parts, h = g.home, id = this.id, w = WEAPONS[id];
    // Recoil and sway are springs, so weight carries through instead of snapping
    const heavy = id === "hmg" || id === "launcher" || id === "sniper";
    this.kickV += (-(heavy ? 230 : 280) * this.kick - (heavy ? 19 : 22) * this.kickV) * dt;
    this.kick += this.kickV * dt;
    this.riseV += (-190 * this.rise - 17 * this.riseV) * dt;
    this.rise += this.riseV * dt;
    this.roll = damp(this.roll, 0, 9, dt);
    this.sinceShot += dt;
    const damping = 1 - s.ads * 0.72, k = 0.0016 / Math.max(dt * 60, 0.4);
    this.swayVX += ((clamp(-s.mdx * k, -0.08, 0.08) - this.swayX) * 170 - this.swayVX * 19) * dt;
    this.swayVY += ((clamp(s.mdy * k, -0.06, 0.06) - this.swayY) * 170 - this.swayVY * 19) * dt;
    this.swayX += this.swayVX * dt;
    this.swayY += this.swayVY * dt;
    const reloading = this.reloadT >= 0 || this.shellMode;
    const cs = this.castState;
    if (cs.kind) { cs.u += dt / this.castDur; if (cs.u >= 1) cs.kind = null; }
    this.sprintK = damp(this.sprintK, s.sprint && !reloading && !cs.kind && this.sinceShot > 0.25 && s.ads < 0.2 ? 1 : 0, 8, dt);
    this.airK = damp(this.airK, s.grounded ? 0 : clamp(-s.vy * 0.055, -0.4, 0.45), 9, dt);
    this.strafeK = damp(this.strafeK, s.strafe, 7, dt);
    if (this.pending) {
      this.lift = Math.min(1, this.lift + dt * (heavy ? 5.5 : 7.5));
      if (this.lift >= 1) { this.equip(this.pending); this.pending = null; }
    } else this.lift = damp(this.lift, 0, heavy ? 8 : 11, dt);

    const ads = s.ads, hip = 1 - ads, mv = clamp(s.speed / 7, 0, 1.2), calm = 0.14 + 0.86 * hip;
    const bx = Math.cos(s.bob) * 0.0115 * mv * calm, by = -Math.abs(Math.sin(s.bob)) * 0.014 * mv * calm;
    const breath = Math.sin(t * 1.45) * 0.0021 * (0.25 + 0.75 * hip) * (1 - s.prone * 0.5);
    let x = lerp(g.hip[0], 0, ads), y = lerp(g.hip[1], -g.sight, ads), z = lerp(g.hip[2], g.adsZ, ads);
    let rx = 0, ry = lerp(0.045, 0, ads), rz = 0;
    // The weapon swings through a slight arc on the way to the eye
    const arc = Math.sin(ads * Math.PI);
    y -= arc * 0.012; rz -= arc * 0.05; rx += arc * 0.02;
    x += bx + this.swayX * (0.3 + 0.35 * hip) * damping - this.strafeK * 0.008 * hip;
    y += by + breath + this.swayY * 0.45 * damping - this.airK * 0.09;
    z += this.kick * 0.052 + s.dash * 0.05;
    rx += this.rise * 0.062 * (0.4 + 0.6 * hip) + this.swayY * 0.9 * damping + this.airK * 0.35;
    ry += this.swayX * 1.3 * damping;
    rz += this.roll + this.swayX * 1.1 * damping - this.strafeK * 0.05 * hip + bx * 1.6 + Math.sin(t * 0.7) * 0.004 * hip;
    // Stance: tucked in when low, dropped briefly while the body moves
    x -= s.crouch * 0.012 * hip; y += s.crouch * 0.008 * hip; rz += s.crouch * 0.045 * hip - s.prone * 0.06 * hip;
    y -= s.shift * 0.1; rx -= s.shift * 0.3; rz += s.shift * 0.16;
    x -= s.slide * 0.03; y -= s.slide * 0.012; rz += s.slide * 0.42 * hip; ry += s.slide * 0.1 * hip;
    // Sprint: tucked across the chest
    const sp = this.sprintK, sb = Math.sin(s.bob) * sp;
    x += -0.045 * sp + sb * 0.017; y += -0.045 * sp + Math.abs(Math.cos(s.bob)) * 0.01 * sp; z += 0.06 * sp;
    ry += 0.62 * sp + sb * 0.05; rx += -0.18 * sp; rz += 0.22 * sp;
    // Switching drops the weapon out of view and swings the next one up
    const lf = this.lift * this.lift;
    y -= lf * 0.36; rx -= lf * 0.95; rz += lf * 0.35;
    // Casting frees the left hand and lowers the weapon
    const cw = cs.kind && cs.kind !== "dash" ? hump(cs.u, 0, 0.16, 0.78, 1) : 0;
    x += cw * 0.05; y -= cw * 0.075; rx -= cw * 0.28; rz -= cw * 0.2;
    if (cs.kind === "dash") { const d = hump(cs.u, 0, 0.3, 0.4, 1); z += d * 0.08; rx += d * 0.12; y -= d * 0.03; }

    for (const n in p) { p[n].position.copy(h[n].p); p[n].rotation.copy(h[n].r); p[n].scale.set(1, 1, 1); p[n].visible = true; }
    if (p.shell) p.shell.visible = false;
    const L = new THREE.Vector3(...g.left.p), LQ = Q().setFromEuler(_e.set(...g.left.r));
    let lPose: PoseName = g.left.pose;
    const toward = (tx: number, ty: number, tz: number, a: number, r: V3, pose: PoseName) => {
      if (a <= 0) return;
      L.lerp(_tp.set(tx, ty, tz), a);
      LQ.slerp(_tq.setFromEuler(_e.set(...r)), a);
      if (a > 0.35) lPose = pose;
    };
    const SIDE: V3 = [0.12, 0, 1.45], CUP: V3 = [0.5, -0.5, 2.5];

    // Cycling the action between shots
    const c = this.sinceShot;
    if (id === "rifle" || id === "smg") p.bolt.position.z += 0.045 * Math.max(0, 1 - c * 22);
    if (id === "shotgun" && c < 0.8) {
      const a = hump(c, 0.24, 0.4, 0.46, 0.6);
      p.pump.position.z += a * 0.095; L.z += a * 0.095;
      rx -= a * 0.09; rz += a * 0.12; y -= a * 0.012;
    }
    if (id === "sniper" && c < 1.15) {
      const up = hump(c, 0.34, 0.46, 0.86, 0.98), back = hump(c, 0.48, 0.6, 0.72, 0.85);
      p.bolt.rotation.z = up * 1.15; p.bolt.position.z += back * 0.09;
      rx += up * 0.05; rz -= up * 0.16; y -= up * 0.012;
    }
    if (id === "hmg") { p.barrel.position.z += 0.022 * Math.max(0, 1 - c * 16); p.lid.rotation.x = Math.max(0, 0.05 - c); }
    if (id === "launcher") {
      this.drum = damp(this.drum, this.drumTo, 9, dt);
      p.drum.rotation.z = this.drum;
      const a = hump(c, 0.02, 0.1, 0.16, 0.5);
      rx += a * 0.05; y -= a * 0.01;
    }
    if (id === "blaster") {
      p.vent.rotation.x = Math.max(0, 1 - c * 5) * 0.4 + ss(s.heat, 0.55, 1) * 0.35;
      p.coil.rotation.z = t * (2.2 + s.heat * 14);
      p.gauge.scale.z = Math.max(0.02, s.heat);
      const pulse = 1.8 + Math.sin(t * 5) * 0.3 + Math.max(0, 1 - c * 6) * 4;
      this.glow.blaster.color.set(w.color).lerp(_c.set(0xff5a1c), ss(s.heat, 0.5, 0.95)).multiplyScalar(pulse + s.heat * 1.5);
    }

    // Reload timelines
    if (this.reloadT >= 0) {
      this.reloadT += dt / this.reloadDur;
      const u = Math.min(1, this.reloadT), hold = hump(u, 0, 0.14, 0.84, 1);
      while (this.evt < g.cues.length && u >= g.cues[this.evt][0]) sound.reloadStep(g.cues[this.evt++][1]);
      if (id === "rifle" || id === "smg") {
        const fast = id === "smg", e0 = fast ? 0.14 : 0.18, e1 = fast ? 0.3 : 0.36, i0 = fast ? 0.34 : 0.42, i1 = fast ? 0.5 : 0.58;
        rx += hold * 0.26; rz -= hold * (fast ? 0.34 : 0.26); ry += hold * 0.12; y += hold * 0.015; x -= hold * 0.035;
        const out = ss(u, e0, e1) * (1 - ss(u, i0, i1)), falling = u < (e1 + i0) / 2;
        // The empty drops free; the fresh one arrives in the hand
        p.mag.position.y -= out * (falling ? 0.6 : 0.26); p.mag.position.z += out * (falling ? 0.02 : 0.06); p.mag.position.x -= out * (falling ? 0 : 0.05);
        p.mag.rotation.x += out * (falling ? 0.9 : -0.35);
        toward(p.mag.position.x - 0.03, h.mag.p.y - 0.2, h.mag.p.z + 0.03, hump(u, 0.04, e0 + 0.05, e1, e1 + 0.05), SIDE, "open");
        toward(p.mag.position.x - 0.027, p.mag.position.y - 0.085, p.mag.position.z + 0.014, hump(u, e1, i0, i1 + 0.02, i1 + 0.12), SIDE, "mag");
        const slap = hump(u, i1 - 0.02, i1, i1 + 0.02, i1 + 0.09);
        y += slap * 0.02; rx += slap * 0.08;
        const pull = hump(u, i1 + 0.13, i1 + 0.2, i1 + 0.21, i1 + 0.26);
        p.bolt.position.z += pull * 0.07;
        toward(-0.062, 0.052, p.bolt.position.z + 0.058, hump(u, i1 + 0.05, i1 + 0.13, i1 + 0.23, 0.96), [-0.1, -0.35, 0.5], "pinch");
      } else if (id === "sniper") {
        rx += hold * 0.18; rz -= hold * 0.2; y += hold * 0.005;
        const open = hump(u, 0.06, 0.16, 0.8, 0.9), out = ss(u, 0.24, 0.38) * (1 - ss(u, 0.46, 0.6));
        p.bolt.rotation.z = open * 1.15; p.bolt.position.z += open * 0.09;
        p.mag.position.y -= out * 0.4; p.mag.rotation.x += out * 0.5;
        toward(-0.03, p.mag.position.y - 0.04, h.mag.p.z + 0.015, hump(u, 0.16, 0.24, 0.62, 0.74), SIDE, "mag");
        y += hump(u, 0.58, 0.61, 0.62, 0.7) * 0.02;
      } else if (id === "hmg") {
        rx += hold * 0.12; rz -= hold * 0.3; y += hold * 0.01; x -= hold * 0.04;
        p.lid.rotation.x = hump(u, 0.05, 0.16, 0.7, 0.77) * 0.72;
        const out = ss(u, 0.22, 0.38) * (1 - ss(u, 0.44, 0.6));
        p.box.position.y -= out * 0.5; p.box.position.x -= out * 0.12; p.box.rotation.z = out * 0.7;
        toward(-0.035, 0.085, -0.03, hump(u, 0, 0.07, 0.14, 0.2), [0.5, -0.8, 0.2], "open");
        toward(p.box.position.x - 0.055, p.box.position.y - 0.07, p.box.position.z + 0.02, hump(u, 0.16, 0.24, 0.6, 0.68), SIDE, "mag");
        toward(-0.01, 0.1, -0.02, hump(u, 0.66, 0.72, 0.8, 0.88), [0.6, -0.7, 0.1], "open");
        const slam = hump(u, 0.75, 0.77, 0.78, 0.85);
        y -= slam * 0.03; rx -= slam * 0.08;
      } else if (id === "launcher") {
        // Drum swings out to the left and takes three visible shells
        const open = hump(u, 0.05, 0.17, 0.72, 0.82);
        rx += hold * 0.2; rz -= hold * 0.36; x -= hold * 0.02;
        p.drum.position.x -= open * 0.085; p.drum.position.y -= open * 0.022;
        const n = clamp((u - 0.2) / 0.15, 0, 3), f = n % 1, i = Math.floor(n);
        this.drumTo += (n > 0 && n < 3 ? dt / (0.15 * this.reloadDur) : 0) * (Math.PI / 3);
        const feed = n > 0 && i < 3;
        p.shell.visible = feed && f < 0.8;
        const sx = p.drum.position.x, sy = p.drum.position.y + 0.034, sz = lerp(0.12, -0.05, ss(f, 0.3, 0.78));
        p.shell.position.set(sx, lerp(sy - 0.22, sy, ss(f, 0, 0.35)), sz);
        toward(sx - 0.022, p.shell.position.y - 0.012, sz + 0.055, hump(u, 0.13, 0.22, 0.66, 0.72), [0.1, -0.2, 1.1], "pinch");
        toward(p.drum.position.x - 0.07, p.drum.position.y, p.drum.position.z + 0.02, hump(u, 0.7, 0.75, 0.82, 0.9), SIDE, "open");
        rz += hump(u, 0.78, 0.82, 0.83, 0.92) * 0.12;
      } else if (id === "blaster") {
        // Vent: open the fins, pull the core and let it cool, then seat it and recharge
        rx += hold * 0.36; rz -= hold * 0.18; y += hold * 0.012;
        p.vent.rotation.x = Math.max(p.vent.rotation.x, hump(u, 0.02, 0.1, 0.6, 0.68) * 1.05);
        const twist = hump(u, 0.12, 0.24, 0.5, 0.6);
        p.core.position.y -= twist * 0.045; p.core.rotation.y = twist * 3.2;
        toward(-0.026, p.core.position.y - 0.006, h.core.p.z + 0.014, hump(u, 0.08, 0.17, 0.56, 0.68), SIDE, "mag");
        const charge = hump(u, 0.6, 0.86, 0.92, 1), dim = hump(u, 0.12, 0.22, 0.5, 0.62);
        this.glow.blaster.color.set(0xff5a1c).lerp(_c.set(w.color), ss(u, 0.3, 0.6)).multiplyScalar(lerp(2.4, 7, charge) * (1 - dim * 0.8));
        p.coil.rotation.z += charge * 14;
        x += (Math.random() - 0.5) * charge * 0.003;
      }
      if (this.reloadT >= 1) this.reloadT = -1;
    }
    if (this.shellMode) {
      const u = this.shellPhase, sy = lerp(-0.24, -0.048, ss(u, 0, 0.4)), sz = lerp(-0.02, -0.12, ss(u, 0.35, 0.72));
      rx += 0.3; rz -= 0.24; x -= 0.035;
      p.shell.visible = u < 0.76;
      p.shell.position.set(0, sy, sz);
      p.shell.rotation.x = lerp(0.5, 0, ss(u, 0, 0.4));
      toward(-0.008, sy - 0.03, sz + 0.045, 1 - ss(u, 0.76, 1) * 0.25, CUP, "pinch");
      rx += hump(u, 0.6, 0.72, 0.74, 0.95) * 0.06;
    }

    g.root.position.set(x, y, z);
    g.root.rotation.set(rx, ry, rz);
    this.off.p.copy(L);
    this.off.q.copy(LQ);
    // Hands: gun-relative grips resolved into camera space
    this.trig = damp(this.trig, s.trigger ? 1 : 0, 30, dt);
    const pk = 1 - Math.exp(-16 * dt), G = g.root.quaternion;
    this.R.root.position.set(...g.right.p).applyQuaternion(G).add(g.root.position);
    this.R.root.quaternion.copy(G).multiply(_q.setFromEuler(_e.set(...g.right.r)));
    this.R.pose(this.trig > 0.5 ? "trigger" : g.right.pose, 1 - Math.exp(-30 * dt));
    this.L.root.position.copy(L).applyQuaternion(G).add(g.root.position);
    this.L.root.quaternion.copy(G).multiply(LQ);
    this.orb.visible = cw > 0.02;
    if (cs.kind && cw > 0) lPose = this.poseCast(cs.kind, cs.u, cw) ?? lPose;
    this.L.pose(lPose, pk);
    this.reach(this.fR, this.R.root, lerp(0.3, 0.22, ads), -0.42 - lf * 0.2, 0.12);
    this.reach(this.fL, this.L.root, lerp(-0.25, -0.2, ads), -0.44 - lf * 0.2, 0.02);

    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) this.flash.visible = this.flashGlow.visible = false; }
    this.light.intensity = Math.max(0, this.light.intensity - dt * 110);
    this.light.position.set(x, y + 0.08, z - 0.55);
  }

  /** Forearm runs from the wrist toward a fixed elbow, so it follows every hand motion naturally. */
  private reach(f: THREE.Group, hand: THREE.Group, ex: number, ey: number, ez: number) {
    f.position.set(0, 0, WRIST_Z - 0.006).applyQuaternion(hand.quaternion).add(hand.position);
    f.up.copy(_up.set(0, 1, 0).applyQuaternion(hand.quaternion));
    f.lookAt(ex, ey, ez);
  }
  private poseCast(kind: CastKind, u: number, w: number): PoseName | null {
    let pose: PoseName = "open", r: V3 = [Math.PI / 2, 0, 0], orb = 0.35;
    if (kind === "palm") { const push = ss(u, 0.45, 0.6); _p.set(-0.07, -0.06 + push * 0.015, -0.36 - push * 0.09); r = [1.35 + push * 0.2, -0.12, 0.05]; pose = push > 0.3 ? "open" : "claw"; orb = 0.35 + push * 0.5; }
    else if (kind === "seal") { _p.set(-0.085, -0.075 + Math.sin(u * 8) * 0.003, -0.34); r = [1.42, 0, 1.3]; pose = "seal"; orb = 0.3; }
    else if (kind === "slash") {
      // Three alternating cuts across the view
      const n = clamp(u / 0.8, 0, 0.999) * 3, i = Math.floor(n), f = ss(n - i, 0.05, 0.6), a = i % 2 ? 1 - f : f;
      _p.set(lerp(-0.34, 0.16, a), lerp(i === 1 ? -0.16 : 0.08, i === 1 ? 0.1 : -0.17, i % 2 ? 1 - a : a), -0.44 + Math.sin(a * Math.PI) * -0.06);
      r = [0.35, lerp(0.7, -0.9, a), lerp(0.9, -0.3, a)]; pose = "seal"; orb = 0.3;
    } else if (kind === "slam") {
      const up = ss(u, 0, 0.42), down = ss(u, 0.5, 0.6);
      _p.set(-0.08, lerp(-0.12, 0.13, up) - down * 0.36, -0.36 - down * 0.1); r = [lerp(0.6, 1.5, up) - down * 1.5, 0.1, 0.8 - down * 0.3]; pose = "fist"; orb = 0.4;
    } else { const up = ss(u, 0.1, 0.75); _p.set(-0.08, lerp(-0.2, -0.03, up), -0.38); r = [0.35, -0.5, Math.PI - 0.2]; pose = "claw"; orb = 0.3 + up * 0.25; }
    this.L.root.position.lerp(_p, w);
    this.L.root.quaternion.slerp(_q.setFromEuler(_e.set(...r)), w);
    this.orb.position.copy(this.L.root.position).add(_p.set(0, 0.02, -0.06));
    this.orb.scale.setScalar(orb * w);
    this.orb.material.color.copy(this.castState.color).multiplyScalar(1.6);
    this.orb.material.opacity = 0.75 * w;
    return w > 0.3 ? pose : null;
  }

  dispose() {
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    [...Object.values(this.mats), ...Object.values(this.glow), ...Object.values(this.skin), this.flashMat].forEach((m) => m.dispose());
  }
}
const _c = new THREE.Color();
