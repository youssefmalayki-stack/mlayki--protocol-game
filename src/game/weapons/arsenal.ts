import * as THREE from "three";
import { sound } from "../audio";
import { WEAPONS, WEAPON_ORDER, type WeaponId } from "../config";
import type { Game } from "../engine";
import type { Enemy } from "../enemies/base";
import type { Hit } from "../physics";

const { clamp, lerp } = THREE.MathUtils;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _h: Hit = { t: 0, nx: 0, ny: 0, nz: 0 };
export const TRACER: Record<WeaponId, [number, number, number]> = { rifle: [0xffc070, 1, 0.075], shotgun: [0xffc070, 1, 0.075], sniper: [0xc8ff80, 3.4, 0.28], smg: [0xffe880, 1, 0.07], hmg: [0xffb050, 1.5, 0.08], blaster: [0xb050ff, 1, 0.1], launcher: [0xff8040, 1, 0.1] };

/** Seven weapons: ammunition, heat, reloads, spread, recoil and hit resolution. */
export class Arsenal {
  id: WeaponId;
  last: WeaponId;
  ammo = {} as Record<WeaponId, { mag: number; res: number }>;
  /** blaster heat, 0..1 */
  heat = 0;
  venting = false;
  reload: { t: number; dur: number } | null = null;
  since = 9;
  fired = 0; hits = 0; waveFired = 0; waveHits = 0;
  private cd = 0; private bloom = 0; private want = false; private pattern = 0;

  constructor(private g: Game, start: WeaponId) {
    this.id = start;
    this.last = start === "rifle" ? "shotgun" : "rifle";
    for (const w of WEAPON_ORDER) this.ammo[w] = { mag: WEAPONS[w].mag, res: Math.round(WEAPONS[w].reserve * (w === start ? 1 : 0.6)) };
  }
  get def() { return WEAPONS[this.id]; }
  landed() { this.hits++; this.waveHits++; }
  empty(w: WeaponId) { return !WEAPONS[w].heat && this.ammo[w].mag + this.ammo[w].res === 0; }
  give(w: WeaponId, frac: number) { const a = this.ammo[w], d = WEAPONS[w]; a.res = Math.min(Math.round(d.reserve * 1.25), a.res + Math.ceil(d.reserve * frac)); }

