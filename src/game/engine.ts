import * as THREE from "three";
import { Afterimages } from "./abilities/afterimages";
import type { AbilityHost } from "./abilities/base";
import { AbilitySet, type AbilityHud } from "./abilities/index";
import { sound } from "./audio";
import { Avatar } from "./characters/avatar";
import { ENEMIES, HEROES, PICKUPS, WEAPON_ORDER, waveScale, type AbilityKey, type EnemyId, type HeroDef, type MapId, type PickupId, type PowerId, type WeaponId } from "./config";
import type { Session } from "@/net/session";
import { Director, FINAL_WAVE, type WaveInfo } from "./director";
import { NetPlay } from "./netplay";
import { Objective, type ObjectiveHud } from "./objectives";
import { addXp, commitMatch, emptyStats, getProfile, levelFor, matchChallenges, type ChallengeDef, type Stats } from "./progression";
import { Effects } from "./effects";
import type { Enemy, EnemyCtx } from "./enemies/base";
import { Humanoid } from "./enemies/humanoid";
import { makeDragon, makeRig, type HumanId } from "./enemies/models";
import type { BuiltMap } from "./maps/builder";
import { buildCanyon } from "./maps/canyon";
import { buildNeon } from "./maps/neon";
import { buildWarehouse } from "./maps/warehouse";
import type { World } from "./physics";
import { Pickups, type Pickup } from "./pickups";
import { Player, type Input, type Stance } from "./player";
import { Projectiles } from "./projectiles";
import { Renderer } from "./render";
import { getSettings, setSettings, subscribeSettings, type Settings } from "./storage";
import { loadSurfaces, type TexName } from "./textures";
import { ViewModel } from "./viewmodel";
import { Arsenal } from "./weapons/arsenal";

const { damp, clamp } = THREE.MathUtils;

export interface HudState {
  hp: number; maxHp: number; shield: number; weapon: WeaponId; ammo: number; reserve: number; heat: number; venting: boolean; empty: Record<WeaponId, boolean>;
  reloading: number; score: number; mult: number; combo: number; wave: number; finalWave: number; left: number; total: number; next: number; gates: string[];
  objective: ObjectiveHud; challenges: { name: string; cur: number; target: number; done: boolean }[];
  level: number; xpInto: number; xpNext: number;
  team: { name: string; color: string; hp: number; down: boolean; revive: number }[]; down: { revive: number } | null; waiting: string[];
  abilities: AbilityHud[]; stance: Stance; sliding: boolean; thirdPerson: boolean; breath: number; powers: { id: PowerId; left: number }[]; boss: { name: string; hp: number } | null; time: number;
}
export interface RunStats { score: number; wave: number; kills: number; accuracy: number; headshots: number; time: number; bestCombo: number; byType: [EnemyId, number][]; win: boolean; reason?: "dead" | "core"; xp: number; level: number; challenges: string[]; team: { name: string; color: string; score: number; kills: number; you: boolean }[] }
export interface Banner { id: number; title: string; sub: string; tone: "wave" | "boss" | "clear"; gates?: string[]; lines?: [string, number][] }
export interface Callbacks {
  hud: (h: HudState) => void;
  hit: (kind: "hit" | "head" | "kill" | "block") => void;
  hurt: (angle: number, amount: number, shield: boolean) => void;
  feed: (text: string, points: number, color: string) => void;
  banner: (b: Banner) => void;
  pickup: (id: PickupId) => void;
  paused: (p: boolean) => void;
  over: (s: RunStats) => void;
  xp: (n: number, label: string, level?: number) => void;
  /** per-frame reticle data: hip spread in pixels, aim progress, scope progress */
  reticle: (px: number, ads: number, scope: number) => void;
}

const NEEDED: Record<MapId, TexName[]> = {
  neon: ["concrete", "metal", "corrugated", "wood", "facade", "flesh", "scales"],
  warehouse: ["concrete", "metal", "corrugated", "wood", "flesh", "scales"],
  canyon: ["concrete", "sand", "rock", "metal", "corrugated", "wood", "flesh", "scales"],
};
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();
const STILL = new THREE.Vector3();
const next = () => new Promise<void>((r) => setTimeout(r, 0));

/** Composition root: owns the scene and the loop, and wires the gameplay systems together. */
export class Game {
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(80, 1, 0.06, 900);
  map!: BuiltMap;
  world!: World;
  fx!: Effects;
  view!: ViewModel;
  avatar!: Avatar;
  player!: Player;
  arsenal!: Arsenal;
  shots!: Projectiles;
  director!: Director;
  objective!: Objective;
  abilities!: AbilitySet;
  pickups!: Pickups;
  enemies: Enemy[] = [];
  powers: Record<PowerId, number> = { rapid: 0, speed: 0, aegis: 0 };
  score = 0;
  time = 0;
  /** "down" is online only: out of the fight until a teammate or the end of the wave brings you back */
  state: "loading" | "paused" | "playing" | "down" | "dying" | "over" | "victory" = "loading";
  net: NetPlay | null = null;
  /** progress of being revived, 0..1 */
  revive = 0;
  /** online matches never pause; this only hands the mouse to the menu */
  private menu = false;
  private ended = false;
  private nextPickup = 1;
  private ticker: Worker | null = null;
  private bannerId = 0;
  radar: HTMLCanvasElement | null = null;
  readonly hero: HeroDef;
  readonly ceiling: number;

  private ren!: Renderer;
  private ghosts!: Afterimages;
  private settings: Settings = getSettings();
  private raf = 0; private lastT = 0; private disposed = false; private off: (() => void)[] = [];
  private keys = new Set<string>(); private mouseL = false; private mouseR = false; private noLock = false; private mdx = 0; private mdy = 0;
  private slowmo = 1; private runT = 0; private quality = "";
  kills = 0; private heads = 0; private combo = 0; private comboT = 0; private bestCombo = 0; private tally = new Map<EnemyId, number>();
  stats: Stats = emptyStats();
  private matchCh: ChallengeDef[] = [];
  private matchDone = new Set<string>();
  private xpEarned = 0;
  private hudT = 0; private flowT = 0; private supplyT = 0; private radarT = 0;

  constructor(private host: HTMLElement, private mapId: MapId, hero: number, readonly cb: Callbacks, private session: Session | null = null) {
    this.hero = HEROES[hero];
    this.ceiling = mapId === "warehouse" ? 9.6 : 40;
  }

