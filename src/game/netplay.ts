import * as THREE from "three";
import { Clock, DELAY, Track } from "@/net/interp";
import type { Session } from "@/net/session";
import { sound } from "./audio";
import { WEAPONS, WEAPON_ORDER, type AbilityKey, type EnemyId, type PickupId, type WeaponId } from "./config";
import type { WaveInfo } from "./director";
import type { Game } from "./engine";
import type { Enemy, ShotKind } from "./enemies/base";
import { Dragon } from "./enemies/dragon";
import { Humanoid } from "./enemies/humanoid";
import { FLAG, RemotePlayer, type PlayerRow } from "./remote";
import { TRACER } from "./weapons/arsenal";

type V3 = [number, number, number];
/** Reliable game events. Host to guests unless noted. */
type Ev =
  | { k: "spawn"; uid: number; id: EnemyId; p: V3; yaw: number; hp: number; fast: boolean; gate?: string }
  | { k: "die"; uid: number; d: V3; head: boolean; by: string; fell: boolean }
  | { k: "hurt"; dmg: number; p: V3; push: number }
  | { k: "eshot"; kind: ShotKind; p: V3; v: V3; dmg: number }
  | { k: "quake"; p: V3; r: number; dmg: number; c: number }
  | { k: "begin"; w: WaveInfo }
  | { k: "clear"; wave: number; clean: boolean }
  | { k: "pick"; nid: number; id: PickupId; p: V3; pad: boolean }
  | { k: "gone"; nid: number }
  | { k: "cap"; label: string }
  | { k: "end"; win: boolean; reason?: "dead" | "core" }
  // guest to host
  | { k: "hit"; uid: number; dmg: number; d: V3; head: boolean; force: number; shove?: V3 }
  | { k: "take"; nid: number }
  // from any player, relayed by the host
  | { k: "abil"; key: AbilityKey; dir: [number, number] }
  | { k: "shot"; w: number; d: V3 };
interface Snap { t: number; pl: [string, PlayerRow][]; en: number[][]; w: [wave: number, inWave: number, left: number, total: number, rest: number]; hud: string[]; open: string[]; o: number[] }
interface Puppet { e: Enemy; track: Track; row: number[] | null; seen: number }

const r2 = (n: number) => Math.round(n * 100) / 100, r3 = (n: number) => Math.round(n * 1000) / 1000;
const v3 = (v: THREE.Vector3): V3 => [r3(v.x), r3(v.y), r3(v.z)], from3 = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);
const RATE = 0.05, LOAD_LIMIT = 90;
const _p = new THREE.Vector3(), _d = new THREE.Vector3();

/** Keeps one player's Game in step with the others. */
export class NetPlay {
  remotes: RemotePlayer[] = [];
  readonly host: boolean;
  private clock = new Clock();
  private puppets = new Map<number, Puppet>();
  private off: () => void;
  private t = 0;
  private waited = 0;
  private ready = false;
  private o: number[] = [];

  constructor(private g: Game, readonly s: Session) {
    this.host = s.isHost;
    for (const m of s.members) if (m.id !== s.me) {
      const r = new RemotePlayer(g, m);
      if (!this.host) r.clock = this.clock;
      this.remotes.push(r);
    }
    this.off = s.attach({ event: (from, e) => this.on(from, e as Ev), state: (from, d) => this.state(from, d), left: (id, name) => this.left(id, name) });
  }
  get me() { return this.s.me; }
  get party() { return 1 + this.remotes.length; }
  /** Names still loading; the first wave waits for them. */
  get waiting() { return this.ready ? [] : this.s.pending.filter((m) => m.id !== this.s.me).map((m) => m.name); }

