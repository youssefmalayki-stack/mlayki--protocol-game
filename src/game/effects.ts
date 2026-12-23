import * as THREE from "three";
import { flashTexture, glowTexture, holeTexture, smokeTexture } from "./textures";

interface BurstOpt { up?: number; grav?: number; size?: number; life?: number; add?: boolean; dir?: THREE.Vector3; cone?: number; grow?: number; alpha?: number; bright?: number }

const VERT = `attribute vec4 col; attribute float size; varying vec4 vC;
void main(){ vC=col; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=clamp(size*H/-p.z,0.,420.); vC.a*=smoothstep(.15,.9,-p.z); }`;
const FRAG = `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vC.rgb,vC.a*t.a); if(gl_FragColor.a<.004) discard; }`;
const _c = new THREE.Color(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

/** CPU-simulated point particles in a fixed ring buffer. */
class Particles {
  private n: number;
  private i = 0;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array; private vel: Float32Array;
  private life: Float32Array; private max: Float32Array; private grav: Float32Array; private s0: Float32Array; private grow: Float32Array; private a0: Float32Array;
  private geo = new THREE.BufferGeometry();
  private mat: THREE.ShaderMaterial;
  constructor(scene: THREE.Scene, n: number, additive: boolean, tex: THREE.Texture) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n); this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grav = new Float32Array(n); this.s0 = new Float32Array(n); this.grow = new Float32Array(n); this.a0 = new Float32Array(n);
    const attr = (k: string, a: Float32Array, c: number) => this.geo.setAttribute(k, new THREE.BufferAttribute(a, c).setUsage(THREE.DynamicDrawUsage));
    attr("position", this.pos, 3); attr("col", this.col, 4); attr("size", this.size, 1);
    this.mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, H: { value: 900 } }, vertexShader: "uniform float H;" + VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    const p = new THREE.Points(this.geo, this.mat);
    p.frustumCulled = false;
    p.renderOrder = additive ? 9 : 8;
    scene.add(p);
  }
  resize(h: number) { this.mat.uniforms.H.value = h; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, a: number, size: number, life: number, grav: number, grow: number) {
    const i = this.i;
    this.i = (i + 1) % this.n;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.col.set([c.r, c.g, c.b, a], i * 4);
    this.a0[i] = a; this.s0[i] = this.size[i] = size; this.life[i] = this.max[i] = life; this.grav[i] = grav; this.grow[i] = grow;
  }
  update(dt: number) {
    const { pos, vel, life, col } = this;
    for (let i = 0; i < this.n; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { col[i * 4 + 3] = 0; this.size[i] = 0; continue; }
      const j = i * 3, k = life[i] / this.max[i], drag = 1 - dt * (this.grav[i] < 1 ? 1.7 : 0.5);
      vel[j + 1] -= this.grav[i] * dt;
      vel[j] *= drag; vel[j + 1] *= drag; vel[j + 2] *= drag;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < 0.03 && this.grav[i] > 1) { pos[j + 1] = 0.03; vel[j + 1] *= -0.35; vel[j] *= 0.6; vel[j + 2] *= 0.6; }
      col[i * 4 + 3] = this.a0[i] * Math.min(1, k * 1.8);
      this.size[i] = this.s0[i] * (1 + (1 - k) * this.grow[i]);
    }
    for (const a of ["position", "col", "size"]) (this.geo.attributes[a] as THREE.BufferAttribute).needsUpdate = true;
  }
}

interface Casing { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; life: number; s: number; floor: number }

