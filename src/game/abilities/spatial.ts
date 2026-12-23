import * as THREE from "three";
import { glowTexture } from "../textures";
import { Ability, shellMaterial } from "./base";

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

/** Directional dash shared by three characters; each brings its own colour and particles. */
export class Dash extends Ability {
  private drop = 0;
  protected onStart() {
    const { player: p, view, fx } = this.h, d = this.h.move(), speed = { phase: 32, shadowstep: 30, timestep: 28 }[this.def.id as "phase"];
    p.startDash(d, speed, this.def.active * 0.9);
    p.tilt(-(d.x * p.right.x + d.z * p.right.z) * 0.1);
    p.addTrauma(0.1);
    view.cast("dash", this.def.active + 0.16, this.def.color);
    this.drop = 0;
    _a.copy(p.pos).setY(p.pos.y + 0.9);
    if (this.def.id === "shadowstep") fx.burst(_a, 22, 0x2a1450, 2.6, { add: false, grav: -0.6, size: 0.7, grow: 1.6, alpha: 0.6, life: 0.8, bright: 0.7 });
    else fx.ring(p.pos, this.def.color, 2.2, 0.35);
    fx.light(_a, this.def.color, 45, 7);
  }
  protected onTick(_k: number, dt: number) {
    const { player: p, fx } = this.h;
    this.drop -= dt;
    if (this.drop <= 0) { this.drop = 0.036; this.h.ghosts.drop(this.h.avatar, this.def.color, 0.5); }
    for (let i = 0; i < 3; i++) {
      _a.set(p.pos.x + (Math.random() - 0.5) * 0.7, p.pos.y + 0.2 + Math.random() * 1.4, p.pos.z + (Math.random() - 0.5) * 0.7);
      if (this.def.id === "shadowstep") fx.burst(_a, 1, 0x3a1c78, 1, { add: false, grav: -0.8, size: 0.4, grow: 1.4, alpha: 0.5, life: 0.6, bright: 0.8 });
      else fx.trail(_a, new THREE.Color(this.def.color).getHex(), this.def.id === "timestep" ? 0.07 : 0.1);
    }
  }
}

/** Repulsion field: pushes enemies out, slows them near the edge and swallows projectiles. */
export class NullField extends Ability {
  static readonly R = 5.2;
  private shell!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private ring!: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private pulse = 0;
  private hit = 0;
  protected onCast() { this.h.view.cast("seal", 0.75, this.def.color); }
  protected onStart() {
    this.shell = this.own(new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), shellMaterial(this.def.color, { hex: 7, fill: 0.012 })));
    this.shell.renderOrder = 7;
    this.ring = this.own(new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(this.def.color).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.pulse = 0;
    this.h.fx.ring(this.h.player.pos, this.def.color, NullField.R * 1.5, 0.5);
    for (const e of this.h.enemies) this.push(e, 9);
  }
  private push(e: AbilityEnemy, f: number) {
    const p = this.h.player.pos;
    _d.subVectors(e.pos, p);
    const d = Math.hypot(_d.x, _d.z);
    if (!e.alive || d > NullField.R + 0.6 || Math.abs(_d.y) > 5) return false;
    _d.setY(0).multiplyScalar((f * (1.15 - d / (NullField.R + 0.6))) / Math.max(0.2, d));
    e.shove(_d);
    return true;
  }
  protected onTick(k: number, dt: number) {
    const { player: p, fx, time } = this.h, left = this.def.active - this.t, a = Math.min(1, this.t * 5) * Math.min(1, left / 0.6), R = NullField.R * (0.55 + 0.45 * Math.min(1, this.t * 4)), u = this.shell.material.uniforms;
    this.shell.position.copy(p.pos).setY(p.pos.y + 0.6);
    this.shell.scale.setScalar(R);
    this.hit = Math.max(0, this.hit - dt * 3);
    u.k.value = a * 0.9;
    u.t.value = time;
    u.hit.value = this.hit;
    this.ring.position.copy(p.pos).setY(p.pos.y + 0.05);
    this.ring.scale.setScalar(Math.max(0.01, R * 0.98));
    this.ring.material.opacity = a * (k > 0.8 ? 0.45 + 0.45 * Math.sin(time * 18) : 0.7);
    this.pulse -= dt;
    let any = false;
    for (const e of this.h.enemies) if (this.push(e, 62 * dt)) any = true;
    if (any && this.pulse <= 0) { this.pulse = 0.35; this.hit = 1; fx.ring(p.pos, this.def.color, R, 0.3); }
  }
  protected onEnd() {
    // A brief sparkle marks the edge as it lets go
    const p = this.h.player.pos;
    for (let i = 0; i < 22; i++) { const q = (i / 22) * 6.283; this.h.fx.burst(_a.set(p.x + Math.cos(q) * NullField.R, p.y + 0.4 + Math.random() * 1.6, p.z + Math.sin(q) * NullField.R), 1, this.def.color, 1.2, { grav: -0.6, size: 0.09, life: 0.5 }); }
  }
  slow(p: THREE.Vector3, kind: "enemy" | "shot") {
    if (this.state !== "active") return 1;
    const d = p.distanceTo(this.h.player.pos);
    if (d > NullField.R + (kind === "enemy" ? 1.5 : 0)) return 1;
    if (kind === "shot") { this.hit = 0.7; return Math.max(0.02, (d - 2.2) / (NullField.R - 2.2)) * 0.35; }
    return 0.45;
  }
  guard() { return this.state === "active" ? 0.35 : 1; }
}
type AbilityEnemy = Ability["h"]["enemies"][number];