  // --- outgoing -------------------------------------------------------------------
  private send(e: Ev, o?: { to?: string; skip?: string; from?: string }) { this.s.send(e, o); }
  spawned(e: Enemy, gate?: string) { this.send({ k: "spawn", uid: e.uid, id: e.def.id, p: v3(e.pos), yaw: r3(e.yaw), hp: e.maxHp, fast: e instanceof Humanoid && e.isFast, gate }); }
  died(e: Enemy, d: THREE.Vector3, head: boolean, by: string, fell: boolean) { this.send({ k: "die", uid: e.uid, d: v3(d), head, by, fell }); }
  eshot(kind: ShotKind, p: THREE.Vector3, v: THREE.Vector3, dmg: number) { this.send({ k: "eshot", kind, p: v3(p), v: v3(v), dmg: r2(dmg) }); }
  quake(p: THREE.Vector3, r: number, dmg: number, c: number) { this.send({ k: "quake", p: v3(p), r, dmg: r2(dmg), c }); }
  began(w: WaveInfo) { this.send({ k: "begin", w }); }
  cleared(wave: number, clean: boolean) { this.send({ k: "clear", wave, clean }); }
  captured(label: string) { this.send({ k: "cap", label }); }
  ended(win: boolean, reason?: "dead" | "core") { this.send({ k: "end", win, reason }); }
  pickup(nid: number, id: PickupId, p: THREE.Vector3, pad: boolean) { this.send({ k: "pick", nid, id, p: v3(p), pad }); }
  took(nid: number) { this.send(this.host ? { k: "gone", nid } : { k: "take", nid }); }
  hit(e: Enemy, dmg: number, d: THREE.Vector3, head: boolean, force: number, shove?: THREE.Vector3) { this.send({ k: "hit", uid: e.uid, dmg, d: v3(d), head, force: r2(force), shove: shove && v3(shove) }); }
  ability(key: AbilityKey, dir: THREE.Vector3) { this.send({ k: "abil", key, dir: [r3(dir.x), r3(dir.z)] }); }
  shot(w: WeaponId, d: THREE.Vector3) { this.send({ k: "shot", w: WEAPON_ORDER.indexOf(w), d: v3(d) }); }
  hurtRemote(id: string, dmg: number, p: THREE.Vector3, push: number) { this.send({ k: "hurt", dmg: r2(dmg), p: v3(p), push }, { to: id }); }