export class Effects {
  private add: Particles;
  private smoke: Particles;
  private scene: THREE.Scene;
  private tracers: { m: THREE.Mesh; life: number; max: number; from: THREE.Vector3; to: THREE.Vector3; w: number }[] = [];
  private rings: { m: THREE.Mesh; life: number; max: number; r: number }[] = [];
  private blasts: { m: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>; life: number; r: number }[] = [];
  private decals: THREE.InstancedMesh;
  private decalI = 0;
  private casings: THREE.InstancedMesh;
  private casingData: Casing[] = [];
  private casingI = 0;
  private numbers: { s: THREE.Sprite; g: CanvasRenderingContext2D; t: THREE.CanvasTexture; life: number; v: THREE.Vector3 }[] = [];
  private numI = 0;
  private lights: { l: THREE.PointLight; decay: number }[] = [];
  private lightI = 0;
  private flashes: { s: THREE.Sprite; life: number; max: number; size: number }[] = [];
  private o = new THREE.Object3D();
  dustColor: THREE.Color;
  /** particle multiplier from the quality setting */
  density = 1;

  constructor(scene: THREE.Scene, dust: number) {
    this.scene = scene;
    this.dustColor = new THREE.Color(dust);
    this.add = new Particles(scene, 1500, true, glowTexture());
    this.smoke = new Particles(scene, 700, false, smokeTexture());
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 90);
    this.casings = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.009, 0.009, 0.045, 7), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.9, roughness: 0.3 }), 60);
    for (const m of [this.decals, this.casings]) {
      m.frustumCulled = false;
      this.o.scale.setScalar(0);
      this.o.updateMatrix();
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, this.o.matrix);
      scene.add(m);
    }
    this.o.scale.setScalar(1);
    for (let i = 0; i < 60; i++) { this.casingData.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, s: 1, floor: 0 }); this.casings.setColorAt(i, _c.set(0xd8a850)); }
    for (let i = 0; i < 18; i++) {
      const c = document.createElement("canvas");
      c.width = 160; c.height = 72;
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      s.visible = false;
      s.renderOrder = 30;
      scene.add(s);
      this.numbers.push({ s, g: c.getContext("2d")!, t, life: 0, v: new THREE.Vector3() });
    }
    // Constant light count avoids shader recompiles mid-fight
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffffff, 0, 18, 1.7); scene.add(l); this.lights.push({ l, decay: 1 }); }
    for (let i = 0; i < 10; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: i % 2 ? flashTexture() : glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.visible = false; s.renderOrder = 10; scene.add(s); this.flashes.push({ s, life: 0, max: 1, size: 1 }); }
  }
  resize(h: number) { this.add.resize(h); this.smoke.resize(h); }

  burst(at: THREE.Vector3, count: number, color: THREE.ColorRepresentation, speed: number, o: BurstOpt = {}) {
    const n = Math.max(1, Math.round(count * this.density));
    for (let i = 0; i < n; i++) {
      _v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      if (o.dir) _v.multiplyScalar(o.cone ?? 0.5).add(o.dir);
      const s = speed * (0.35 + Math.random() * 0.75);
      _c.set(color).multiplyScalar((o.bright ?? 1.6) * (0.7 + Math.random() * 0.6));
      (o.add === false ? this.smoke : this.add).emit(at.x, at.y, at.z, _v.x * s, _v.y * s + (o.up ?? 0) * Math.random(), _v.z * s, _c, o.alpha ?? 1, (o.size ?? 0.06) * (0.6 + Math.random() * 0.8), (o.life ?? 0.55) * (0.6 + Math.random() * 0.7), o.grav ?? 9, o.grow ?? -0.5);
    }
  }
  dust(at: THREE.Vector3, count: number, speed: number) {
    const n = Math.max(1, Math.round(count * this.density));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = speed * (0.4 + Math.random() * 0.8);
      _c.copy(this.dustColor).multiplyScalar(0.55 + Math.random() * 0.4);
      this.smoke.emit(at.x + Math.cos(a) * 0.3, at.y + 0.12, at.z + Math.sin(a) * 0.3, Math.cos(a) * s, 0.5 + Math.random() * 0.9, Math.sin(a) * s, _c, 0.42, 0.45 + Math.random() * 0.4, 0.8 + Math.random() * 0.7, -0.2, 1.8);
    }
  }
  private puff(at: THREE.Vector3, n: number, color: number, speed: number, size: number, alpha: number, life: number) {
    this.burst(at, n, color, speed, { add: false, grav: -0.8, size, grow: 2, alpha, life, bright: 0.8, up: 1.2 });
  }
  impact(at: THREE.Vector3, nrm: THREE.Vector3, color: number, big = 1) {
    this.burst(at, 7 * big, color, 6, { dir: nrm, cone: 0.7, size: 0.045, life: 0.35, grav: 14, bright: 3 });
    _c.copy(this.dustColor);
    this.burst(at, 2 * big, _c.getHex(), 1.4, { add: false, dir: nrm, cone: 0.5, grav: -0.4, size: 0.32 * Math.sqrt(big), grow: 2.2, alpha: 0.4, life: 0.75, bright: 0.7 });
    this.flash(at, color, 0.35 * big, 0.06);
    this.o.position.copy(at).addScaledVector(nrm, 0.012);
    this.o.quaternion.setFromUnitVectors(_v.set(0, 0, 1), nrm);
    this.o.scale.setScalar(0.13 * Math.sqrt(big) * (0.8 + Math.random() * 0.5));
    this.o.updateMatrix();
    this.decals.setMatrixAt(this.decalI, this.o.matrix);
    this.decals.instanceMatrix.needsUpdate = true;
    this.decalI = (this.decalI + 1) % this.decals.count;
  }
  flash(at: THREE.Vector3, color: THREE.ColorRepresentation, size: number, life: number) {
    let f = this.flashes[0];
    for (const x of this.flashes) if (x.life < f.life) f = x;
    f.s.position.copy(at);
    f.s.material.color.set(color).multiplyScalar(2.4);
    f.s.material.rotation = Math.random() * 6;
    f.s.visible = true;
    f.life = f.max = life;
    f.size = size;
  }
  light(at: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, decay = 5) {
    const x = this.lights[this.lightI];
    this.lightI = (this.lightI + 1) % this.lights.length;
    x.l.position.copy(at);
    x.l.color.set(color);
    x.l.intensity = intensity;
    x.decay = decay;
  }
  explosion(at: THREE.Vector3, scale: number, color: THREE.ColorRepresentation = 0xff8a30) {
    this.burst(at, 34 * scale, color, 9 * Math.sqrt(scale), { up: 3, grav: 9, size: 0.12, life: 0.8, bright: 3 });
    this.burst(at, 16 * scale, 0xff9a40, 3.5 * scale, { up: 1, grav: -1, size: 0.75 * scale, life: 0.42, grow: 1, bright: 1.5, alpha: 0.7 });
    this.puff(at, 11 * scale, 0x2a2420, 2.4 * scale, 0.8 * scale, 0.5, 1.5);
    this.flash(at, color, 4.5 * scale, 0.14);
    this.light(at, color, 190 * scale, 6);
    this.ring(at, color, 3.6 * scale);
  }
  flame(from: THREE.Vector3, dir: THREE.Vector3, speed: number, n: number, scale: number) {
    const count = Math.max(2, Math.round(n * this.density));
    for (let i = 0; i < count; i++) {
      const s = speed * (0.75 + Math.random() * 0.4), j = 0.15;
      _c.setRGB(3.2, 0.9 + Math.random() * 1.1, 0.16);
      this.add.emit(from.x, from.y, from.z, dir.x * s + (Math.random() - 0.5) * s * j, dir.y * s + (Math.random() - 0.5) * s * j, dir.z * s + (Math.random() - 0.5) * s * j, _c, 0.6, 0.42 * scale, 0.65 + Math.random() * 0.3, -1.6, 5.2);
    }
    if (Math.random() < 0.3) { _c.setRGB(0.12, 0.09, 0.08); this.smoke.emit(from.x, from.y, from.z, dir.x * speed * 0.8, dir.y * speed * 0.8 + 1, dir.z * speed * 0.8, _c, 0.3, 0.7 * scale, 1.3, -1.8, 4); }
    if (Math.random() < 0.25) this.light(_v.copy(from).addScaledVector(dir, 4), 0xff7a20, 110 * scale, 7);
  }
  trail(at: THREE.Vector3, color: number, size: number, n = 1) {
    this.burst(at, n / this.density, color, 0.6, { grav: -0.6, size, life: 0.42, grow: -0.5, alpha: 0.75, bright: 1.5 });
  }
  ring(at: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, dur = 0.5) {
    let r = this.rings.find((x) => x.life <= 0);
    if (!r) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 56), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 7;
      this.scene.add(m);
      this.rings.push((r = { m, life: 0, max: 1, r: 1 }));
    }
    r.m.visible = true;
    r.m.position.copy(at).y += 0.08;
    (r.m.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(2.5);
    r.life = r.max = dur;
    r.r = radius;
  }
  /** Expanding shock sphere for explosives. */
  blast(at: THREE.Vector3, color: THREE.ColorRepresentation, radius: number) {
    let b = this.blasts.find((x) => x.life <= 0);
    if (!b) {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color() }, a: { value: 1 } },
        vertexShader: "varying vec3 n,v; void main(){ n=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); v=normalize(-p.xyz); gl_Position=projectionMatrix*p; }",
        fragmentShader: "uniform vec3 c; uniform float a; varying vec3 n,v; void main(){ float f=pow(1.-abs(dot(normalize(n),normalize(v))),3.); gl_FragColor=vec4(c*f*a*(gl_FrontFacing?1.7:.7),1.); }",
      });
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 24), mat);
      m.renderOrder = 7;
      this.scene.add(m);
      this.blasts.push((b = { m, life: 0, r: 1 }));
    }
    b.m.visible = true;
    b.m.position.copy(at);
    b.m.material.uniforms.c.value.set(color);
    b.life = 0.38;
    b.r = radius;
  }
  /** Large scorch or crack mark that reuses the bullet-hole pool. */
  scorch(at: THREE.Vector3, size: number) {
    this.o.position.copy(at).y += 0.02;
    this.o.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
    this.o.scale.setScalar(size);
    this.o.updateMatrix();
    this.decals.setMatrixAt(this.decalI, this.o.matrix);
    this.decals.instanceMatrix.needsUpdate = true;
    this.decalI = (this.decalI + 1) % this.decals.count;
  }
  tracer(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, width = 1, life = 0.08) {
    let t = this.tracers.find((x) => x.life <= 0);
    if (!t) {
      const g = new THREE.CylinderGeometry(0.011, 0.004, 1, 5, 1, true);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.frustumCulled = false;
      this.scene.add(m);
      this.tracers.push((t = { m, life: 0, max: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), w: 1 }));
    }
    t.from.copy(from);
    t.to.copy(to);
    t.w = width;
    t.life = t.max = life;
    (t.m.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(3);
    t.m.quaternion.setFromUnitVectors(_up, _v.subVectors(to, from).normalize());
    t.m.visible = true;
  }
  casing(at: THREE.Vector3, vel: THREE.Vector3, size: number, color: number, floor: number) {
    const k = this.casingData[this.casingI];
    k.p.copy(at); k.v.copy(vel); k.life = 4; k.s = size; k.floor = floor;
    k.r.set(Math.random() * 6, Math.random() * 6, 0);
    k.w.set(Math.random() * 24 - 12, Math.random() * 24 - 12, Math.random() * 16 - 8);
    this.casings.setColorAt(this.casingI, _c.set(color));
    if (this.casings.instanceColor) this.casings.instanceColor.needsUpdate = true;
    this.casingI = (this.casingI + 1) % this.casingData.length;
  }
  number(at: THREE.Vector3, value: string, color: string, big: boolean) {
    const n = this.numbers[this.numI];
    this.numI = (this.numI + 1) % this.numbers.length;
    const { g } = n;
    g.clearRect(0, 0, 160, 72);
    g.font = `${big ? 52 : 40}px 'Black Ops One', 'Arial Black', sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 7;
    g.strokeStyle = "rgba(5,7,15,.85)";
    g.strokeText(value, 80, 38);
    g.fillStyle = color;
    g.fillText(value, 80, 38);
    n.t.needsUpdate = true;
    n.s.position.copy(at);
    n.s.position.x += (Math.random() - 0.5) * 0.4;
    n.s.position.z += (Math.random() - 0.5) * 0.4;
    n.v.set((Math.random() - 0.5) * 1.2, 2.4, (Math.random() - 0.5) * 1.2);
    n.life = 0.75;
    n.s.visible = true;
  }

  update(dt: number, cam: THREE.Vector3) {
    this.add.update(dt);
    this.smoke.update(dt);
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      const k = Math.max(0, t.life / t.max), a = (1 - k) * 0.75;
      _v.lerpVectors(t.from, t.to, a);
      const len = _v.distanceTo(t.to);
      t.m.position.lerpVectors(_v, t.to, 0.5);
      t.m.scale.set(t.w * (0.4 + k), Math.max(0.01, len), t.w * (0.4 + k));
      (t.m.material as THREE.MeshBasicMaterial).opacity = k;
      if (t.life <= 0) t.m.visible = false;
    }
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - Math.max(0, r.life / r.max);
      r.m.scale.setScalar(Math.max(0.01, r.r * (1 - Math.pow(1 - k, 2.4))));
      (r.m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      if (r.life <= 0) r.m.visible = false;
    }
    for (const b of this.blasts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const k = 1 - Math.max(0, b.life / 0.38);
      b.m.scale.setScalar(b.r * (0.12 + 0.88 * (1 - Math.pow(1 - k, 3))));
      b.m.material.uniforms.a.value = (1 - k) * (1 - k);
      if (b.life <= 0) b.m.visible = false;
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      f.s.scale.setScalar(f.size * (0.6 + 0.4 * k));
      f.s.material.opacity = k;
      if (f.life <= 0) f.s.visible = false;
    }
    for (const x of this.lights) x.l.intensity *= Math.max(0, 1 - x.decay * dt);
    let any = false;
    this.casingData.forEach((k, i) => {
      if (k.life <= 0) return;
      any = true;
      k.life -= dt;
      k.v.y -= 15 * dt;
      k.p.addScaledVector(k.v, dt);
      if (k.p.y < k.floor + 0.012) { k.p.y = k.floor + 0.012; k.v.multiplyScalar(0.45).setY(Math.abs(k.v.y) * 0.35); k.w.multiplyScalar(0.4); }
      k.r.x += k.w.x * dt; k.r.y += k.w.y * dt; k.r.z += k.w.z * dt;
      this.o.position.copy(k.p);
      this.o.rotation.copy(k.r);
      this.o.scale.setScalar(k.life <= 0 ? 0 : k.s * Math.min(1, k.life * 2));
      this.o.updateMatrix();
      this.casings.setMatrixAt(i, this.o.matrix);
    });
    if (any) this.casings.instanceMatrix.needsUpdate = true;
    for (const n of this.numbers) {
      if (n.life <= 0) continue;
      n.life -= dt;
      n.v.y -= 4 * dt;
      n.s.position.addScaledVector(n.v, dt);
      const d = Math.max(3, n.s.position.distanceTo(cam)), k = Math.max(0, n.life / 0.75), s = d * 0.052 * (1 + Math.max(0, k - 0.8) * 2.5);
      n.s.scale.set(s * 2.2, s, 1);
      n.s.material.opacity = Math.min(1, k * 2.4);
      if (n.life <= 0) n.s.visible = false;
    }
  }
}
