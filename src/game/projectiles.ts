import * as THREE from "three";
import { sound } from "./audio";
import { WEAPONS } from "./config";
import type { Game } from "./engine";
import type { Enemy, ShotKind } from "./enemies/base";
import type { Hit } from "./physics";
import { glowTexture } from "./textures";

export type Kind = ShotKind | "ion" | "shell";
interface Shot { kind: Kind; o: THREE.Group; v: THREE.Vector3; dmg: number; life: number; mine: boolean; trail: number; /** a teammate's shot, shown without dealing damage */ ghost: boolean }
interface Quake { at: THREE.Vector3; r: number; max: number; dmg: number; hit: boolean; color: number; dust: number }

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const _h: Hit = { t: 0, nx: 0, ny: 0, nz: 0 };

/** Everything that flies: enemy arrows and fire, ion bolts, explosive shells, plus ground shockwaves. */
export class Projectiles {
  shots: Shot[] = [];
  private quakes: Quake[] = [];
  private ball = new THREE.SphereGeometry(1, 16, 12);
  private bolt = new THREE.CapsuleGeometry(0.05, 0.5, 4, 10).rotateX(Math.PI / 2);
  private shell = new THREE.CapsuleGeometry(0.05, 0.1, 6, 14).rotateX(Math.PI / 2);
  constructor(private g: Game) {}

