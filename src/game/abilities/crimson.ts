import * as THREE from "three";
import { Ability } from "./base";

const _a = new THREE.Vector3(), _b = new THREE.Vector3();

/** Crescent blade: bright cutting edge, ragged trailing side. */
function slashMaterial(color: number) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color) }, k: { value: 1 }, t: { value: 0 } },
    vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: `uniform vec3 c; uniform float k,t; varying vec2 u; float h(float x){return fract(sin(x*91.7)*4375.5);}
      void main(){ float s=u.x, r=u.y; float tip=pow(sin(s*3.14159),.55); float edge=smoothstep(1.-.16*tip,1.,r); float n=h(floor(s*70.))*.6+.4; float tr=smoothstep(1.-tip*n,1.,r);
        vec3 q=mix(c*.55*tr,vec3(1.8,1.35,1.3),edge*.85)+c*edge*1.6; gl_FragColor=vec4(q*tip*k*step(.02,tr),1.); }`,
  });
}
function crescent(r: number, width: number, span: number) {
  const n = 40, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = i / n, a = (s - 0.5) * span, w = width * Math.sin(s * Math.PI);
    for (const e of [0, 1]) { const q = r - w * (1 - e); pos.push(Math.sin(a) * q, 0, -Math.cos(a) * q + r * 0.75); uv.push(s, e); }
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Three blade waves thrown in quick succession. */
export class Rend extends Ability {
  private waves: { m: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; dir: THREE.Vector3; born: number; hit: Set<number>; gone: boolean }[] = [];
  protected onCast() { this.h.view.cast("slash", 0.72, this.def.color); }
  protected onStart() {
    this.waves = [];
    const p = this.h.player;
    p.vel.addScaledVector(this.flat(_a), 5.5);
  }
  private throwWave(i: number) {
    const { player: p, fx } = this.h, m = this.own(new THREE.Mesh(crescent(1.55, 0.62, 2.1), slashMaterial(0xff1f38)));
    m.position.copy(p.eye).addScaledVector(p.aim, 1.1).addScaledVector(p.up, -0.28);
    const basis = new THREE.Matrix4().lookAt(new THREE.Vector3(), p.aim, new THREE.Vector3(0, 1, 0));
    m.quaternion.setFromRotationMatrix(basis).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), [-0.6, 0.55, -0.08][i]));
    m.renderOrder = 9;
    this.waves.push({ m, dir: p.aim.clone(), born: this.t, hit: new Set(), gone: false });
    p.addTrauma(0.16);
    p.tilt(i % 2 ? 0.025 : -0.025);
    fx.light(m.position, 0xff2a3a, 40, 9);
  }
  protected onTick(_k: number, dt: number) {
    const n = this.waves.length;
    if (n < 3 && this.t >= n * 0.15) this.throwWave(n);
    for (const w of this.waves) {
      if (w.gone) continue;
      const age = this.t - w.born, step = 34 * dt, life = 0.58;
      const wall = this.h.world.raycast(w.m.position, w.dir, step + 0.4);
      w.m.position.addScaledVector(w.dir, step);
      w.m.scale.setScalar(0.75 + age * 1.5);
      w.m.material.uniforms.k.value = 1.5 * Math.min(1, age * 25) * Math.max(0, 1 - age / life);
      this.h.fx.trail(w.m.position, 0xff2438, 0.12);
      if (wall < step + 0.35 || age > life) { w.gone = true; w.m.visible = false; if (age < life) { this.h.fx.burst(w.m.position, 16, 0xff4a4a, 6, { size: 0.08, life: 0.35, bright: 3 }); this.h.fx.impact(w.m.position, _a.copy(w.dir).negate(), 0xff4a4a, 2); } continue; }
      for (const e of [...this.h.enemies]) {
        if (!e.alive || w.hit.has(e.uid) || e.center(_a).distanceTo(w.m.position) > 1.45 + e.def.radius) continue;
        w.hit.add(e.uid);
        this.h.strike(e, 78, _a.clone(), w.dir.clone().multiplyScalar(4).setY(0));
        this.h.fx.burst(_a, 12, 0xff2438, 6, { size: 0.09, life: 0.35, bright: 2.4 });
      }
    }
  }
}