  // --- incoming -------------------------------------------------------------------
  private on(from: string, e: Ev) {
    const { g } = this;
    if (e.k === "abil" || e.k === "shot") {
      const r = this.remotes.find((x) => x.id === from);
      if (this.host) this.send(e, { skip: from, from });
      if (!r?.known) return;
      if (e.k === "abil") r.ability(e.key, e.dir); else this.showShot(r, WEAPON_ORDER[e.w], from3(e.d).normalize());
      return;
    }
    if (this.host) {
      if (e.k === "take") { const q = g.pickups.list.find((x) => x.nid === e.nid); if (q) g.pickups.remove(q); this.send({ k: "gone", nid: e.nid }, { skip: from }); }
      if (e.k === "hit") {
        const t = g.enemies.find((x) => x.uid === e.uid);
        if (t?.alive && Number.isFinite(e.dmg)) g.applyHit(t, Math.max(1, Math.min(2500, e.dmg)), from3(e.d), e.head, Math.min(12, e.force), from, e.shove && from3(e.shove));
      }
      return;
    }
    switch (e.k) {
      case "spawn": {
        const at = from3(e.p), n = e.id === "drake" || e.id === "elder" ? new Dragon(e.id === "elder", at, 1, g.ceiling) : new Humanoid(e.id, at, 1, 1, e.yaw);
        n.uid = e.uid;
        n.maxHp = n.hp = e.hp;
        if (n instanceof Humanoid) n.isFast = e.fast;
        n.pos.copy(at);
        n.spawnT = 0;
        n.root.visible = false;
        g.scene.add(n.root);
        g.enemies.push(n);
        this.puppets.set(e.uid, { e: n, track: new Track(3), row: null, seen: performance.now() });
        if (e.gate) g.gateEntry(e.gate);
        break;
      }
      case "die": {
        const p = this.puppets.get(e.uid);
        if (!p || !p.e.alive) break;
        this.puppets.delete(e.uid);
        g.remoteDeath(p.e, from3(e.d), e.head, e.by === this.me, e.fell);
        break;
      }
      case "hurt": g.hurt(e.dmg, from3(e.p), e.push); break;
      case "eshot": g.shots.spawn(e.kind, from3(e.p), from3(e.v), e.dmg, false); g.shotSound(e.kind, from3(e.p)); break;
      case "quake": g.shots.quake(from3(e.p), e.r, e.dmg, e.c); g.shake(from3(e.p), 0.6); sound.explosion(true, g.hear(from3(e.p)).v); break;
      case "begin": g.onWave(e.w); break;
      case "clear": g.onClear(e.wave, e.clean); break;
      case "pick": g.pickups.spawn(e.id, from3(e.p), e.pad).nid = e.nid; break;
      case "gone": { const q = g.pickups.list.find((x) => x.nid === e.nid); if (q) g.pickups.remove(q); break; }
      case "cap": g.onCapture(e.label); break;
      case "end": g.finish(e.win, e.reason); break;
    }
  }
  private state(from: string, d: unknown) {
    if (this.host) {
      const m = d as { t: number; p: PlayerRow }, r = this.remotes.find((x) => x.id === from);
      if (!r || !Array.isArray(m.p) || m.p.some((n) => !Number.isFinite(n))) return;
      r.clock.sync(m.t);
      r.receive(m.t, m.p);
      return;
    }
    const s = d as Snap, { g } = this;
    if (!s.pl) return;
    this.clock.sync(s.t);
    for (const [id, row] of s.pl) this.remotes.find((x) => x.id === id)?.receive(s.t, row);
    const now = performance.now();
    for (const row of s.en) {
      const p = this.puppets.get(row[0]);
      if (!p) continue;
      p.track.push(s.t, row.slice(1, 5));
      p.row = row;
      p.seen = now;
      p.e.wireIn(row[5], row.slice(6));
    }
    g.director.sync(s.w, s.hud, s.open);
    g.objective.sync(s.o);
  }
  private left(id: string, name: string) {
    const i = this.remotes.findIndex((r) => r.id === id);
    if (i < 0) return;
    this.remotes[i].dispose();
    this.remotes.splice(i, 1);
    this.g.teamNote(`${name} left`, "#ffb340");
  }

  /** Tracer, flash, impact and sound for a teammate's shot. Damage is settled elsewhere. */
  private showShot(r: RemotePlayer, id: WeaponId | undefined, dir: THREE.Vector3) {
    if (!id) return;
    const { g } = this, w = WEAPONS[id], m = r.avatar.muzzle(new THREE.Vector3()), s = g.hear(r.pos), violet = id === "blaster";
    r.shot();
    sound.at(s.v, s.pan, () => sound.shoot(id));
    g.fx.flash(m, violet ? 0xb060ff : 0xffc070, 0.5 + w.kick * 0.25, 0.05);
    g.fx.light(m, violet ? 0xb060ff : 0xffb060, 20, 26);
    if (id === "blaster" || id === "launcher") {
      const v = dir.clone().multiplyScalar(id === "launcher" ? 40 : 80);
      if (id === "launcher") v.y += 1.4;
      g.shots.spawn(id === "launcher" ? "shell" : "ion", m, v, 0, true, true);
      return;
    }
    const [c, width, life] = TRACER[id], hit = { t: 0, nx: 0, ny: 0, nz: 0 }, n = Math.min(5, w.pellets), sp = r.vel.lengthSq() > 1 ? w.spread : w.spread * 0.6;
    for (let i = 0; i < n; i++) {
      _d.copy(dir).addScaledVector(r.right, (Math.random() - 0.5) * sp * (n > 1 ? 2 : 0.6)).addScaledVector(r.up, (Math.random() - 0.5) * sp * (n > 1 ? 2 : 0.6)).normalize();
      let end = g.world.raycast(r.eye, _d, 120, hit), body = false;
      for (const e of g.enemies) { const h = e.raycast(r.eye, _d, end); if (h) { end = h.t; body = true; } }
      _p.copy(r.eye).addScaledVector(_d, end);
      g.fx.tracer(m, _p, c, width, life);
      if (!body && end < 119) g.fx.impact(_p, new THREE.Vector3(hit.nx, hit.ny, hit.nz), 0xffc070);
    }
  }

