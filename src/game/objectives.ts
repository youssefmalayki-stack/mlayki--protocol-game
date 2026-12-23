import * as THREE from "three";
import { sound } from "./audio";
import type { Effects } from "./effects";
import type { World } from "./physics";
import type { MapId } from "./config";
import { glowTexture } from "./textures";

export type ObjectiveKind = "defend" | "capture";
export interface ObjectiveHud { kind: ObjectiveKind; title: string; detail: string; progress: number; coreHp?: number; coreMax?: number; zone?: string; zoneT?: number; captured: number }
export interface ObjectiveEvents { onCoreHit: (dmg: number) => void; onCoreDestroyed: () => void; onCapture: (label: string) => void }

const _a = new THREE.Vector3();
const CORE_HP = 1500, ZONE_R = 4.5, CAPTURE_T = 6, ZONE_T = 40;

interface Zone { label: string; pos: THREE.Vector3; ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; fill: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>; light: THREE.PointLight; progress: number; captured: boolean }

/** The match objective: a core to defend, or zones to capture. */
export class Objective {
  readonly kind: ObjectiveKind;
  readonly name: string;
  core?: { pos: THREE.Vector3; hp: number; max: number; crystal: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>; ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>; flash: number; group: THREE.Group };
  zones: Zone[] = [];
  active = 0;
  timer = 0;
  captured = 0;
  coreDamageThisWave = 0;
  private hold = 0;

