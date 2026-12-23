import * as THREE from "three";
import type { HeroId, WeaponId } from "../config";
import { WEAPON_ORDER } from "../config";
import type { CastKind, ViewModel } from "../viewmodel";
import { applyCamo, buildGun, gunGlow, gunMats, type Gun } from "../weapons/models";
import { getCamo, type Camo } from "../progression";
import { WRIST_Z, handBasis } from "./hands";
import { makeHero, type HeroRig } from "./looks";
import { BONES, LEN, type Bone, type SkinRig } from "./skin";

const { damp, clamp, lerp } = THREE.MathUtils;
const ss = (x: number, a: number, b: number) => THREE.MathUtils.smoothstep(x, a, b);
const DOWN = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");

export interface AvatarState {
  dt: number; t: number; pos: THREE.Vector3; yaw: number; pitch: number; vel: THREE.Vector3; grounded: boolean;
  crouch: number; prone: number; slide: number; sprint: boolean; ads: number; dash: number; kick: number; dead: number;
  cast: CastKind | null; castU: number; weapon: WeaponId;
}
type Pose = Partial<Record<Bone, [number, number, number]>>;

/**
 * Full-body player. The lower body blends locomotion, crouch, slide, air and prone layers by weight;
 * the upper body independently tracks the aim, with both arms solved by IK onto the weapon's grips.
 */
export class Avatar {
  rig: HeroRig;
  gun: Gun;
  private guns = {} as Record<WeaponId, Gun>;
  private mats = gunMats();
  private glows = {} as Record<WeaponId, THREE.MeshBasicMaterial>;
  private phase = 0;
  private w = { walk: 0, run: 0, air: 0, sprint: 0, idle: 1 };
  private twist = 0;
  private dir = 1;
  private bodyYaw = 0;
  private lean = new THREE.Vector2();
  private hipY = LEN.hip;
  private coat = [0, 0];
  private basis = [handBasis(false), handBasis(true)];
  private ghosted = false;