  // --- loading ----------------------------------------------------------------
  async load(progress: (f: number, label: string) => void) {
    progress(0.02, "STREAMING SURFACES");
    const fonts = document.fonts ? Promise.race([Promise.all(["40px 'Black Ops One'", "20px 'Share Tech Mono'"].map((f) => document.fonts.load(f))), new Promise((r) => setTimeout(r, 2500))]).catch(() => null) : null;
    await loadSurfaces(NEEDED[this.mapId], (f) => progress(0.05 + f * 0.45, "STREAMING SURFACES"));
    await fonts;
    if (this.disposed) return;
    progress(0.52, "BUILDING ARENA");
    await next();
    this.map = { neon: buildNeon, warehouse: buildWarehouse, canyon: buildCanyon }[this.mapId](this.scene);
    this.world = this.map.world;
    progress(0.68, `SUITING UP ${this.hero.name}`);
    await next();
    this.fx = new Effects(this.scene, this.map.dust);
    this.player = new Player(this.hero, this.world, this.fx);
    this.player.pos.copy(this.map.spawn);
    this.player.safe.copy(this.map.spawn);
    this.player.yaw = this.map.spawnYaw;
    this.view = new ViewModel(this.map.viewLight, this.hero.id);
    this.avatar = new Avatar(this.hero.id);
    this.avatar.addTo(this.scene);
    this.ghosts = new Afterimages(this.scene, this.hero.id);
    this.pickups = new Pickups(this.scene);
    this.arsenal = new Arsenal(this, this.hero.weapon);
    this.shots = new Projectiles(this);
    this.director = new Director(this);
    this.objective = new Objective(this.mapId, this.scene, this.world, this.fx, {
      onCoreHit: (dmg) => { sound.shieldHit(); this.player.addTrauma(0.08); this.cb.feed(`CORE HIT -${Math.round(dmg)}`, 0, "#00e5ff"); },
      onCoreDestroyed: () => this.end(false, "core"),
      onCapture: (label) => { this.net?.captured(label); this.onCapture(label); },
    });
    this.matchCh = matchChallenges(this.objective.kind);
    this.xpBase = getProfile().xp;
    this.abilities = new AbilitySet(this.hero, this.abilityHost());
    this.view.equip(this.hero.weapon);
    this.ren = new Renderer(this.host, this.scene, this.cam, this.view.scene, this.view.camera, this.map);
    this.cam.rotation.order = "YXZ";
    progress(0.78, "BAKING REFLECTIONS");
    await next();
    if (this.disposed) return this.dispose();
    this.map.update(0.1, 0.016, _a.copy(this.map.spawn));
    this.avatar.rig.root.visible = false;
    const env = this.ren.bakeEnvironment(this.map.spawn.clone().add(new THREE.Vector3(0, 2.6, -8)));
    this.avatar.rig.root.visible = true;
    this.view.setEnvironment(env, this.map.envIntensity);
    progress(0.86, "WAKING THE HORDE");
    await next();
    if (this.session) this.net = new NetPlay(this, this.session);
    // One hidden copy of every enemy keeps its shaders compiled for the whole run
    const warm = new THREE.Group();
    for (const id of Object.keys(ENEMIES) as EnemyId[]) warm.add(id === "drake" || id === "elder" ? makeDragon(id === "elder").root : makeRig(id as HumanId, ENEMIES[id].color).root);
    this.scene.add(warm);
    this.applySettings();
    this.syncCamera(0.016);
    // Hands and body have no pose until the first live frame, so keep them out of the start screen
    this.view.scene.visible = false;
    this.avatar.shadowOnly(true);
    this.ren.r.compile(this.scene, this.cam);
    this.ren.render(0, 0, 0, 0);
    warm.visible = false;
    if (this.disposed) return this.dispose();
    this.bind();
    progress(1, "READY");
    this.state = this.net ? "playing" : "paused";
    this.menu = !!this.net;
    // Line the team up side by side instead of on one spot
    if (this.session) {
      const i = this.session.members.findIndex((m) => m.id === this.session!.me), p = this.player.pos, side = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 1.5;
      p.x += side * Math.cos(this.player.yaw);
      p.z -= side * Math.sin(this.player.yaw);
      this.world.collide(p, 0.42, 1.8, 0.5);
      this.player.safe.copy(p);
    }
    this.session?.loaded();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }
  /** True for the machine that decides what the horde does: always when solo, the host online. */
  get lead() { return !this.net || this.net.host; }
  get party() { return this.net?.party ?? 1; }
  private get canLook() { return (this.state === "playing" || this.state === "down") && !this.menu; }
  private get canAct() { return this.state === "playing" && !this.menu; }
  private abilityHost(): AbilityHost {
    const g = this;
    return {
      scene: g.scene, fx: g.fx, world: g.world, player: g.player, enemies: g.enemies, view: g.view, avatar: g.avatar, ghosts: g.ghosts,
      get time() { return g.time; },
      move: () => g.moveDir(),
      strike: g.strike, shake: g.shake,
    };
  }

