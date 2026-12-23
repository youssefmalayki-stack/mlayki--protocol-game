import * as THREE from "three";
import { Clock, DELAY, Track } from "@/net/interp";
import type { Member } from "@/net/session";
import { Afterimages } from "./abilities/afterimages";
import type { AbilityHost, Caster } from "./abilities/base";
import { AbilitySet } from "./abilities/index";
import { sound } from "./audio";
import { Avatar } from "./characters/avatar";
import { HEROES, WEAPONS, WEAPON_ORDER, type AbilityKey, type HeroDef } from "./config";
import type { Game } from "./engine";
import { camoById } from "./progression";
import type { CastKind } from "./viewmodel";

/** x y z yaw pitch | vx vy vz eye flags crouch prone slide ads dash weapon hp max shield score kills revive */
export type PlayerRow = number[];
export const FLAG = { ground: 1, sprint: 2, down: 4, firing: 8 };

/** A teammate: interpolated body, replayed abilities and a name tag. */
export class RemotePlayer implements Caster {
  pos = new THREE.Vector3(); vel = new THREE.Vector3(); eye = new THREE.Vector3();
  aim = new THREE.Vector3(0, 0, -1); right = new THREE.Vector3(1, 0, 0); up = new THREE.Vector3(0, 1, 0);
  yaw = 0; pitch = 0; hp = 1; maxHp = 1; shield = 0; score = 0; kills = 0; revive = 0;
  down = false; grounded = true; firing = false; known = false;
  readonly id: string; readonly name: string; readonly hero: HeroDef;
  readonly avatar: Avatar;
  readonly abilities: AbilitySet;
  clock = new Clock();
  private track = new Track(3);
  private row: PlayerRow | null = null;
  private ghosts: Afterimages;
  private cast = { kind: null as CastKind | null, u: 0, dur: 1 };
  private dashTo = new THREE.Vector3();
  private deadT = 0; private since = 9;
  private tag: THREE.Sprite; private tagG: CanvasRenderingContext2D; private tagKey = "";
  private o: number[] = []; private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, "YXZ");

  constructor(private g: Game, m: Member) {
    this.id = m.id;
    this.name = m.name;
    this.hero = HEROES[m.hero];
    this.avatar = new Avatar(this.hero.id, camoById(m.camo));
    this.avatar.addTo(g.scene);
    this.avatar.rig.root.visible = false;
    this.ghosts = new Afterimages(g.scene, this.hero.id, 4);
    // Abilities run here too, for show: the owner's machine decides what they hit,
    // while the host's copy supplies the shoves and slows that move enemies.
    const self = this;
    const host: AbilityHost = {
      scene: g.scene, fx: g.fx, world: g.world, player: this, enemies: g.enemies, avatar: this.avatar, ghosts: this.ghosts,
      view: { cast: (kind, dur) => { this.cast = { kind, u: 0, dur }; } },
      get time() { return g.time; },
      move: () => self.dashTo.clone(), strike: () => undefined, shake: g.shake,
    };
    this.abilities = new AbilitySet(this.hero, host, true);
    const c = document.createElement("canvas");
    c.width = 256; c.height = 72;
    this.tagG = c.getContext("2d")!;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.tag.renderOrder = 28;
    this.tag.visible = false;
    g.scene.add(this.tag);
  }
  // Camera feedback belongs to whoever is casting, not to onlookers
  startDash() {}
  tilt() {}
  addTrauma() {}
  recoil() {}

  receive(t: number, r: PlayerRow) {
    this.track.push(t, r.slice(0, 5));
    this.row = r;
    const down = !!(r[9] & FLAG.down);
    if (down && !this.down) { this.abilities.cancel(); this.g.teamNote(`${this.name} is down`, "#ff6b6b"); }
    if (!down && this.down) { this.deadT = 0; this.g.teamNote(`${this.name} is back up`, "#5dffa0"); }
    this.down = down;
    [this.hp, this.maxHp, this.shield, this.score, this.kills, this.revive] = r.slice(16);
    this.known = true;
  }
  ability(key: AbilityKey, dir: number[]) {
    this.dashTo.set(dir[0], 0, dir[1]);
    const s = this.g.hear(this.pos);
    sound.at(s.v, s.pan, () => this.abilities.force(key));
  }
  shot() { this.since = 0; }
  rowNow(): PlayerRow { return [...this.row!]; }

  update(dt: number, cam: THREE.Vector3) {
    const r = this.row;
    if (!r) return;
    const o = this.track.at(this.clock.now - DELAY, this.o);
    this.pos.set(o[0], o[1], o[2]);
    this.yaw = o[3];
    this.pitch = o[4];
    this.vel.set(r[5], r[6], r[7]);
    this.eye.copy(this.pos).y += r[8];
    this.q.setFromEuler(this.e.set(this.pitch, this.yaw, 0));
    this.aim.set(0, 0, -1).applyQuaternion(this.q);
    this.right.set(1, 0, 0).applyQuaternion(this.q);
    this.up.set(0, 1, 0).applyQuaternion(this.q);
    this.grounded = !!(r[9] & FLAG.ground);
    this.firing = !!(r[9] & FLAG.firing);
    this.since += dt;
    if (this.down) this.deadT += dt;
    const c = this.cast, weapon = WEAPON_ORDER[r[15]] ?? "rifle", s = this.g.hear(this.pos);
    if (c.kind) { c.u += dt / c.dur; if (c.u >= 1) c.kind = null; }
    this.avatar.rig.root.visible = true;
    this.avatar.update({
      dt, t: this.g.time, pos: this.pos, yaw: this.yaw, pitch: this.pitch, vel: this.vel, grounded: this.grounded, crouch: r[10], prone: r[11], slide: r[12], sprint: !!(r[9] & FLAG.sprint),
      ads: r[13], dash: r[14], kick: Math.max(0, 1 - this.since * 9) * Math.min(2, WEAPONS[weapon].kick), dead: this.down ? this.deadT : 0, cast: c.kind, castU: c.u, weapon,
    }, null);
    sound.at(s.v, s.pan, () => this.abilities.update(dt, 1e9));
    this.ghosts.update(dt, cam);
    this.drawTag(cam);
  }
  private drawTag(cam: THREE.Vector3) {
    const k = Math.max(0, Math.round((this.hp / this.maxHp) * 40)), key = `${this.down}|${k}|${Math.round(this.revive * 40)}`, g = this.tagG;
    if (key !== this.tagKey) {
      this.tagKey = key;
      g.clearRect(0, 0, 256, 72);
      g.textAlign = "center";
      g.font = "700 30px Rajdhani, sans-serif";
      g.lineWidth = 6;
      g.strokeStyle = "rgba(5,7,15,.85)";
      const text = this.down ? `REVIVE ${this.name}` : this.name;
      g.strokeText(text, 128, 34, 250);
      g.fillStyle = this.down ? "#ff8080" : "#ffffff";
      g.fillText(text, 128, 34, 250);
      g.fillStyle = "rgba(5,7,15,.75)";
      g.fillRect(48, 48, 160, 12);
      g.fillStyle = this.down ? "#5dffa0" : k > 12 ? "#5dffa0" : "#ff5a4c";
      g.fillRect(50, 50, 156 * (this.down ? this.revive : k / 40), 8);
      this.tag.material.map!.needsUpdate = true;
    }
    this.tag.visible = true;
    this.tag.position.copy(this.pos).y += this.down ? 1.1 : 2.25 - this.row![10] * 0.5 - this.row![11] * 1.2;
    const s = Math.max(1.3, this.tag.position.distanceTo(cam) * 0.13);
    this.tag.scale.set(s, s * 0.281, 1);
  }
  dispose() {
    this.abilities.dispose();
    this.avatar.dispose();
    this.ghosts.dispose();
    this.tag.removeFromParent();
    this.tag.material.map?.dispose();
    this.tag.material.dispose();
  }
}
