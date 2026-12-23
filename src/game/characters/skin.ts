import * as THREE from "three";
import { characterLight, fabricNormal, surface } from "../textures";

/** Bone names. L sits at x<0 and R at x>0 with the body facing +z. */
export type Bone =
  | "hips" | "spine" | "chest" | "neck" | "head" | "jaw"
  | "armL" | "foreL" | "handL" | "armR" | "foreR" | "handR"
  | "legL" | "shinL" | "footL" | "legR" | "shinR" | "footR" | "coatL" | "coatR";
export const BONES: Bone[] = ["hips", "spine", "chest", "neck", "head", "jaw", "armL", "foreL", "handL", "armR", "foreR", "handR", "legL", "shinL", "footL", "legR", "shinR", "footR", "coatL", "coatR"];
const PARENT: Record<Bone, Bone | null> = {
  hips: null, spine: "hips", chest: "spine", neck: "chest", head: "neck", jaw: "head", armL: "chest", foreL: "armL", handL: "foreL", armR: "chest", foreR: "armR", handR: "foreR",
  legL: "hips", shinL: "legL", footL: "shinL", legR: "hips", shinR: "legR", footR: "shinR", coatL: "hips", coatR: "hips",
};
export const LEN = { hip: 0.96, upper: 0.285, fore: 0.255, thigh: 0.42, shin: 0.415 };
/** Joint positions in the bind pose: standing, arms straight down. */
export function joints(shoulder: number): Record<Bone, [number, number, number]> {
  const s = (k: number, x: number, y: number, z = 0): [number, number, number] => [k * x, y, z];
  return {
    hips: [0, 0.96, 0], spine: [0, 1.05, 0], chest: [0, 1.26, 0], neck: [0, 1.5, -0.008], head: [0, 1.58, 0], jaw: [0, 1.62, 0.02],
    armL: s(-1, shoulder, 1.44), foreL: s(-1, shoulder, 1.155), handL: s(-1, shoulder, 0.9), armR: s(1, shoulder, 1.44), foreR: s(1, shoulder, 1.155), handR: s(1, shoulder, 0.9),
    legL: s(-1, 0.096, 0.92), shinL: s(-1, 0.1, 0.5), footL: s(-1, 0.1, 0.085), legR: s(1, 0.096, 0.92), shinR: s(1, 0.1, 0.5), footR: s(1, 0.1, 0.085),
    coatL: s(-1, 0.1, 1.0), coatR: s(1, 0.1, 1.0),
  };
}

