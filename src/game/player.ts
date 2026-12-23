import * as THREE from "three";
import { sound } from "./audio";
import type { HeroDef, WeaponDef } from "./config";
import type { Effects } from "./effects";
import type { World } from "./physics";
import type { Settings } from "./storage";

const { damp, clamp, lerp } = THREE.MathUtils;
const ss = THREE.MathUtils.smoothstep;
const RADIUS = 0.42, GRAV = 21;

export type Stance = "stand" | "crouch" | "prone";
export const STANCE: Record<Stance, { eye: number; height: number; speed: number; steady: number }> = {
  stand: { eye: 1.66, height: 1.8, speed: 1, steady: 1 },
  crouch: { eye: 1.06, height: 1.25, speed: 0.55, steady: 0.66 },
  prone: { eye: 0.42, height: 0.72, speed: 0.24, steady: 0.36 },
};
export interface Input { f: number; s: number; jump: boolean; sprint: boolean; fire: boolean; aim: boolean }
export interface MoveMods { weapon: WeaponDef; canAim: boolean; firing: boolean; boost: number }

/** Movement, stances, aiming and the camera. */
export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  /** head position; what enemies aim at, regardless of camera mode */
  eye = new THREE.Vector3();
  aim = new THREE.Vector3(0, 0, -1);
  right = new THREE.Vector3(1, 0, 0);
  up = new THREE.Vector3(0, 1, 0);
  yaw = 0; pitch = 0;
  hp = 100; maxHp = 100; shield = 0;
  stance: Stance = "stand";
  grounded = true;
  ads = 0; bob = 0; dashK = 0; slideK = 0; shift = 0; crouchK = 0; proneK = 0; tp = 0; strafe = 0; sprinting = false; hurtK = 0; trauma = 0; deathT = 0;
  /** breath left for steadying a scope, 0..1 */
  breath = 1;
  holding = false;
  dash: { t: number; dur: number; dir: THREE.Vector3; speed: number } | null = null;
  safe = new THREE.Vector3();
  fell = false;
  private eyeH = 1.66; private eyeV = 0; private adsT = 0;
  private coyote = 0; private jumpBuf = 0; private airT = 0; private jumping = false;
  private slideT = 0; private slideDir = new THREE.Vector3(); private slideCd = 0;
  private stepSide = 0; private stepY = 0; private dip = 0; private dipV = 0; private roll = 0; private pitchLean = 0;
  private recP = 0; private recY = 0; private recTP = 0; private recTY = 0; private fovK = 0; private runFov = 0; private tpWant = 0; private tpDist = 2.6;
  private wishV = new THREE.Vector3(); private safeT = 0;

  constructor(readonly hero: HeroDef, private world: World, private fx: Effects) {
    this.hp = this.maxHp = hero.hp;
    this.shield = hero.shield;
  }
  get height() { return this.slideK > 0.4 ? 1 : STANCE[this.stance].height; }
  get sliding() { return this.slideT > 0; }
  get steady() { return STANCE[this.stance].steady; }
  wish(f: number, s: number, out: THREE.Vector3) {
    const a = Math.sin(this.yaw), b = Math.cos(this.yaw);
    out.set(-a * f + b * s, 0, -b * f - a * s);
    return out.lengthSq() > 0 ? out.normalize() : out;
  }

  // --- actions ----------------------------------------------------------------
  jump() { this.jumpBuf = 0.13; }
  private headroom(h: number) { return this.world.ceiling(this.pos.x, this.pos.z, this.pos.y + 0.5, RADIUS) > this.pos.y + h; }
  setStance(s: Stance) {
    if (s === this.stance) return;
    if (STANCE[s].height > STANCE[this.stance].height && !this.headroom(STANCE[s].height)) return;
    sound.stance(STANCE[s].eye < STANCE[this.stance].eye);
    this.stance = s;
  }
  /** Crouch toggles; pressed at a sprint it becomes a slide. */
  crouch() {
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && this.sprinting && v > 5.5 && this.slideCd <= 0) {
      this.slideT = 0.85;
      this.slideCd = 1.1;
      this.slideDir.set(this.vel.x / v, 0, this.vel.z / v);
      const boost = Math.min(12.5, v + 3.2);
      this.vel.x = this.slideDir.x * boost;
      this.vel.z = this.slideDir.z * boost;
      this.stance = "crouch";
      sound.slide();
      this.fx.dust(this.pos, 8, 2.4);
    } else this.setStance(this.stance === "crouch" ? "stand" : "crouch");
  }
  prone() { this.slideT = 0; this.setStance(this.stance === "prone" ? "stand" : "prone"); }
  startDash(dir: THREE.Vector3, speed: number, dur: number) {
    this.dash = { t: 0, dur, dir: dir.clone(), speed };
    this.slideT = 0;
    if (this.stance === "prone") this.setStance("crouch");
  }
  recoil(p: number, y: number, permanent: number) {
    this.recTP += p;
    this.recTY += y;
    this.pitch = Math.min(1.5, this.pitch + permanent);
  }
  kickFov(k: number) { this.fovK -= k; }
  tilt(k: number) { this.roll += k; }
  addTrauma(a: number) { this.trauma = Math.min(1, this.trauma + a); }

  // --- movement -----------------------------------------------------------------
  update(dt: number, i: Input, m: MoveMods) {
    const { world } = this, w = m.weapon, st = STANCE[this.stance];
    this.slideCd -= dt;
    const wish = this.wish(i.f, i.s, this.wishV), moving = wish.lengthSq() > 0;
    if (i.sprint && i.f > 0 && this.stance === "crouch" && !this.sliding && this.headroom(1.8)) this.setStance("stand");
    const sprint = i.sprint && i.f > 0 && this.stance === "stand" && this.ads < 0.3 && !m.firing;
    this.adsT = clamp(this.adsT + (i.aim && m.canAim ? dt : -dt * 1.25) / w.adsTime, 0, 1);
    this.ads = this.adsT * this.adsT * this.adsT * (this.adsT * (this.adsT * 6 - 15) + 10);

    const speed = (sprint ? 8.3 : 5.6) * st.speed * w.move * this.hero.speed * m.boost * (1 - this.ads * (w.scope ? 0.6 : 0.42));
    if (this.dash) {
      const d = this.dash;
      d.t += dt;
      const k = d.t / d.dur, v = d.speed * (1 - 0.45 * k * k);
      this.vel.x = d.dir.x * v;
      this.vel.z = d.dir.z * v;
      this.vel.y = Math.max(this.vel.y, -0.4);
      if (k >= 1) { this.dash = null; this.vel.x *= 0.5; this.vel.z *= 0.5; }
    } else if (this.slideT > 0) {
      // Friction bleeds speed; steering bends the slide a little
      this.slideT -= dt;
      const v = Math.hypot(this.vel.x, this.vel.z) * Math.max(0, 1 - 1.15 * dt);
      if (moving) this.slideDir.addScaledVector(wish, dt * 1.1).normalize();
      this.vel.x = this.slideDir.x * v;
      this.vel.z = this.slideDir.z * v;
      if (Math.random() < 0.5) this.fx.dust(this.pos, 1, 1.2);
      if (this.slideT <= 0 && i.sprint && this.headroom(1.8)) this.stance = "stand";
    } else if (this.grounded || moving) {
      // Separate acceleration and braking rates give the body some mass
      const rate = this.grounded ? (moving ? (this.stance === "prone" ? 7 : sprint ? 6.5 : 9) : 10.5) : 2.4;
      this.vel.x = damp(this.vel.x, wish.x * speed, rate, dt);
      this.vel.z = damp(this.vel.z, wish.z * speed, rate, dt);
    }
    this.dashK = damp(this.dashK, this.dash ? 1 : 0, 12, dt);
    this.slideK = damp(this.slideK, this.slideT > 0 ? 1 : 0, this.slideT > 0 ? 14 : 7, dt);

    // Jump: buffered input, coyote time, short hop on early release, heavier fall
    this.coyote = this.grounded ? 0.11 : this.coyote - dt;
    this.jumpBuf -= dt;
    if (this.jumpBuf > 0 && this.coyote > 0) {
      if (this.stance === "prone") { this.jumpBuf = 0; this.setStance("crouch"); }
      else if (this.headroom(1.8)) {
        this.vel.y = 7.7;
        this.jumpBuf = this.coyote = 0;
        this.slideT = 0;
        this.stance = "stand";
        this.grounded = false;
        this.jumping = true;
        this.dipV -= 0.9;
        sound.jump();
      }
    }
    if (this.jumping && !i.jump && this.vel.y > 3) this.vel.y *= Math.max(0, 1 - 9 * dt);
    if (this.vel.y <= 0) this.jumping = false;
    this.vel.y -= GRAV * (this.vel.y < 0 ? 1.3 : 1) * dt;
    const oldY = this.pos.y, H = this.height;
    this.pos.addScaledVector(this.vel, dt);
    const ceil = world.ceiling(this.pos.x, this.pos.z, oldY + 0.6, RADIUS);
    if (this.pos.y + H > ceil && this.vel.y > 0) { this.pos.y = Math.max(oldY, ceil - H); this.vel.y = 0; }
    world.collide(this.pos, RADIUS, H, 0.5);
    const floor = world.floor(this.pos.x, this.pos.z, Math.max(oldY, this.pos.y), RADIUS), was = this.grounded;
    if (this.pos.y <= floor || (was && !this.jumping && this.vel.y <= 0 && this.pos.y - floor < 0.42)) {
      if (!was && this.airT > 0.12) {
        const hard = clamp(-this.vel.y / 15, 0, 1);
        this.dipV -= 1 + hard * 3.8;
        this.addTrauma(hard * 0.18);
        sound.land(hard);
        if (hard > 0.35) this.fx.dust(this.pos, 6, 2);
      }
      this.stepY += this.pos.y - floor;
      this.pos.y = floor;
      this.vel.y = 0;
      this.grounded = true;
      this.airT = 0;
      this.safeT -= dt;
      if (this.safeT <= 0 && !this.dash) { this.safeT = 0.4; if ([-1, 1].every((a) => world.floor(this.pos.x + a, this.pos.z + a, this.pos.y, 0.1) > this.pos.y - 1 && world.floor(this.pos.x + a, this.pos.z - a, this.pos.y, 0.1) > this.pos.y - 1)) this.safe.copy(this.pos); }
    } else { this.grounded = false; this.airT += dt; }
    if (this.pos.y < -16) { this.fell = true; this.pos.copy(this.safe); this.vel.set(0, 0, 0); this.grounded = true; this.airT = 0; }
    this.stepY = damp(clamp(this.stepY, -0.6, 0.6), 0, 13, dt);

    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && !this.dash && !this.sliding) this.bob += dt * hs * (this.stance === "prone" ? 2.1 : this.stance === "crouch" ? 1.6 : 1.32);
    const half = Math.floor(this.bob / Math.PI);
    if (half !== this.stepSide && hs > 0.9 && this.grounded && !this.sliding) { this.stepSide = half; if (this.stance === "stand" || Math.random() < 0.5) sound.step(sprint); }
    this.sprinting = sprint && hs > 4 && this.grounded;
    this.strafe = i.s;
    // Holding breath steadies the scope until the lungs run out
    this.holding = !!w.scope && this.ads > 0.8 && i.sprint && this.breath > 0.02;
    this.breath = clamp(this.breath + (this.holding ? -dt / 3.2 : dt / 4), 0, 1);
  }

  // --- camera ---------------------------------------------------------------------
  camera(cam: THREE.PerspectiveCamera, dt: number, time: number, w: WeaponDef, set: Settings, boost: boolean, dying: boolean) {
    // Critically damped eye height: stance changes glide with no snap at either end
    const target = this.slideT > 0 ? 0.86 : STANCE[this.stance].eye, om = this.stance === "prone" || this.eyeH < 0.9 ? 9.5 : 13;
    const acc = om * om * (target - this.eyeH) - 2 * om * this.eyeV;
    this.eyeV += acc * dt;
    this.eyeH += this.eyeV * dt;
    this.crouchK = 1 - ss(this.eyeH, 1.06, 1.62);
    this.proneK = 1 - ss(this.eyeH, 0.44, 0.98);
    this.shift = damp(this.shift, clamp(Math.abs(this.eyeV) / 3.2, 0, 1), 14, dt);

    this.dipV += (-150 * this.dip - 15 * this.dipV) * dt;
    this.dip += this.dipV * dt;
    this.recTP = damp(this.recTP, 0, 7.5, dt);
    this.recTY = damp(this.recTY, 0, 7.5, dt);
    this.recP = damp(this.recP, this.recTP, 32, dt);
    this.recY = damp(this.recY, this.recTY, 32, dt);
    this.trauma = Math.max(0, this.trauma - dt * 1.55);
    this.hurtK = damp(this.hurtK, 0, 3, dt);
    this.fovK = damp(this.fovK, 0, 11, dt);
    const hs = Math.hypot(this.vel.x, this.vel.z), mv = this.grounded && !this.sliding ? clamp(hs / 7, 0, 1.2) : 0, calm = 1 - this.ads * 0.85, low = 1 + this.crouchK * 0.35 - this.proneK * 0.5;
    this.roll = damp(this.roll, -this.strafe * 0.018 * calm * clamp(hs / 6, 0, 1) - this.slideK * 0.075, 8, dt);
    this.pitchLean = damp(this.pitchLean, this.grounded ? 0 : clamp(this.vel.y * 0.0035, -0.03, 0.03), 7, dt);
    const q = set.shake ? this.trauma * this.trauma : 0, t = time * 31, n = (a: number) => Math.sin(t + a) * 0.6 + Math.sin(t * 1.73 + a * 2.1) * 0.4;
    const bobY = -Math.abs(Math.sin(this.bob)) * 0.052 * mv * calm * low, bobX = Math.cos(this.bob) * (0.027 + this.proneK * 0.03) * mv * calm;
    // Scope sway: a slow figure of eight, tighter when low or holding breath
    const sway = this.ads * (w.scope ? 0.0034 : 0.0007) * this.steady * (this.holding ? 0.1 : 1) * (1 + clamp(hs / 3, 0, 1) * 1.4);
    this.swayK = damp(this.swayK, sway, 5, dt);
    const sx = Math.sin(time * 0.83) * this.swayK + Math.sin(time * 2.1 + 1) * this.swayK * 0.25, sy = Math.sin(time * 1.66) * this.swayK * 0.75 + Math.sin(time * 2.7) * this.swayK * 0.2;
    let y = this.eyeH + this.dip * 0.13 + this.stepY + bobY, roll = this.roll + n(7) * q * 0.035 + Math.cos(this.bob) * (0.0045 + this.proneK * 0.012) * mv * calm, pitch = this.pitch + this.recP + n(1) * q * 0.03 + this.dip * 0.05 + this.pitchLean + sy;
    if (dying) {
      const d = ss(this.deathT, 0, 1.1);
      y = lerp(y, 0.3, d);
      roll += d * 1.1 * (1 - this.tp);
      pitch = damp(pitch, 0.15, 3, dt);
    }
    const cy = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    this.eye.set(this.pos.x + bobX * cy, this.pos.y + y, this.pos.z - bobX * sn);
    cam.position.set(this.eye.x + n(3) * q * 0.07, this.eye.y + n(5) * q * 0.07, this.eye.z);
    cam.rotation.set(clamp(pitch, -1.55, 1.55), this.yaw + this.recY + n(9) * q * 0.03 + sx, roll);
    cam.updateMatrixWorld();
    this.aim.set(0, 0, -1).applyQuaternion(cam.quaternion);
    this.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(cam.quaternion);

    // Third person: over the shoulder, sliding in when something blocks the view
    this.tpWant = damp(this.tpWant, set.thirdPerson ? 1 : 0, 9, dt);
    this.tp = this.tpWant < 0.01 ? 0 : this.tpWant * (w.scope ? 1 - ss(this.ads, 0.25, 0.75) : 1);
    if (this.tp > 0) {
      const side = lerp(0.62, 0.5, this.ads), pivot = _a.copy(this.eye).addScaledVector(this.right, 0.12).setY(this.eye.y + 0.12);
      _b.copy(this.aim).multiplyScalar(-lerp(2.75, 1.45, this.ads)).addScaledVector(this.right, side - 0.12);
      const len = _b.length(), hit = this.world.raycast(pivot, _b.divideScalar(len), len + 0.25);
      this.tpDist = hit < this.tpDist + 0.25 ? Math.max(0.35, hit - 0.25) : damp(this.tpDist, Math.min(len, hit - 0.25), 7, dt);
      _a.addScaledVector(_b, Math.min(len, this.tpDist));
      cam.position.lerp(_a, this.tp);
      cam.position.y = Math.max(cam.position.y, this.pos.y + 0.25);
    }
    const run = (this.sprinting ? 6 : 0) + this.dashK * 11 + this.slideK * 5 + (boost ? 4 : 0);
    this.runFov = damp(this.runFov, run, 9, dt);
    // Interpolate magnification, not degrees, so zooming in feels even from start to finish
    const base = set.fov + this.runFov, tan = (d: number) => Math.tan((d * Math.PI) / 360), z = lerp(1, tan(base) / tan(Math.min(base, w.adsFov)), this.ads * (w.scope ? this.ads : 1));
    const fov = (Math.atan(tan(base) / z) * 360) / Math.PI + this.fovK * (1 - this.ads * 0.6);
    if (Math.abs(fov - cam.fov) > 0.005) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
  private swayK = 0;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