  // --- per frame ------------------------------------------------------------------
  /** True once every player has loaded, or has had long enough. */
  go(dt: number) {
    if (this.ready) return true;
    this.waited += dt;
    if (!this.s.pending.length || this.waited > LOAD_LIMIT) this.ready = true;
    return this.ready;
  }
  updatePuppets(dt: number) {
    const now = performance.now(), t = this.clock.now - DELAY;
    for (const [uid, p] of this.puppets) {
      if (now - p.seen > 5000) { p.e.alive = false; p.e.gone = true; this.puppets.delete(uid); continue; }
      if (!p.row) continue;
      const o = p.track.at(t, this.o);
      p.e.puppet(this.g.watch(dt, p.e), o[0], o[1], o[2], o[3]);
    }
  }
  update(dt: number) {
    const { g } = this;
    if (!this.host && !this.ready && g.director.wave > 0) this.ready = true;
    for (const r of this.remotes) r.update(dt, g.cam.position);
    this.t -= dt;
    if (this.t > 0) return;
    this.t = Math.max(-RATE, this.t) + RATE;
    const t = performance.now();
    if (!this.host) { this.s.sendState({ t, p: this.mine() }); return; }
    const d = g.director;
    this.s.sendState({
      t, pl: [[this.me, this.mine()], ...this.remotes.filter((r) => r.known).map((r) => [r.id, this.relay(r)] as [string, PlayerRow])],
      en: g.enemies.filter((e) => e.alive).map((e) => [e.uid, r2(e.pos.x), r2(e.pos.y), r2(e.pos.z), r2(e.yaw), Math.ceil(e.hp), ...e.wireOut().map(r2)]),
      w: [d.wave, +d.inWave, d.left, d.total, r2(d.rest)], hud: d.entering, open: g.map.gates.filter((x) => d.open.has(x)).map((x) => x.label), o: g.objective.wire().map(r3),
    } satisfies Snap);
  }
  private mine(): PlayerRow {
    const { g } = this, p = g.player;
    const f = (p.grounded ? FLAG.ground : 0) | (p.sprinting ? FLAG.sprint : 0) | (g.state === "down" || p.hp <= 0 ? FLAG.down : 0) | (g.arsenal.since < 0.35 || p.ads > 0.8 ? FLAG.firing : 0);
    return [r3(p.pos.x), r3(p.pos.y), r3(p.pos.z), r3(p.yaw), r3(p.pitch), r2(p.vel.x), r2(p.vel.y), r2(p.vel.z), r2(p.eye.y - p.pos.y), f, r2(p.crouchK), r2(p.proneK), r2(p.slideK), r2(p.ads), r2(p.dashK), WEAPON_ORDER.indexOf(g.arsenal.id), Math.ceil(p.hp), p.maxHp, Math.ceil(p.shield), g.score, g.kills, r2(g.revive)];
  }
  private relay(r: RemotePlayer): PlayerRow { const row = r.rowNow(); row[0] = r3(r.pos.x); row[1] = r3(r.pos.y); row[2] = r3(r.pos.z); row[3] = r3(r.yaw); row[4] = r3(r.pitch); return row; }
  dispose() {
    this.off();
    this.remotes.forEach((r) => r.dispose());
    this.remotes = [];
    this.puppets.clear();
  }
}