export type W = Partial<Record<Bone, number>>;
/** One cross-section of a lofted body part: height, centre, radii, bone weights and squareness. */
export interface Ring { y: number; x: number; z: number; rx: number; rz: number; w: W; e?: number }
export const ring = (y: number, x: number, z: number, rx: number, rz: number, w: W, e = 2): Ring => ({ y, x, z, rx, rz, w, e });
type Col = THREE.ColorRepresentation | ((y: number, a: number, out: THREE.Color) => void);
export interface LoftOpt {
  seg?: number;
  /** vertical spacing of generated rings in metres */
  gap?: number;
  arc?: [number, number];
  /** cloth wrinkle strength */
  fold?: number;
  bulge?: (a: number, y: number) => number;
  cap?: boolean;
  m?: THREE.Matrix4;
  uv?: number;
}
interface Bucket { p: number[]; n: number[]; u: number[]; c: number[]; si: number[]; sw: number[]; i: number[] }
export type SkinGeo = Map<string, THREE.BufferGeometry>;

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color(), _nm = new THREE.Matrix3();
const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** Builds smooth skinned geometry out of lofted cross-sections plus rigid accessories. */
export class SkinBuilder {
  private buckets = new Map<string, Bucket>();
  /** 1 = hero detail, larger = coarser */
  constructor(private lod = 1) {}
  private bucket(slot: string) {
    let b = this.buckets.get(slot);
    if (!b) this.buckets.set(slot, (b = { p: [], n: [], u: [], c: [], si: [], sw: [], i: [] }));
    return b;
  }
  private weights(b: Bucket, w: W) {
    const e = (Object.entries(w) as [Bone, number][]).filter((x) => x[1] > 0.001).sort((x, y) => y[1] - x[1]).slice(0, 4), t = e.reduce((s, x) => s + x[1], 0);
    for (let k = 0; k < 4; k++) { b.si.push(e[k] ? BONES.indexOf(e[k][0]) : 0); b.sw.push(e[k] ? e[k][1] / t : 0); }
  }
  loft(slot: string, color: Col, rings: Ring[], o: LoftOpt = {}) {
    const R: Ring[] = [], gap = (o.gap ?? 0.016) * this.lod;
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[Math.max(0, i - 1)], b = rings[i], c = rings[i + 1], d = rings[Math.min(rings.length - 1, i + 2)];
      const n = Math.max(1, Math.round(Math.hypot(c.y - b.y, c.rx - b.rx) / gap));
      for (let k = 0; k < n + (i === rings.length - 2 ? 1 : 0); k++) {
        const t = k / n, f = (q: "y" | "x" | "z" | "rx" | "rz") => cr(a[q], b[q], c[q], d[q], t), w: W = {};
        for (const q of Object.keys(b.w) as Bone[]) w[q] = (w[q] ?? 0) + b.w[q]! * (1 - t);
        for (const q of Object.keys(c.w) as Bone[]) w[q] = (w[q] ?? 0) + c.w[q]! * t;
        R.push({ y: f("y"), x: f("x"), z: f("z"), rx: Math.max(0.0005, f("rx")), rz: Math.max(0.0005, f("rz")), w, e: b.e! + (c.e! - b.e!) * t });
      }
    }
    const seg = Math.max(7, Math.round((o.seg ?? 26) / this.lod)), [a0, a1] = o.arc ?? [0, Math.PI * 2], closed = !o.arc, bk = this.bucket(slot), base = bk.p.length / 3;
    const pt = (i: number, j: number, out: THREE.Vector3) => {
      const r = R[Math.max(0, Math.min(R.length - 1, i))], a = a0 + ((a1 - a0) * (closed ? j : Math.max(0, Math.min(seg, j)))) / seg, c = Math.cos(a), s = Math.sin(a), e = 2 / (r.e ?? 2);
      let k = 1;
      if (o.fold) k += o.fold * (Math.sin(r.y * 78 + Math.sin(a * 2 + r.y * 9) * 2.2) * 0.5 + Math.sin(r.y * 43 - a * 3 + 1.7) * 0.35 + Math.sin(a * 5 + r.y * 21) * 0.25);
      if (o.bulge) k += o.bulge(a, r.y);
      return out.set(r.x + Math.sign(c) * Math.pow(Math.abs(c), e) * r.rx * k, r.y, r.z + Math.sign(s) * Math.pow(Math.abs(s), e) * r.rz * k);
    };
    const uvS = o.uv ?? 1, down = R[0].y > R[R.length - 1].y ? -1 : 1;
    if (o.m) _nm.getNormalMatrix(o.m);
    for (let i = 0; i < R.length; i++)
      for (let j = 0; j <= seg; j++) {
        pt(i, j + 1, _a).sub(pt(i, j - 1, _v));
        pt(i + 1, j, _b).sub(pt(i - 1, j, _v));
        const n = _b.cross(_a).multiplyScalar(down).normalize().clone();
        if (n.lengthSq() < 0.5) n.set(0, 1, 0);
        pt(i, j, _v);
        const a = a0 + ((a1 - a0) * j) / seg, y = _v.y;
        if (typeof color === "function") color(y, a, _c); else _c.set(color);
        if (o.m) { _v.applyMatrix4(o.m); n.applyMatrix3(_nm).normalize(); }
        bk.p.push(_v.x, _v.y, _v.z);
        bk.n.push(n.x, n.y, n.z);
        bk.u.push((a / 6.283) * uvS * Math.max(0.1, R[i].rx * 6), y * uvS);
        bk.c.push(_c.r, _c.g, _c.b);
        this.weights(bk, R[i].w);
      }
    const S = seg + 1;
    for (let i = 0; i < R.length - 1; i++)
      for (let j = 0; j < seg; j++) {
        const q = base + i * S + j;
        if (down > 0) bk.i.push(q, q + S, q + 1, q + 1, q + S, q + S + 1); else bk.i.push(q, q + 1, q + S, q + 1, q + S + 1, q + S);
      }
    if (o.cap !== false && closed)
      for (const end of [0, R.length - 1]) {
        const c = bk.p.length / 3, up = (end === 0) === down < 0 ? 1 : -1, n = new THREE.Vector3(0, up, 0);
        for (let j = -1; j <= seg; j++) {
          if (j < 0) _v.set(R[end].x, R[end].y, R[end].z); else pt(end, j, _v);
          const y = _v.y;
          if (typeof color === "function") color(y, 0, _c); else _c.set(color);
          if (o.m) _v.applyMatrix4(o.m);
          const m = o.m ? n.clone().applyMatrix3(_nm).normalize() : n;
          bk.p.push(_v.x, _v.y, _v.z); bk.n.push(m.x, m.y, m.z); bk.u.push(0, y); bk.c.push(_c.r, _c.g, _c.b);
          this.weights(bk, R[end].w);
        }
        for (let j = 0; j < seg; j++) if (up > 0) bk.i.push(c, c + j + 2, c + j + 1); else bk.i.push(c, c + j + 1, c + j + 2);
      }
    return this;
  }
  /** Adds finished geometry that follows fixed bone weights. Positions are in bind space. */
  rigid(slot: string, color: THREE.ColorRepresentation | null, g: THREE.BufferGeometry, w: Bone | W, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    return this.raw(slot, color, g, typeof w === "string" ? ({ [w]: 1 } as W) : w, m);
  }
  raw(slot: string, color: THREE.ColorRepresentation | null, g: THREE.BufferGeometry, w: W, m: THREE.Matrix4) {
    const bk = this.bucket(slot), base = bk.p.length / 3, p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
    _nm.getNormalMatrix(m);
    if (color !== null) _c.set(color);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(m);
      bk.p.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize();
      bk.n.push(_v.x, _v.y, _v.z);
      bk.u.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      if (color === null && c) bk.c.push(c.getX(i), c.getY(i), c.getZ(i)); else bk.c.push(_c.r, _c.g, _c.b);
      this.weights(bk, w);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) bk.i.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) bk.i.push(base + i);
    return this;
  }
  bake(): SkinGeo {
    const out: SkinGeo = new Map();
    for (const [s, b] of this.buckets) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(b.u, 2));
      g.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 3));
      g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(b.si, 4));
      g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(b.sw, 4));
      g.setIndex(b.i);
      out.set(s, g);
    }
    return out;
  }
}