  constructor(mapId: MapId, scene: THREE.Scene, world: World, private fx: Effects, private ev: ObjectiveEvents) {
    this.kind = mapId === "warehouse" ? "capture" : "defend";
    if (this.kind === "defend") {
      this.name = mapId === "neon" ? "SKY CORE" : "RELAY CORE";
      const at = mapId === "neon" ? new THREE.Vector3(0, 0, 1.5) : new THREE.Vector3(0, 0, -2), cy = 2.6;
      const group = new THREE.Group();
      group.position.copy(at);
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.15, cy - 0.4, 8), new THREE.MeshStandardMaterial({ color: 0x2a2f3a, metalness: 0.7, roughness: 0.5 }));
      ped.position.y = (cy - 0.4) / 2;
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.62), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x00e5ff).multiplyScalar(2.6) }));
      crystal.position.y = cy;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.045, 8, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x00e5ff).multiplyScalar(1.6) }));
      ring.position.y = cy;
      ring.rotation.x = Math.PI / 2;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x00e5ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.position.y = cy;
      halo.scale.setScalar(3.4);
      group.add(ped, crystal, ring, halo);
      ped.castShadow = ped.receiveShadow = true;
      scene.add(group);
      world.add(at.x, at.z, 1.9, 1.9, 0, 2.7);
      world.bake();
      this.core = { pos: at.clone(), hp: CORE_HP, max: CORE_HP, crystal, ring, flash: 0, group };
    } else {
      this.name = "CAPTURE ZONES";
      const defs: [string, THREE.Vector3][] = [["A", new THREE.Vector3(0, 3.3, -23.6)], ["B", new THREE.Vector3(30.5, 0, 14)], ["C", new THREE.Vector3(-32.5, 0, -2.4)]];
      for (const [label, pos] of defs) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(ZONE_R - 0.28, ZONE_R, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8a93a8, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        ring.position.copy(pos).y += 0.06;
        ring.renderOrder = 3;
        const fill = new THREE.Mesh(new THREE.CircleGeometry(ZONE_R - 0.28, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x00e5ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        fill.position.copy(pos).y += 0.05;
        fill.renderOrder = 3;
        const light = new THREE.PointLight(0x00e5ff, 0, 16, 1.6);
        light.position.copy(pos).y += 2.4;
        scene.add(ring, fill, light);
        this.zones.push({ label, pos, ring, fill, light, progress: 0, captured: false });
      }
      this.timer = ZONE_T;
    }
  }

  hurtCore(dmg: number) {
    const c = this.core;
    if (!c || c.hp <= 0) return;
    c.hp -= dmg;
    c.flash = 1;
    this.coreDamageThisWave += dmg;
    this.ev.onCoreHit(dmg);
    this.fx.burst(_a.copy(c.pos).setY(c.group.position.y + 2.6), 8, 0x00e5ff, 4, { size: 0.1, life: 0.4, bright: 2.6 });
    if (c.hp <= 0) {
      c.hp = 0;
      this.fx.explosion(_a.copy(c.pos).setY(c.group.position.y + 2.6), 2.4, 0x00e5ff);
      sound.explosion(true, 1);
      this.ev.onCoreDestroyed();
    }
  }
  /** Called when a wave ends so "untouched for a full wave" can be scored. */
  endWave() {
    const clean = this.core ? this.coreDamageThisWave === 0 : true;
    this.coreDamageThisWave = 0;
    // The core repairs a little between waves, so one bad wave is not the end
    if (this.core) this.core.hp = Math.min(this.core.max, this.core.hp + CORE_HP * 0.12);
    return clean;
  }

  /** Everything a guest needs to draw the same objective. */
  wire() { return this.core ? [this.core.hp] : [this.active, this.timer, this.zones[this.active].progress, this.hold, this.captured]; }
  sync(o: number[]) {
    if (this.core) {
      if (o[0] < this.core.hp) { this.core.flash = 1; this.ev.onCoreHit(this.core.hp - o[0]); }
      this.core.hp = o[0];
      return;
    }
    this.zones.forEach((z, i) => { if (i !== o[0]) { z.progress = 0; z.captured = false; } });
    [this.active, this.timer] = o;
    const z = this.zones[this.active];
    z.progress = o[2];
    this.hold = o[3];
    z.captured = this.hold > 0;
    this.captured = o[4];
  }
  /** `lead` is false on guests, where the host decides progress and captures. */
  update(dt: number, time: number, players: THREE.Vector3[], lead: boolean) {
    if (this.core) {
      const c = this.core, k = Math.max(0, c.hp / c.max);
      c.crystal.rotation.y += dt * 1.4;
      c.crystal.position.y = c.group.position.y + 2.6 + Math.sin(time * 1.8) * 0.14;
      c.ring.rotation.z += dt * 0.9;
      c.flash = Math.max(0, c.flash - dt * 2.4);
      c.crystal.material.color.set(k > 0.5 ? 0x00e5ff : k > 0.25 ? 0xffc23c : 0xff3b4d).multiplyScalar((2.2 + c.flash * 3) * (0.75 + 0.25 * Math.sin(time * 3)));
      c.ring.material.color.set(0x00e5ff).multiplyScalar(0.8 + k * 0.8);
      c.group.visible = c.hp > 0;
      return;
    }
    // Capture zones: one active at a time, rotating on a timer
    const z = this.zones[this.active];
    if (lead) this.timer -= dt;
    if (!lead) { /* mirrored by sync */ }
    else if (this.hold > 0) {
      this.hold -= dt;
      z.ring.material.color.set(0x3dff8a).multiplyScalar(1.6);
      if (this.hold <= 0) this.next();
    } else {
      const inside = players.some((p) => Math.hypot(p.x - z.pos.x, p.z - z.pos.z) < ZONE_R && Math.abs(p.y - z.pos.y) < 2.6);
      z.progress = THREE.MathUtils.clamp(z.progress + (inside ? dt / CAPTURE_T : -dt / 14), 0, 1);
      if (z.progress >= 1) {
        z.captured = true;
        this.captured++;
        this.hold = 2.2;
        this.ev.onCapture(z.label);
      } else if (this.timer <= 0) this.next();
    }
    this.zones.forEach((q, i) => {
      const on = i === this.active && this.hold <= 0, pulse = 0.6 + 0.4 * Math.sin(time * 4);
      q.ring.material.color.set(q.captured ? 0x3dff8a : on ? 0x00e5ff : 0x8a93a8).multiplyScalar(on ? 1.4 * pulse : q.captured ? 1.4 : 0.5);
      q.ring.material.opacity = on ? 0.85 : 0.4;
      q.fill.material.color.set(0x00e5ff).multiplyScalar(1.4);
      q.fill.material.opacity = on ? 0.12 + q.progress * 0.3 : 0.05;
      q.fill.scale.setScalar(Math.max(0.01, q.progress));
      q.light.intensity = on ? 40 * pulse : 0;
    });
  }
  private next() {
    const z = this.zones[this.active];
    z.progress = 0;
    z.captured = false;
    this.active = (this.active + 1) % this.zones.length;
    this.timer = ZONE_T;
    sound.countdown();
  }
  hud(): ObjectiveHud {
    if (this.core) return { kind: "defend", title: `DEFEND THE ${this.name}`, detail: "Raiders are coming for it", progress: this.core.hp / this.core.max, coreHp: Math.ceil(this.core.hp), coreMax: this.core.max, captured: 0 };
    const z = this.zones[this.active];
    return { kind: "capture", title: `CAPTURE ZONE ${z.label}`, detail: this.hold > 0 ? "Zone secured" : z.progress > 0 ? "Capturing" : "Stand inside the ring", progress: this.hold > 0 ? 1 : z.progress, zone: z.label, zoneT: Math.max(0, Math.ceil(this.timer)), captured: this.captured };
  }
  dispose() {
    if (this.core) { this.core.group.removeFromParent(); this.core.crystal.geometry.dispose(); this.core.ring.geometry.dispose(); }
    for (const z of this.zones) { z.ring.removeFromParent(); z.fill.removeFromParent(); z.light.removeFromParent(); z.ring.geometry.dispose(); z.fill.geometry.dispose(); }
  }
}
