import * as THREE from "three";
import { sound } from "../audio";
import type { Avatar } from "../characters/avatar";
import type { AbilityDef } from "../config";
import type { Effects } from "../effects";
import type { Enemy } from "../enemies/base";
import type { World } from "../physics";
import type { Player } from "../player";
import type { ViewModel } from "../viewmodel";
import type { Afterimages } from "./afterimages";

/** The parts of a player an ability needs, so teammates can cast too. */
export type Caster = Pick<Player, "pos" | "vel" | "eye" | "aim" | "right" | "up" | "startDash" | "tilt" | "addTrauma" | "recoil">;

/** What an ability is allowed to touch. */
export interface AbilityHost {
  scene: THREE.Scene;
  fx: Effects;
  world: World;
  player: Caster;
  enemies: Enemy[];
  view: Pick<ViewModel, "cast">;
  avatar: Avatar;
  ghosts: Afterimages;
  time: number;
  /** movement input, so dashes follow the held direction */
  move: () => THREE.Vector3;
  strike: (e: Enemy, dmg: number, at: THREE.Vector3, shove: THREE.Vector3) => void;
  shake: (at: THREE.Vector3, amount: number) => void;
}
export type AbilityState = "ready" | "cast" | "active" | "cooldown";

/**
 * Ability lifecycle: ready → cast → active → cooldown → ready.
 * Anything added through `own` is removed and disposed the instant the active phase ends.
 */
export abstract class Ability {
  state: AbilityState = "ready";
  /** seconds spent in the current state */
  t = 0;
  private owned: THREE.Object3D[] = [];
  /** a teammate's copy: no cooldown chime */
  quiet = false;
  constructor(readonly def: AbilityDef, protected h: AbilityHost) {}
  /** Stops at once and goes on cooldown. */
  cancel() {
    if (this.state !== "active" && this.state !== "cast") return;
    this.onEnd();
    this.clear();
    this.state = "cooldown";
    this.t = 0;
  }
  force() { this.cancel(); this.state = "ready"; this.press(); }

  press() {
    if (this.state !== "ready") return false;
    this.t = 0;
    if (this.def.cast > 0) {
      this.state = "cast";
      sound.ability(this.def.id, "cast");
      this.onCast();
    } else this.begin();
    return true;
  }
  private begin() {
    this.state = "active";
    this.t = 0;
    sound.ability(this.def.id, "start");
    this.onStart();
  }
  update(dt: number, recharge: number) {
    if (this.state === "ready") return;
    this.t += this.state === "cooldown" ? dt * recharge : dt;
    if (this.state === "cast") {
      this.onCharge(Math.min(1, this.t / this.def.cast), dt);
      if (this.t >= this.def.cast) this.begin();
    } else if (this.state === "active") {
      this.onTick(Math.min(1, this.t / this.def.active), dt);
      if (this.t >= this.def.active) this.end();
    } else if (this.t >= this.def.cooldown) {
      this.state = "ready";
      this.t = 0;
      if (!this.quiet) sound.ability(this.def.id, "ready");
    }
  }
  /** Ends the active phase now and starts the cooldown. */
  protected end() {
    this.onEnd();
    this.clear();
    sound.ability(this.def.id, "end");
    this.state = "cooldown";
    this.t = 0;
  }
  protected own<T extends THREE.Object3D>(o: T) {
    this.h.scene.add(o);
    this.owned.push(o);
    return o;
  }
  protected clear() {
    for (const o of this.owned) {
      o.removeFromParent();
      o.traverse((x) => {
        if (x instanceof THREE.Mesh || x instanceof THREE.Sprite) { if (x instanceof THREE.Mesh && !x.geometry.userData.shared) x.geometry.dispose(); (Array.isArray(x.material) ? x.material : [x.material]).forEach((m: THREE.Material) => m.dispose()); }
      });
    }
    this.owned.length = 0;
  }
  get live() { return this.owned.length; }
  dispose() { if (this.state === "active" || this.state === "cast") this.onEnd(); this.clear(); }

  /** Speed multiplier for enemies or projectiles at a point. */
  slow(_p: THREE.Vector3, _kind: "enemy" | "shot") { return 1; }
  /** Fraction of incoming damage that still reaches the player. */
  guard() { return 1; }
  protected onCast() {}
  protected onCharge(_k: number, _dt: number) {}
  protected abstract onStart(): void;
  protected onTick(_k: number, _dt: number) {}
  protected onEnd() {}

  protected flat(out: THREE.Vector3) { const a = this.h.player.aim; return out.set(a.x, 0, a.z).normalize(); }
}

/** Additive fresnel shell with an optional hex lattice; `k` fades and dissolves it. */
export function shellMaterial(color: THREE.ColorRepresentation, o: { hex?: number; fill?: number; power?: number } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { c: { value: new THREE.Color(color) }, k: { value: 0 }, t: { value: 0 }, hx: { value: o.hex ?? 0 }, fl: { value: o.fill ?? 0.03 }, pw: { value: o.power ?? 1 }, hit: { value: 0 } },
    vertexShader: "varying vec3 n,v,p; void main(){ p=position; n=normalize(normalMatrix*normal); vec4 q=modelViewMatrix*vec4(position,1.); v=normalize(-q.xyz); gl_Position=projectionMatrix*q; }",
    fragmentShader: `uniform vec3 c; uniform float k,t,hx,fl,pw,hit; varying vec3 n,v,p;
      float hex(vec2 q){ q=abs(q); return max(dot(q,vec2(.5,.8660254)),q.x); }
      float cell(vec2 u){ vec2 r=vec2(1.,1.7320508),h=r*.5; vec2 a=mod(u,r)-h,b=mod(u-h,r)-h; vec2 g=dot(a,a)<dot(b,b)?a:b; return smoothstep(.4,.5,hex(g)); }
      float h2(vec3 q){ return fract(sin(dot(floor(q*9.),vec3(12.98,78.23,37.7)))*43758.5); }
      void main(){ float f=pow(1.-abs(dot(normalize(n),normalize(v))),2.4); vec3 d=normalize(p);
        float l=hx>0.?cell(vec2(atan(d.z,d.x)*hx,d.y*hx*1.1+sin(t*.4)*.2)):0.; float band=smoothstep(.92,1.,sin(d.y*9.-t*2.6));
        float diss=step(h2(p),k*1.15); float a=(f*1.25+fl+l*(.12+.5*f)+band*.12+hit*(.25+l*.5))*diss*min(1.,k*1.4)*pw; gl_FragColor=vec4(c*a,1.); }`,
  });
}
