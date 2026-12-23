import * as THREE from "three";
import { sound } from "./audio";
import { ENEMIES, buildWave, partyScale, waveScale, type EnemyId, type PickupId } from "./config";
import type { Game } from "./engine";
import { Dragon } from "./enemies/dragon";
import { Humanoid } from "./enemies/humanoid";
import type { Gate } from "./maps/builder";

export const FINAL_WAVE = 10;
export interface WaveInfo { wave: number; total: number; boss: boolean; fresh: string[]; gates: string[] }
const RAIDERS: EnemyId[] = ["zombie", "marauder", "skeleton", "runner"];

/** Waves, spawn gates and supply drops. */
export class Director {
  wave = 0;
  queue: EnemyId[] = [];
  total = 0;
  rest = 5;
  inWave = false;
  hurt = false;
  active: Gate[] = [];
  /** gates whose doors are up */
  open = new Set<Gate>();
  /** guests are told these numbers by the host */
  private told: { left: number; entering: string[] } | null = null;
  private cd = 0;
  private beep = 0;
  private turn = 0;
  constructor(private g: Game) {}

  /** Pick this wave's gates: always away from the player, more of them as waves climb. */
  private openGates() {
    const p = this.g.player.pos, all = [...this.g.map.gates].sort((a, b) => b.pos.distanceTo(p) - a.pos.distanceTo(p)), far = all.filter((x) => x.pos.distanceTo(p) > 13);
    const n = this.wave >= FINAL_WAVE ? all.length : Math.min(all.length, 2 + Math.floor(this.wave / 3)), pool = this.wave >= FINAL_WAVE ? all : far.length >= 2 ? far : all;
    this.active = pool.sort(() => Math.random() - 0.5).slice(0, n).sort((a, b) => a.label.localeCompare(b.label));
    this.setGates(this.active);
    sound.gate();
  }
  private setGates(on: Gate[]) {
    this.open = new Set(on);
    for (const x of this.g.map.gates) x.set(this.open.has(x));
  }
  get left() { return this.told?.left ?? this.queue.length + this.g.enemies.filter((e) => e.alive).length; }
  get entering() { return this.told?.entering ?? (this.queue.length ? this.active.map((x) => x.label) : []); }
  /** Guest side: mirror the host's wave state. */
  sync(w: number[], entering: string[], open: string[]) {
    [this.wave, , , this.total, this.rest] = w;
    this.inWave = !!w[1];
    this.told = { left: w[2], entering };
    this.active = this.g.map.gates.filter((x) => entering.includes(x.label));
    this.setGates(this.g.map.gates.filter((x) => open.includes(x.label)));
  }
  spawn(id: EnemyId, near?: THREE.Vector3) {
    const { g } = this, s = waveScale(Math.max(1, this.wave)), gate = this.active.length ? this.active[this.turn++ % this.active.length] : g.map.gates[0];
    if (id === "drake" || id === "elder") {
      const e = new Dragon(id === "elder", near ?? gate.pos, s.hp * partyScale(g.party).hp, g.ceiling);
      g.scene.add(e.root);
      g.enemies.push(e);
      g.net?.spawned(e);
      return e;
    }
    const at = near?.clone() ?? gate.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.1 * Math.cos(gate.yaw), 0, -(Math.random() - 0.5) * 1.1 * Math.sin(gate.yaw)));
    const e = new Humanoid(id, at, s.hp * partyScale(g.party).hp, Math.max(1, this.wave), near ? 0 : gate.yaw);
    // A share of ground enemies are sent to destroy the core instead of the player
    if (!near && g.objective.kind === "defend" && RAIDERS.includes(id) && Math.random() < 0.25) e.raider = true;
    g.scene.add(e.root);
    g.enemies.push(e);
    if (!near) g.gateEntry(gate.label);
    g.net?.spawned(e, near ? undefined : gate.label);
    return e;
  }
  update(dt: number) {
    const { g } = this;
    if (!this.inWave) {
      const before = Math.ceil(this.rest);
      this.rest -= dt;
      if (before <= 3 && Math.ceil(this.rest) < before && before > 0 && this.beep !== before) { this.beep = before; sound.countdown(); }
      if (this.rest <= 0) this.begin();
      return;
    }
    const alive = g.enemies.reduce((n, e) => n + (e.alive ? 1 : 0), 0), s = waveScale(this.wave);
    this.cd -= dt;
    if (this.queue.length && this.cd <= 0 && alive < Math.min(30, s.maxAlive + partyScale(g.party).alive)) {
      this.cd = s.spawnGap * (alive < 3 ? 0.45 : 1);
      this.spawn(this.queue.shift()!);
      // Gates close behind the last arrival
      if (!this.queue.length) this.setGates([]);
    }
    if (!this.queue.length && alive === 0) this.clear();
  }
  private begin() {
    const { g } = this;
    this.wave++;
    this.beep = 0;
    this.queue = buildWave(this.wave, g.party);
    // The final wave is an assault: every gate opens and the horde doubles down
    if (this.wave === FINAL_WAVE) this.queue = [...this.queue, ...this.queue.slice(0, 8)];
    this.total = this.queue.length;
    this.inWave = true;
    this.cd = 1.5;
    this.openGates();
    const fresh = Object.values(ENEMIES).filter((e) => e.wave === this.wave && e.id !== "elder" && this.queue.includes(e.id)).map((e) => e.name);
    const info: WaveInfo = { wave: this.wave, total: this.total, boss: this.queue.includes("elder"), fresh, gates: this.active.map((x) => x.label) };
    g.net?.began(info);
    g.onWave(info);
    this.supply();
  }
  private clear() {
    const { g } = this, clean = g.objective.endWave();
    this.inWave = false;
    this.rest = 7;
    this.active = [];
    this.setGates([]);
    g.net?.cleared(this.wave, clean);
    g.onClear(this.wave, clean);
    if (this.wave >= FINAL_WAVE) g.end(true);
  }
  /** Restocks the fixed supply pads at the start of each wave. */
  private supply() {
    const { g } = this, list = g.pickups.list, core = g.objective.core?.pos, free = g.map.pads.filter((p) => !(core && Math.hypot(p.x - core.x, p.z - core.z) < 3) && !list.some((q) => q.pad && q.pos.distanceTo(p) < 1)).sort(() => Math.random() - 0.5);
    const power: PickupId[] = ["rapid", "speed", "aegis"], want: PickupId[] = ["ammo", "health", power[(this.wave - 1) % 3], "shield"];
    for (const id of want) {
      if (list.some((p) => p.pad && p.id === id)) continue;
      const at = free.pop();
      if (!at) return;
      g.dropPickup(id, at.clone().setY(g.world.floor(at.x, at.z, at.y + 0.6, 0.2)), true);
    }
  }
}