  select(w: WeaponId) {
    if (w === this.id) return;
    this.last = this.id;
    this.id = w;
    this.reload = null;
    this.want = this.venting = false;
    this.cd = 0.32;
    this.bloom = 0;
    this.g.view.switchTo(w);
    sound.switchWeapon();
  }
  startReload() {
    const w = this.def, a = this.ammo[this.id];
    if (this.reload || this.g.view.switching) return;
    if (w.heat ? this.heat < 0.05 : a.mag >= w.mag || a.res <= 0) return;
    // Let the bolt or pump finish cycling before the hands move to the magazine
    if (this.since < (w.id === "sniper" ? 0.95 : w.id === "shotgun" ? 0.55 : w.id === "launcher" ? 0.4 : 0.08)) { this.want = true; return; }
    this.want = false;
    const dur = w.reload * (this.g.powers.rapid > 0 ? 0.65 : 1);
    this.reload = { t: 0, dur };
    if (w.heat) this.venting = true;
    if (!w.shellReload) this.g.view.startReload(dur);
  }
  private updateReload(dt: number, fire: boolean) {
    if (this.want) this.startReload();
    const r = this.reload;
    if (!r) return;
    const w = this.def, a = this.ammo[this.id], before = r.t;
    r.t += dt;
    if (w.shellReload) {
      const u = r.t / r.dur;
      if (before / r.dur < 0.7 && u >= 0.7) sound.reloadStep("shell");
      if (u >= 1) {
        a.mag++; a.res--;
        r.t = 0;
        if (a.mag >= w.mag || a.res <= 0 || (fire && a.mag > 0)) { this.reload = null; this.g.view.setShell(false, 0); this.cd = Math.max(this.cd, 0.22); sound.reloadStep("rack"); return; }
      }
      this.g.view.setShell(true, Math.min(1, r.t / r.dur));
    } else if (r.t >= r.dur) {
      if (w.heat) { this.heat = 0; this.venting = false; }
      else { const n = Math.min(w.mag - a.mag, a.res); a.mag += n; a.res -= n; }
      this.reload = null;
    }
  }
  spread() {
    const w = this.def, p = this.g.player, mv = clamp(Math.hypot(p.vel.x, p.vel.z) / 8, 0, 1);
    return (lerp(w.spread * (1 + mv * 0.55 + (p.grounded ? 0 : 0.7)), w.adsSpread * (1 + mv * 0.4), p.ads) + this.bloom) * lerp(1, p.steady, 0.75);
  }
  update(dt: number, fire: boolean) {
    const w = this.def, a = this.ammo[this.id], rapid = this.g.powers.rapid > 0 ? 1.45 : 1;
    this.cd -= dt;
    this.since += dt;
    this.bloom = Math.max(0, this.bloom - dt * (0.035 + this.bloom * 4));
    if (this.since > 0.35) this.pattern = Math.max(0, this.pattern - dt * 9);
    // The blaster cools on its own once it has a moment to breathe
    if (!this.venting && (this.id !== "blaster" || this.since > 0.45)) this.heat = Math.max(0, this.heat - dt * 0.34);
    else if (this.venting && this.reload) this.heat = Math.max(0, this.heat - (dt / this.reload.dur) * 1.4);
    this.updateReload(dt, fire);
    if (!fire || this.g.view.switching || this.g.abilities.casting || this.cd > 0 || (this.reload && !w.shellReload)) return;
    if (!w.heat && a.mag <= 0) {
      if (a.res > 0) this.startReload();
      else { sound.dryFire(); this.cd = 0.35; }
      return;
    }
    if (this.reload) return;
    this.cd = Math.max(1 / (w.rate * rapid), this.cd + 1 / (w.rate * rapid));
    this.shoot();
  }

