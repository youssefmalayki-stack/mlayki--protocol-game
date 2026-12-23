import * as THREE from "three";
import { sound } from "../audio";
import { Enemy, angleTo, type EnemyCtx } from "./base";
import { makeRig, type BoneName, type HumanId, type Rig } from "./models";

const { damp, clamp, lerp } = THREE.MathUtils;
const ss = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
const GRAV = 21;
const SCALE: Partial<Record<HumanId, number>> = { runner: 0.95, archer: 1.02 };

const ACTS = ["none", "melee", "leap", "shoot", "slam", "charge", "dodge"] as const;
type Act = "none" | "melee" | "leap" | "shoot" | "slam" | "charge" | "dodge";
interface Chunk { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; floor: number }

const _d = new THREE.Vector3(), _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class Humanoid extends Enemy {
  root: THREE.Group;
  private rig: Rig;
  private id: HumanId;
  private scale: number;
  private phase = Math.random() * 6;
  private act: Act = "none";
  private actT = 0;
  private actDur = 1;
  private struck = false;
  private shots = 0;
  private cd = 0.6 + Math.random();
  private leapCd = 1 + Math.random() * 2;
  private chargeCd = 3;
  private dodgeCd = 1 + Math.random();
  private strafe = Math.random() < 0.5 ? 1 : -1;
  private strafeT = 1 + Math.random() * 2;
  private losT = 0;
  private los = false;
  private walk = true;
  private grounded = true;
  private lean = 0;
  private moveK = 0;
  private fast: number;
  private side = new THREE.Vector3();
  private chunks: Chunk[] = [];
  private fallDir = 1;
  /** dropped off the rooftops */
  fell = false;
  private stuck = 0;
  private lastPos = new THREE.Vector3();
  private twitch = Math.random() * 10;

  constructor(id: HumanId, at: THREE.Vector3, hpMul: number, wave: number, facing = 0) {
    super(id, hpMul);
    this.id = id;
    this.scale = (SCALE[id] ?? 1) * (id === "brute" ? 1 : 0.97 + Math.random() * 0.08);
    this.rig = makeRig(id, this.def.color, this.scale);
    this.root = this.rig.root;
    this.pos.copy(at);
    this.initMats(this.rig.mats);
    this.spawnT = 0.7;
    this.yaw = facing;
    this.flashMats = this.rig.mats;
    // A growing share of zombies sprint in later waves
    this.fast = id === "zombie" && Math.random() < Math.min(0.75, (wave - 2) * 0.13) ? 1.95 : 1;
    this.lastPos.copy(at);
    this.root.position.copy(at);
    this.root.visible = false;
  }

  get isFast() { return this.fast > 1; }
  set isFast(v: boolean) { this.fast = v ? 1.95 : 1; }
  wireOut() { return [ACTS.indexOf(this.act), this.actT, this.actDur, +this.grounded, Math.atan2(this.side.x, this.side.z)]; }
  protected wireAnim(w: number[]) {
    const a = ACTS[w[0]] ?? "none";
    if (a !== this.act) this.start(a, w[2] || 1);
    this.actT = w[1];
    this.grounded = !!w[3];
    this.side.set(Math.sin(w[4]), 0, Math.cos(w[4]));
  }
  puppet(c: EnemyCtx, x: number, y: number, z: number, yaw: number) {
    this.baseTick(c.dt);
    const dt = Math.max(0.001, c.dt), p = this.pos;
    if (!this.root.visible) { this.root.visible = true; this.lastPos.set(x, y, z); }
    p.set(x, y, z);
    this.yaw = yaw;
    this.vel.subVectors(p, this.lastPos).divideScalar(dt);
    this.lastPos.copy(p);
    const moved = Math.min(14, Math.hypot(this.vel.x, this.vel.z));
    this.moveK = damp(this.moveK, clamp(moved / 4, 0, 1.4), 12, dt);
    this.lean = damp(this.lean, clamp(this.vel.x * Math.cos(yaw) - this.vel.z * Math.sin(yaw), -5, 5), 8, dt);
    this.phase += dt * (1.6 + moved * (this.id === "brute" ? 1.35 : this.id === "zombie" ? 2 : 1.9));
    if (this.act !== "none") {
      this.actT = Math.min(1, this.actT + dt / this.actDur);
      if (this.act === "melee" && !this.struck && this.actT > 0.48) { this.struck = true; const h = c.hear(p); sound.swing(h.v, h.pan); }
      if (this.act === "charge" && Math.random() < 0.5) c.fx.dust(p, 1, 2);
    }
    if (Math.random() < dt * 0.09) { const h = c.hear(p); sound.enemyVoice(this.id, h.v, h.pan); }
    this.pose(c, c.player.y - p.y, Math.hypot(c.player.x - p.x, c.player.z - p.z));
  }

  protected refreshZones() {
    const b = this.rig.b, s = this.scale, brute = this.id === "brute";
    if (!this.zones.length) for (let i = 0; i < 5; i++) this.zones.push({ p: new THREE.Vector3(), r: 0, head: false });
    this.root.updateMatrixWorld(true);
    const set = (i: number, n: BoneName, y: number, r: number, head = false) => {
      this.zones[i].p.set(0, y, 0).applyMatrix4(b[n].matrixWorld);
      this.zones[i].r = r * s;
      this.zones[i].head = head;
    };
    set(0, "head", brute ? 0.16 : 0.12, brute ? 0.27 : 0.185, true);
    set(1, "spine", this.rig.d.torso * 0.62, brute ? 0.68 : 0.3);
    set(2, "hips", 0.02, brute ? 0.5 : 0.25);
    set(3, "shinL", 0, brute ? 0.28 : 0.17);
    set(4, "shinR", 0, brute ? 0.28 : 0.17);
  }

  guard(dir: THREE.Vector3, head: boolean) {
    // Skeleton knights catch frontal body shots on their shield while advancing.
    if (this.id === "skeleton" && !head && this.act === "none" && this.grounded) {
      const front = -(dir.x * Math.sin(this.yaw) + dir.z * Math.cos(this.yaw));
      if (front > 0.55 && Math.random() < 0.38) return 0.3;
    }
    if (this.id === "brute" && !head) return 0.85;
    return 1;
  }

  private start(a: Act, dur: number) {
    this.act = a;
    this.actT = 0;
    this.actDur = dur;
    this.struck = false;
    this.shots = 0;
  }

  update(c: EnemyCtx) {
    this.baseTick(c.dt);
    if (!this.alive) return this.updateDeath(c);
    const { dt, world } = c, p = this.pos, id = this.id;
    this.root.visible = true;
    if (this.spawnT > 0) {
      this.spawnT = Math.max(0, this.spawnT - dt * (id === "zombie" ? 0.85 : 1.15));
      // March straight out of the gate before engaging
      this.vel.x = Math.sin(this.yaw) * 4.2;
      this.vel.z = Math.cos(this.yaw) * 4.2;
    }
    _d.subVectors(c.player, p);
    const dy = _d.y;
    _d.y = 0;
    const dist = _d.length(), dir = _d.divideScalar(Math.max(0.001, dist));

    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.22 + Math.random() * 0.1;
      _a.copy(p).y += id === "brute" ? 1.6 : 1.25;
      this.los = world.clear(_a, c.eye);
      this.walk = world.openLine(p.x, p.y, p.z, c.player.x, c.player.z);
    }
    this.cd -= dt;
    this.leapCd -= dt;
    this.dodgeCd -= dt;
    this.chargeCd -= dt;
    this.strafeT -= dt;
    if (this.strafeT <= 0) {
      this.strafe *= Math.random() < 0.75 ? -1 : 1;
      this.strafeT = 0.8 + Math.random() * 1.8;
    }

    // --- decide -----------------------------------------------------------
    const s = c.scale, def = this.def, ranged = id === "archer" || id === "stalker";
    const busy = this.act !== "none" || this.spawnT > 0;
    if (!busy && this.grounded && c.alive) {
      const aimed = this.dodgeCd <= 0 && c.firing && def.dodge > 0 && dist > 3.5;
      if (aimed) {
        _a.copy(p).y += 1;
        _a.sub(c.eye);
        const len = _a.length();
        if (_a.divideScalar(len).dot(c.aim) > 1 - 0.9 / (len * len + 8)) {
          if (Math.random() < def.dodge * s.dodge) {
            this.side.set(dir.z, 0, -dir.x).multiplyScalar(this.strafe);
            this.start("dodge", 0.42);
            this.dodgeCd = 1.4 + Math.random() * 1.6;
          } else this.dodgeCd = 0.5;
        }
      }
      if (this.act === "none") {
        if (ranged) {
          if (this.cd <= 0 && this.los && dist < def.range) this.start("shoot", id === "archer" ? 1.15 : 1.05);
        } else {
          const reach = def.range + 0.35;
          if (dist < reach && Math.abs(dy) < 2 && this.cd <= 0) this.start(id === "brute" ? "slam" : "melee", { zombie: 0.95, marauder: 0.85, skeleton: 0.72, runner: 0.55, brute: 1.35 }[id as "zombie"]);
          else if (id === "brute" && this.los && this.chargeCd <= 0 && dist > 8 && dist < 22 && Math.abs(dy) < 1) {
            this.start("charge", 2.1);
            this.side.copy(dir);
            const h = c.hear(p);
            sound.enemyVoice(id, h.v, h.pan);
          }
          // Leap onto cover after a camping player, or as the knight's gap closer
          else if (this.leapCd <= 0 && ((dy > 1 && dist < 6) || ((id === "skeleton" || id === "runner") && this.los && dist > 4 && dist < 8.5 && Math.random() < 0.02 * s.dodge))) {
            const h = Math.max(0.9, dy + 0.9), vy = Math.sqrt(2 * GRAV * h), air = vy / GRAV + Math.sqrt((2 * Math.max(0.05, h - dy)) / GRAV);
            this.vel.set((dir.x * Math.max(0.5, dist - 0.7)) / air, vy, (dir.z * Math.max(0.5, dist - 0.7)) / air);
            this.start("leap", air + 0.25);
            this.leapCd = 2.6 + Math.random() * 2;
            this.grounded = false;
          }
        }
      }
    }

    // --- act --------------------------------------------------------------
    let want = 0;
    _v.set(0, 0, 0);
    let face = this.spawnT > 0 ? this.yaw : Math.atan2(dir.x, dir.z);
    if (this.act !== "none") {
      this.actT += dt / this.actDur;
      const u = this.actT;
      if (this.act === "melee") {
        const hitAt = 0.48;
        if (id === "zombie" && u > 0.3 && u < 0.55) { _v.copy(dir); want = 4.6; }
        else if (id !== "zombie" && u < hitAt) { _v.copy(dir); want = def.speed * 0.7; }
        if (!this.struck && u >= hitAt) {
          this.struck = true;
          const h = c.hear(p);
          sound.swing(h.v, h.pan);
          if (dist < def.range + 0.25 && Math.abs(dy) < 2.1) c.hurt(def.damage * s.damage, p, 2.5);
        }
      } else if (this.act === "leap") {
        if (!this.struck && dist < 1.7 && Math.abs(dy) < 1.7 && u > 0.35) {
          this.struck = true;
          const h = c.hear(p);
          sound.swing(h.v, h.pan);
          c.hurt(def.damage * 1.15 * s.damage, p, 4);
        }
        if (this.grounded && u > 0.4) this.actT = Math.max(this.actT, 0.9);
      } else if (this.act === "slam") {
        if (!this.struck && u >= 0.52) {
          this.struck = true;
          _a.copy(p).addScaledVector(dir, 1.4);
          c.shockwave(_a, 8.5, def.damage * s.damage, 0xff5a2a);
          if (dist < def.range) c.hurt(def.damage * 0.5 * s.damage, p, 9);
          c.shake(p, 0.65);
          sound.explosion(true, c.hear(p).v);
        }
      } else if (this.act === "charge") {
        if (u > 0.22) {
          _v.copy(this.side);
          want = 10.5;
          face = Math.atan2(this.side.x, this.side.z);
          if (Math.random() < 0.5) c.fx.dust(p, 1, 2);
          if (!this.struck && dist < 1.9 && Math.abs(dy) < 2) {
            this.struck = true;
            c.hurt(def.damage * s.damage, p, 14);
            c.shake(p, 0.6);
          }
          if (u > 0.35 && this.moveK < 0.18) this.actT = 1;
        } else if (dist > 0.1) this.side.copy(dir);
        if (this.actT >= 1) this.chargeCd = 6;
      } else if (this.act === "shoot") {
        const n = id === "stalker" ? 3 : 1, at = id === "stalker" ? 0.45 + this.shots * 0.15 : 0.66;
        if (this.shots < n && u >= at) {
          this.shots++;
          this.fire(c, dist);
        }
      } else if (this.act === "dodge") {
        _v.copy(this.side);
        want = (id === "runner" ? 10 : 8) * (1 - this.actT * 0.6);
      }
      if (this.actT >= 1) {
        if (this.act !== "dodge" && this.act !== "leap") this.cd = def.cooldown * s.cooldown * (0.8 + Math.random() * 0.4);
        this.act = "none";
      }
    } else if (this.spawnT <= 0 && c.alive) {
      // Path around cover through the shared flow field unless there is a clear run
      if (dist < 1.6 || (this.los && dist < 18 && Math.abs(dy) < 1.4 && this.walk)) _v.copy(dir);
      else if (!world.flowDir(c.flow, p.x, p.y, p.z, _v)) _v.copy(dir);
      want = def.speed * s.speed * this.fast;
      if (ranged) {
        const pref = 14;
        if (this.los) {
          const push = dist > pref + 5 ? 1 : dist < pref - 4 ? -1 : 0;
          _v.multiplyScalar(push);
          _v.x += dir.z * this.strafe * 1.1;
          _v.z -= dir.x * this.strafe * 1.1;
          if (!push) want *= 0.8;
        }
      } else if (dist > 3 && this.los) {
        const weave = id === "runner" ? Math.sin(c.time * 3.4 + this.twitch) * 1.25 : id === "skeleton" ? this.strafe * 0.55 : id === "marauder" ? this.strafe * 0.3 : 0;
        _v.x += dir.z * weave;
        _v.z -= dir.x * weave;
      }
      if (!ranged && dist < 1.25) want = 0;
      if (id === "zombie") want *= 0.75 + 0.25 * Math.sin(this.phase * 2);
      _v.normalize();
    } else if (!c.alive) want = 0;

    // --- integrate ----------------------------------------------------------
    if (this.grounded && this.spawnT <= 0) {
      const acc = this.act === "dodge" ? 30 : 9;
      this.vel.x = damp(this.vel.x, _v.x * want, acc, dt);
      this.vel.z = damp(this.vel.z, _v.z * want, acc, dt);
    }
    this.vel.y -= GRAV * dt;
    p.addScaledVector(this.vel, dt);
    const floor = world.floor(p.x, p.z, p.y, def.radius);
    if (p.y < -14) { this.fell = true; return; }
    if (p.y <= floor) {
      if (!this.grounded && this.vel.y < -7) c.fx.dust(p, 5, 2);
      p.y = floor;
      this.vel.y = 0;
      this.grounded = true;
    } else if (p.y > floor + 0.08) this.grounded = false;
    world.collide(p, def.radius, def.height, 0.5);

    const moved = Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z) / Math.max(dt, 0.001);
    this.lastPos.copy(p);
    this.moveK = damp(this.moveK, clamp(moved / 4, 0, 1.4), 12, dt);
    // Nudge anything wedged against geometry
    if (want > 1 && moved < 0.4 && this.grounded) {
      this.stuck += dt;
      if (this.stuck > 0.7) { this.strafe *= -1; this.vel.x += -dir.z * this.strafe * 5; this.vel.z += dir.x * this.strafe * 5; this.stuck = 0; if (dist < 9) this.vel.y = 7.5; }
    } else this.stuck = Math.max(0, this.stuck - dt);

    const turn = this.act === "charge" ? 5 : id === "zombie" ? 5 : 10;
    const da = angleTo(this.yaw, face);
    this.yaw += da * Math.min(1, turn * dt);
    this.lean = damp(this.lean, clamp(this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw), -5, 5), 8, dt);
    this.phase += dt * (1.6 + moved * (id === "brute" ? 1.35 : id === "zombie" ? 2 : 1.9));
    if (Math.random() < dt * 0.09) {
      const h = c.hear(p);
      sound.enemyVoice(id, h.v, h.pan);
    }
    this.pose(c, dy, dist);
  }

  private fire(c: EnemyCtx, dist: number) {
    const id = this.id, h = c.hear(this.pos);
    this.root.updateMatrixWorld(true);
    _a.set(0, -this.rig.d.fore - 0.3, 0.05).applyMatrix4(this.rig.b[id === "archer" ? "foreL" : "foreR"].matrixWorld);
    if (id === "archer") _a.set(0, -this.rig.d.fore, 0).applyMatrix4(this.rig.b.foreL.matrixWorld);
    const speed = id === "archer" ? 34 : 24, lead = (dist / speed) * (id === "archer" ? 0.75 : 0.45);
    _b.copy(c.eye).addScaledVector(c.playerVel, lead);
    _b.y -= 0.35;
    const err = 0.035 * dist * (1.3 - Math.min(1, c.scale.dodge));
    _b.x += (Math.random() - 0.5) * err;
    _b.y += (Math.random() - 0.5) * err * 0.6;
    _b.z += (Math.random() - 0.5) * err;
    if (id === "archer") {
      _b.y += dist * dist * 0.0011;
      sound.arrow(h.v, h.pan);
    } else sound.plasma(h.v, h.pan);
    const vel = new THREE.Vector3().subVectors(_b, _a).normalize().multiplyScalar(speed);
    c.shoot(id === "archer" ? "arrow" : "plasma", _a, vel, this.def.damage * c.scale.damage);
  }

  private pose(c: EnemyCtx, dy: number, dist: number) {
    const { b, d } = this.rig, id = this.id, ph = this.phase, k = Math.min(1.25, this.moveK), t = c.time + this.twitch, dt = c.dt;
    const sw = Math.sin(ph), cw = Math.cos(ph);
    const zombie = id === "zombie", bone = id === "skeleton" || id === "archer", brute = id === "brute", runner = id === "runner";
    // Base walk cycle
    const amp = (zombie ? (this.fast > 1 ? 0.75 : 0.42) : brute ? 0.5 : runner ? 0.95 : 0.72) * k;
    const T: Record<BoneName, [number, number, number]> = {
      hips: [0, sw * 0.08 * k, cw * 0.05 * k], spine: [0.06 + k * 0.1, -sw * 0.12 * k, 0], head: [0, 0, 0], jaw: [0.04, 0, 0],
      armL: [-sw * amp * 0.8, 0, -0.12], armR: [sw * amp * 0.8, 0, 0.12], foreL: [-0.35 - k * 0.25, 0, 0], foreR: [-0.35 - k * 0.25, 0, 0],
      legL: [sw * amp, 0, -0.03], legR: [-sw * amp, 0, 0.03], shinL: [Math.max(0, -cw) * amp * 1.35 + 0.06, 0, 0], shinR: [Math.max(0, cw) * amp * 1.35 + 0.06, 0, 0],
    };
    let hy = d.hip - 0.035 - Math.abs(sw) * 0.045 * k * (brute ? 2 : 1), hz = 0;
    T.head[0] = clamp(-Math.atan2(dy + 0.2, Math.max(1.5, dist)) * 0.7, -0.6, 0.4) - T.spine[0] * 0.6;

    if (zombie) {
      // Dragging limp, reaching arms, lolling head
      T.spine = [0.3 + Math.sin(t * 1.1) * 0.05 + (this.fast > 1 ? 0.18 : 0), sw * 0.16, Math.sin(ph) * 0.11];
      T.head = [-0.28 + Math.sin(t * 0.9) * 0.1, Math.sin(t * 0.63) * 0.22, 0.24 + Math.sin(t * 1.7) * 0.1 + (Math.sin(t * 9) > 0.97 ? 0.25 : 0)];
      T.jaw = [0.32 + Math.sin(t * 2.6) * 0.13, 0, 0];
      T.armL = [-1.42 + Math.sin(t * 1.9) * 0.12 + sw * 0.1, 0.12, -0.06];
      T.armR = [-1.12 + Math.sin(t * 1.5 + 1) * 0.15 - sw * 0.1, -0.1, 0.1];
      T.foreL = [-0.22, 0, 0]; T.foreR = [-0.42, 0, 0];
      T.legR[0] *= 0.6; T.shinR[0] = 0.12; T.hips[2] = sw * 0.09;
    } else if (id === "skeleton") {
      T.spine[0] = 0.16; T.armR = [-0.55 + sw * amp * 0.3, 0, 0.3]; T.foreR = [-1, 0, 0];
      T.armL = [-0.85, 0.35, -0.3]; T.foreL = [-1.05, 0, 0]; T.jaw[0] = 0.08 + Math.max(0, Math.sin(t * 13)) * 0.1 * k;
    } else if (runner) {
      T.spine[0] = 0.5 * Math.min(1, k + 0.3); T.head[0] = -0.45; T.armL = [0.75 - sw * 0.5, 0, -0.35]; T.armR = [0.75 + sw * 0.5, 0, 0.35]; T.foreL = T.foreR = [-0.5, 0, 0];
      hy -= 0.08;
    } else if (brute) {
      T.spine = [0.16, -sw * 0.14, sw * 0.07]; T.armL[2] = -0.26; T.armR[2] = 0.26;
      hy += Math.abs(cw) * 0.06 * k;
    } else if (id === "stalker") {
      T.armR = [-1.25, -0.08, 0.05]; T.foreR = [-0.25, 0, 0]; T.armL = [-0.6, 0.3, -0.1]; T.foreL = [-1, 0, 0];
    } else if (id === "archer") {
      T.armL = [-0.75, 0.2, -0.1]; T.foreL = [-0.35, 0, 0];
    }
    T.spine[2] += -this.lean * 0.035;

    // Overlays
    const u = this.actT;
    if (this.act === "melee") {
      const w = ss(u, 0, 0.4) * (1 - ss(u, 0.42, 0.54)), h = ss(u, 0.42, 0.54) * (1 - ss(u, 0.62, 1));
      if (zombie) {
        T.spine[0] += -w * 0.45 + h * 0.4; T.armL[0] += -w * 0.9 + h * 0.3; T.armR[0] += -w * 1.1 + h * 0.3; T.jaw[0] += (w + h) * 0.45; T.head[0] += -w * 0.3 + h * 0.35; hz = h * 0.15;
        T.armL[2] += h * 0.4; T.armR[2] -= h * 0.4;
      } else if (id === "skeleton") {
        // Overhead cut across the body
        T.armR = [lerp(T.armR[0], -2.9, w) + h * -0.2, 0, 0.3 - w * 0.2 - h * 0.6]; T.foreR = [lerp(-0.9, -1.3, w) + h * 0.8, 0, 0];
        T.spine[1] += w * 0.6 - h * 0.7; T.spine[0] += -w * 0.2 + h * 0.4; T.jaw[0] = 0.35 * (w + h); hz = h * 0.2;
      } else if (runner) {
        T.armL = [-w * 2.6 - h * 0.6, 0, -0.3 + h * 0.8]; T.armR = [-w * 2.6 - h * 0.6, 0, 0.3 - h * 0.8]; T.spine[0] += h * 0.35 - w * 0.4;
      } else {
        T.armL = [-w * 2.8 - h * 1, 0, 0.12]; T.armR = [-w * 2.8 - h * 1, 0, -0.12]; T.foreL = T.foreR = [-0.6 + h * 0.5, 0, 0]; T.spine[0] += -w * 0.35 + h * 0.6; hy -= h * 0.1;
      }
    } else if (this.act === "slam") {
      const w = ss(u, 0, 0.42) * (1 - ss(u, 0.46, 0.54)), h = ss(u, 0.46, 0.54) * (1 - ss(u, 0.7, 1));
      T.armL = [-w * 3 - h * 0.95, 0, -0.1]; T.armR = [-w * 3 - h * 0.95, 0, 0.1]; T.foreL = T.foreR = [-0.3, 0, 0];
      T.spine[0] = 0.12 - w * 0.4 + h * 0.95; T.head[0] = -0.1 - h * 0.5; hy += w * 0.12 - h * 0.34; T.legL[0] = -h * 0.75; T.legR[0] = -h * 0.75; T.shinL[0] = T.shinR[0] = h * 1.4;
    } else if (this.act === "charge") {
      const w = u < 0.22 ? 1 : 0;
      T.spine[0] = w ? 0.45 + Math.sin(t * 24) * 0.04 : 0.6; T.head[0] = -0.4; T.armL = [w ? 0.6 : -sw * 0.9, 0, -0.4]; T.armR = [w ? 0.6 : sw * 0.9, 0, 0.4];
    } else if (this.act === "leap") {
      const a = this.grounded ? 0 : 1;
      T.legL = [-0.9 * a, 0, -0.1]; T.shinL[0] = 1.2 * a; T.legR = [0.35 * a, 0, 0.1]; T.shinR[0] = 0.9 * a;
      T.armR = [-2.7 + this.actT * 2, 0, 0.2]; T.armL = [-1.7, 0, -0.35]; T.spine[0] = 0.1 + this.actT * 0.45; T.jaw[0] = 0.5;
    } else if (this.act === "shoot") {
      if (id === "archer") {
        const draw = ss(u, 0.08, 0.6) * (1 - ss(u, 0.655, 0.69)), up = ss(u, 0, 0.2) * (1 - ss(u, 0.85, 1));
        T.spine[1] = -0.95 * up; T.head[1] = 0.9 * up; T.armL = [lerp(T.armL[0], -1.5, up), 0.92 * up, -0.1]; T.foreL = [-0.05, 0, 0];
        T.armR = [-1.45 * up, 0.75 * up - draw * 0.95, 0.35 * draw]; T.foreR = [-0.5 - draw * 1.75, 0, 0];
        this.rig.eye.color.set(this.def.color).multiplyScalar(3.4 + draw * 5);
      } else {
        const charge = ss(u, 0, 0.42) * (1 - ss(u, 0.75, 0.9)), kick = Math.max(0, 1 - Math.abs(u - 0.47 - (this.shots - 1) * 0.15) * 16);
        T.armR = [-1.5 - kick * 0.25, -0.05, 0]; T.foreR = [-0.06, 0, 0]; T.armL = [-1.4, 0.55, 0]; T.foreL = [-0.45, 0, 0]; T.spine[0] = 0.12 - kick * 0.12;
        this.rig.eye.color.set(this.def.color).multiplyScalar(3 + charge * 6);
      }
    } else if (this.act === "dodge") {
      const r = Math.sin(Math.min(1, u) * Math.PI), s = this.side.x * Math.cos(this.yaw) - this.side.z * Math.sin(this.yaw);
      T.hips[2] = -Math.sign(s) * r * 0.75; hy -= r * 0.24; T.legL[2] = -r * 0.5; T.legR[2] = r * 0.5; T.spine[2] += Math.sign(s) * r * 0.3;
    }
    if (!this.grounded && this.act !== "leap") { T.legL[0] = -0.5; T.shinL[0] = 0.9; T.legR[0] = 0.2; T.shinR[0] = 0.6; }
    if (this.flash > 0) { T.spine[0] -= 0.22; T.head[0] -= 0.2; }
    if (bone && this.act !== "shoot") this.rig.eye.color.set(this.def.color).multiplyScalar(3 + Math.sin(t * 6) * 0.8);

    const speed = this.act === "none" ? 14 : 26;
    for (const n in T) {
      const r = b[n as BoneName].rotation, q = T[n as BoneName];
      r.x = damp(r.x, q[0], speed, dt);
      r.y = damp(r.y, q[1], speed, dt);
      r.z = damp(r.z, q[2], speed, dt);
    }
    b.hips.position.y = damp(b.hips.position.y, hy, 20, dt);
    b.hips.position.z = damp(b.hips.position.z, hz, 14, dt);
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
  }

  shove(v: THREE.Vector3) {
    super.shove(v);
    if (v.y > 2 && this.def.knock < 4) { this.vel.y = Math.max(this.vel.y, v.y); this.grounded = false; this.act = "none"; }
  }

  onDeath(c: EnemyCtx, dir: THREE.Vector3) {
    this.alive = false;
    this.fallDir = dir.x * Math.sin(this.yaw) + dir.z * Math.cos(this.yaw) > 0 ? 1 : -1;
    this.vel.set(dir.x * 3.4, 0, dir.z * 3.4).divideScalar(Math.sqrt(this.def.knock));
    this.center(_a);
    if (this.id === "skeleton" || this.id === "archer") {
      // The rig falls apart into tumbling bones
      sound.bones();
      this.root.updateMatrixWorld(true);
      const scene = this.root.parent!;
      for (const n of Object.keys(this.rig.b) as BoneName[]) {
        const o = this.rig.b[n];
        scene.attach(o);
        this.chunks.push({ o, floor: this.pos.y + 0.05, v: new THREE.Vector3(dir.x * 3 + (Math.random() - 0.5) * 3.4, 1.4 + Math.random() * 3.2, dir.z * 3 + (Math.random() - 0.5) * 3.4), w: new THREE.Vector3((Math.random() - 0.5) * 13, (Math.random() - 0.5) * 13, (Math.random() - 0.5) * 13) });
      }
      this.rig.eye.color.setScalar(0.02);
      c.fx.burst(_a, 16, 0xe8dcc0, 5, { up: 2, grav: 12, size: 0.07 });
    } else if (this.id === "zombie") {
      c.fx.burst(_a, 18, 0x4a6a1c, 4, { up: 1.5, grav: 11, size: 0.1 });
      this.rig.eye.color.setScalar(0.02);
    } else {
      c.fx.explosion(_a, this.id === "brute" ? 1.5 : 0.7, this.def.color);
      sound.explosion(this.id === "brute", c.hear(this.pos).v * 0.7);
      if (this.id === "brute") c.shake(this.pos, 0.6);
      this.rig.eye.color.setScalar(0.05);
    }
  }

  private updateDeath(c: EnemyCtx) {
    const dt = c.dt, t = (this.dead += dt);
    if (this.chunks.length) {
      for (const k of this.chunks) {
        k.v.y -= 16 * dt;
        k.o.position.addScaledVector(k.v, dt);
        k.o.rotation.x += k.w.x * dt;
        k.o.rotation.y += k.w.y * dt;
        k.o.rotation.z += k.w.z * dt;
        if (k.o.position.y < k.floor) {
          k.o.position.y = k.floor;
          k.v.multiplyScalar(0.45).setY(Math.abs(k.v.y) * 0.32);
          k.w.multiplyScalar(0.42);
        }
        if (t > 2) k.o.position.y -= (t - 2) * dt * 1.2, (k.floor -= (t - 2) * dt * 1.2);
      }
      if (t > 3) this.gone = true;
      return;
    }
    const b = this.rig.b, f = ss(t, 0, 0.62), g = f * f, brute = this.id === "brute";
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.vel.multiplyScalar(Math.max(0, 1 - 4 * dt));
    c.world.collide(this.pos, this.def.radius, this.def.height, 0.5);
    // Knees buckle first, then the body topples along the shot
    const buckle = ss(t, 0, 0.3) * (1 - ss(t, 0.35, 0.75));
    this.root.rotation.set(this.fallDir * g * (Math.PI / 2 - 0.06), this.yaw, 0, "YXZ");
    this.root.position.set(this.pos.x, this.pos.y + g * (brute ? 0.4 : 0.16) - ss(t, 1.7, 3) * 1.1, this.pos.z);
    b.hips.position.y = damp(b.hips.position.y, this.rig.d.hip - buckle * 0.38, 12, dt);
    const set = (n: BoneName, x: number, z = 0) => { b[n].rotation.x = damp(b[n].rotation.x, x, 7, dt); b[n].rotation.z = damp(b[n].rotation.z, z, 7, dt); };
    set("legL", -buckle * 1.1 - 0.15); set("legR", -buckle * 0.8 + 0.1); set("shinL", buckle * 1.7 + 0.25); set("shinR", buckle * 1.4 + 0.12);
    set("armL", this.fallDir > 0 ? -2.4 : -0.3, -0.8); set("armR", this.fallDir > 0 ? -2 : 0.2, 0.9); set("foreL", -0.4); set("foreR", -0.6); set("spine", 0.05, 0.1); set("head", -0.2, 0.35); set("jaw", 0.4);
    if (t > 0.5 && t - dt <= 0.5) { c.fx.dust(this.pos, brute ? 16 : 6, 2.2); if (brute) c.shake(this.pos, 0.4); }
    if (t > 3) this.gone = true;
  }

  dispose() {
    this.chunks.forEach((k) => k.o.removeFromParent());
    this.rig.eye.dispose();
    super.dispose();
  }
}
