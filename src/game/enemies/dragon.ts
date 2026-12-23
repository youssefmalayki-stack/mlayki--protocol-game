import * as THREE from "three";
import { sound } from "../audio";
import { Enemy, angleTo, type EnemyCtx } from "./base";
import { makeDragon, type DragonRig } from "./models";

const { damp, clamp, lerp } = THREE.MathUtils;
const ss = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
const MODES = ["enter", "circle", "fireball", "breath", "swoop", "slam", "ground"] as const;
type Mode = "enter" | "circle" | "fireball" | "breath" | "swoop" | "slam" | "ground";
const _d = new THREE.Vector3(), _t = new THREE.Vector3(), _m = new THREE.Vector3(), _f = new THREE.Vector3(), _v = new THREE.Vector3();

export class Dragon extends Enemy {
  root: THREE.Group;
  flying = true;
  private rig: DragonRig;
  private elder: boolean;
  private size: number;
  private mode: Mode = "enter";
  private modeT = 0;
  private orbit = Math.random() * 6.28;
  private spin = Math.random() < 0.5 ? 1 : -1;
  private next = 2.4;
  private last: Mode = "circle";
  private shots = 0;
  private flap = 0;
  private flapK = 1;
  private pitch = 0;
  private roll = 0;
  private tick = 0;
  private hit = false;
  private swoopDir = new THREE.Vector3();
  private swoopFrom = new THREE.Vector3();
  private slamAt = new THREE.Vector3();
  private look = new THREE.Vector2();
  private heat = 0;
  private jawK = 0;
  private yawRate = 0;
  private crashed = false;
  private blowing = false;
  private net = [0, 0, 0, 1];
  private folded = 0;

  constructor(elder: boolean, at: THREE.Vector3, hpMul: number, ceiling: number) {
    super(elder ? "elder" : "drake", hpMul);
    this.elder = elder;
    this.size = elder ? 2.05 : 1.05;
    this.rig = makeDragon(elder);
    this.root = this.rig.root;
    this.root.scale.setScalar(this.size);
    this.initMats(this.rig.mats);
    this.pos.set(at.x * 1.15, ceiling > 20 ? 17 : ceiling - 2.6, at.z * 1.15);
    this.next = elder ? 3 : 2 + Math.random() * 2;
  }

  protected refreshZones() {
    if (!this.zones.length) for (let i = 0; i < 8; i++) this.zones.push({ p: new THREE.Vector3(), r: 0, head: i === 0 });
    this.root.updateMatrixWorld(true);
    const r = this.rig, s = this.size, z = this.zones;
    const set = (i: number, o: THREE.Object3D, x: number, y: number, zz: number, rad: number) => { z[i].p.set(x, y, zz).applyMatrix4(o.matrixWorld); z[i].r = rad * s; };
    set(0, r.head, 0, 0.02, 0.25, 0.3);
    set(1, r.body, 0, 0, 0.3, 0.55);
    set(2, r.body, 0, 0, -0.45, 0.48);
    set(3, r.neck[1], 0, 0, 0.1, 0.28);
    set(4, r.neck[4], 0, 0, 0.1, 0.24);
    set(5, r.tail[2], 0, 0, -0.1, 0.24);
    set(6, r.wings[0].inner, -0.7, 0, 0, 0.42);
    set(7, r.wings[1].inner, 0.7, 0, 0, 0.42);
  }
  center(out: THREE.Vector3) {
    return out.copy(this.pos);
  }
  private go(m: Mode) {
    this.mode = m;
    this.modeT = 0;
    this.shots = 0;
    this.hit = false;
    this.tick = 0;
  }