/** Wind-up, then a piercing beam with an impact flash. */
export class HollowLance extends Ability {
  private orb!: THREE.Sprite;
  private core: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>[] = [];
  private hitSet = new Set<number>();
  private from = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private len = 1;
  protected onCast() {
    this.h.view.cast("palm", this.def.cast + 0.75, this.def.color);
    this.orb = this.own(new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(this.def.color).multiplyScalar(2.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    this.orb.renderOrder = 10;
  }
  private hand(out: THREE.Vector3) {
    const p = this.h.player;
    return out.copy(p.eye).addScaledVector(p.aim, 1.05).addScaledVector(p.right, -0.17).addScaledVector(p.up, -0.17);
  }
  protected onCharge(k: number) {
    this.hand(_a);
    this.orb.position.copy(_a);
    this.orb.scale.setScalar(0.12 + k * k * 0.62 + Math.sin(k * 60) * 0.03);
    // Motes spiral inward
    for (let i = 0; i < 2; i++) { _b.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(0.8); _d.copy(_a).add(_b); this.h.fx.burst(_d, 1, Math.random() < 0.5 ? 0x4f9bff : 0xff5a8a, 2.6, { dir: _b.normalize().negate(), cone: 0.1, grav: 0, size: 0.05, life: 0.28 }); }
    this.h.player.addTrauma(k * 0.02);
  }
  protected onStart() {
    const { player: p, fx, world } = this.h;
    this.hand(this.from);
    this.dir.copy(p.aim);
    const hit = { t: 0, nx: 0, ny: 0, nz: 0 };
    this.len = world.raycast(p.eye, p.aim, 90, hit);
    const end = _b.copy(p.eye).addScaledVector(p.aim, this.len).clone();
    this.dir.subVectors(end, this.from);
    this.len = this.dir.length();
    this.dir.divideScalar(this.len);
    this.core = [[0.16, 0xffffff, 3], [0.5, 0x8a6cff, 1.5], [0.95, 0x3a7cff, 0.6]].map(([r, c, a]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 24, 1, true), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(c) }, a: { value: a }, k: { value: 1 }, t: { value: 0 }, l: { value: this.len } },
        vertexShader: "varying vec2 u; varying vec3 n,v; void main(){ u=uv; n=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); v=normalize(-p.xyz); gl_Position=projectionMatrix*p; }",
        fragmentShader: "uniform vec3 c; uniform float a,k,t,l; varying vec2 u; varying vec3 n,v; void main(){ float f=pow(abs(dot(normalize(n),normalize(v))),1.5); float w=.72+.28*sin(u.y*l*2.4+t*60.+sin(u.x*12.56)*2.); gl_FragColor=vec4(c*a*f*w*k,1.); }",
      }));
      m.position.copy(this.from).addScaledVector(this.dir, this.len / 2);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.dir);
      m.renderOrder = 9;
      return this.own(m);
    });
    this.hitSet.clear();
    fx.blast(end, 0x7a6cff, 4.5);
    fx.explosion(end, 1.2, 0x8a6cff);
    fx.scorch(end, 1.6);
    fx.light(this.from, 0x8a8cff, 160, 5);
    p.addTrauma(0.75);
    p.recoil(0.05, 0, 0);
    p.vel.addScaledVector(p.aim, -5);
  }
  protected onTick(k: number) {
    const w = Math.min(1, this.t * 30) * Math.pow(1 - k, 0.7);
    this.core.forEach((m) => { m.scale.set(Math.max(0.01, w), this.len, Math.max(0.01, w)); m.material.uniforms.k.value = 1 - k * k; m.material.uniforms.t.value = this.t; });
    this.orb.scale.setScalar(1.5 * w + 0.01);
    if (k > 0.6) return;
    for (const e of [...this.h.enemies]) {
      if (!e.alive || this.hitSet.has(e.uid)) continue;
      e.center(_a);
      const along = _b.subVectors(_a, this.from).dot(this.dir);
      if (along < 0 || along > this.len + 1 || _b.addScaledVector(this.dir, -along).length() > 0.95 + e.def.radius) continue;
      this.hitSet.add(e.uid);
      this.h.strike(e, 420, _a.clone(), this.dir.clone().multiplyScalar(13).setY(4));
      this.h.fx.burst(_a, 18, 0xa890ff, 7, { size: 0.12, life: 0.5, bright: 3 });
    }
  }
}
