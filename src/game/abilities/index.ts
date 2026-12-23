import type { AbilityDef, AbilityId, AbilityKey, HeroDef } from "../config";
import type { Ability, AbilityHost, AbilityState } from "./base";
import { Cleave, Rend } from "./crimson";
import { Arise, type Soldier } from "./shadow";
import { Dash, HollowLance, NullField } from "./spatial";
import { Stasis } from "./time";
import type { Vector3 } from "three";

const MAKE: Record<AbilityId, (d: AbilityDef, h: AbilityHost) => Ability> = {
  phase: (d, h) => new Dash(d, h), shadowstep: (d, h) => new Dash(d, h), timestep: (d, h) => new Dash(d, h),
  null: (d, h) => new NullField(d, h), lance: (d, h) => new HollowLance(d, h),
  rend: (d, h) => new Rend(d, h), cleave: (d, h) => new Cleave(d, h),
  arise: (d, h) => new Arise(d, h), stasis: (d, h) => new Stasis(d, h),
};
export interface AbilityHud { id: AbilityId; key: AbilityKey; name: string; color: string; state: AbilityState; /** 0..1 progress of the current state */ k: number; /** seconds left in the current state */ left: number }

/** Owns a hero's abilities and answers questions the rest of the game asks about them. */
export class AbilitySet {
  readonly list: Ability[];
  constructor(hero: HeroDef, h: AbilityHost, quiet = false) { this.list = hero.abilities.map((d) => MAKE[d.id](d, h)); this.list.forEach((a) => { a.quiet = quiet; }); }
  force(key: AbilityKey) { this.list.find((a) => a.def.key === key)?.force(); }
  cancel() { this.list.forEach((a) => a.cancel()); }
  press(key: AbilityKey) {
    // One cast at a time; dashes may interrupt nothing but never overlap a wind-up
    if (this.list.some((a) => a.state === "cast")) return false;
    return this.list.find((a) => a.def.key === key)?.press() ?? false;
  }
  update(dt: number, recharge: number) { for (const a of this.list) a.update(dt, recharge); }
  slow(p: Vector3, kind: "enemy" | "shot") { let k = 1; for (const a of this.list) k *= a.slow(p, kind); return k; }
  guard() { let k = 1; for (const a of this.list) k *= a.guard(); return k; }
  get casting() { return this.list.some((a) => a.state === "cast"); }
  get soldiers(): Soldier[] { for (const a of this.list) if (a instanceof Arise) return a.soldiers; return []; }
  hud(): AbilityHud[] {
    return this.list.map((a) => {
      const d = a.def, dur = a.state === "cast" ? d.cast : a.state === "active" ? d.active : a.state === "cooldown" ? d.cooldown : 1;
      return { id: d.id, key: d.key, name: d.name, color: d.color, state: a.state, k: a.state === "ready" ? 1 : Math.min(1, a.t / dur), left: a.state === "ready" ? 0 : Math.max(0, dur - a.t) };
    });
  }
  dispose() { this.list.forEach((a) => a.dispose()); }
}