  private shoot() {
    const { g } = this, w = this.def, a = this.ammo[this.id], p = g.player, fx = g.fx, world = g.world;
    if (w.heat) {
      this.heat = Math.min(1, this.heat + w.heat);
      if (this.heat >= 1) { sound.overheat(); this.want = true; }
    } else { a.mag--; if (a.mag === 0 && a.res > 0) this.want = true; }
    this.since = 0;
    this.fired++;
    this.waveFired++;
    sound.shoot(this.id);
    g.view.fire();
    g.net?.shot(this.id, p.aim);
    // Shots start level with the head even when the camera sits behind the shoulder
    const o = _o.copy(g.cam.position);
    if (p.tp > 0) o.addScaledVector(p.aim, Math.max(0, _a.subVectors(p.eye, o).dot(p.aim)));
    const spread = this.spread(), muzzle = g.muzzle(new THREE.Vector3());
    fx.light(muzzle, w.id === "blaster" ? 0xb060ff : 0xffb060, w.kick > 2 ? 42 : 20, 26);
    if (p.tp > 0.3) fx.flash(muzzle, w.id === "blaster" ? 0xb060ff : 0xffc070, 0.5 + w.kick * 0.25, 0.05);
    if (w.kick > 2 || this.pattern > 14) fx.burst(muzzle, w.kick > 2 ? 5 : 1, 0x9a938a, 1.2, { add: false, dir: p.aim, cone: 0.4, grav: -0.7, size: 0.22, grow: 2.4, alpha: 0.3, life: 0.8, bright: 0.8 });
    const cone = (out: THREE.Vector3) => { const q = Math.random() * 6.283, r = spread * Math.sqrt(Math.random()); return out.copy(p.aim).addScaledVector(p.right, Math.cos(q) * r).addScaledVector(p.up, Math.sin(q) * r).normalize(); };
    const mastery = this.id === p.hero.weapon ? 1.15 : 1;
    let any = false;
    if (w.id === "blaster" || w.id === "launcher") {
      cone(_d);
      const shell = w.id === "launcher", far = world.raycast(o, _d, 120);
      _b.copy(o).addScaledVector(_d, Math.max(6, far)).sub(muzzle).normalize();
      if (shell) _b.y += 0.035;
      g.shots.spawn(shell ? "shell" : "ion", muzzle, _b.clone().multiplyScalar(shell ? 40 : 80), w.damage * mastery, true);
    } else {
      const got = new Map<Enemy, { dmg: number; head: boolean; p: THREE.Vector3 }>(), [tc, tw, tl] = TRACER[w.id];
      for (let i = 0; i < w.pellets; i++) {
        cone(_d);
        const wall = world.raycast(o, _d, 200, _h), n = new THREE.Vector3(_h.nx, _h.ny, _h.nz), list: { e: Enemy; t: number; head: boolean }[] = [];
        for (const e of g.enemies) { const h = e.raycast(o, _d, wall); if (h) list.push({ e, ...h }); }
        list.sort((x, y) => x.t - y.t);
        let end = wall;
        for (let k = 0; k < Math.min(w.pierce, list.length); k++) {
          const h = list[k], fall = h.t < w.falloff ? 1 : Math.max(0.35, 1 - ((h.t - w.falloff) / (w.falloff * 2)) * 0.65);
          const dmg = w.damage * mastery * fall * (h.head ? w.headMult : 1) * Math.pow(0.8, k), rec = got.get(h.e);
          _a.copy(o).addScaledVector(_d, h.t);
          if (rec) { rec.dmg += dmg; rec.head ||= h.head; } else got.set(h.e, { dmg, head: h.head, p: _a.clone() });
          if (i < 5) g.bleed(h.e, _a, _d);
          if (k === w.pierce - 1) end = h.t;
        }
        _a.copy(o).addScaledVector(_d, Math.min(end, 120));
        if (end === wall && wall < 190) fx.impact(_a, n, w.id === "sniper" ? 0xd8ffb0 : 0xffc070, w.id === "sniper" ? 2.4 : 1);
        if (w.pellets === 1 || i % 2 === 0) fx.tracer(muzzle, _a, tc, tw, tl);
      }
      for (const [e, h] of got) { any = true; g.hitEnemy(e, h.dmg, h.head, h.p, p.aim.clone(), w.kick * 0.6 * (w.id === "shotgun" ? 1.7 : 1)); }
      if (w.id !== "sniper") {
        const tp = p.tp > 0.5;
        if (tp) _a.copy(muzzle).addScaledVector(p.aim, -0.5); else _a.copy(o).addScaledVector(p.aim, 0.5).addScaledVector(p.right, 0.2).addScaledVector(p.up, -0.14);
        _b.copy(p.right).multiplyScalar(2 + Math.random()).addScaledVector(p.up, 1.6 + Math.random()).add(p.vel);
        fx.casing(_a, _b, w.id === "shotgun" ? 1.7 : w.id === "hmg" ? 1.4 : 0.9, w.id === "shotgun" ? 0xc8301c : 0xd8a850, p.pos.y);
      }
    }
    if (any) this.landed();
    // Recoil climbs, then drifts side to side as a burst runs on; low stances tame it
    this.pattern++;
    const k = (1 - p.ads * 0.35) * lerp(1, p.steady, 0.6), side = Math.sin(this.pattern * 0.55) * Math.min(1, this.pattern / 9);
    p.recoil(w.recoil * k * (0.85 + Math.random() * 0.3), w.recoil * k * ((Math.random() - 0.5) * 0.5 + side * 0.45), w.recoil * k * 0.16);
    this.bloom = Math.min(0.06, this.bloom + w.bloom);
    p.addTrauma(w.shake);
    p.kickFov(w.kick * 0.5);
    if (w.kick > 2) { p.vel.x -= p.aim.x * w.kick * 0.7; p.vel.z -= p.aim.z * w.kick * 0.7; }
  }
}
const _o = new THREE.Vector3();