/** Overhead strike: a vertical arc, then a travelling ground split and shockwave. */
export class Cleave extends Ability {
  private arc!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private crack!: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private dir = new THREE.Vector3();
  private at = new THREE.Vector3();
  private hit = new Set<number>();
  private front = 0;
  static readonly LEN = 15;
  protected onCast() { this.h.view.cast("slam", 1, this.def.color); }
  protected onCharge(k: number) {
    const p = this.h.player;
    p.addTrauma(k * 0.022);
    for (let i = 0; i < 2; i++) { const a = Math.random() * 6.283; _a.set(p.pos.x + Math.cos(a) * 1.5, p.pos.y + 0.1, p.pos.z + Math.sin(a) * 1.5); this.h.fx.burst(_a, 1, 0xff2030, 1, { up: 4, grav: -2, size: 0.1, life: 0.5 }); }
  }
  protected onStart() {
    const { player: p, fx, world } = this.h, y = world.floor(p.pos.x, p.pos.z, p.pos.y + 0.3, 0.3);
    this.flat(this.dir);
    this.at.copy(p.pos).setY(y);
    const yaw = Math.atan2(-this.dir.x, -this.dir.z);
    this.arc = this.own(new THREE.Mesh(crescent(3.7, 1.5, 2.5), slashMaterial(0xff1428)));
    this.arc.position.copy(p.eye).addScaledVector(this.dir, 0.8).setY(y + 1.1);
    this.arc.quaternion.setFromEuler(new THREE.Euler(0, yaw, Math.PI / 2, "YXZ"));
    this.arc.renderOrder = 9;
    // Glowing fissure that races ahead and cools
    this.crack = this.own(new THREE.Mesh(new THREE.PlaneGeometry(4.6, Cleave.LEN).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { f: { value: 0 }, k: { value: 1 } },
      vertexShader: "varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform float f,k; varying vec2 u; float h(float x){return fract(sin(x*127.1)*43758.5);} float n(float x){float i=floor(x),q=fract(x);return mix(h(i),h(i+1.),q*q*(3.-2.*q));}
        void main(){ float x=(u.x-.5)*4.6,y=u.y*15.; float c=(n(y*1.7)-.5)*1.1+(n(y*5.)-.5)*.35; float d=abs(x-c); float w=.05+.16*(1.-u.y); float g=smoothstep(w,0.,d)*2.+.09/(d+.06);
          float b=abs(x-c-sign(n(y*2.3)-.5)*fract(y*.8)*1.6); g+=smoothstep(.05,0.,b)*.7*step(.4,h(floor(y*.8))); g*=step(u.y,f)*smoothstep(0.,.03,u.y)*(1.-smoothstep(1.7,2.2,abs(x)));
          gl_FragColor=vec4(mix(vec3(1.1,.05,.06),vec3(2.4,1.2,.7),smoothstep(w,0.,d))*g*k,1.); }`,
    })));
    this.crack.position.copy(this.at).addScaledVector(this.dir, Cleave.LEN / 2 + 0.6).setY(y + 0.03);
    this.crack.rotation.y = yaw;
    this.hit.clear();
    this.front = 0;
    fx.ring(this.at, 0xff2a3a, 6.5, 0.45);
    fx.blast(_a.copy(this.at).addScaledVector(this.dir, 1.5), 0xff2038, 4.5);
    fx.dust(_a, 26, 5);
    fx.light(_a.setY(y + 1.5), 0xff2a3a, 190, 4);
    p.addTrauma(0.85);
  }
  protected onTick(k: number, dt: number) {
    this.arc.material.uniforms.k.value = 2.1 * Math.max(0, 1 - this.t / 0.34);
    this.arc.position.addScaledVector(this.dir, 7 * dt);
    this.arc.visible = this.t < 0.34;
    this.front = Math.min(1, this.t / 0.42);
    this.crack.material.uniforms.f.value = this.front;
    this.crack.material.uniforms.k.value = Math.pow(1 - k, 0.8);
    const reach = this.front * Cleave.LEN;
    if (this.front < 1) for (let i = 0; i < 4; i++) { _a.copy(this.at).addScaledVector(this.dir, reach + 0.5).add(_b.set((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2)); this.h.fx.burst(_a, 3, 0xff3040, 4, { up: 8, grav: 13, size: 0.13, life: 0.6 }); this.h.fx.dust(_a, 1, 2.4); }
    for (const e of [...this.h.enemies]) {
      if (!e.alive || this.hit.has(e.uid)) continue;
      _b.subVectors(e.pos, this.at);
      const along = _b.dot(this.dir), side = Math.hypot(_b.x - this.dir.x * along, _b.z - this.dir.z * along), h = Math.abs(_b.y), close = Math.hypot(_b.x, _b.z) < 4.6 && along > -1.2;
      if (h > (e.flying ? 7 : 2.4) || (!close && (along < 0 || along > reach + 0.8 || side > 2.1 + e.def.radius))) continue;
      this.hit.add(e.uid);
      e.center(_a);
      this.h.strike(e, close ? 300 : 220, _a.clone(), this.dir.clone().multiplyScalar(7).setY(8.5));
      this.h.fx.burst(_a, 20, 0xff2438, 8, { size: 0.12, life: 0.5, bright: 2.6 });
    }
  }
}
