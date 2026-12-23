import * as THREE from "three";
import { ENEMIES, type EnemyDef, type EnemyId, type waveScale } from "../config";
import type { Effects } from "../effects";
import type { World } from "../physics";

export type ShotKind = "arrow" | "plasma" | "fireball" | "bigfire";
export interface EnemyCtx {
  dt: number;
  time: number;
  world: World;
  fx: Effects;
  player: THREE.Vector3;
  eye: THREE.Vector3;
  playerVel: THREE.Vector3;
  playerGrounded: boolean;
  aim: THREE.Vector3;
  firing: boolean;
  alive: boolean;
  scale: ReturnType<typeof waveScale>;
  ceiling: number;
  hurt: (dmg: number, from: THREE.Vector3, shove?: number) => void;
  shoot: (kind: ShotKind, from: THREE.Vector3, vel: THREE.Vector3, dmg: number) => void;
  shockwave: (at: THREE.Vector3, radius: number, dmg: number, color: number) => void;
  /** distance attenuated volume and stereo pan for a world position */
  hear: (p: THREE.Vector3) => { v: number; pan: number };
  shake: (at: THREE.Vector3, amount: number) => void;
  /** which pathfinding field leads to this target */
  flow: string;
}
export interface HitZone { p: THREE.Vector3; r: number; head: boolean }

const _oc = new THREE.Vector3();
let uid = 1;

export abstract class Enemy {
  uid = uid++;
  def: EnemyDef;
  hp: number;
  maxHp: number;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  alive = true;
  /** seconds since death */
  dead = 0;
  gone = false;
  spawnT = 0;
  flash = 0;
  flying = false;
  /** sent to destroy the objective instead of the player */
  raider = false;
  /** player currently being hunted, and seconds until that is reconsidered */
  target = "";
  targetT = 0;
  /** last player to land a hit, for credit when it falls off the map */
  lastBy = "";
  abstract root: THREE.Object3D;
  protected zones: HitZone[] = [];
  protected flashMats: THREE.MeshStandardMaterial[] = [];
  private baseEmissive: { c: THREE.Color; i: number }[] = [];
  private bar: THREE.Sprite | null = null;
  private barBg: THREE.Sprite | null = null;
  private barT = 0;

  constructor(id: EnemyId, hpMul: number) {
    this.def = ENEMIES[id];
    this.maxHp = this.hp = Math.round(this.def.hp * hpMul);
  }
  protected initMats(m: THREE.MeshStandardMaterial[]) {
    this.flashMats = m;
    this.baseEmissive = m.map((x) => ({ c: x.emissive.clone(), i: x.emissiveIntensity }));
  }
  /** World-space spheres used for hit detection. */
  protected abstract refreshZones(): void;
  abstract update(c: EnemyCtx): void;
  /** Animation state for other players' copies of this enemy. */
  abstract wireOut(): number[];
  protected abstract wireAnim(w: number[]): void;
  /** Moves and animates a copy whose behaviour is decided on the host. */
  abstract puppet(c: EnemyCtx, x: number, y: number, z: number, yaw: number): void;
  wireIn(hp: number, w: number[]) {
    if (hp < this.hp) { this.flash = 0.09; this.barT = 3; }
    this.hp = hp;
    this.wireAnim(w);
  }
  abstract onDeath(c: EnemyCtx, dir: THREE.Vector3): void;
  /** Multiplier applied to incoming damage, letting a type block or shrug off shots. */
  guard(_dir: THREE.Vector3, _head: boolean) {
    return 1;
  }

  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number, pad = 0): { t: number; head: boolean } | null {
    if (!this.alive || this.spawnT > 0.35) return null;
    this.refreshZones();
    let best = max, head = false, found = false;
    for (const z of this.zones) {
      _oc.subVectors(z.p, o);
      const b = _oc.dot(d), r = z.r + pad;
      if (b < 0) continue;
      const c = _oc.lengthSq() - b * b;
      if (c > r * r) continue;
      const t = b - Math.sqrt(r * r - c);
      if (t < best) { best = Math.max(0, t); head = z.head; found = true; }
      else if (z.head && found && t < best + 0.25) head = true;
    }
    return found ? { t: best, head } : null;
  }
  center(out: THREE.Vector3) {
    return out.copy(this.pos).setY(this.pos.y + this.def.height * 0.55);
  }
  damage(amount: number, dir: THREE.Vector3, force: number) {
    this.hp -= amount;
    this.flash = 0.09;
    this.barT = 3;
    if (!this.flying) this.vel.addScaledVector(dir, (force * 3.2) / this.def.knock);
    return this.hp <= 0;
  }
  /** Physical push from blasts, barriers and heavy strikes. */
  shove(v: THREE.Vector3) {
    this.vel.addScaledVector(v, 1 / Math.sqrt(this.def.knock));
  }
  protected baseTick(dt: number) {
    this.flash = Math.max(0, this.flash - dt);
    const on = this.flash > 0;
    this.flashMats.forEach((m, i) => {
      if (on) { m.emissive.setRGB(1, 0.75, 0.6); m.emissiveIntensity = 0.55; }
      else { m.emissive.copy(this.baseEmissive[i].c); m.emissiveIntensity = this.baseEmissive[i].i; }
    });
    // Health bar only appears once something has taken damage.
    if (this.barT > 0 && this.def.id !== "elder") {
      if (!this.bar) {
        const mk = (c: number, o: number) => {
          const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, fog: false }));
          s.renderOrder = 20;
          return s;
        };
        this.barBg = mk(0x05070f, 0.75);
        this.bar = mk(0x6dff8a, 0.95);
        this.bar.center.set(0, 0.5);
        this.bar.renderOrder = 21;
        this.root.parent?.add(this.barBg, this.bar);
      }
      this.barT -= dt;
      const w = Math.max(0.8, this.def.radius * 1.7), k = Math.max(0.001, this.hp / this.maxHp);
      const y = this.pos.y + this.def.height + 0.38;
      this.barBg!.position.set(this.pos.x, y, this.pos.z);
      this.barBg!.scale.set(w + 0.05, 0.12, 1);
      this.bar.position.copy(this.barBg!.position);
      this.bar.center.set(0.5 / k, 0.5);
      this.bar.scale.set(w * k, 0.07, 1);
      this.bar.material.color.set(k > 0.55 ? 0x6dff8a : k > 0.28 ? 0xffc23c : 0xff4a3c);
    }
    const show = this.alive && this.barT > 0;
    if (this.bar) this.bar.visible = this.barBg!.visible = show;
  }
  dispose() {
    this.root.removeFromParent();
    for (const s of [this.bar, this.barBg]) if (s) { s.removeFromParent(); s.material.dispose(); }
    this.flashMats.forEach((m) => m.dispose());
  }
}
export const angleTo = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