  // --- input --------------------------------------------------------------------
  private bind() {
    const on = <T extends EventTarget>(t: T, e: string, f: (ev: never) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(e, f as EventListener, o);
      this.off.push(() => t.removeEventListener(e, f as EventListener, o));
    };
    on(window, "resize", () => this.fx.resize(this.ren.resize()));
    on(document, "pointerlockchange", () => {
      if (document.pointerLockElement === this.ren.r.domElement) { this.noLock = false; this.resume(); }
      else if (this.canLook && !this.noLock) this.pause();
    });
    on(document, "mousemove", (e: MouseEvent) => {
      if (!this.canLook) return;
      // Sensitivity follows the zoom so aiming covers the same screen distance at any magnification
      const k = 0.0021 * this.settings.sensitivity * Math.min(1, Math.tan((this.cam.fov * Math.PI) / 360) / Math.tan((this.settings.fov * Math.PI) / 360));
      const mx = clamp(e.movementX, -400, 400), my = clamp(e.movementY, -400, 400), p = this.player;
      p.yaw -= mx * k;
      p.pitch = clamp(p.pitch - my * k, -1.5, 1.5);
      this.mdx += mx;
      this.mdy += my;
    });
    on(this.ren.r.domElement, "mousedown", (e: MouseEvent) => {
      if (!this.canAct) return;
      if (this.noLock) this.lock();
      if (e.button === 0) this.mouseL = true;
      if (e.button === 2) this.mouseR = true;
    });
    on(window, "mouseup", (e: MouseEvent) => { if (e.button === 0) this.mouseL = false; if (e.button === 2) this.mouseR = false; });
    on(this.host, "contextmenu", (e: Event) => e.preventDefault());
    on(window, "wheel", (e: WheelEvent) => {
      if (!this.canAct || Math.abs(e.deltaY) < 2) return;
      const n = WEAPON_ORDER.length;
      this.arsenal.select(WEAPON_ORDER[(WEAPON_ORDER.indexOf(this.arsenal.id) + (e.deltaY > 0 ? 1 : n - 1)) % n]);
    }, { passive: true });
    on(window, "blur", () => { this.keys.clear(); this.mouseL = this.mouseR = false; if (this.canLook) { if (document.pointerLockElement) document.exitPointerLock(); else this.pause(); } });
    on(window, "keydown", (e: KeyboardEvent) => {
      if (this.canLook && !this.canAct && (e.code === "Escape" || e.code === "KeyP")) { if (document.pointerLockElement) document.exitPointerLock(); else this.pause(); }
      if (!this.canAct) return;
      if (["Space", "Tab", "ArrowUp", "ArrowDown", "Slash", "Quote"].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.press(e.code);
    });
    on(window, "keyup", (e: KeyboardEvent) => this.keys.delete(e.code));
    this.off.push(subscribeSettings(() => this.applySettings()));
    // Browsers stop drawing hidden tabs. Online, the match has to carry on, so a worker keeps time instead.
    if (this.net) {
      this.ticker = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),33)"], { type: "text/javascript" })));
      this.ticker.onmessage = () => { if (document.hidden) this.tick(); };
      this.off.push(() => this.ticker?.terminate());
    }
  }
  press(code: string) {
    const a = this.arsenal, key = { KeyQ: "Q", KeyE: "E", KeyX: "X" }[code] as AbilityKey | undefined;
    if (key) { if (!this.view.switching && this.abilities.press(key)) { this.net?.ability(key, this.moveDir()); a.reload = null; this.view.cancelReload(); a.venting = false; } }
    else if (code === "Space") this.player.jump();
    else if (code === "KeyC") this.player.crouch();
    else if (code === "KeyZ") this.player.prone();
    else if (code === "KeyR") a.startReload();
    else if (code === "KeyF" || code === "Tab") a.select(a.last);
    else if (code === "KeyV") setSettings({ thirdPerson: !this.settings.thirdPerson });
    else if (code === "KeyM") setSettings({ muted: !this.settings.muted });
    else if (code === "Escape" || code === "KeyP") { if (document.pointerLockElement) document.exitPointerLock(); else this.pause(); }
    else { const n = /^(?:Digit|Numpad)([1-7])$/.exec(code); if (n) a.select(WEAPON_ORDER[+n[1] - 1]); }
  }
  private moveDir() { const i = this.input(); return this.player.wish(i.f || i.s ? i.f : 1, i.s, new THREE.Vector3()); }
  private input(): Input {
    if (!this.canAct) return { f: 0, s: 0, jump: false, sprint: false, fire: false, aim: false };
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0);
    return { f: k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown"), s: k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft"), jump: this.keys.has("Space"), sprint: !!k("ShiftLeft", "ShiftRight"), fire: this.mouseL, aim: this.mouseR };
  }
  /** Requests pointer lock; if the browser refuses, play continues with plain mouse movement. */
  lock() {
    sound.ensure();
    const fallback = () => {
      if (this.disposed || document.pointerLockElement) return;
      this.noLock = true;
      this.resume();
    };
    try {
      const p = this.ren.r.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p?.catch) p.catch(fallback);
      setTimeout(() => { if ((this.state === "paused" || this.menu) && !document.pointerLockElement) fallback(); }, 700);
    } catch { fallback(); }
  }
  private resume() {
    if (this.net ? !this.menu || this.ended : this.state !== "paused") return;
    if (!this.net) this.state = "playing";
    this.menu = false;
    sound.startAmbient(this.mapId);
    this.cb.paused(false);
  }
  private pause() {
    if (!this.canLook) return;
    if (this.net) this.menu = true; else this.state = "paused";
    this.keys.clear();
    this.mouseL = this.mouseR = false;
    sound.stopAmbient();
    this.cb.paused(true);
  }
  private applySettings() {
    this.settings = getSettings();
    if (this.quality !== this.settings.quality) {
      this.quality = this.settings.quality;
      this.fx.density = { low: 0.5, medium: 0.85, high: 1.2 }[this.settings.quality];
      this.ren.setQuality(this.settings.quality);
      this.fx.resize(this.ren.resize());
    }
  }

  // --- combat -------------------------------------------------------------------
  hear = (p: THREE.Vector3) => {
    const q = this.player.pos, dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz, p.y - q.y), y = this.player.yaw;
    return { v: clamp(1.15 / (1 + d * 0.13), 0, 1), pan: d < 0.5 ? 0 : ((dx * Math.cos(y) - dz * Math.sin(y)) / d) * 0.75 };
  };
  shake = (p: THREE.Vector3, amt: number) => { this.player.addTrauma(amt * clamp(1.25 - p.distanceTo(this.player.pos) / 24, 0, 1)); };
  /** Where shots leave the weapon, in whichever view is showing. */
  muzzle(out: THREE.Vector3) {
    if (this.player.tp > 0.5) return this.avatar.muzzle(out);
    const m = this.view.muzzleNDC(out);
    return m.set(m.x, m.y, 0.5).unproject(this.cam).sub(this.cam.position).normalize().multiplyScalar(1.1).add(this.cam.position);
  }
  bleed(e: Enemy, at: THREE.Vector3, d: THREE.Vector3) {
    const id = e.def.id, c = { zombie: 0x5a7a20, skeleton: 0xe8dcc0, archer: 0xe8dcc0, drake: 0xff7a20, elder: 0xff5a18 }[id as string] ?? 0xffb050;
    this.fx.burst(at, 6, c, 4, { dir: _b.copy(d).negate(), cone: 0.9, size: 0.07, life: 0.4, grav: 11, bright: id === "zombie" ? 0.9 : 1.8 });
  }
  hitEnemy(e: Enemy, dmg: number, head: boolean, at: THREE.Vector3, dir: THREE.Vector3, force: number) {
    if (!e.alive) return;
    const g = e.guard(dir, head), final = Math.max(1, Math.round(dmg * g));
    if (g < 0.5) { sound.block(); this.fx.burst(at, 9, 0xbfe8ff, 5, { size: 0.05, life: 0.3, bright: 3 }); }
    this.fx.number(at, `${final}`, g < 0.5 ? "#9fb8c8" : head ? "#ffd23c" : "#ffffff", head);
    if (!this.lead) { e.flash = 0.09; this.net!.hit(e, final, dir, head, force * g); }
    else if (this.applyHit(e, final, dir, head, force * g, this.me)) return;
    this.cb.hit(g < 0.5 ? "block" : head ? "head" : "hit");
    sound.hit(head);
  }
  private get me() { return this.net?.me ?? "me"; }
  /** Settles a hit from any player. Only runs on the machine in charge. Returns true if it killed. */
  applyHit(e: Enemy, dmg: number, dir: THREE.Vector3, head: boolean, force: number, by: string, shove?: THREE.Vector3) {
    e.lastBy = by;
    if (shove) e.shove(shove);
    if (!e.damage(dmg, _d.copy(dir).setY(0).normalize(), force)) return false;
    this.kill(e, dir, head);
    return true;
  }
  /** Ability and explosive damage: ignores shields and shoves the target. */
  strike = (e: Enemy, dmg: number, at: THREE.Vector3, shove: THREE.Vector3) => {
    if (!e.alive) return;
    const final = Math.max(1, Math.round(dmg));
    this.fx.number(at, `${final}`, "#ffb0a0", final > 150);
    const dir = shove.clone().setY(0).normalize();
    if (!this.lead) { e.flash = 0.09; this.net!.hit(e, final, dir, false, 0, shove); }
    else if (this.applyHit(e, final, dir, false, 0, this.me, shove)) return;
    this.cb.hit("hit");
    sound.hit(false);
  };
  private kill(e: Enemy, dir: THREE.Vector3, head: boolean, fell = false) {
    const by = e.lastBy;
    if (fell) { e.alive = false; e.gone = true; } else e.onDeath(this.ctx(0), dir.clone());
    this.net?.died(e, dir, head, by, fell);
    if (by === this.me) this.credit(e, head, fell);
    const boss = e.def.id === "elder";
    if (fell || Math.random() >= (boss ? 1 : 0.17 + e.def.cost * 0.035)) return;
    const b = this.world.bounds, at = new THREE.Vector3(clamp(e.pos.x, b.minX, b.maxX), 0, clamp(e.pos.z, b.minZ, b.maxZ));
    at.y = this.world.floor(at.x, at.z, e.flying ? 30 : e.pos.y, 0.3);
    if (at.y < -1) at.copy(this.player.pos);
    if (boss) (["health", "ammo", "shield", "rapid"] as PickupId[]).forEach((id, i) => this.dropPickup(id, at.clone().add(_a.set(Math.cos(i * 1.57) * 2, 0, Math.sin(i * 1.57) * 2)), false));
    else this.dropPickup(this.drop(), at, false);
  }
  /** A kill confirmed by the host. */
  remoteDeath(e: Enemy, dir: THREE.Vector3, head: boolean, mine: boolean, fell: boolean) {
    if (fell) { e.alive = false; e.gone = true; } else e.onDeath(this.ctx(0), dir);
    if (mine) this.credit(e, head, fell);
  }
  /** Score, streak and XP for this player's own kill. */
  private credit(e: Enemy, head: boolean, fell: boolean) {
    const st = this.stats, id = e.def.id;
    this.kills++;
    st.kills++;
    if (head) { this.heads++; st.headshots++; }
    if (id === "brute") st.brutes++;
    if (id === "drake") st.drakes++;
    if (id === "elder") st.elders++;
    this.tally.set(id, (this.tally.get(id) ?? 0) + 1);
    this.combo++;
    this.comboT = 4.5;
    st.bestStreak = this.bestCombo = Math.max(this.bestCombo, this.combo);
    const pts = Math.round(e.def.score * (head ? 1.5 : 1) * this.mult());
    this.score += pts;
    this.cb.feed((head ? "HEADSHOT // " : fell ? "KNOCKED OFF // " : "") + e.def.name, pts, e.def.color);
    this.cb.hit("kill");
    sound.kill();
    this.awardXp(6 + (head ? 4 : 0), head ? "Headshot kill" : "Kill");
    this.checkChallenges();
  }
  /** Places a pickup for everyone. */
  dropPickup(id: PickupId, at: THREE.Vector3, pad: boolean) {
    const q = this.pickups.spawn(id, at, pad);
    q.nid = this.nextPickup++;
    this.net?.pickup(q.nid, id, at, pad);
  }
  gateEntry(label: string) {
    const x = this.map.gates.find((q) => q.label === label);
    if (!x) return;
    x.pulse();
    this.fx.dust(x.exit, 5, 1.8);
    this.fx.light(x.exit.clone().setY(x.exit.y + 1.6), 0xff4a2a, 34, 5);
  }
  shotSound(kind: string, at: THREE.Vector3) { const h = this.hear(at); if (kind === "arrow") sound.arrow(h.v, h.pan); else if (kind === "plasma") sound.plasma(h.v, h.pan); else sound.fireball(Math.max(0.3, h.v), h.pan); }
  teamNote(text: string, color: string) { this.cb.feed(text, 0, color); }

  // --- match events, run by every player ------------------------------------------
  onWave(w: WaveInfo) {
    const final = w.wave === FINAL_WAVE, a = this.arsenal;
    a.waveFired = a.waveHits = 0;
    this.director.hurt = false;
    this.stats.wave = w.wave;
    this.cb.banner({ id: ++this.bannerId, title: final ? "FINAL ASSAULT" : w.boss ? "ELDER DRAGON" : `WAVE ${String(w.wave).padStart(2, "0")}`, sub: final ? `HOLD UNTIL EXTRACTION // ${w.total} HOSTILES` : w.boss ? `WAVE ${w.wave} // BOSS INBOUND` : w.fresh.length ? `NEW THREAT: ${w.fresh.join(" + ")}` : `${w.total} HOSTILES INBOUND`, gates: w.gates, tone: final || w.boss ? "boss" : "wave" });
    if (!this.lead) sound.gate();
    sound.waveStart(w.boss);
    this.checkChallenges();
  }
  onClear(wave: number, clean: boolean) {
    const a = this.arsenal, p = this.player, base = 250 * wave, acc = a.waveFired ? Math.min(1, a.waveHits / a.waveFired) : 0, ab = Math.round((acc * 400) / 10) * 10, safe = this.director.hurt ? 0 : 500;
    const lines: [string, number][] = [["WAVE CLEARED", base], [`ACCURACY ${Math.round(acc * 100)}%`, ab]];
    if (safe) lines.push(["NO DAMAGE TAKEN", safe]);
    this.score += base + safe + ab;
    if (this.state === "down") this.getUp(0.6);
    p.hp = Math.min(p.maxHp, p.hp + 20);
    for (const w of WEAPON_ORDER) a.give(w, 0.3);
    this.cb.banner({ id: ++this.bannerId, title: "WAVE CLEAR", sub: "+20 HEALTH · AMMO RESUPPLIED", tone: "clear", lines });
    sound.waveClear();
    this.awardXp(40 * wave, `Wave ${wave} cleared`);
    if (clean && this.objective.kind === "defend") this.stats.coreWaves++;
    this.checkChallenges();
  }
  onCapture(label: string) {
    this.score += 150;
    if (this.state === "playing") this.player.hp = Math.min(this.player.maxHp, this.player.hp + 25);
    this.stats.zones++;
    sound.waveClear();
    this.awardXp(150, `Zone ${label} captured`);
    this.checkChallenges();
  }
  private goDown() {
    const p = this.player;
    this.state = "down";
    this.revive = 0;
    p.deathT = 0;
    this.mouseL = this.mouseR = false;
    this.abilities.cancel();
    this.arsenal.reload = null;
    this.view.cancelReload();
    sound.gameOver();
  }
  private getUp(frac: number) {
    const p = this.player;
    this.state = "playing";
    this.revive = 0;
    p.hp = Math.ceil(p.maxHp * frac);
    p.deathT = 0;
    p.stance = "stand";
    p.vel.set(0, 0, 0);
    // A moment of cover, so getting up is not an instant second knockdown
    this.powers.aegis = Math.max(this.powers.aegis, 2.5);
    sound.pickup("health");
  }

  private mult() { return Math.min(5, 1 + Math.floor(this.combo / 5) * 0.5); }
  /** Drops favour whatever the player is short on. */
  private drop(): PickupId {
    const p = this.player, w: [PickupId, number][] = [["health", 1 + (1 - p.hp / p.maxHp) * 4], ["shield", 1 + (1 - p.shield / 100) * 1.5], ["ammo", 2.4], ["rapid", 0.5], ["speed", 0.45], ["aegis", 0.35]];
    let r = Math.random() * w.reduce((s, x) => s + x[1], 0);
    for (const [id, k] of w) if ((r -= k) <= 0) return id;
    return "ammo";
  }
  hurt = (dmg: number, from: THREE.Vector3, shove = 0) => {
    const p = this.player;
    if (this.state !== "playing" || p.dash) return;
    const ang = Math.atan2(from.x - p.pos.x, from.z - p.pos.z) - p.yaw + Math.PI, guard = this.abilities.guard();
    if (shove) { _a.subVectors(p.pos, from).setY(0).normalize(); p.vel.addScaledVector(_a, shove * guard); }
    if (this.powers.aegis > 0) { sound.shieldHit(); this.cb.hurt(-ang, 0, true); return; }
    dmg = Math.max(1, Math.round(dmg * guard));
    this.director.hurt = true;
    const abs = Math.min(p.shield, dmg), rest = dmg - abs;
    if (abs > 0) { p.shield -= abs; if (p.shield <= 0) sound.shieldBreak(); else sound.shieldHit(); }
    if (rest > 0) { p.hp -= rest; sound.hurt(); p.hurtK = Math.min(0.9, p.hurtK + 0.25 + rest / 60); }
    p.addTrauma(0.12 + dmg * 0.01);
    p.tilt((Math.random() - 0.5) * 0.07);
    this.cb.hurt(-ang, dmg, rest <= 0);
    this.combo = Math.floor(this.combo * 0.7);
    if (p.hp <= 0) {
      p.hp = 0;
      if (this.net) return this.goDown();
      this.state = "dying";
      p.deathT = 0;
      this.mouseL = this.mouseR = false;
      this.abilities.dispose();
      sound.stopAmbient();
      sound.gameOver();
    }
  };
  private take = (q: Pickup) => {
    const id = q.id, p = this.player;
    if (id === "health") { if (p.hp >= p.maxHp) return false; p.hp = Math.min(p.maxHp, p.hp + 40); }
    else if (id === "shield") { if (p.shield >= 100) return false; p.shield = Math.min(100, p.shield + 50); }
    else if (id === "ammo") for (const w of WEAPON_ORDER) this.arsenal.give(w, w === this.arsenal.id ? 0.5 : 0.3);
    else this.powers[id] = PICKUPS[id].duration!;
    if (this.net && q.nid) this.net.took(q.nid);
    sound.pickup(id);
    this.cb.pickup(id);
    this.fx.burst(_a.copy(p.pos).setY(p.pos.y + 0.8), 16, PICKUPS[id].color, 3, { up: 2, grav: 1, size: 0.09 });
    return true;
  };

  /** Combined slow from every player's fields. */
  slow(p: THREE.Vector3, kind: "enemy" | "shot") {
    let k = this.abilities.slow(p, kind);
    if (this.net) for (const r of this.net.remotes) k *= r.abilities.slow(p, kind);
    return k;
  }
  /** Shadow soldiers belonging to anyone. */
  get soldiers() { return this.net ? [...this.abilities.soldiers, ...this.net.remotes.flatMap((r) => r.abilities.soldiers)] : this.abilities.soldiers; }

  private ctx(dt: number): EnemyCtx {
    const p = this.player;
    return {
      dt, time: this.time, world: this.world, fx: this.fx, player: p.pos, eye: p.eye, playerVel: p.vel, playerGrounded: p.grounded, flow: this.me,
      aim: p.aim, firing: this.arsenal.since < 0.35 || p.ads > 0.8, alive: this.state === "playing", scale: waveScale(Math.max(1, this.director.wave)), ceiling: this.ceiling,
      hurt: this.hurt, hear: this.hear, shake: this.shake,
      shoot: (k, f, v, d) => { this.shots.spawn(k, f, v, d, false); this.net?.eshot(k, f, v, d); },
      shockwave: (at, r, dmg, color) => { this.shots.quake(at, r, dmg, color); this.net?.quake(at, r, dmg, color); },
    };
  }
  /** Context for a guest's copy of an enemy: it looks at whoever is nearest. */
  watch(dt: number, e: Enemy): EnemyCtx {
    const c = this.ctx(dt);
    let bd = this.state === "playing" ? this.player.pos.distanceTo(e.pos) : 1e9;
    for (const r of this.net!.remotes) { const d = r.pos.distanceTo(e.pos); if (r.known && !r.down && d < bd) { bd = d; c.player = r.pos; c.eye = r.eye; } }
    return c;
  }
  private coreEye = new THREE.Vector3();
  private updateEnemies(dt: number) {
    const c = this.ctx(dt), core = this.objective.core, allies = this.soldiers.filter((s) => s.alive);
    if (!this.lead) {
      this.net!.updatePuppets(dt);
      for (const e of this.enemies) if (!e.alive) e.update(c);
    } else {
      const team = this.net ? this.net.remotes.filter((r) => r.known && !r.down) : [], solo = !team.length;
      const raid: EnemyCtx | null = core && core.hp > 0 ? { ...c, player: core.pos, eye: this.coreEye.copy(core.pos).setY(core.pos.y + 1.4), playerVel: STILL, playerGrounded: true, firing: false, alive: this.state !== "over", flow: "core", hurt: (d) => this.objective.hurtCore(d) } : null;
      for (const e of this.enemies) {
        let use = c;
        if (e.alive && e.raider && raid) use = raid;
        else if (e.alive && !solo) {
          // Hunt the nearest player still standing, with some loyalty to the current one
          e.targetT -= dt;
          if (e.targetT <= 0 || (e.target !== this.me && !team.some((r) => r.id === e.target)) || (e.target === this.me && !c.alive)) {
            e.targetT = 0.6 + Math.random() * 0.5;
            const near = (p: THREE.Vector3, id: string) => p.distanceTo(e.pos) * (id === e.target ? 0.75 : 1);
            let bd = c.alive ? near(this.player.pos, this.me) : 1e9, best = this.me;
            for (const r of team) { const d = near(r.pos, r.id); if (d < bd) { bd = d; best = r.id; } }
            e.target = best;
          }
          const r = team.find((x) => x.id === e.target);
          if (r) use = { ...c, player: r.pos, eye: r.eye, playerVel: r.vel, playerGrounded: r.grounded, aim: r.aim, firing: r.firing, alive: true, flow: r.id, hurt: (d, from, push) => this.net!.hurtRemote(r.id, d, from, push ?? 0) };
        }
        const k = e.alive ? this.slow(e.pos, "enemy") : 1;
        if (k < 1) use = { ...use, dt: dt * k };
        // Enemies turn on a shadow soldier when it is the closer threat
        if (allies.length && !e.flying && e.alive && !e.raider) {
          const pd = e.pos.distanceTo(use.player);
          let best = null as (typeof allies)[number] | null, bd = pd * 0.85;
          for (const s of allies) { const d = s.pos.distanceTo(e.pos); if (d < bd) { bd = d; best = s; } }
          if (best) { const s = best; use = { ...use, player: s.pos, eye: s.eye, playerVel: s.vel, hurt: s.hurt }; }
        }
        e.update(use);
        if (e.alive && e instanceof Humanoid && e.fell) { if (!this.net) e.lastBy = this.me; this.kill(e, _d.set(0, 0, 0), false, true); }
      }
      this.separate();
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i].gone) { this.enemies[i].dispose(); this.enemies.splice(i, 1); }
  }
  private separate() {
    const L = this.enemies, bodies = [this.player.pos, ...(this.net?.remotes.filter((r) => r.known).map((r) => r.pos) ?? [])];
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (!a.alive || a.flying) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (!b.alive || b.flying || Math.abs(a.pos.y - b.pos.y) > 1.6) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, r = a.def.radius + b.def.radius + 0.12, d2 = dx * dx + dz * dz;
        if (d2 >= r * r || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), p = (r - d) / d, ka = b.def.knock / (a.def.knock + b.def.knock);
        a.pos.x -= dx * p * ka; a.pos.z -= dz * p * ka; b.pos.x += dx * p * (1 - ka); b.pos.z += dz * p * (1 - ka);
      }
      // Keep bodies out of the camera
      for (const q of bodies) {
        const dx = a.pos.x - q.x, dz = a.pos.z - q.z, r = a.def.radius + 0.55, d = Math.hypot(dx, dz);
        if (d < r && d > 1e-3 && Math.abs(a.pos.y - q.y) < 1.6) { a.pos.x += (dx / d) * (r - d); a.pos.z += (dz / d) * (r - d); }
      }
    }
  }

  // --- loop ---------------------------------------------------------------------
  private syncCamera(dt: number) {
    this.player.camera(this.cam, dt, this.time, this.arsenal.def, this.settings, this.powers.speed > 0, this.fallen);
  }
  private get fallen() { return this.state === "dying" || this.state === "down" || (this.state === "over" && this.player.hp <= 0); }
  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    this.tick();
  };
  private tick() {
    const now = performance.now(), raw = (now - this.lastT) / 1000;
    this.lastT = now;
    if (this.state === "playing" && !document.hidden && this.ren.adapt(raw)) this.fx.resize(this.ren.resize());
    if (!this.net) return this.frame(Math.min(0.05, raw));
    // Online, a slow machine takes several short steps rather than falling behind everyone else
    let left = Math.min(0.3, raw);
    while (left > 0.05) { this.frame(0.05, false); left -= 0.05; }
    this.frame(left, !document.hidden);
  }
  private frame(dt: number, draw = true) {
    const p = this.player, a = this.arsenal, live = this.state === "playing", dying = this.fallen, online = this.net && !this.ended;
    if (this.state === "paused") { this.map.update(this.time, 0, this.cam.position); this.ren.render(this.time, 0, 0, 0); return; }
    if (this.state === "down") p.deathT += dt;
    else if (dying) { p.deathT += dt; this.slowmo = damp(this.slowmo, 0.3, 3, dt); dt *= this.slowmo; }
    this.time += dt;
    const i = this.input();
    if (live) {
      this.runT += dt;
      for (const k of Object.keys(this.powers) as PowerId[]) this.powers[k] = Math.max(0, this.powers[k] - dt);
      if (this.comboT > 0) { this.comboT -= dt; if (this.comboT <= 0) this.combo = 0; }
      const busy = !!a.reload || this.view.switching || this.abilities.casting, bolt = a.id === "sniper" && a.since < 0.95 && a.since > 0.18, was = p.ads;
      p.update(dt, i, { weapon: a.def, canAim: !busy && !bolt, firing: i.fire && a.since < 0.3, boost: this.powers.speed > 0 ? 1.4 : 1 });
      if (a.def.scope && was < 0.3 && p.ads >= 0.3) sound.scope(true);
      if (p.fell) { p.fell = false; this.hurt(30, _a.copy(p.pos).addScalar(1)); }
    }
    this.syncCamera(dt);
    if (live) {
      this.abilities.update(dt, this.powers.speed > 0 ? 1.5 : 1);
      a.update(dt, i.fire);
      this.pickups.update(dt, p.pos, this.take);
      this.supplyT -= dt;
      if (this.supplyT <= 0) {
        this.supplyT = 1;
        // Never strand a player who only has the blaster left
        if (WEAPON_ORDER.every((w) => w === "blaster" || a.empty(w)) && !this.pickups.list.some((q) => q.id === "ammo")) {
          const at = [...this.map.pads].sort((x, y) => x.distanceToSquared(p.pos) - y.distanceToSquared(p.pos))[0];
          this.pickups.spawn("ammo", at.clone().setY(this.world.floor(at.x, at.z, at.y + 0.6, 0.2)), false);
        }
      }
    }
    if (this.lead && !this.ended && (this.net ? this.net.go(dt) : live)) this.director.update(dt);
    if (online && this.state === "down") this.updateDown(dt);
    const standing = live ? [p.pos] : [];
    if (this.net) for (const r of this.net.remotes) if (r.known && !r.down) standing.push(r.pos);
    this.objective.update(dt, this.time, standing, this.lead);
    this.flowT -= dt;
    if (this.flowT <= 0) { this.flowT = 0.25; if (this.lead) {
      this.world.updateFlow(this.me, p.pos.x, p.pos.y, p.pos.z);
      if (this.net) for (const r of this.net.remotes) if (r.known && !r.down) this.world.updateFlow(r.id, r.pos.x, r.pos.y, r.pos.z);
      const core = this.objective.core;
      if (core) this.world.updateFlow("core", core.pos.x, core.pos.y, core.pos.z);
    } }
    this.updateEnemies(dt);
    this.shots.update(dt);
    this.fx.update(dt, this.cam.position);
    this.map.update(this.time, dt, this.cam.position);
    if (dying && p.deathT > 1.9 && this.state === "dying") {
      this.end(false, "dead");
    }
    // Everyone down at once ends an online match
    if (online && this.lead && this.state === "down" && this.net!.remotes.every((r) => r.down)) this.end(false, "dead");
    this.net?.update(dt);
    this.present(dt, i, live, dying, draw);
  }
  private updateDown(dt: number) {
    const p = this.player.pos, near = this.net!.remotes.some((r) => r.known && !r.down && Math.hypot(r.pos.x - p.x, r.pos.z - p.z) < 2.4 && Math.abs(r.pos.y - p.y) < 2);
    this.revive = clamp(this.revive + (near ? dt / 3.5 : -dt / 2), 0, 1);
    if (this.revive >= 1) this.getUp(0.45);
  }
  /** Pose the weapon and body, then draw. */
  private present(dt: number, i: Input, live: boolean, dying: boolean, draw: boolean) {
    const p = this.player, a = this.arsenal, v = this.view, hs = Math.hypot(p.vel.x, p.vel.z), scope = a.def.scope ? THREE.MathUtils.smoothstep(p.ads, 0.72, 0.96) : 0;
    v.update({ dt, t: this.time, speed: p.grounded ? hs : 0, sprint: p.sprinting, grounded: p.grounded, vy: p.vel.y, strafe: p.strafe, mdx: this.mdx, mdy: this.mdy, ads: p.ads, bob: p.bob, dash: p.dashK, crouch: p.crouchK, prone: p.proneK, slide: p.slideK, shift: p.shift, heat: a.heat, trigger: i.fire && live });
    this.mdx = this.mdy = 0;
    const third = p.tp > 0.35;
    v.scene.visible = scope < 0.6 && !dying && !third;
    this.avatar.shadowOnly(!third && !dying);
    this.avatar.update({ dt, t: this.time, pos: p.pos, yaw: p.yaw, pitch: p.pitch, vel: p.vel, grounded: p.grounded, crouch: p.crouchK, prone: p.proneK, slide: p.slideK, sprint: p.sprinting, ads: p.ads, dash: p.dashK, kick: Math.max(0, 1 - a.since * 9) * Math.min(2, a.def.kick), dead: dying ? p.deathT : 0, cast: v.castState.kind, castU: v.castState.u, weapon: v.id }, v);
    this.ghosts.update(dt, this.cam.position);
    if (draw) this.ren.render(this.time, p.hurtK, 0.003 + p.dashK * 0.09 + p.hurtK * 0.07, dying ? 1 : p.hp / p.maxHp < 0.3 ? 0.55 + Math.sin(this.time * 5) * 0.18 : 0);
    if (live) {
      this.cb.reticle((Math.tan(a.spread()) / Math.tan((this.cam.fov * Math.PI) / 360)) * (this.host.clientHeight / 2), third ? p.ads * 0.4 : p.ads, scope);
      this.radarT -= dt;
      if (this.radarT <= 0) { this.radarT = 0.05; this.drawRadar(); }
      this.hudT -= dt;
      if (this.hudT <= 0) { this.hudT = 0.05; this.pushHud(); }
    } else if (this.state === "down") {
      this.radarT -= dt;
      if (this.radarT <= 0) { this.radarT = 0.05; this.drawRadar(); }
      this.hudT -= dt;
      if (this.hudT <= 0) { this.hudT = 0.05; this.pushHud(); }
    } else if (dying && this.hudT > -1) { this.hudT = -2; this.pushHud(); }
  }
  private pushHud() {
    const p = this.player, a = this.arsenal, d = this.director, am = a.ammo[a.id], boss = this.enemies.find((e) => e.alive && e.def.id === "elder"), r = a.reload, w = a.def;
    this.cb.hud({
      hp: Math.ceil(p.hp), maxHp: p.maxHp, shield: Math.ceil(p.shield), weapon: a.id, ammo: am.mag, reserve: am.res, heat: a.heat, venting: a.venting, empty: Object.fromEntries(WEAPON_ORDER.map((k) => [k, a.empty(k)])) as Record<WeaponId, boolean>,
      reloading: r ? (w.shellReload ? (am.mag + r.t / r.dur) / w.mag : r.t / r.dur) : 0,
      score: this.score, mult: this.mult(), combo: this.combo, wave: d.wave, finalWave: FINAL_WAVE, left: d.left, total: d.total, next: d.inWave ? 0 : Math.max(0, Math.ceil(d.rest)), gates: d.entering,
      objective: this.objective.hud(), challenges: this.matchCh.map((c) => ({ name: c.name, cur: Math.min(c.target, this.stats[c.stat]), target: c.target, done: this.matchDone.has(c.id) })), level: levelFor(this.xpTotal()).level, xpInto: levelFor(this.xpTotal()).into, xpNext: levelFor(this.xpTotal()).next,
      abilities: this.abilities.hud(), stance: p.stance, sliding: p.sliding, thirdPerson: this.settings.thirdPerson, breath: p.breath,
      powers: (Object.keys(this.powers) as PowerId[]).filter((k) => this.powers[k] > 0).map((id) => ({ id, left: this.powers[id] })), boss: boss ? { name: boss.def.name, hp: boss.hp / boss.maxHp } : null, time: this.runT,
      team: this.net?.remotes.map((r) => ({ name: r.name, color: r.hero.color, hp: r.hp / Math.max(1, r.maxHp), down: r.down, revive: r.revive })) ?? [], down: this.state === "down" ? { revive: this.revive } : null, waiting: this.net?.waiting ?? [],
    });
  }
  private drawRadar() {
    const g = this.radar?.getContext("2d"), q = this.player;
    if (!g) return;
    const N = 132, R = N / 2, k = (R - 6) / 34, s = Math.sin(q.yaw), c = Math.cos(q.yaw);
    g.clearRect(0, 0, N, N);
    const put = (p: THREE.Vector3): [number, number, boolean] => {
      const dx = p.x - q.pos.x, dz = p.z - q.pos.z;
      let x = (dx * c - dz * s) * k, y = (dx * s + dz * c) * k;
      const d = Math.hypot(x, y), out = d > R - 9;
      if (out) { x *= (R - 9) / d; y *= (R - 9) / d; }
      return [R + x, R + y, out];
    };
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "bold 12px 'Share Tech Mono', monospace";
    for (const t of this.map.gates) { const [x, y] = put(t.pos), on = this.director.active.includes(t); g.globalAlpha = on ? 1 : 0.5; g.fillStyle = on ? "#ff5a3c" : "#9fb8c8"; if (on) { g.fillRect(x - 7, y - 7, 14, 14); g.fillStyle = "#05070f"; } g.fillText(t.label, x, y + 0.5); }
    for (const p of this.pickups.list) { const [x, y] = put(p.root.position); g.fillStyle = PICKUPS[p.id].css; g.globalAlpha = 0.9; g.fillRect(x - 2, y - 2, 4, 4); }
    g.fillStyle = "#a86cff";
    for (const p of this.soldiers) { const [x, y] = put(p.pos); g.globalAlpha = 1; g.fillRect(x - 2.5, y - 2.5, 5, 5); }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const [x, y, out] = put(e.pos), r = e.def.id === "elder" ? 6 : e.def.cost > 4 ? 4.2 : 2.9;
      g.globalAlpha = out ? 0.6 : 1;
      g.fillStyle = e.flying ? "#ff8a2a" : "#ff3b4d";
      g.beginPath();
      if (e.flying) { g.moveTo(x, y - r - 1); g.lineTo(x + r + 1, y + r); g.lineTo(x - r - 1, y + r); } else g.arc(x, y, r, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
    for (const r of this.net?.remotes ?? []) { if (!r.known) continue; const [x, y] = put(r.pos); g.fillStyle = r.down ? "#ffb340" : "#5dffa0"; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); g.strokeStyle = "#05070f"; g.stroke(); }
    if (this.objective.core) { const [x, y] = put(this.objective.core.pos); g.fillStyle = "#00e5ff"; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y); g.lineTo(x, y + 6); g.lineTo(x - 5, y); g.fill(); }
    g.fillStyle = "#d9fbff";
    g.beginPath();
    g.moveTo(R, R - 6); g.lineTo(R + 4.5, R + 5); g.lineTo(R, R + 2.5); g.lineTo(R - 4.5, R + 5);
    g.fill();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.off.forEach((f) => f());
    this.off = [];
    sound.stopAmbient();
    if (document.pointerLockElement) document.exitPointerLock();
    this.net?.dispose();
    this.abilities?.dispose();
    this.objective?.dispose();
    this.enemies.forEach((e) => e.dispose());
    this.enemies.length = 0;
    this.view?.dispose();
    this.avatar?.dispose();
    this.ghosts?.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.LineSegments) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.Material) => m.dispose()); }
    });
    this.scene.environment?.dispose();
    this.ren?.dispose();
  }

  // --- progression ------------------------------------------------------------
  private xpBase = 0;
  private xpTotal() {
    return this.xpBase + this.xpEarned;
  }
  awardXp(n: number, label: string) {
    this.xpEarned += n;
    const { gained } = addXp(n);
    this.cb.xp(n, label, gained.length ? gained[gained.length - 1] : undefined);
    if (gained.length) sound.waveClear();
  }
  private checkChallenges() {
    for (const c of this.matchCh) {
      if (this.matchDone.has(c.id) || this.stats[c.stat] < c.target) continue;
      this.matchDone.add(c.id);
      this.awardXp(c.xp, `Challenge: ${c.name}`);
      sound.waveClear();
    }
  }
  /** Decides the match. Online only the host calls this, and guests follow. */
  end(win: boolean, reason?: "dead" | "core") {
    if (this.ended) return;
    this.net?.ended(win, reason);
    this.finish(win, reason);
  }
  finish(win: boolean, reason?: "dead" | "core") {
    if (this.ended) return;
    this.ended = true;
    this.state = win ? "victory" : "over";
    this.menu = false;
    this.mouseL = this.mouseR = false;
    sound.stopAmbient();
    if (document.pointerLockElement) document.exitPointerLock();
    if (win) this.awardXp(1000, "Extraction complete");
    this.stats.wave = this.director.wave;
    this.stats.score = this.score;
    this.stats.wins = win ? 1 : 0;
    for (const c of commitMatch(this.stats, this.party)) this.awardXp(c.xp, `Daily: ${c.name}`);
    const team = this.net ? [{ name: this.session!.mine?.name ?? "You", color: this.hero.color, score: this.score, kills: this.kills, you: true }, ...this.net.remotes.map((r) => ({ name: r.name, color: r.hero.color, score: r.score, kills: r.kills, you: false }))].sort((x, y) => y.score - x.score) : [];
    this.cb.over({
      score: this.score, wave: this.director.wave, kills: this.kills, accuracy: this.arsenal.fired ? Math.min(1, this.arsenal.hits / this.arsenal.fired) : 0,
      headshots: this.heads, time: this.runT, bestCombo: this.bestCombo, byType: [...this.tally].sort((x, y) => y[1] - x[1]),
      win, reason, xp: this.xpEarned, level: levelFor(this.xpTotal()).level, challenges: [...this.matchDone], team,
    });
  }
}
