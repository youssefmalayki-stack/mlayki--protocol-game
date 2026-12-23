import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

type V3 = [number, number, number];
export type Slot = string;
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();

/** Accumulates small vertex-coloured shapes and merges them into one mesh per material slot. */
export class Shape {
  private geos = new Map<Slot, THREE.BufferGeometry[]>();
  uvScale: number;
  constructor(uvScale = 4) {
    this.uvScale = uvScale;
  }
  add(src: THREE.BufferGeometry, slot: Slot, color: THREE.ColorRepresentation, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 | null = null) {
    const g = src.index ? src.toNonIndexed() : src;
    g.applyMatrix4(m4.compose(v.set(...pos), q.setFromEuler(e.set(...rot)), scale ? new THREE.Vector3(...scale) : one));
    const n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3);
    const p = g.attributes.position, nm = g.attributes.normal, uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      // Box-projected UVs keep texture density consistent across every part.
      const ax = Math.abs(nm.getX(i)), ay = Math.abs(nm.getY(i)), az = Math.abs(nm.getZ(i));
      const a = ax > ay && ax > az ? p.getZ(i) : p.getX(i), b = ay > ax && ay > az ? p.getZ(i) : p.getY(i);
      uv[i * 2] = a * this.uvScale;
      uv[i * 2 + 1] = b * this.uvScale;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    const list = this.geos.get(slot) ?? [];
    list.push(g);
    this.geos.set(slot, list);
    return this;
  }
  box(slot: Slot, color: THREE.ColorRepresentation, w: number, h: number, d: number, x = 0, y = 0, z = 0, rot: V3 = [0, 0, 0], bevel?: number) {
    const r = Math.min(bevel ?? Math.min(w, h, d) * 0.18, Math.min(w, h, d) * 0.49);
    return this.add(new RoundedBoxGeometry(w, h, d, 2, r), slot, color, [x, y, z], rot);
  }
  /** Cylinder along z, x or y. */
  cyl(slot: Slot, color: THREE.ColorRepresentation, r0: number, r1: number, len: number, x = 0, y = 0, z = 0, axis: "x" | "y" | "z" = "z", seg = 16) {
    return this.add(new THREE.CylinderGeometry(r0, r1, len, seg), slot, color, [x, y, z], axis === "z" ? [Math.PI / 2, 0, 0] : axis === "x" ? [0, 0, Math.PI / 2] : [0, 0, 0]);
  }
  ball(slot: Slot, color: THREE.ColorRepresentation, r: number, x = 0, y = 0, z = 0, scale: V3 = [1, 1, 1], seg = 14) {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7))), slot, color, [x, y, z], [0, 0, 0], scale);
  }
  capsule(slot: Slot, color: THREE.ColorRepresentation, r: number, len: number, x = 0, y = 0, z = 0, rot: V3 = [0, 0, 0], seg = 10) {
    return this.add(new THREE.CapsuleGeometry(r, len, 4, seg), slot, color, [x, y, z], rot);
  }
  torus(slot: Slot, color: THREE.ColorRepresentation, r: number, t: number, x = 0, y = 0, z = 0, rot: V3 = [0, 0, 0], arc = Math.PI * 2) {
    return this.add(new THREE.TorusGeometry(r, t, 8, 24, arc), slot, color, [x, y, z], rot);
  }
  /** Merged geometry per slot; reusable between instances. */
  bake(): Map<Slot, THREE.BufferGeometry> {
    const out = new Map<Slot, THREE.BufferGeometry>();
    for (const [s, l] of this.geos) {
      const g = mergeGeometries(l, false);
      if (g) out.set(s, g);
      l.forEach((x) => x.dispose());
    }
    return out;
  }
  build(mats: Record<Slot, THREE.Material>): THREE.Group {
    const grp = new THREE.Group();
    for (const [s, g] of this.bake()) grp.add(new THREE.Mesh(g, mats[s]));
    return grp;
  }
}