  spawn(kind: Kind, from: THREE.Vector3, vel: THREE.Vector3, dmg: number, mine: boolean, ghost = false) {
    const o = new THREE.Group();
    const core = (g: THREE.BufferGeometry, c: number, p: number, sx: number, sz = sx) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(p) })); m.scale.set(sx, sx, sz); o.add(m); };
    const halo = (c: number, s: number, a = 0.8) => { const h = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: c, transparent: true, opacity: a, blending: THREE.AdditiveBlending, depthWrite: false })); h.scale.setScalar(s); o.add(h); };
    if (kind === "arrow") { core(this.bolt, 0xff7ad9, 2.4, 0.42, 1.7); halo(0xff5ac8, 0.6); }
    if (kind === "plasma") { core(this.ball, 0xd890ff, 3, 0.1); halo(0xa040ff, 0.95); }
    if (kind === "fireball") { core(this.ball, 0xffb040, 3, 0.24); halo(0xff6a18, 2.1); }
    if (kind === "bigfire") { core(this.ball, 0xff9030, 3.4, 0.4); halo(0xff4a10, 3.4); }
    if (kind === "ion") { core(this.bolt, 0xf0d0ff, 4, 0.8, 1.3); core(this.bolt, 0xb050ff, 1.4, 1.5, 1.7); halo(0xb050ff, 1.1); }
    if (kind === "shell") { const m = new THREE.Mesh(this.shell, new THREE.MeshStandardMaterial({ color: 0xb8481c, metalness: 0.6, roughness: 0.4 })); m.castShadow = true; o.add(m); halo(0xff7a28, 0.8, 0.9); }
    o.position.copy(from);
    o.lookAt(_a.copy(from).add(vel));
    this.g.scene.add(o);
    this.shots.push({ kind, o, v: vel.clone(), dmg, life: 5, mine, trail: 0, ghost });
  }
  quake(at: THREE.Vector3, r: number, dmg: number, color: number) {
    this.quakes.push({ at: at.clone(), r: 0.5, max: r, dmg, hit: false, color, dust: 0 });
    this.g.fx.ring(at, color, r, r / 13.5);
    this.g.fx.light(at, color, 120, 5);
  }
  private end(s: Shot, i: number) {
    s.o.removeFromParent();
    s.o.traverse((x) => { if (x instanceof THREE.Mesh || x instanceof THREE.Sprite) (x.material as THREE.Material).dispose(); });
    this.shots.splice(i, 1);
  }
  /** Area damage with knockback that throws nearby targets outward. */
  explode(p: THREE.Vector3, radius: number, dmg: number, direct: Enemy | null, ghost = false) {
    const { g } = this, fx = g.fx;
    fx.explosion(p, 1.7, 0xff7a28);
    fx.blast(p, 0xffa060, radius);
    fx.dust(p, 18, 6);
    const y = g.world.floor(p.x, p.z, p.y + 0.3, 0.2);
    if (p.y - y < 1.6) { fx.scorch(_a.set(p.x, y, p.z), 3.4); fx.ring(_a, 0xff8a40, radius * 1.15, 0.5); }
    sound.explosion(true, Math.max(0.35, g.hear(p).v));
    g.shake(p, 0.8);
    let hits = 0;
    if (ghost) return 0;
    for (const e of [...g.enemies]) {
      if (!e.alive) continue;
      e.center(_b);
      const d = Math.max(0, _b.distanceTo(p) - e.def.radius);
      if (d > radius || (e !== direct && !g.world.clear(_a.copy(p).addScaledVector(_d.subVectors(_b, p).normalize(), 0.12), _b))) continue;
      const k = e === direct ? 1 : 1 - (d / radius) * 0.7;
      hits++;
      const push = _d.subVectors(_b, p).setY(0).normalize().multiplyScalar(14 * k).setY(4 + 6 * k).clone();
      g.strike(e, dmg * k, _b.clone(), push);
    }
    const self = _a.copy(g.player.pos).setY(g.player.pos.y + 0.9).distanceTo(p);
    if (self < radius * 0.7) { g.hurt(38 * (1 - self / (radius * 0.7)), p, 8); }
    return hits;
  }

  update(dt: number) {
    const { g } = this, { fx, world } = g;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], p = s.o.position, k = s.mine ? 1 : g.slow(p, "shot"), sd = dt * k, step = s.v.length() * sd;
      s.life -= k < 0.5 ? dt * 0.8 : dt;
      _d.copy(s.v).normalize();
      let t = world.raycast(p, _d, step + 0.05, _h), done = t < step, target: Enemy | null = null, head = false;
      const wall = done;
      if (s.mine) {
        for (const e of g.enemies) { const h = e.raycast(p, _d, Math.min(step, t), 0.12); if (h) { t = h.t; target = e; head = h.head; done = true; } }
      } else if (g.state === "playing") {
        _b.copy(g.player.eye).y -= 0.4 * (1 - g.player.proneK);
        const rel = _b.clone().sub(p), along = THREE.MathUtils.clamp(rel.dot(_d), 0, step), miss = rel.addScaledVector(_d, -along).length();
        if (miss < (s.kind === "bigfire" ? 1 : s.kind === "fireball" ? 0.85 : 0.55) && along <= t) { t = along; done = true; if (s.kind === "arrow" || s.kind === "plasma") g.hurt(s.dmg, p, 1.5); }
        for (const a of g.soldiers) if (!done && a.alive && a.eye.distanceTo(p) < 0.8) { done = true; a.hurt(s.dmg); }
      }
      p.addScaledVector(_d, done ? Math.max(0, t - 0.05) : step);
      if (s.kind === "arrow") { s.v.y -= 3 * sd; s.o.lookAt(_a.copy(p).add(s.v)); }
      if (s.kind === "shell") { s.v.y -= 9 * sd; s.o.lookAt(_a.copy(p).add(s.v)); }
      s.trail -= dt;
      if (s.trail <= 0) {
        s.trail = 0.014;
        if (s.kind === "fireball" || s.kind === "bigfire") fx.trail(p, 0xff7a20, s.kind === "bigfire" ? 0.75 : 0.48, 2);
        else if (s.kind === "shell") { fx.trail(p, 0xff8a30, 0.2); fx.burst(p, 1, 0x8a8078, 0.4, { add: false, grav: -0.5, size: 0.26, grow: 2.2, alpha: 0.4, life: 0.8, bright: 0.8 }); }
        else if (s.kind === "ion") { fx.trail(p, 0xb050ff, 0.2); fx.trail(p, 0xf0c0ff, 0.09); }
        else fx.trail(p, s.kind === "arrow" ? 0xff6ad0 : 0xa848ff, 0.13);
      }
      if (!done && s.life > 0) continue;
      if (s.kind === "ion") {
        const w = WEAPONS.blaster;
        fx.burst(p, 20, 0xb050ff, 7, { size: 0.1, life: 0.4, grav: 2, bright: 3 });
        fx.ring(p, 0xb060ff, 1.9, 0.28);
        fx.blast(p, 0xb060ff, 1.7);
        fx.light(p, 0xa040ff, 70, 9);
        if (wall) fx.scorch(_a.copy(p).addScaledVector(_b.set(_h.nx, _h.ny, _h.nz), 0.02), 0.01);
        let hit = false;
        if (target && !s.ghost) { hit = true; g.hitEnemy(target, s.dmg * (head ? w.headMult : 1), head, p.clone(), _d.clone(), 1); }
        if (!s.ghost) for (const e of [...g.enemies]) if (e !== target && e.alive && e.center(_a).distanceTo(p) < w.blast! + e.def.radius) { hit = true; g.hitEnemy(e, s.dmg * 0.45, false, _a.clone(), _d.clone(), 0.8); }
        if (hit) g.arsenal.landed();
      } else if (s.kind === "shell") { if (this.explode(p, WEAPONS.launcher.blast!, s.dmg, target, s.ghost)) g.arsenal.landed(); }
      else if (s.kind === "fireball" || s.kind === "bigfire") {
        const big = s.kind === "bigfire", rad = big ? 4 : 3, d = _a.copy(g.player.pos).setY(g.player.pos.y + 0.9).distanceTo(p);
        fx.explosion(p, big ? 1.1 : 0.7, 0xff7a20);
        fx.scorch(_a.set(p.x, world.floor(p.x, p.z, p.y + 0.4, 0.2), p.z), big ? 2.4 : 1.6);
        sound.explosion(big, g.hear(p).v);
        g.shake(p, big ? 0.55 : 0.35);
        if (d < rad) g.hurt(s.dmg * (1 - (d / rad) * 0.6), p, 6);
        for (const a of g.soldiers) if (a.alive && a.eye.distanceTo(p) < rad) a.hurt(s.dmg);
      } else if (wall) fx.impact(p, _a.set(_h.nx, _h.ny, _h.nz), s.kind === "arrow" ? 0xff7ad9 : 0xb060ff);
      this.end(s, i);
    }
    for (let i = this.quakes.length - 1; i >= 0; i--) {
      const w = this.quakes[i], pl = g.player;
      w.r += 13.5 * dt;
      w.dust -= dt;
      if (w.dust <= 0) {
        w.dust = 0.035;
        for (let k = 0; k < 9; k++) { const a = Math.random() * 6.283; _a.set(w.at.x + Math.cos(a) * w.r, w.at.y, w.at.z + Math.sin(a) * w.r); fx.dust(_a, 1, 1.2); if (k % 3 === 0) fx.burst(_a, 1, w.color, 1, { up: 3, size: 0.14, life: 0.4, bright: 2.4 }); }
      }
      const d = Math.hypot(pl.pos.x - w.at.x, pl.pos.z - w.at.z);
      if (!w.hit && Math.abs(d - w.r) < 0.75 && Math.abs(pl.pos.y - w.at.y) < 0.5) { w.hit = true; g.hurt(w.dmg * (1 - (w.r / w.max) * 0.45), w.at, 9); pl.vel.y = 5; }
      if (w.r > w.max) this.quakes.splice(i, 1);
    }
  }
}
