import * as THREE from "three";
import { sound } from "../audio";
import { makeGhost } from "../characters/looks";
import { LEN, type SkinRig } from "../characters/skin";
import type { Enemy } from "../enemies/base";
import { angleTo } from "../enemies/base";
import { Ability, type AbilityHost } from "./base";

const { damp, lerp } = THREE.MathUtils;
const ss = THREE.MathUtils.smoothstep;
const _a = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");
const HP = 170, DMG = 58;

interface ShadowMat { m: THREE.MeshStandardMaterial; u: { dis: { value: number }; tm: { value: number } } }
/** Near-black body with a violet rim that burns away along a noise front. */
function shadowMaterial(): ShadowMat {
  const u = { dis: { value: 1 }, tm: { value: 0 } }, m = new THREE.MeshStandardMaterial({ color: 0x08060e, roughness: 0.55, metalness: 0.3 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vO;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvO=position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      uniform float dis,tm; varying vec3 vO; float sh(vec3 p){return fract(sin(dot(p,vec3(12.98,78.23,37.71)))*43758.5);}
      float sn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(sh(i),sh(i+vec3(1,0,0)),f.x),mix(sh(i+vec3(0,1,0)),sh(i+vec3(1,1,0)),f.x),f.y),mix(mix(sh(i+vec3(0,0,1)),sh(i+vec3(1,0,1)),f.x),mix(sh(i+vec3(0,1,1)),sh(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace("#include <opaque_fragment>", `float nz=sn(vO*13.)*.6+sn(vO*31.)*.4; float ed=nz-dis*1.08; if(ed<0.) discard;
        float rm=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.2); float fl=sn(vec3(vO.xz*9.,vO.y*7.-tm*2.4));
        outgoingLight+=vec3(.42,.13,1.25)*(rm*(1.1+fl*1.6)+smoothstep(.09,0.,ed)*step(.001,dis)*3.4)+vec3(.05,.01,.13)*fl;
        #include <opaque_fragment>`);
  };
  return { m, u };
}

export class Soldier {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  eye = new THREE.Vector3();
  hp = HP;
  state: "rise" | "fight" | "fade" = "rise";
  done = false;
  private r: SkinRig;
  private mat = shadowMaterial();
  private blade: THREE.Mesh;
  private t = 0; private yaw = 0; private phase = Math.random() * 6; private swing = 0; private struck = false; private cd = 0; private lost = 0; private walk = 0;
  private grounded = true;
  constructor(private h: AbilityHost, at: THREE.Vector3, private delay: number) {
    this.r = makeGhost("noct", this.mat.m);
    this.r.meshes.forEach((m) => { m.castShadow = true; });
    this.blade = new THREE.Mesh(new THREE.ConeGeometry(0.035, 1.05, 4).rotateX(Math.PI / 2).scale(0.35, 1, 1).translate(0, -0.09, 0.58), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9a4cff).multiplyScalar(2.4) }));
    this.r.b.handL.add(this.blade);
    this.pos.copy(at);
    this.yaw = Math.atan2(h.player.aim.x, h.player.aim.z);
    this.r.root.visible = false;
    h.scene.add(this.r.root);
    this.eye.copy(at).y += 1.5;
  }
  get alive() { return this.state === "fight"; }
  hurt = (d: number) => {
    if (this.state !== "fight") return;
    this.hp -= d;
    this.h.fx.burst(this.eye, 6, 0x7a3cff, 3, { size: 0.09, life: 0.35 });
    if (this.hp <= 0) this.fade();
  };
  fade() { if (this.state === "fade") return; this.state = "fade"; this.t = 0; }
  private target(): Enemy | null {
    let best: Enemy | null = null, bd = 34;
    for (const e of this.h.enemies) { if (!e.alive || (e.flying && e.pos.y - this.pos.y > 3.4)) continue; const d = e.pos.distanceTo(this.pos); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  update(dt: number, time: number) {
    const { world, fx } = this.h, p = this.pos;
    this.t += dt;
    this.mat.u.tm.value = time;
    let rise = 1;
    if (this.state === "rise") {
      const k = (this.t - this.delay) / 0.95;
      if (k < 0) return;
      this.r.root.visible = true;
      rise = ss(k, 0, 1);
      this.mat.u.dis.value = 1 - ss(k, 0.05, 0.85);
      if (Math.random() < 0.8) fx.burst(_a.copy(p).setY(p.y + 0.1), 1, 0x2a1258, 1.5, { add: false, up: 1.6, grav: -0.8, size: 0.75, grow: 1.6, alpha: 0.6, life: 0.9, bright: 0.8 });
      if (Math.random() < 0.6) fx.burst(_a, 1, 0x8a4cff, 1.2, { up: 3, grav: -1.4, size: 0.07, life: 0.7 });
      if (k >= 1) { this.state = "fight"; this.t = 0; }
    } else if (this.state === "fade") {
      const k = this.t / 0.8;
      this.mat.u.dis.value = ss(k, 0, 1);
      this.blade.visible = k < 0.25;
      if (Math.random() < 0.7) fx.burst(_a.set(p.x + (Math.random() - 0.5) * 0.5, p.y + Math.random() * 1.7, p.z + (Math.random() - 0.5) * 0.5), 1, 0x35186e, 0.8, { add: false, up: 1.4, grav: -0.9, size: 0.45, grow: 1.4, alpha: 0.5, life: 0.6, bright: 0.8 });
      if (k >= 1) this.done = true;
    }
    let want = 0;
    _d.set(0, 0, 0);
    this.cd -= dt;
    if (this.state === "fight") {
      const e = this.target(), leash = e ? null : this.h.player.pos, goal = e?.pos ?? leash!;
      _d.subVectors(goal, p).setY(0);
      const dist = _d.length(), reach = (e?.def.radius ?? 0.4) + 1.35;
      _d.divideScalar(Math.max(0.01, dist));
      this.yaw += angleTo(this.yaw, Math.atan2(_d.x, _d.z)) * Math.min(1, 11 * dt);
      if (e && dist < reach + 0.3 && this.cd <= 0) { this.swing = 0.0001; this.struck = false; this.cd = 0.85; }
      if (dist > (e ? reach : 3.4)) want = 7.4;
      // Blocked or across a gap: sink into shadow and surface beside the target
      this.lost = want > 0 && !world.openLine(p.x, p.y, p.z, goal.x, goal.z) ? this.lost + dt : 0;
      if (this.lost > 0.9 && e && !e.flying) {
        fx.burst(_a.copy(p).setY(p.y + 0.8), 14, 0x2a1258, 2, { add: false, grav: -0.6, size: 0.7, grow: 1.4, alpha: 0.55, life: 0.7, bright: 0.8 });
        p.copy(e.pos).addScaledVector(_d, -1.6);
        world.collide(p, 0.4, 1.8, 0.5);
        p.y = world.floor(p.x, p.z, e.pos.y + 0.4, 0.3);
        if (p.y < e.pos.y - 3) p.copy(e.pos);
        fx.burst(_a.copy(p).setY(p.y + 0.8), 14, 0x2a1258, 2, { add: false, grav: -0.6, size: 0.7, grow: 1.4, alpha: 0.55, life: 0.7, bright: 0.8 });
        this.lost = 0;
      }
      if (this.swing > 0) {
        this.swing += dt / 0.5;
        want *= 0.4;
        if (!this.struck && this.swing > 0.42) {
          this.struck = true;
          if (e && dist < reach + 0.7) { e.center(_a); this.h.strike(e, DMG, _a.clone(), _d.clone().multiplyScalar(3)); fx.burst(_a, 8, 0x9a4cff, 5, { size: 0.08, life: 0.3, bright: 2.6 }); sound.swing(0.5, 0); }
        }
        if (this.swing >= 1) this.swing = 0;
      }
    }
    this.vel.x = damp(this.vel.x, _d.x * want, 9, dt);
    this.vel.z = damp(this.vel.z, _d.z * want, 9, dt);
    this.vel.y -= 21 * dt;
    p.addScaledVector(this.vel, dt);
    const f = world.floor(p.x, p.z, p.y, 0.4);
    this.grounded = p.y <= f;
    if (this.grounded) { p.y = f; this.vel.y = 0; }
    world.collide(p, 0.4, 1.8, 0.5);
    if (p.y < -10) this.done = true;
    this.pose(dt, rise);
    this.eye.copy(p).y += 1.5;
  }
  private pose(dt: number, rise: number) {
    const v = Math.hypot(this.vel.x, this.vel.z), k = (this.walk = damp(this.walk, Math.min(1, v / 5), 9, dt)), b = this.r.b;
    this.phase += dt * v * 1.75;
    const s = Math.sin(this.phase), c = Math.cos(this.phase), sw = this.swing, up = ss(sw, 0, 0.35) * (1 - ss(sw, 0.38, 0.5)), cut = ss(sw, 0.38, 0.5) * (1 - ss(sw, 0.65, 1)), curl = 1 - rise;
    const lL = -s * 0.8 * k - 0.08 - curl * 1.1, lR = s * 0.8 * k - 0.08 - curl * 0.5, kL = Math.max(0, c) * 1.3 * k + 0.12 + curl * 1.8, kR = Math.max(0, -c) * 1.3 * k + 0.12 + curl * 1.7;
    const set = (n: keyof typeof b, x: number, y = 0, z = 0) => b[n].quaternion.slerp(_q.setFromEuler(_e.set(x, y, z)), 1 - Math.exp(-(sw ? 28 : 16) * dt));
    set("hips", 0.12 * k, s * 0.1 * k); set("spine", 0.16 + 0.2 * k + curl * 0.6 + cut * 0.35 - up * 0.2, up * 0.45 - cut * 0.6); set("chest", 0.08 + curl * 0.4, up * 0.3 - cut * 0.4); set("head", -0.2 * k + curl * 0.6);
    set("legL", lL, 0, -0.05); set("legR", lR, 0, 0.05); set("shinL", kL); set("shinR", kR); set("footL", -(lL + kL) * 0.6); set("footR", -(lR + kR) * 0.6);
    set("armL", lerp(s * 0.7 * k - 0.25, -2.7, up) - cut * 0.9, 0, -0.22 + cut * 0.7); set("foreL", -0.75 - up * 0.6 + cut * 0.5); set("armR", -s * 0.7 * k - 0.1, 0, 0.18); set("foreR", -0.6 - k * 0.4);
    set("coatL", 0.3 * k + Math.min(0, lL * 0.4)); set("coatR", 0.3 * k + Math.min(0, lR * 0.4));
    const leg = Math.max(LEN.thigh * Math.cos(lL) + LEN.shin * Math.cos(lL + kL), LEN.thigh * Math.cos(lR) + LEN.shin * Math.cos(lR + kR));
    b.hips.position.y = leg + 0.125;
    this.r.root.position.copy(this.pos).y -= (1 - rise) * 1.25;
    this.r.root.rotation.y = this.yaw;
  }
  dispose() { this.r.root.removeFromParent(); this.r.skeleton.dispose(); this.mat.m.dispose(); this.blade.geometry.dispose(); (this.blade.material as THREE.Material).dispose(); }
}

/** Raises three soldiers. Ends when time is up or every soldier has fallen. */
export class Arise extends Ability {
  soldiers: Soldier[] = [];
  private pools: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>[] = [];
  protected onCast() { this.h.view.cast("raise", 1.05, this.def.color); }
  protected onStart() {
    const { player: p, world, fx } = this.h;
    this.flat(_d);
    const fwd = _d.clone(), right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    this.pools = [];
    [-1, 0, 1].forEach((i) => {
      const at = p.pos.clone().addScaledVector(fwd, i ? 2.2 : 3.1).addScaledVector(right, i * 2);
      world.collide(at, 0.5, 1.8, 0.5);
      at.y = world.floor(at.x, at.z, p.pos.y + 0.4, 0.3);
      if (at.y < p.pos.y - 3) at.copy(p.pos);
      this.soldiers.push(new Soldier(this.h, at, 0.12 * (i + 1)));
      const m = this.own(new THREE.Mesh(new THREE.CircleGeometry(1.05, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { k: { value: 0 }, t: { value: 0 } },
        vertexShader: "varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
        fragmentShader: "uniform float k,t; varying vec2 u; void main(){ float r=length(u),a=atan(u.y,u.x); float w=.86+.09*sin(a*5.+t*3.)+.05*sin(a*11.-t*4.); float m=smoothstep(w,w-.2,r); float e=smoothstep(.2,0.,abs(r-w+.1)); gl_FragColor=vec4(vec3(.015,.005,.04)+vec3(.5,.18,1.4)*e,(m*.92+e*.5)*k); }",
      })));
      m.position.copy(at).y += 0.03;
      this.pools.push(m);
      fx.light(at.clone().setY(at.y + 0.6), 0x7a3cff, 60, 3);
    });
    p.addTrauma(0.3);
  }
  protected onTick(_k: number, dt: number) {
    const { time } = this.h, left = this.def.active - this.t;
    this.pools.forEach((m) => { m.material.uniforms.t.value = time; m.material.uniforms.k.value = Math.min(1, this.t * 4) * (1 - ss(this.t, 1.1, 1.9)); m.visible = this.t < 1.9; });
    if (left < 0.8) this.soldiers.forEach((s) => s.fade());
    for (const s of this.soldiers) s.update(dt, time);
    this.soldiers = this.soldiers.filter((s) => { if (s.done) s.dispose(); return !s.done; });
    if (!this.soldiers.length && this.state === "active") this.end();
  }
  protected onEnd() { this.soldiers.forEach((s) => s.dispose()); this.soldiers = []; }
}
