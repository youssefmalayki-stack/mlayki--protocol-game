import * as THREE from "three";
import { Ability, shellMaterial } from "./base";

const _a = new THREE.Vector3();

/** A fixed dome of slowed time with a working clock face on the ground. */
export class Stasis extends Ability {
  static readonly R = 8;
  private at = new THREE.Vector3();
  private dome!: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private face!: THREE.Mesh<THREE.CircleGeometry, THREE.ShaderMaterial>;
  private rings: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>[] = [];
  protected onCast() { this.h.view.cast("palm", 0.85, this.def.color); }
  protected onStart() {
    const { player: p, world, fx } = this.h;
    // Drop it where the player is looking, up to 11 m away
    const d = Math.min(11, world.raycast(p.eye, p.aim, 11.6) - 0.6);
    this.at.copy(p.eye).addScaledVector(p.aim, Math.max(0, d));
    this.at.y = world.floor(this.at.x, this.at.z, Math.max(p.pos.y, this.at.y) + 0.3, 0.3);
    if (this.at.y < p.pos.y - 8) this.at.copy(p.pos);
    this.dome = this.own(new THREE.Mesh(new THREE.SphereGeometry(1, 56, 36), shellMaterial(this.def.color, { hex: 0, fill: 0.018, power: 0.9 })));
    this.dome.renderOrder = 7;
    this.face = this.own(new THREE.Mesh(new THREE.CircleGeometry(1, 72).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { k: { value: 0 }, t: { value: 0 }, p: { value: 0 } },
      vertexShader: "varying vec2 u; void main(){ u=vec2(position.x,-position.z); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform float k,t,p; varying vec2 u; const float P=6.2831853;
        float ln(float d,float w){return smoothstep(w,w*.3,abs(d));} float hand(float a,float l,float w){ vec2 d=vec2(sin(a),cos(a)); float y=dot(u,d),x=dot(u,vec2(d.y,-d.x)); return smoothstep(w,w*.4,abs(x))*step(0.,y)*step(y,l); }
        void main(){ float r=length(u),a=atan(u.x,u.y); vec3 g=vec3(1.,.68,.2),c=vec3(.2,.95,1.); float q=0.;
          q+=ln(r-.965,.012)+ln(r-.8,.006)+ln(r-.34,.005); float m=abs(fract(a/P*60.+.5)-.5)/60.*P*r; q+=smoothstep(.006,.002,m)*step(.915,r)*step(r,.955);
          float h=abs(fract(a/P*12.+.5)-.5)/12.*P*r; q+=smoothstep(.014,.007,h)*step(.83,r)*step(r,.95); q+=hand(t*.35,.62,.014)+hand(t*.05+1.,.4,.02);
          float arc=step(mod(a+P,P)/P,1.-p)*ln(r-.885,.022)*.5; float sw=pow(1.-fract((a-t*.35)/P),7.)*step(r,.8)*.35; float gl=.045*(1.-r);
          gl_FragColor=vec4((g*q+c*(arc+sw+gl))*k*step(r,1.),1.); }`,
    })));
    this.rings = [0, 1].map((i) => { const m = this.own(new THREE.Mesh(new THREE.TorusGeometry(1, 0.0045, 6, 120), new THREE.MeshBasicMaterial({ color: new THREE.Color(i ? 0x3fe0e8 : 0xffc850).multiplyScalar(2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }))); m.renderOrder = 7; return m; });
    fx.ring(this.at, 0xffc850, Stasis.R * 1.25, 0.6);
    fx.blast(_a.copy(this.at).setY(this.at.y + 0.5), 0x3fe0e8, Stasis.R);
    fx.light(_a.setY(this.at.y + 2), 0xffd070, 120, 3);
  }
  protected onTick(k: number, _dt: number) {
    const time = this.h.time, a = Math.min(1, this.t * 3.5) * Math.min(1, (this.def.active - this.t) / 0.8), R = Stasis.R * (1 - Math.pow(1 - Math.min(1, this.t * 2.6), 3)), u = this.dome.material.uniforms;
    this.dome.position.copy(this.at);
    this.dome.scale.setScalar(Math.max(0.01, R));
    u.k.value = a;
    u.t.value = time * 0.3;
    this.face.position.copy(this.at).y += 0.04;
    this.face.scale.setScalar(Math.max(0.01, R));
    Object.assign(this.face.material.uniforms.k, { value: a });
    this.face.material.uniforms.t.value = this.t;
    this.face.material.uniforms.p.value = k;
    this.rings.forEach((m, i) => { m.position.copy(this.at).y += 0.1; m.scale.setScalar(Math.max(0.01, R * (0.985 - i * 0.02))); m.rotation.set(1.1 + i * 0.7 + time * 0.12, time * (i ? -0.16 : 0.2), 0); m.material.opacity = a * 0.5; });
    // Motes hang almost still inside
    if (Math.random() < 0.5) { const q = Math.random() * 6.283, r = Math.sqrt(Math.random()) * Stasis.R * 0.95; this.h.fx.burst(_a.set(this.at.x + Math.cos(q) * r, this.at.y + 0.2 + Math.random() * 3.5, this.at.z + Math.sin(q) * r), 1, Math.random() < 0.6 ? 0xffd070 : 0x5ff0f0, 0.05, { grav: 0, size: 0.05, life: 1.1, alpha: a }); }
  }
  slow(p: THREE.Vector3, kind: "enemy" | "shot") {
    if (this.state !== "active") return 1;
    return p.distanceTo(this.at) < Stasis.R ? (kind === "enemy" ? 0.2 : 0.07) : 1;
  }
}