  constructor(readonly hero: HeroId, camo: Camo | null = getCamo()) {
    this.rig = makeHero(hero);
    for (const id of WEAPON_ORDER) {
      const gl = gunGlow(id), g = (this.guns[id] = buildGun(id, this.mats, gl));
      this.glows[id] = gl;
      g.root.visible = false;
      g.root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = o.material !== gl; });
      g.root.rotation.order = "YXZ";
    }
    applyCamo(this.mats, this.glows, camo);
    this.gun = this.guns.rifle;
    for (const n of BONES) this.rig.b[n].rotation.order = n.startsWith("arm") || n.startsWith("fore") || n.startsWith("hand") ? "XYZ" : "YXZ";
  }
  addTo(scene: THREE.Object3D) {
    scene.add(this.rig.root);
    for (const id of WEAPON_ORDER) scene.add(this.guns[id].root);
  }
  equip(id: WeaponId) {
    this.gun.root.visible = false;
    this.gun = this.guns[id];
    this.gun.root.visible = true;
  }
  /** In first person the body stays in the scene only to cast its shadow. */
  shadowOnly(on: boolean) {
    if (on === this.ghosted) return;
    this.ghosted = on;
    const all = [...Object.values(this.rig.mats), ...Object.values(this.mats), ...Object.values(this.glows)];
    for (const m of all) { m.colorWrite = !on; m.depthWrite = !on; m.userData.ghost = on; }
  }
  muzzle(out: THREE.Vector3) {
    this.gun.root.updateWorldMatrix(true, false);
    return out.set(...this.gun.muzzle).applyMatrix4(this.gun.root.matrixWorld);
  }

  update(s: AvatarState, view: ViewModel | null) {
    const { dt, t } = s, b = this.rig.b, S = this.rig.body.tall;
    if (this.gun.id !== s.weapon || !this.gun.root.visible) this.equip(s.weapon);
    const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw), f = -sy * s.vel.x - cy * s.vel.z, r = cy * s.vel.x - sy * s.vel.z, speed = Math.hypot(f, r);
    // Blend weights
    const w = this.w, mv = s.grounded ? 1 : 0;
    w.walk = damp(w.walk, ss(speed, 0.3, 4.5) * mv, 9, dt);
    w.run = damp(w.run, ss(speed, 5, 8.2) * mv, 7, dt);
    w.air = damp(w.air, s.grounded || s.slide > 0.4 ? 0 : 1, s.grounded ? 16 : 9, dt);
    w.sprint = damp(w.sprint, s.sprint ? 1 : 0, 7, dt);
    if (Math.abs(f) > 0.6) this.dir = damp(this.dir, f < 0 ? -1 : 1, 12, dt);
    this.twist = damp(this.twist, speed > 0.6 ? clamp(-Math.atan2(r * (f < -0.3 ? -1 : 1), Math.abs(f) + 0.25), -1, 1) * 0.75 : 0, 8, dt);
    this.lean.x = damp(this.lean.x, clamp(f * 0.02, -0.12, 0.2), 6, dt);
    this.lean.y = damp(this.lean.y, clamp(r * 0.018, -0.13, 0.13), 6, dt);
    this.phase += dt * speed * (2.5 / (1 + speed * 0.075)) * this.dir * mv;
    this.bodyYaw = s.yaw;

    const ph = this.phase, sn = Math.sin(ph), cs = Math.cos(ph), cr = s.crouch * (1 - s.prone), pr = s.prone, sl = s.slide * (1 - pr), idle = Math.sin(t * 1.5);
    const amp = (0.52 * w.walk + 0.4 * w.run) * (1 - cr * 0.42) * (1 - w.air) * (1 - sl), lift = (0.95 * w.walk + 0.75 * w.run) * (1 - w.air) * (1 - sl);
    const mix = (a: number, ...l: [number, number][]) => { let v = a; for (const [x, k] of l) v = lerp(v, x, k); return v; };
    // L is x<0: the anatomical right leg
    const legL = mix(-sn * amp - 0.05, [-0.42 - sn * amp * 0.8, cr], [-0.55, w.air], [-1.38, sl], [0.05 + sn * 0.12 * w.walk, pr]);
    const legR = mix(sn * amp - 0.05, [-1.24 + sn * amp * 0.8, cr], [-0.05, w.air], [-1.05, sl], [0.05 - sn * 0.12 * w.walk, pr]);
    const shL = mix(Math.max(0, cs) * lift + 0.09, [1.72 + Math.max(0, cs) * lift * 0.4, cr], [1.0, w.air], [0.22, sl], [0.08 + Math.max(0, sn) * 0.9 * w.walk, pr]);
    const shR = mix(Math.max(0, -cs) * lift + 0.09, [1.62 + Math.max(0, -cs) * lift * 0.4, cr], [0.62, w.air], [1.75, sl], [0.08 + Math.max(0, -sn) * 0.9 * w.walk, pr]);
    // Hips sit exactly high enough for the lower foot to touch the ground
    const reach = (h: number, k: number) => LEN.thigh * Math.cos(h) + LEN.shin * Math.cos(h + k);
    const stand = Math.max(reach(legL, shL), reach(legR, shR)) + 0.125, hy = mix(stand, [0.3, sl], [0.17, pr]);
    this.hipY = damp(this.hipY, hy, 22, dt);

    const P: Pose = {}, pit = clamp(s.pitch, -1.2, 1.2), up = 1 - pr, tw = this.twist * up * (1 - sl), back = -0.42 * up * (1 - w.sprint * 0.6), breathe = idle * 0.012;
    P.hips = [mix(this.lean.x * 0.6 + w.run * 0.08, [0.06, cr], [-0.5, sl], [Math.PI / 2 - 0.04, pr]), tw + sn * 0.09 * w.walk * up, cs * 0.045 * w.walk * up - this.lean.y];
    P.spine = [mix(0.05 + this.lean.x + w.run * 0.12 - pit * 0.22, [0.3 - pit * 0.22, cr], [0.45 - pit * 0.2, sl], [-0.2, pr]), -tw * 0.55 + back * 0.4 - sn * 0.07 * w.walk, this.lean.y * 0.6 - cs * 0.03 * w.walk];
    P.chest = [mix(0.04 + breathe - pit * 0.3 + w.sprint * 0.08, [0.14 - pit * 0.3, cr], [-0.25, pr]), -tw * 0.45 + back * 0.6 - sn * 0.08 * w.run, this.lean.y * 0.4];
    P.neck = [mix(-0.06 - pit * 0.2 - w.run * 0.1, [-0.2 - pit * 0.2, cr], [-0.2, sl], [-0.5 - pit * 0.4, pr]), -back * 0.45, 0];
    P.head = [mix(-0.03 - pit * 0.22 - w.run * 0.1 + s.ads * 0.06, [-0.2 - pit * 0.2, cr], [-0.18, sl], [-0.55 - pit * 0.4, pr]), -back * 0.5, s.ads * 0.13 * up];
    const splay = 0.03 + cr * 0.1 + pr * 0.16;
    P.legL = [legL, -0.08 - pr * 0.4, -splay]; P.legR = [legR, 0.08 + pr * 0.4, splay];
    P.shinL = [shL, 0, 0]; P.shinR = [shR, 0, 0];
    const foot = (h: number, k: number) => mix(clamp(-(h + k) * 0.85 - P.hips![0] * 0.8, -0.9, 0.7), [0.5, w.air], [1.1, pr]);
    P.footL = [foot(legL, shL), 0, 0]; P.footR = [foot(legR, shR), 0, 0];
    // Coat halves trail their leg and the wind of movement
    const drag = clamp(f * 0.055, -0.25, 0.42) + w.air * 0.25;
    this.coat[0] = damp(this.coat[0], Math.min(0.1, legL * 0.45) + drag + Math.sin(t * 2.1) * 0.02, 7, dt);
    this.coat[1] = damp(this.coat[1], Math.min(0.1, legR * 0.45) + drag + Math.sin(t * 1.8 + 1) * 0.02, 7, dt);
    P.coatL = [this.coat[0], 0, -0.03 - cr * 0.1]; P.coatR = [this.coat[1], 0, 0.03 + cr * 0.1];
    const rate = 1 - Math.exp(-20 * dt);
    for (const k in P) { const q = P[k as Bone]!; b[k as Bone].quaternion.slerp(_q.setFromEuler(_e.set(q[0], q[1], q[2])), rate); }
    b.hips.position.set(0, this.hipY, mix(0, [-0.62, pr], [-0.1, sl]));

    const root = this.rig.root, dead = ss(s.dead, 0, 0.9);
    root.position.copy(s.pos);
    root.rotation.set(0, this.bodyYaw + Math.PI, 0);
    if (dead > 0) { root.rotation.order = "YXZ"; root.rotation.x = -dead * 1.45; root.position.y += dead * 0.12; }
    root.updateMatrixWorld(true);

    // Weapon follows the shoulder and the aim, not the hips
    const g = this.gun, spr = w.sprint * (1 - s.ads), low = (1 - s.ads) * (1 - pr), rel = view && view.reloadT >= 0 ? Math.sin(Math.min(1, view.reloadT) * Math.PI) : 0, cast = s.cast && s.cast !== "dash" ? ss(s.castU, 0, 0.16) * (1 - ss(s.castU, 0.78, 1)) : 0;
    _q.setFromEuler(_e.set(pit * up + s.kick * 0.05 - spr * 0.42 - cast * 0.35 + rel * 0.2, s.yaw + spr * 0.75 + cast * -0.15, spr * 0.25 - rel * 0.2));
    b.armL.getWorldPosition(_s);
    _a.set(lerp(-0.075, -0.115, s.ads) - spr * 0.12 + cast * 0.05, lerp(-0.115, -0.028, s.ads) - low * 0.03 - spr * 0.04 - cast * 0.12, -0.335 + s.kick * 0.035 + spr * 0.1);
    if (pr > 0.01) _a.y = lerp(_a.y, -0.03, pr);
    _a.applyQuaternion(_q2.setFromEuler(_e.set(pit * up, s.yaw, 0)));
    g.root.position.copy(_s).add(_a);
    if (pr > 0.5) g.root.position.y = Math.max(g.root.position.y, s.pos.y + 0.2);
    g.root.quaternion.copy(_q);
    g.root.updateMatrixWorld(true);
    // Mirror first-person part motion so pumps, bolts and magazines animate here too
    const off = view && view.id === g.id ? view.off : null;
    if (view && off) for (const k in g.parts) { const src = view.gun.parts[k]; g.parts[k].position.copy(src.position); g.parts[k].quaternion.copy(src.quaternion); g.parts[k].scale.copy(src.scale); g.parts[k].visible = src.visible; }

    if (dead > 0.35) { g.root.visible = false; return; }
    // Trigger hand
    _q3.copy(_q).multiply(_q2.setFromEuler(_e.set(...g.right.r)));
    _c.set(...g.right.p).applyQuaternion(_q).add(g.root.position);
    this.arm("L", _c, _q3, S, 0);
    // Support hand, released during casts
    if (off) { _q3.copy(_q).multiply(off.q); _c.copy(off.p); } else { _q3.copy(_q).multiply(_q2.setFromEuler(_e.set(...g.left.r))); _c.set(...g.left.p); }
    _c.applyQuaternion(_q).add(g.root.position);
    if (cast > 0) { const u = s.castU; this.castHand(s.cast!, u, _d, _q2, s); _c.lerp(_d, cast); _q3.slerp(_q2, cast); }
    this.arm("R", _c, _q3, S, 1);
  }
  private castHand(kind: CastKind, u: number, out: THREE.Vector3, rot: THREE.Quaternion, s: AvatarState) {
    this.rig.b.chest.getWorldPosition(out);
    const push = ss(u, 0.45, 0.6);
    let x = -0.12, y = 0.2, z = -0.46, rx = 1.45, rz = 0;
    if (kind === "seal") { y = 0.24; z = -0.3; rz = 1.3; }
    else if (kind === "palm") z = -0.34 - push * 0.2;
    else if (kind === "slash") { const n = clamp(u / 0.8, 0, 0.999) * 3, i = Math.floor(n), a = i % 2 ? 1 - ss(n - i, 0.05, 0.6) : ss(n - i, 0.05, 0.6); x = lerp(-0.5, 0.28, a); y = lerp(0.42, -0.02, a); rx = 0.4; rz = 0.6; }
    else if (kind === "slam") { y = lerp(0.1, 0.62, ss(u, 0, 0.42)) - ss(u, 0.5, 0.6) * 0.85; z = -0.32 - push * 0.16; }
    else { y = lerp(-0.15, 0.2, ss(u, 0.1, 0.75)); rx = 0.3; rz = Math.PI; }
    out.add(_b.set(x, y, z).applyQuaternion(_q.setFromEuler(_e.set(s.pitch * 0.5, s.yaw, 0))));
    rot.setFromEuler(_e.set(rx, 0, rz)).premultiply(_q);
  }
  /** Two-bone IK: places the wrist, bends the elbow down and out, shares wrist twist with the forearm. */
  private arm(side: "L" | "R", hand: THREE.Vector3, rot: THREE.Quaternion, S: number, left: 0 | 1) {
    const b = this.rig.b, A = b[`arm${side}`], F = b[`fore${side}`], H = b[`hand${side}`], root = this.rig.root.quaternion;
    const T = _a.set(0, 0, WRIST_Z * S).applyQuaternion(rot).add(hand), O = A.getWorldPosition(_s), l1 = LEN.upper * S, l2 = LEN.fore * S;
    const dir = _b.subVectors(T, O), d = clamp(dir.length(), 0.12, (l1 + l2) * 0.998);
    dir.normalize();
    const pole = _d.set(left ? 0.62 : -0.62, -1, -0.25).applyQuaternion(root);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const E = new THREE.Vector3().copy(O).addScaledVector(dir, l1 * ca).addScaledVector(pole, l1 * sa), W = new THREE.Vector3().copy(O).addScaledVector(dir, d);
    const u1 = E.clone().sub(O).normalize(), u2 = W.sub(E).normalize();
    const q1 = new THREE.Quaternion().setFromUnitVectors(DOWN, u1).multiply(root), q2 = new THREE.Quaternion().setFromUnitVectors(u1, u2).multiply(q1), qh = rot.clone().multiply(this.basis[left]);
    // Twist about the forearm axis between it and the hand
    const rel = q2.clone().invert().multiply(qh), tw = 2 * Math.atan2(rel.y, rel.w), k = Math.atan2(Math.sin(tw), Math.cos(tw)) * 0.55;
    q2.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), k));
    A.quaternion.copy(A.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q1));
    A.updateMatrixWorld(true);
    F.quaternion.copy(q1.clone().invert().multiply(q2));
    H.quaternion.copy(q2.clone().invert().multiply(qh));
    A.updateMatrixWorld(true);
  }
  /** Freeze the current pose onto another copy of the body. */
  copyTo(o: SkinRig) {
    o.root.position.copy(this.rig.root.position);
    o.root.quaternion.copy(this.rig.root.quaternion);
    for (const n of BONES) { o.b[n].position.copy(this.rig.b[n].position); o.b[n].quaternion.copy(this.rig.b[n].quaternion); }
  }
  dispose() {
    this.rig.root.removeFromParent();
    for (const id of WEAPON_ORDER) this.guns[id].root.removeFromParent();
    [...Object.values(this.rig.mats), ...Object.values(this.mats), ...Object.values(this.glows)].forEach((m) => m.dispose());
    this.rig.skeleton.dispose();
  }
}