  update(c: EnemyCtx) {
    this.baseTick(c.dt);
    if (!this.alive) return this.updateDeath(c);
    const { dt } = c, p = this.pos, S = c.scale, high = Math.min(this.elder ? 9.5 : 8, c.ceiling - (this.elder ? 3.4 : 2.8));
    this.modeT += dt;
    this.blowing = false;
    const t = this.modeT, T = _t.copy(p);
    _d.subVectors(c.player, p).setY(0);
    const dist = _d.length(), face = Math.atan2(_d.x, _d.z);
    let accel = 2.2, max = this.def.speed * S.speed, heat = 0.12, jaw = 0.08, wantYaw: number | null = null, flapRate = 6, fold = 0;

    switch (this.mode) {
      case "enter":
        T.set(c.player.x, high, c.player.z);
        jaw = t > 0.8 && t < 2.2 ? 0.9 : 0.1;
        if (t > 0.8 && t - dt <= 0.8) { const h = c.hear(p); sound.enemyVoice(this.def.id, Math.max(this.elder ? 0.9 : 0.4, h.v), h.pan); }
        if (dist < 17 || t > 4) this.go("circle");
        break;
      case "circle": {
        // Orbit speed rises with the wave, keeping the player tracking
        this.orbit += this.spin * dt * (max / 15);
        const r = this.elder ? 15 : 12.5;
        T.set(c.player.x + Math.cos(this.orbit) * r, high + Math.sin(c.time * 0.9) * 0.9, c.player.z + Math.sin(this.orbit) * r);
        this.next -= dt;
        if (this.next <= 0 && c.alive) {
          const opts: Mode[] = this.elder ? ["fireball", "breath", "swoop", "slam"] : S.speed > 1.25 ? ["fireball", "fireball", "swoop", "breath"] : ["fireball", "fireball", "swoop"];
          const pool = opts.filter((o) => o !== this.last || !this.elder), m = pool[Math.floor(Math.random() * pool.length)];
          this.last = m;
          this.go(m);
          if (m === "swoop") { this.swoopFrom.copy(p); this.swoopDir.copy(_d).normalize(); }
          if (m === "slam") this.slamAt.copy(c.player);
          if (m !== "fireball") { const h = c.hear(p); sound.enemyVoice(this.def.id, Math.max(0.4, h.v), h.pan); }
          if (Math.random() < 0.3) this.spin *= -1;
        }
        break;
      }
      case "fireball": {
        const n = this.elder ? 4 : S.speed > 1.2 ? 2 : 1, wind = 0.75, gap = 0.42;
        wantYaw = face;
        T.y = high - 0.5;
        max = 2.5;
        heat = ss(t, 0, wind) * 1.2;
        jaw = t > wind * 0.6 ? 0.85 : 0.2;
        if (this.shots < n && t > wind + this.shots * gap) {
          this.shots++;
          this.mouth();
          const sp = this.elder ? 21 : 18, lead = _m.distanceTo(c.eye) / sp;
          _v.copy(c.eye).addScaledVector(c.playerVel, lead * 0.55);
          _v.y -= 0.8;
          _v.x += (Math.random() - 0.5) * 1.6;
          _v.z += (Math.random() - 0.5) * 1.6;
          _v.sub(_m).normalize().multiplyScalar(sp);
          c.shoot(this.elder ? "bigfire" : "fireball", _m, _v, this.def.damage * S.damage);
          const h = c.hear(p);
          sound.fireball(Math.max(0.3, h.v), h.pan);
          this.pitch -= 0.25;
        }
        if (t > wind + n * gap + 0.3) this.leave(S.cooldown);
        break;
      }
      case "breath": {
        // Closes in, then sweeps a cone of flame from one side to the other
        const wind = 1.1, len = this.elder ? 2.8 : 1.8;
        T.copy(c.player).addScaledVector(_d.clone().normalize(), -9).setY(Math.min(high, c.player.y + (this.elder ? 5.2 : 4)));
        max = t < wind ? 9 : 3;
        heat = ss(t, 0, wind) * 1.6;
        jaw = t > wind * 0.7 ? 1 : 0.2;
        const k = clamp((t - wind) / len, 0, 1);
        wantYaw = face + (t > wind ? lerp(-0.45, 0.45, k) * this.spin : -0.45 * this.spin);
        if (t > wind && t < wind + len) {
          this.blowing = true;
          this.mouth();
          const range = this.elder ? 17 : 13;
          _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
          _f.y = clamp((c.player.y + 0.5 - _m.y) / Math.max(4, dist), -0.9, 0.2);
          _f.normalize();
          c.fx.flame(_m, _f, range * 1.35, this.elder ? 5 : 3, this.elder ? 1.25 : 0.8);
          sound.breath(Math.max(0.35, c.hear(p).v));
          this.tick -= dt;
          if (this.tick <= 0) {
            this.tick = 0.16;
            _v.subVectors(c.eye, _m);
            const dd = _v.length();
            if (dd < range && _v.divideScalar(dd).dot(_f) > (this.elder ? 0.93 : 0.95) && c.world.clear(_m, c.eye)) c.hurt(this.def.damage * 0.21 * S.damage, p, 0);
          }
        }
        if (t > wind + len + 0.2) this.leave(S.cooldown);
        break;
      }
      case "swoop": {
        // A long dive along a committed line, so a sidestep beats it
        const w = 0.7;
        if (t < w) {
          T.copy(this.swoopFrom).addScaledVector(_d, -0.12).setY(high + 0.6);
          wantYaw = face;
          this.swoopDir.copy(_d).normalize();
          this.swoopFrom.copy(p);
          jaw = 0.8;
          heat = 0.7;
        } else {
          const u = (t - w) / 1.7, reach = 34 * u, along = this.swoopFrom.distanceTo(c.player);
          const low = Math.max(1.35 * this.size * 0.75, 1.1);
          const dip = 1 - Math.min(1, Math.abs(reach - along) / Math.max(7, along * 0.9));
          const g = c.world.floor(p.x, p.z, 30, 0.6);
          T.copy(this.swoopFrom).addScaledVector(this.swoopDir, reach + 3).setY(Math.max(g + low, lerp(high, c.player.y + low, ss(dip, 0, 0.8))));
          max = this.elder ? 24 : 22;
          accel = 7;
          fold = 0.55 * dip;
          flapRate = 2;
          jaw = 0.7;
          this.center(_v);
          if (!this.hit && _v.distanceTo(c.eye) < 1.35 * this.size + 0.7) {
            this.hit = true;
            c.hurt(this.def.damage * 1.25 * S.damage, p, 11);
            c.shake(c.player, 0.6);
          }
          const b = c.world.bounds;
          if (u > 1 || p.x < b.minX - 9 || p.x > b.maxX + 9 || p.z < b.minZ - 9 || p.z > b.maxZ + 9) this.leave(S.cooldown);
        }
        break;
      }
      case "slam": {
        const up = 0.9, floor = c.world.floor(this.slamAt.x, this.slamAt.z, 30, 1);
        if (t < up) { T.set(this.slamAt.x, high + 1, this.slamAt.z); max = 13; accel = 4; this.slamAt.lerp(c.player, dt * 2); }
        else { T.set(this.slamAt.x, floor + 0.85 * this.size, this.slamAt.z); max = 30; accel = 9; fold = 0.7; jaw = 0.9;
          if (p.y < floor + 1.15 * this.size || t > 2.6) {
            c.shockwave(this.pos.clone().setY(floor), 12, this.def.damage * 1.2 * S.damage, 0xff6a1c);
            c.fx.dust(this.pos.clone().setY(floor), 34, 6);
            c.shake(p, 1);
            sound.explosion(true, 1);
            this.vel.set(0, 0, 0);
            this.go("ground");
          } }
        break;
      }
      case "ground": {
        // Recovery window: the best time to unload into its head
        T.copy(p).setY(c.world.floor(p.x, p.z, 30, 1) + 0.82 * this.size);
        max = 6;
        wantYaw = face;
        flapRate = 1.4;
        fold = 0.95;
        jaw = t < 1.3 ? 1 : 0.15;
        if (t > 0.35 && t - dt <= 0.35) { const h = c.hear(p); sound.enemyVoice("elder", Math.max(0.8, h.v), h.pan); c.shake(p, 0.4); }
        if (t > 2.6) this.leave(S.cooldown);
        break;
      }
    }

    // Steering
    _v.subVectors(T, p);
    const need = _v.length();
    if (need > 0.01) _v.multiplyScalar(Math.min(max, need * 2.2) / need);
    this.vel.x = damp(this.vel.x, _v.x, accel, dt);
    this.vel.y = damp(this.vel.y, _v.y, accel * 1.2, dt);
    this.vel.z = damp(this.vel.z, _v.z, accel, dt);
    p.addScaledVector(this.vel, dt);
    const clear = c.world.floor(p.x, p.z, 30, 0.8) + 0.8 * this.size;
    if (p.y < clear) p.y = damp(p.y, clear, 14, dt);
    p.y = Math.min(p.y, c.ceiling - 1.7);

    const hs = Math.hypot(this.vel.x, this.vel.z), ty = wantYaw ?? (hs > 1 ? Math.atan2(this.vel.x, this.vel.z) : face);
    const da = angleTo(this.yaw, ty);
    this.yawRate = damp(this.yawRate, clamp(da * 3.4, -2.6, 2.6), 7, dt);
    this.yaw += this.yawRate * dt;
    this.pitch = damp(this.pitch, clamp(-this.vel.y * 0.055, -0.5, 0.8), 5, dt);
    this.roll = damp(this.roll, clamp(-this.yawRate * 0.42, -0.85, 0.85), 5, dt);
    this.heat = damp(this.heat, heat, 7, dt);
    this.jawK = damp(this.jawK, jaw, 10, dt);
    this.folded = damp(this.folded, fold, 6, dt);
    const climb = clamp(this.vel.y * 0.14, -0.5, 0.8);
    const before = Math.sin(this.flap);
    this.flap += dt * (flapRate + climb * 4) * (this.elder ? 0.72 : 1.15);
    this.flapK = damp(this.flapK, flapRate < 3 ? 0.35 : 1, 4, dt);
    if (before > 0 && Math.sin(this.flap) <= 0 && this.flapK > 0.6) sound.flap(c.hear(p).v * (this.elder ? 1 : 0.55));
    this.pose(c, face);
    if (this.elder && Math.random() < 0.25) { this.mouth(); c.fx.burst(_m, 1, 0xff7a20, 1, { up: 0.8, grav: -1, size: 0.09, life: 0.7 }); }
  }
  wireOut() { return [MODES.indexOf(this.mode), this.heat, this.jawK, this.folded, this.flapK, +this.blowing]; }
  protected wireAnim(w: number[]) {
    const m = MODES[w[0]] ?? "circle";
    if (m !== this.mode) { this.mode = m; if (m !== "circle" && m !== "fireball") sound.enemyVoice(this.def.id, 0.6, 0); }
    this.net = w.slice(1, 5);
    this.blowing = !!w[5];
  }
  puppet(c: EnemyCtx, x: number, y: number, z: number, yaw: number) {
    this.baseTick(c.dt);
    const dt = Math.max(0.001, c.dt), p = this.pos;
    if (!this.root.visible) { this.root.visible = true; p.set(x, y, z); this.yaw = yaw; }
    _v.set(x, y, z).sub(p).divideScalar(dt);
    this.vel.lerp(_v, Math.min(1, dt * 9));
    this.yawRate = damp(this.yawRate, clamp(angleTo(this.yaw, yaw) / dt, -2.6, 2.6), 7, dt);
    p.set(x, y, z);
    this.yaw = yaw;
    this.pitch = damp(this.pitch, clamp(-this.vel.y * 0.055, -0.5, 0.8), 5, dt);
    this.roll = damp(this.roll, clamp(-this.yawRate * 0.42, -0.85, 0.85), 5, dt);
    [this.heat, this.jawK, this.folded, this.flapK] = [this.heat, this.jawK, this.folded, this.flapK].map((v, i) => damp(v, this.net[i], 10, dt));
    const before = Math.sin(this.flap);
    this.flap += dt * ((this.flapK > 0.6 ? 6 : 2) + clamp(this.vel.y * 0.14, -0.5, 0.8) * 4) * (this.elder ? 0.72 : 1.15);
    if (before > 0 && Math.sin(this.flap) <= 0 && this.flapK > 0.6) sound.flap(c.hear(p).v * (this.elder ? 1 : 0.55));
    this.pose(c, Math.atan2(c.player.x - x, c.player.z - z));
    if (this.blowing) {
      this.mouth();
      _f.set(Math.sin(yaw), clamp((c.player.y + 0.5 - _m.y) / Math.max(4, Math.hypot(c.player.x - x, c.player.z - z)), -0.9, 0.2), Math.cos(yaw)).normalize();
      c.fx.flame(_m, _f, (this.elder ? 17 : 13) * 1.35, this.elder ? 5 : 3, this.elder ? 1.25 : 0.8);
      sound.breath(Math.max(0.35, c.hear(p).v));
    }
  }
  private leave(cd: number) {
    this.go("circle");
    this.orbit = Math.atan2(this.vel.z, this.vel.x) + Math.random();
    this.next = this.def.cooldown * cd * (0.75 + Math.random() * 0.6);
  }
  private mouth() {
    this.root.updateMatrixWorld(true);
    return this.rig.mouth.getWorldPosition(_m);
  }