export interface SkinRig { root: THREE.Group; b: Record<Bone, THREE.Bone>; skeleton: THREE.Skeleton; meshes: THREE.SkinnedMesh[] }
/** Instantiates a skeleton and its meshes; geometry is shared between instances. */
export function instantiate(geo: SkinGeo, mats: Record<string, THREE.Material>, shoulder: number): SkinRig {
  const J = joints(shoulder), b = {} as Record<Bone, THREE.Bone>, root = new THREE.Group();
  for (const n of BONES) {
    const x = (b[n] = new THREE.Bone()), p = PARENT[n], o = p ? J[p] : [0, 0, 0];
    x.name = n;
    x.position.set(J[n][0] - o[0], J[n][1] - o[1], J[n][2] - o[2]);
    (p ? b[p] : root).add(x);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONES.map((n) => b[n])), meshes: THREE.SkinnedMesh[] = [];
  for (const [slot, g] of geo) {
    const m = new THREE.SkinnedMesh(g, mats[slot]);
    m.castShadow = slot !== "e";
    m.receiveShadow = slot !== "e";
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.4);
    root.add(m);
    m.bind(skeleton, new THREE.Matrix4());
    meshes.push(m);
  }
  return { root, b, skeleton, meshes };
}

export interface MatSet extends Record<string, THREE.Material> { s: THREE.MeshStandardMaterial; c: THREE.MeshStandardMaterial; l: THREE.MeshStandardMaterial; m: THREE.MeshStandardMaterial; h: THREE.MeshStandardMaterial; o: THREE.MeshStandardMaterial; e: THREE.MeshBasicMaterial }
/** s skin, c cloth, l leather, m metal, h hair, o glossy, e glowing. */
export function bodyMats(glow: THREE.ColorRepresentation, power = 2.6): MatSet {
  const std = (o: THREE.MeshStandardMaterialParameters) => characterLight(new THREE.MeshStandardMaterial({ vertexColors: true, ...o }));
  return {
    s: std({ roughness: 0.52, normalMap: surface("flesh").normal, normalScale: new THREE.Vector2(0.22, 0.22) }),
    c: std({ roughness: 0.92, normalMap: fabricNormal(), normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide }),
    l: std({ roughness: 0.5, normalMap: surface("flesh").normal, normalScale: new THREE.Vector2(0.8, 0.8), side: THREE.DoubleSide }),
    m: std({ roughness: 0.38, metalness: 0.75, roughnessMap: surface("metal").rough }),
    h: std({ roughness: 0.5, side: THREE.DoubleSide }),
    o: std({ roughness: 0.12 }),
    e: new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(power) }),
  };
}