  private pose(c: EnemyCtx, face: number) {
    const r = this.rig, dt = c.dt, t = c.time + this.uid, fl = Math.sin(this.flap), lag = Math.sin(this.flap - 0.95), k = this.flapK, fo = this.folded;
    this.root.position.set(this.pos.x, this.pos.y - fl * 0.14 * this.size * k, this.pos.z);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
    for (const w of r.wings) {
      w.inner.rotation.z = w.side * ((0.12 + fl * 0.72 * k) * (1 - fo) + fo * 0.95);
      w.inner.rotation.y = w.side * fo * 0.95;
      w.outer.rotation.z = w.side * ((0.08 + lag * 0.62 * k) * (1 - fo) - fo * 1.15);
      w.outer.rotation.y = w.side * (0.12 + fo * 0.85 + Math.max(0, lag) * 0.16);
    }
    // Neck forms an S-curve and the head keeps tracking the player
    const ry = clamp(angleTo(this.yaw, face), -1.5, 1.5), dy = c.eye.y - this.pos.y, rx = clamp(-Math.atan2(dy, 9) - this.pitch, -0.7, 1);
    this.look.x = damp(this.look.x, rx, 6, dt);
    this.look.y = damp(this.look.y, ry, 6, dt);
    r.neck.forEach((n, i) => {
      const s = [-0.42, -0.26, -0.05, 0.16, 0.26, 0.24][i];
      n.rotation.set(s * 0.9 + this.look.x / 7 + Math.sin(t * 1.6 - i * 0.6) * 0.035, this.look.y / 6.5 + Math.sin(t * 1.1 - i * 0.5) * 0.04, 0);
    });
    r.head.rotation.set(this.look.x * 0.35 + 0.05 - this.jawK * 0.14, this.look.y * 0.12, 0);
    r.jaw.rotation.x = this.jawK * 0.62;
    r.tail.forEach((n, i) => n.rotation.set(0.05 - this.pitch * 0.07 + Math.sin(t * 1.8 - i * 0.55) * 0.065, -this.yawRate * 0.085 + Math.sin(t * 1.35 - i * 0.6) * 0.1, 0));
    const g = fo > 0.8 ? 1 : 0;
    r.legs.forEach((l, i) => {
      const back = i > 1;
      l.hip.rotation.x = damp(l.hip.rotation.x, g ? (back ? -0.35 : 0.15) : (back ? 1.05 : 0.75) + Math.sin(t * 2 + i) * 0.06, 6, dt);
      l.knee.rotation.x = damp(l.knee.rotation.x, g ? (back ? 0.6 : -0.1) : back ? 0.55 : -1.15, 6, dt);
    });
    r.glow.color.set(this.elder ? 0xff3a10 : 0xff8a20).multiplyScalar(1.4 + this.heat * 7 + Math.sin(t * 5) * 0.25);
  }

  onDeath(c: EnemyCtx) {
    this.alive = false;
    this.vel.multiplyScalar(0.55);
    this.vel.y = 2;
    sound.enemyVoice(this.def.id, 1, 0);
    c.fx.explosion(this.pos, this.elder ? 2.4 : 1.3, "#ff7a20");
    c.shake(this.pos, this.elder ? 0.9 : 0.4);
  }
  private updateDeath(c: EnemyCtx) {
    const dt = c.dt, r = this.rig, t = (this.dead += dt), p = this.pos;
    const floor = c.world.floor(clamp(p.x, c.world.bounds.minX, c.world.bounds.maxX), p.z, 30, 0.5) + 0.42 * this.size;
    if (!this.crashed) {
      this.vel.y -= 15 * dt;
      p.addScaledVector(this.vel, dt);
      this.pitch = damp(this.pitch, 0.75, 2.4, dt);
      this.roll += dt * 1.5;
      if (Math.random() < 0.7) c.fx.burst(p, 2, 0xff8a30, 2.4, { up: 1, grav: -1, size: 0.16, life: 0.7 });
      if (p.y <= floor) {
        this.crashed = true;
        p.y = floor;
        c.fx.dust(p, this.elder ? 40 : 20, 6);
        c.fx.ring(p, 0xffa050, this.elder ? 9 : 5);
        c.shake(p, this.elder ? 1 : 0.5);
        sound.explosion(true, this.elder ? 1 : 0.7);
      }
    } else {
      p.x += this.vel.x * dt;
      p.z += this.vel.z * dt;
      this.vel.multiplyScalar(Math.max(0, 1 - 3.4 * dt));
      this.pitch = damp(this.pitch, 0, 6, dt);
      this.roll = damp(this.roll, Math.round(this.roll / Math.PI) * Math.PI + 0.45, 5, dt);
    }
    const sink = ss(t, this.elder ? 4 : 2.8, this.elder ? 6 : 4.4) * 2.6 * this.size;
    this.root.position.set(p.x, p.y - sink, p.z);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, "YXZ");
    for (const w of r.wings) { w.inner.rotation.z = damp(w.inner.rotation.z, w.side * (this.crashed ? 0.1 : 1.1), 4, dt); w.outer.rotation.z = damp(w.outer.rotation.z, w.side * (this.crashed ? -0.15 : 0.5), 4, dt); }
    r.neck.forEach((n, i) => { n.rotation.x = damp(n.rotation.x, this.crashed ? 0.12 : -0.2, 4, dt); n.rotation.y = damp(n.rotation.y, 0.12 + i * 0.03, 3, dt); });
    r.jaw.rotation.x = damp(r.jaw.rotation.x, 0.5, 5, dt);
    r.glow.color.multiplyScalar(Math.max(0, 1 - 1.4 * dt));
    if (t > (this.elder ? 6 : 4.4)) this.gone = true;
  }
  dispose() {
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.rig.glow.dispose();
    super.dispose();
  }
}
