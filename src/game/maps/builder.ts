import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { World, type Bounds } from "../physics";
import { glowTexture, hazardTexture, signTexture, smokeTexture, surfaceMat, type MatOpt, type SignOpt, type TexName } from "../textures";

export interface Gate {
  label: string;
  yaw: number;
  /** where enemies appear, behind the door */
  pos: THREE.Vector3;
  exit: THREE.Vector3;
  set: (on: boolean) => void;
  pulse: () => void;
}
export interface BuiltMap {
  world: World;
  spawn: THREE.Vector3;
  spawnYaw: number;
  gates: Gate[];
  pads: THREE.Vector3[];
  update: (t: number, dt: number, cam: THREE.Vector3) => void;
  sun: THREE.DirectionalLight;
  exposure: number;
  envIntensity: number;
  bloom: number;
  /** colour grade: tint of shadows and highlights */
  grade: { lift: THREE.Color; gain: THREE.Color; sat: number };
  viewLight: { color: number; intensity: number };
  dust: number;
}

export interface PlaceOpt {
  ry?: number; rx?: number; rz?: number;
  collide?: boolean; solid?: boolean;
  tint?: THREE.ColorRepresentation;
  ao?: boolean;
  /** ground height used for contact darkening */
  floor?: number;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();

export function seeded(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export class MapBuilder {
  scene: THREE.Scene;
  world: World;
  rnd: () => number;
  updaters: ((t: number, dt: number, cam: THREE.Vector3) => void)[] = [];
  private batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private hazardMat: THREE.MeshStandardMaterial | null = null;

  constructor(scene: THREE.Scene, bounds: Bounds, seed: number) {
    this.scene = scene;
    this.world = new World(bounds);
    this.rnd = seeded(seed);
  }

  /** tile = metres covered by one texture repeat */
  mat(n: TexName, tile: number, o: MatOpt = {}) {
    const m = surfaceMat(n, { ...o, vertexColors: true });
    m.userData.tile = tile;
    return m;
  }
  plain(color: THREE.ColorRepresentation, rough = 0.6, metal = 0, o: Partial<THREE.MeshStandardMaterialParameters> = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, vertexColors: true, ...o });
  }
  neon(color: THREE.ColorRepresentation, power = 3) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), fog: true });
    m.userData.noShadow = true;
    return m;
  }

  /** Adds geometry to the static batch for its material. */
  put(src: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, o: PlaceOpt = {}) {
    const g = src.index ? src.toNonIndexed() : src;
    g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, "YXZ")), _s));
    const n = g.attributes.position.count, pos = g.attributes.position, col = new Float32Array(n * 3);
    _c.set(o.tint ?? 0xffffff);
    for (let i = 0; i < n; i++) {
      // Darken geometry where it meets the floor so it feels grounded.
      const k = o.ao === false ? 1 : 0.62 + 0.38 * Math.min(1, Math.max(0, pos.getY(i) - (o.floor ?? 0)) / 1.3);
      col[i * 3] = _c.r * k;
      col[i * 3 + 1] = _c.g * k;
      col[i * 3 + 2] = _c.b * k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k);
    let list = this.batches.get(mat);
    if (!list) this.batches.set(mat, (list = []));
    list.push(g);
  }

  /** y is the bottom of the box. */
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, o: PlaceOpt = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    const tile = (mat.userData.tile as number) ?? 0;
    if (tile) {
      const uv = g.attributes.uv, ou = this.rnd(), ov = tile > 8 ? this.rnd() : 0;
      const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++)
        for (let v = 0; v < 4; v++) {
          const i = f * 4 + v;
          uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile + ou, (uv.getY(i) * dims[f][1]) / tile + ov);
        }
    }
    this.put(g, mat, x, y + h / 2, z, o);
    if (o.collide !== false) this.world.add(x, z, w, d, y, y + h, o.ry ?? 0, o.solid ?? true);
  }
  cyl(mat: THREE.Material, rt: number, rb: number, h: number, x: number, y: number, z: number, o: PlaceOpt & { seg?: number; open?: boolean } = {}) {
    const g = new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 16, 1, o.open ?? false);
    const tile = (mat.userData.tile as number) ?? 0;
    if (tile) {
      const uv = g.attributes.uv, r = Math.max(rt, rb), ku = Math.max(1, Math.round((Math.PI * 2 * r) / tile));
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ku, (uv.getY(i) * h) / tile);
    }
    this.put(g, mat, x, y + h / 2, z, o);
    if (o.collide !== false) {
      const s = Math.max(rt, rb) * 1.8;
      this.world.add(x, z, s, s, y, y + h, o.ry ?? 0);
    }
  }
  /** Cylinder strut between two points, visual only. */
  strut(mat: THREE.Material, a: [number, number, number], b: [number, number, number], r: number, seg = 6) {
    const va = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(va), len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    const c = va.addScaledVector(d, 0.5);
    this.put(g, mat, c.x, c.y, c.z, { ao: false });
  }

  /** World offset from a yawed local origin. */
  local(x: number, z: number, ry: number, lx: number, lz: number): [number, number] {
    const c = Math.cos(ry), s = Math.sin(ry);
    return [x + lx * c + lz * s, z - lx * s + lz * c];
  }

  crate(mat: THREE.Material, frame: THREE.Material, size: number, x: number, y: number, z: number, ry = 0, tint: THREE.ColorRepresentation = 0xffffff) {
    const o = { ry, collide: false, tint };
    this.box(mat, size * 0.94, size * 0.94, size * 0.94, x, y + size * 0.03, z, o);
    const b = size * 0.11, h = size / 2 - b / 2;
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const [vx, vz] = this.local(x, z, ry, i * h, j * h);
        this.box(frame, b, size, b, vx, y, vz, o);
        const [ax, az] = this.local(x, z, ry, 0, j * h);
        this.box(frame, size, b, b, ax, y + (i < 0 ? 0 : size - b), az, o);
        const [bx, bz] = this.local(x, z, ry, j * h, 0);
        this.box(frame, b, b, size, bx, y + (i < 0 ? 0 : size - b), bz, o);
      }
    for (const j of [-1, 1]) {
      const [ax, az] = this.local(x, z, ry, 0, j * h);
      this.put(new THREE.BoxGeometry(size * 1.2, b * 0.9, b * 0.5), frame, ax, y + size / 2, az, { ry, rz: 0.78, tint });
      const [bx, bz] = this.local(x, z, ry, j * h, 0);
      this.put(new THREE.BoxGeometry(b * 0.5, b * 0.9, size * 1.2), frame, bx, y + size / 2, bz, { ry, rx: 0.78, tint });
    }
    this.world.add(x, z, size, size, y, y + size, ry);
  }

  container(mat: THREE.Material, frame: THREE.Material, x: number, y: number, z: number, ry: number, tint: THREE.ColorRepresentation, label: string, len = 6.2) {
    const w = 2.5, h = 2.65, o = { ry, collide: false, tint };
    this.box(mat, len - 0.12, h - 0.2, w - 0.12, x, y + 0.1, z, o);
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const [px, pz] = this.local(x, z, ry, i * (len / 2 - 0.09), j * (w / 2 - 0.09));
        this.box(frame, 0.18, h, 0.18, px, y, pz, { ...o, tint: _c.set(tint).multiplyScalar(0.7).getHex() });
        const [ax, az] = this.local(x, z, ry, 0, j * (w / 2 - 0.09));
        this.box(frame, len, 0.18, 0.18, ax, y + (i < 0 ? 0 : h - 0.18), az, o);
        const [bx, bz] = this.local(x, z, ry, j * (len / 2 - 0.09), 0);
        this.box(frame, 0.18, 0.18, w, bx, y + (i < 0 ? 0 : h - 0.18), bz, o);
      }
    for (const k of [-0.75, -0.3, 0.3, 0.75]) {
      const [px, pz] = this.local(x, z, ry, len / 2 - 0.02, k);
      this.cyl(frame, 0.035, 0.035, h - 0.4, px, y + 0.2, pz, { collide: false, seg: 6, tint: 0x999999 });
    }
    const tex = signTexture(label, "#e8e4da", { w: 512, h: 200, glow: false, sub: "IN-B FREIGHT" });
    for (const j of [-1, 1]) {
      const [px, pz] = this.local(x, z, ry, -len * 0.16, j * (w / 2 - 0.045));
      this.decal(tex, 2.6, 1, px, y + h * 0.6, pz, j > 0 ? ry : ry + Math.PI, 0.72);
    }
    this.world.add(x, z, len, w, y, y + h, ry);
  }

  barrel(mat: THREE.Material, x: number, z: number, tint: THREE.ColorRepresentation, y = 0) {
    this.cyl(mat, 0.38, 0.38, 1.1, x, y, z, { tint, seg: 18 });
    for (const h of [0.02, 0.36, 0.72, 1.06]) this.cyl(mat, 0.405, 0.405, 0.045, x, y + h, z, { collide: false, tint: _c.set(tint).multiplyScalar(0.75).getHex(), seg: 18 });
  }

  barrier(x: number, z: number, ry: number, concrete: THREE.Material, len = 2.6, y = 0) {
    const s = new THREE.Shape();
    s.moveTo(-0.42, 0); s.lineTo(0.42, 0); s.lineTo(0.38, 0.22); s.lineTo(0.17, 0.5); s.lineTo(0.12, 1.1); s.lineTo(-0.12, 1.1); s.lineTo(-0.17, 0.5); s.lineTo(-0.38, 0.22);
    const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2);
    g.rotateY(Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    this.put(g, concrete, x, y, z, { ry });
    this.box(this.hazard(), len * 0.98, 0.16, 0.255, x, y + 0.9, z, { ry, collide: false });
    this.world.add(x, z, len, 0.55, y, y + 1.1, ry);
  }
  hazard() {
    if (!this.hazardMat) {
      this.hazardMat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.7, vertexColors: true });
      this.hazardMat.userData.tile = 0.6;
    }
    return this.hazardMat;
  }

  sandbags(x: number, z: number, ry: number, len: number, rows: number, mat: THREE.Material) {
    const n = Math.round(len / 0.62);
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < n - (r % 2); i++) {
        const g = new THREE.SphereGeometry(0.5, 9, 7);
        const p = g.attributes.position;
        for (let k = 0; k < p.count; k++) {
          const f = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v) * 2, e) * 0.5;
          p.setXYZ(k, f(p.getX(k), 0.6) * 0.72, f(p.getY(k), 0.75) * 0.3, f(p.getZ(k), 0.7) * 0.44);
        }
        g.computeVertexNormals();
        const [bx, bz] = this.local(x, z, ry, (i - (n - 1 - (r % 2)) / 2) * 0.62, (this.rnd() - 0.5) * 0.06);
        const v = 0.85 + this.rnd() * 0.3;
        this.put(g, mat, bx, 0.14 + r * 0.25, bz, { ry: ry + (this.rnd() - 0.5) * 0.16, tint: new THREE.Color(v, v, v) });
      }
    this.world.add(x, z, len, 0.5, 0, rows * 0.25 + 0.06, ry);
  }

  /** Stairs climbing along local +x. */
  stairs(mat: THREE.Material, x: number, z: number, ry: number, height: number, width: number, run: number, y0 = 0) {
    const n = Math.ceil(height / 0.32);
    for (let i = 0; i < n; i++) {
      const [sx, sz] = this.local(x, z, ry, ((i + 0.5) / n) * run, 0);
      const top = ((i + 1) / n) * height;
      this.box(mat, run / n + 0.04, 0.1, width, sx, y0 + top - 0.1, sz, { ry, collide: false });
      this.world.add(sx, sz, run / n + 0.02, width, y0, y0 + top, ry, true, true);
    }
    for (const j of [-1, 1]) {
      const a = this.local(x, z, ry, 0, (j * width) / 2), b = this.local(x, z, ry, run, (j * width) / 2);
      this.strut(mat, [a[0], y0 + 0.05, a[1]], [b[0], y0 + height, b[1]], 0.07);
      this.strut(mat, [a[0], y0 + 1, a[1]], [b[0], y0 + height + 1, b[1]], 0.035);
      this.strut(mat, [a[0], y0, a[1]], [a[0], y0 + 1, a[1]], 0.035);
      this.strut(mat, [b[0], y0 + height, b[1]], [b[0], y0 + height + 1, b[1]], 0.035);
    }
  }
  rail(mat: THREE.Material, x0: number, z0: number, x1: number, z1: number, y: number) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len / 1.8));
    for (const h of [0.5, 1]) this.strut(mat, [x0, y + h, z0], [x1, y + h, z1], 0.032);
    for (let i = 0; i <= n; i++) {
      const px = x0 + (dx * i) / n, pz = z0 + (dz * i) / n;
      this.strut(mat, [px, y, pz], [px, y + 1, pz], 0.032);
    }
    this.world.add((x0 + x1) / 2, (z0 + z1) / 2, Math.max(0.1, len), 0.1, y, y + 1, -Math.atan2(dz, dx), false);
  }

  rock(mat: THREE.Material, r: number, x: number, z: number, sy = 0.75, y = 0) {
    const g = new THREE.IcosahedronGeometry(r, 3), p = g.attributes.position;
    const a = this.rnd() * 10, b = this.rnd() * 10;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i) / r, py = p.getY(i) / r, pz = p.getZ(i) / r;
      const n = 1 + 0.16 * Math.sin(px * 3.1 + a) * Math.cos(pz * 2.7 + b) + 0.1 * Math.sin(py * 7 + px * 4 + b) + 0.06 * Math.sin(pz * 13 + a);
      p.setXYZ(i, px * r * n, py * r * n * sy, pz * r * n);
    }
    g.computeVertexNormals();
    const uv = g.attributes.uv, t = (mat.userData.tile as number) ?? 6;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) / t, p.getY(i) / t + a);
    this.put(g, mat, x, y + r * sy * 0.55, z, { ry: this.rnd() * 6 });
    if (r > 0.6) this.world.add(x, z, r * 1.6, r * 1.6, 0, y + r * sy * 1.45, this.rnd() * 3);
  }

  decal(tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, ry: number, opacity = 1, flat = false, color = 0xffffff) {
    const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, roughness: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, color });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(flat ? -Math.PI / 2 : 0, flat ? 0 : ry, flat ? ry : 0);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** Emissive sign with a soft halo behind it. Returns a flicker setter. */
  sign(text: string, color: string, w: number, h: number, x: number, y: number, z: number, ry: number, o: SignOpt & { power?: number } = {}) {
    const k = 512 / Math.max(w, h);
    const tex = signTexture(text, color, { w: Math.round(w * k * 1.5), h: Math.round(h * k * 1.5), ...o });
    const power = o.power ?? 1.3;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: true });
    mat.color.setScalar(power);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    halo.position.set(x, y, z);
    halo.scale.set(w * 1.9, h * 2.4, 1);
    this.scene.add(halo);
    return (v: number) => {
      mat.color.setScalar(power * v);
      halo.material.opacity = 0.13 * v;
    };
  }

  point(color: number, intensity: number, dist: number, x: number, y: number, z: number, decay = 1.6) {
    const l = new THREE.PointLight(color, intensity, dist, decay);
    l.position.set(x, y, z);
    this.scene.add(l);
    return l;
  }

  /** Sloped bridge deck with trusses and railings, walkable along its whole length. */
  bridge(deck: THREE.Material, steel: THREE.Material, trim: THREE.Material | null, x0: number, z0: number, y0: number, x1: number, z1: number, y1: number, w: number) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), ry = -Math.atan2(dz, dx), n = Math.ceil(len / 0.5), slope = Math.atan2(y1 - y0, len), nx = -dz / len, nz = dx / len;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, top = y0 + (y1 - y0) * ((i + 1) / n);
      this.world.add(x0 + dx * t, z0 + dz * t, len / n + 0.03, w, top - 0.35, top, ry, true, true);
    }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, cy = (y0 + y1) / 2, L = len / Math.cos(slope);
    this.box(deck, L + 0.1, 0.1, w, cx, cy - 0.06, cz, { ry, rz: slope, collide: false, ao: false });
    for (let i = 0; i <= Math.floor(len / 0.9); i++) { const t = (i * 0.9) / len; this.box(steel, 0.05, 0.03, w * 0.96, x0 + dx * t, y0 + (y1 - y0) * t + 0.035, z0 + dz * t, { ry, collide: false, ao: false }); }
    const at = (t: number, s: number, h: number): [number, number, number] => [x0 + dx * t + nx * s, y0 + (y1 - y0) * t + h, z0 + dz * t + nz * s];
    const seg = Math.max(2, Math.round(len / 1.7));
    for (const s of [-w / 2, w / 2]) {
      this.strut(steel, at(0, s, -0.12), at(1, s, -0.12), 0.09, 8);
      this.strut(steel, at(0, s, -0.95), at(1, s, -0.95), 0.06, 8);
      for (const h of [0.55, 1.05]) this.strut(steel, at(0, s, h), at(1, s, h), 0.032);
      if (trim) this.strut(trim, at(0, s * 1.02, -0.02), at(1, s * 1.02, -0.02), 0.025, 6);
      for (let i = 0; i <= seg; i++) {
        this.strut(steel, at(i / seg, s, -0.95), at(i / seg, s, 1.05), 0.035);
        if (i < seg) this.strut(steel, at(i / seg, s, i % 2 ? -0.95 : -0.12), at((i + 1) / seg, s, i % 2 ? -0.12 : -0.95), 0.03);
      }
      for (let i = 0; i < seg; i++) { const t = (i + 0.5) / seg, p = at(t, s, 0); this.world.add(p[0], p[2], len / seg + 0.05, 0.1, p[1] - 0.3, p[1] + 1.1, ry, false); }
    }
  }

  gates: Gate[] = [];
  /** Marked enemy entrance: a housing with a roller door, warning lamps, lettering and floor chevrons. `yaw` faces into the arena. */
  gate(label: string, x: number, y: number, z: number, yaw: number, wall: THREE.Material, trim: THREE.Material) {
    const L = (lx: number, lz: number) => this.local(x, z, yaw, lx, lz), o = { ry: yaw }, W = 3.2, H = 3;
    for (const s of [-1, 1]) {
      const [a, b] = L(s * (W / 2 + 0.3), -1.35);
      this.box(wall, 0.6, H + 0.7, 2.9, a, y, b, o);
      const [c, d] = L(s * (W / 2 + 0.02), 0.14);
      this.box(trim, 0.16, H, 0.16, c, y, d, { ...o, collide: false });
      const [e, f] = L(s * (W / 2 + 0.3), 0.16);
      this.box(this.hazard(), 0.58, 0.9, 0.06, e, y + 0.02, f, { ...o, collide: false });
    }
    const [bx, bz] = L(0, -2.95), [rx, rz] = L(0, -1.35), [hx, hz] = L(0, 0.1);
    this.box(wall, W + 1.2, H + 0.7, 0.4, bx, y, bz, o);
    this.box(wall, W + 1.2, 0.7, 2.9, rx, y + H, rz, o);
    this.box(trim, W + 1.3, 0.16, 0.3, hx, y + H + 0.62, hz, { ...o, collide: false });
    const [dx, dz] = L(0, -2.6), dark = new THREE.MeshBasicMaterial({ color: 0x030304 }), glow = new THREE.MeshBasicMaterial({ color: 0x1a0503 });
    dark.userData.noShadow = true;
    this.put(new THREE.PlaneGeometry(W, H), glow, dx, y + H / 2, dz, { ry: yaw, ao: false });
    // Roller door
    const c = document.createElement("canvas"); c.width = 256; c.height = 256;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 16; i++) { const q = g.createLinearGradient(0, i * 16, 0, i * 16 + 16); q.addColorStop(0, "#8a9098"); q.addColorStop(0.5, "#4a5058"); q.addColorStop(1, "#24282e"); g.fillStyle = q; g.fillRect(0, i * 16, 256, 16); }
    g.fillStyle = "rgba(200,150,40,.9)"; g.font = "120px 'Black Ops One', 'Arial Black', sans-serif"; g.textAlign = "center"; g.fillText(label, 128, 172);
    g.globalAlpha = 0.25; g.fillStyle = "#3a2010"; for (let i = 0; i < 60; i++) g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 5, 10 + Math.random() * 50);
    const dt = new THREE.CanvasTexture(c); dt.colorSpace = THREE.SRGBColorSpace;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(0, -H / 2, 0), new THREE.MeshStandardMaterial({ map: dt, roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide }));
    const [px, pz] = L(0, -0.12);
    door.position.set(px, y + H, pz); door.rotation.y = yaw; door.castShadow = door.receiveShadow = true;
    this.scene.add(door);
    // Header sign, lamps and floor marking
    const [sx, sz] = L(0, 0.12);
    this.decal(signTexture(`GATE ${label}`, "#ffd9a0", { w: 512, h: 128, glow: false, bg: "#17181c" }), 2.1, 0.52, sx, y + H + 0.34, sz, yaw);
    const lampM = new THREE.MeshBasicMaterial({ color: 0x20ff80 }), lamps = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), lampM), [a, b] = L(s * (W / 2 + 0.3), 0.18); m.position.set(a, y + H + 0.35, b); this.scene.add(m); return m; });
    const mc = document.createElement("canvas"); mc.width = mc.height = 256;
    const k = mc.getContext("2d")!; k.strokeStyle = "#ffffff"; k.lineWidth = 20; for (let i = 0; i < 3; i++) { k.beginPath(); k.moveTo(40, 60 + i * 70); k.lineTo(128, 110 + i * 70); k.lineTo(216, 60 + i * 70); k.stroke(); } k.lineWidth = 8; k.strokeRect(6, 6, 244, 244);
    const mm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(mc), transparent: true, depthWrite: false, opacity: 0.4, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), mark = new THREE.Mesh(new THREE.PlaneGeometry(W, 3).rotateX(-Math.PI / 2), mm), [mx, mz] = L(0, 1.9);
    mark.position.set(mx, y + 0.025, mz); mark.rotation.y = yaw; mark.renderOrder = 1;
    this.scene.add(mark);
    const beam = this.shaft(0xff3a1c, 0.05, 0.6, 9, L(0, 0)[0], y + H + 9.4, L(0, 0)[1], 0);
    const [ix, iz] = L(0, -1.3), [ox, oz] = L(0, 1.4), col = { x: px, z: pz, hx: W / 2, hz: 0.12, y0: y, y1: y + H, c: Math.cos(yaw), s: Math.sin(yaw), solid: true, ramp: false, door: true };
    this.doors.push(col);
    let on = false, open = 0, flash = 0;
    const gate: Gate = { label, yaw, pos: new THREE.Vector3(ix, y, iz), exit: new THREE.Vector3(ox, y, oz), set: (v) => { on = v; }, pulse: () => { flash = 1; } };
    this.gates.push(gate);
    let hold = 0;
    this.updaters.push((t, d) => {
      hold = on ? 2.4 : Math.max(0, hold - d);
      open = THREE.MathUtils.clamp(open + (hold > 0 ? d / 0.9 : -d / 1.3), 0, 1);
      flash = Math.max(0, flash - d * 2.2);
      const e = open * open * (3 - 2 * open), hot = on || open > 0.05;
      door.scale.y = 1 - e * 0.94;
      // The shut door blocks shots and bodies; it lifts out of the way while open
      col.y1 = open > 0.35 ? y - 1 : y + H;
      col.y0 = open > 0.35 ? y - 2 : y;
      const blink = hot ? 0.45 + 0.55 * Math.max(0, Math.sin(t * 7)) : 1;
      lampM.color.set(hot ? 0xff2a14 : 0x18c060).multiplyScalar((hot ? 4 : 1.1) * blink);
      mm.color.set(hot ? 0xff5030 : 0xffc040).multiplyScalar(hot ? 1.6 : 0.5);
      mm.opacity = hot ? 0.45 + 0.35 * blink : 0.3;
      glow.color.setRGB(0.05 + e * (0.35 + flash * 1.4), 0.012 + e * (0.07 + flash * 0.3), 0.01 + flash * 0.05);
      (beam.material as THREE.ShaderMaterial).uniforms.a.value = e * 0.3 * (0.7 + 0.3 * blink);
      lamps[0].scale.setScalar(hot ? 1.25 : 1);
    });
    return gate;
  }
  private doors: World["colliders"] = [];
  private later: (() => void)[] = [];

  // --- small detail -----------------------------------------------------------
  /** Instanced scatter over open ground. Placement waits until every collider exists. */
  scatter(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, areas: { x0: number; x1: number; z0: number; z1: number; y?: number }[], o: { min?: number; max?: number; color?: number[]; tilt?: number; shadow?: boolean; pad?: number; sink?: number } = {}) {
    this.later.push(() => {
      const m = new THREE.InstancedMesh(geo, mat, n), q = new THREE.Object3D(), c = new THREE.Color(), size = areas.reduce((s, a) => s + (a.x1 - a.x0) * (a.z1 - a.z0), 0);
      let k = 0;
      for (let t = 0; t < n * 4 && k < n; t++) {
        let r = this.rnd() * size, a = areas[0];
        for (const b of areas) { a = b; r -= (b.x1 - b.x0) * (b.z1 - b.z0); if (r <= 0) break; }
        const x = a.x0 + this.rnd() * (a.x1 - a.x0), z = a.z0 + this.rnd() * (a.z1 - a.z0), y = a.y ?? 0;
        if (y ? Math.abs(this.world.floor(x, z, y + 0.3, 0.2) - y) > 0.06 : !this.world.free(x, z, o.pad ?? 0.1)) continue;
        q.position.set(x, y - (o.sink ?? 0), z);
        q.rotation.set((this.rnd() - 0.5) * (o.tilt ?? 0), this.rnd() * 6.28, (this.rnd() - 0.5) * (o.tilt ?? 0));
        q.scale.setScalar((o.min ?? 0.7) + this.rnd() * ((o.max ?? 1.3) - (o.min ?? 0.7)));
        q.updateMatrix();
        m.setMatrixAt(k, q.matrix);
        if (o.color) m.setColorAt(k, c.set(o.color[Math.floor(this.rnd() * o.color.length)]).multiplyScalar(0.8 + this.rnd() * 0.35));
        k++;
      }
      m.count = k;
      m.castShadow = o.shadow ?? false;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.scene.add(m);
    });
  }
  pebbles(n: number, areas: Parameters<MapBuilder["scatter"]>[3], colors: number[], size = 0.05) {
    const g = new THREE.IcosahedronGeometry(size, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + 0.25 * Math.sin(p.getX(i) * 90 + p.getZ(i) * 70); p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * 0.6, p.getZ(i) * k); }
    g.computeVertexNormals();
    this.scatter(g, new THREE.MeshStandardMaterial({ roughness: 0.95 }), n, areas, { min: 0.35, max: 1.9, color: colors, tilt: 1, sink: size * 0.12, pad: 0.05 });
  }
  /** Grass or scrub tufts that lean and flutter with the wind on the GPU. */
  grass(n: number, areas: Parameters<MapBuilder["scatter"]>[3], colors: number[], h = 0.34, blades = 13) {
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    for (let i = 0; i < blades; i++) {
      const a = i * 2.4, r = 0.02 + (i % 4) * 0.02, lean = 0.12 + (i % 5) * 0.06, H = h * (0.6 + ((i * 7) % 5) * 0.12), w = 0.008, cx = Math.cos(a), cz = Math.sin(a), b = pos.length / 3;
      for (let k = 0; k <= 3; k++) { const t = k / 3, y = H * t, d = r + lean * t * t * h * 2.2, ww = w * (1 - t * 0.9); for (const s of [-1, 1]) { pos.push(cx * d - cz * ww * s, y, cz * d + cx * ww * s); nor.push(cx * 0.3, 0.9, cz * 0.3); } if (k < 3) idx.push(b + k * 2, b + k * 2 + 1, b + k * 2 + 2, b + k * 2 + 1, b + k * 2 + 3, b + k * 2 + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), t = { value: 0 };
    m.onBeforeCompile = (s) => {
      s.uniforms.wt = t;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float wt; varying float vHt;").replace("#include <begin_vertex>", `#include <begin_vertex>
        vHt=position.y/${h.toFixed(2)}; vec4 wo=instanceMatrix*vec4(0.,0.,0.,1.); float wv=sin(wt*2.1+wo.x*.55+wo.z*.35)*.6+sin(wt*5.3+wo.x*2.1)*.22+.35; transformed.x+=wv*position.y*position.y*.75; transformed.z+=wv*position.y*position.y*.3;`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vHt;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb*=.45+.7*clamp(vHt,0.,1.);");
    };
    this.updaters.push((q) => { t.value = q; });
    this.scatter(g, m, n, areas, { min: 0.6, max: 1.55, color: colors, tilt: 0.15, pad: 0.12 });
  }
  /** Bent sheet scraps, paper and leaves. */
  litter(n: number, areas: Parameters<MapBuilder["scatter"]>[3], colors: number[]) {
    const g = new THREE.PlaneGeometry(0.16, 0.12, 3, 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.018 * Math.sin(p.getX(i) * 30) + 0.012 * Math.cos(p.getY(i) * 40));
    g.rotateX(-Math.PI / 2).translate(0, 0.022, 0);
    g.computeVertexNormals();
    this.scatter(g, new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide }), n, areas, { min: 0.5, max: 1.6, color: colors, tilt: 0.12 });
  }
  cable(mat: THREE.Material, pts: [number, number, number][], r = 0.022) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    this.put(new THREE.TubeGeometry(c, pts.length * 9, r, 7), mat, 0, 0, 0, { ao: false });
  }
  cone(x: number, z: number, y = 0, fallen = 0) {
    const o = this.coneMat ?? (this.coneMat = [this.plain(0xe0501a, 0.6), this.plain(0xe8e4dc, 0.5), this.plain(0x16161a, 0.8)]), q: PlaceOpt = fallen ? { rz: 1.42, ry: fallen } : {}, h = fallen ? 0.17 : 0;
    this.put(new THREE.BoxGeometry(0.42, 0.045, 0.42).translate(0, 0.022, 0), o[2], x, y + h, z, q);
    this.put(new THREE.CylinderGeometry(0.03, 0.16, 0.62, 18).translate(0, 0.35, 0), o[0], x, y + h, z, q);
    for (const [a, r] of [[0.3, 0.114], [0.45, 0.083]]) this.put(new THREE.CylinderGeometry(r - 0.014, r, 0.075, 18).translate(0, a, 0), o[1], x, y + h, z, q);
  }
  private coneMat: THREE.Material[] | null = null;
  ladder(mat: THREE.Material, x: number, z: number, ry: number, y0: number, y1: number) {
    for (const s of [-0.24, 0.24]) { const [a, b] = this.local(x, z, ry, s, 0); this.strut(mat, [a, y0, b], [a, y1 + 0.9, b], 0.028); const [c, d] = this.local(x, z, ry, s, -0.28); this.strut(mat, [a, y1 - 0.2, b], [c, y1 - 0.2, d], 0.018); }
    for (let y = y0 + 0.3; y < y1 + 0.2; y += 0.3) { const [a, b] = this.local(x, z, ry, -0.24, 0), [c, d] = this.local(x, z, ry, 0.24, 0); this.strut(mat, [a, y, b], [c, y, d], 0.016); }
  }
  pillar(mat: THREE.Material, steel: THREE.Material, x: number, z: number, w: number, y0: number, y1: number) {
    this.box(mat, w, y1 - y0, w, x, y0, z);
    this.box(mat, w + 0.18, 0.28, w + 0.18, x, y0, z, { collide: false });
    this.box(this.hazard(), w + 0.03, 0.8, w + 0.03, x, y0 + 0.5, z, { collide: false });
    for (const s of [-1, 1]) this.box(steel, 0.05, y1 - y0 - 0.4, 0.05, x + (s * w) / 2, y0 + 0.3, z + w / 2, { collide: false });
  }
  /** Joshua-style desert tree: forked trunk with spiked crowns. */
  tree(bark: THREE.Material, leaf: THREE.Material, x: number, z: number, h: number) {
    const crown = (cx: number, cy: number, cz: number, r: number) => {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 46; i++) { const y = 1 - (i / 46) * 1.55, a = i * 2.4, q = Math.sqrt(Math.max(0, 1 - y * y)), d = new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q); const g = new THREE.ConeGeometry(0.022, r * (0.85 + this.rnd() * 0.4), 4).translate(0, r * 0.5, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d)); parts.push(g); }
      const g = mergeGeometries(parts)!;
      this.put(g, leaf, cx, cy, cz, { ao: false, tint: new THREE.Color(0.8 + this.rnd() * 0.4, 0.85 + this.rnd() * 0.3, 0.8) });
    };
    const branch = (a: THREE.Vector3, d: THREE.Vector3, len: number, r: number, n: number) => {
      const b = a.clone().addScaledVector(d, len), g = new THREE.CylinderGeometry(r * 0.72, r, len * 1.06, 9), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const k = 1 + 0.16 * Math.sin(p.getY(i) * 22 + p.getX(i) * 40); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
      this.put(g, bark, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      if (n <= 0) return crown(b.x, b.y, b.z, 0.42 + this.rnd() * 0.12);
      const base = this.rnd() * 6.28, k = n > 1 ? 2 + (this.rnd() > 0.6 ? 1 : 0) : 2;
      for (let i = 0; i < k; i++) { const q = base + (i / k) * 6.28; branch(b, d.clone().add(new THREE.Vector3(Math.cos(q) * 0.72, 0.28, Math.sin(q) * 0.72)).normalize(), len * (0.55 + this.rnd() * 0.2), r * 0.72, n - 1); }
    };
    branch(new THREE.Vector3(x, 0, z), new THREE.Vector3((this.rnd() - 0.5) * 0.2, 1, (this.rnd() - 0.5) * 0.2).normalize(), h * 0.42, h * 0.052, 2);
    this.world.add(x, z, 0.5, 0.5, 0, h * 0.6);
  }

  /** Soft additive light volume. */
  shaft(color: number, rTop: number, rBot: number, h: number, x: number, y: number, z: number, opacity: number, o: { rx?: number; rz?: number; seg?: number; ry?: number } = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, o.seg ?? 28, 1, true);
    g.translate(0, -h / 2, 0);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { c: { value: new THREE.Color(color) }, a: { value: opacity } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv=uv; vN=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); vV=normalize(-p.xyz); gl_Position=projectionMatrix*p; }`,
      fragmentShader: `uniform vec3 c; uniform float a; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ float e=pow(abs(dot(normalize(vN),normalize(vV))),1.6); float f=smoothstep(0.,.45,vUv.y)*(.35+.65*vUv.y); gl_FragColor=vec4(c*a*e*f,1.); }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    return mesh;
  }

  /** Endless field of motes (or streaks) that wraps around the camera entirely on the GPU. */
  field(count: number, size: [number, number, number], vel: [number, number, number], color: number, opacity: number, o: { point?: number; streak?: number; sway?: number; floor?: number } = {}) {
    const streak = o.streak ?? 0, n = streak ? count * 2 : count;
    const pos = new Float32Array(n * 3), tip = new Float32Array(n);
    for (let i = 0; i < count; i++) {
      const p = [Math.random() * size[0], Math.random() * size[1], Math.random() * size[2]];
      for (let k = 0; k < (streak ? 2 : 1); k++) {
        const j = (streak ? i * 2 : i) + k;
        pos.set(p, j * 3);
        tip[j] = k;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("tip", new THREE.BufferAttribute(tip, 1));
    const u = {
      t: { value: 0 }, cam: { value: new THREE.Vector3() }, size: { value: new THREE.Vector3(...size) }, vel: { value: new THREE.Vector3(...vel) },
      c: { value: new THREE.Color(color) }, a: { value: opacity }, ps: { value: o.point ?? 0.06 }, st: { value: streak }, sw: { value: o.sway ?? 0 }, fl: { value: o.floor ?? 0 },
    };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: u,
      vertexShader: `attribute float tip; uniform float t,ps,st,sw,fl; uniform vec3 cam,size,vel; varying float vA;
        void main(){ vec3 b=position+vel*t; b+=sw*vec3(sin(t*.7+position.y*3.),sin(t*.5+position.x*2.),cos(t*.6+position.x*3.));
          vec3 w=mod(b-cam+size*.5,size)-size*.5; vec3 p=w+cam; p-=normalize(vel+1e-5)*st*tip;
          vec3 e=abs(w)/(size*.5); vA=(1.-smoothstep(.7,1.,max(e.x,max(e.y,e.z))))*(1.-tip*.9)*step(fl,p.y);
          vec4 v=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v; gl_PointSize=clamp(ps*900./-v.z,1.,26.); vA*=smoothstep(.3,1.4,-v.z); }`,
      fragmentShader: `uniform vec3 c; uniform float a; varying float vA;
        void main(){ float f=${streak ? "1." : "smoothstep(.5,.05,length(gl_PointCoord-.5))"}; gl_FragColor=vec4(c,a*vA*f); }`,
    });
    const obj = streak ? new THREE.LineSegments(g, m) : new THREE.Points(g, m);
    obj.frustumCulled = false;
    obj.renderOrder = 6;
    this.scene.add(obj);
    this.updaters.push((t, _dt, cam) => {
      u.t.value = t;
      u.cam.value.copy(cam);
    });
  }

  /** Low, slowly drifting banks of fog. */
  mist(count: number, color: number, opacity: number, spread: number, y: number, scale: number) {
    const items: { m: THREE.Mesh; vx: number; r: number; o: number }[] = [];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: smokeTexture(), color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      const s = scale * (0.7 + this.rnd() * 0.8);
      m.scale.set(s, s, 1);
      m.rotation.set(-Math.PI / 2, 0, this.rnd() * 6);
      m.position.set((this.rnd() - 0.5) * spread, y + this.rnd() * 0.15, (this.rnd() - 0.5) * spread);
      m.renderOrder = 4;
      this.scene.add(m);
      items.push({ m, vx: 0.25 + this.rnd() * 0.5, r: (this.rnd() - 0.5) * 0.05, o: this.rnd() * 6 });
    }
    this.updaters.push((t, dt) => {
      for (const it of items) {
        it.m.position.x += it.vx * dt;
        it.m.rotation.z += it.r * dt;
        if (it.m.position.x > spread / 2) it.m.position.x = -spread / 2;
        const edge = 1 - Math.pow(Math.abs(it.m.position.x) / (spread / 2), 4);
        (it.m.material as THREE.MeshBasicMaterial).opacity = opacity * edge * (0.75 + 0.25 * Math.sin(t * 0.4 + it.o));
      }
    });
  }

  /** Rising puffs from a vent or fire. */
  steam(x: number, y: number, z: number, color: number, opacity: number, size: number, rise: number, n = 6, additive = false) {
    const items: THREE.Sprite[] = [];
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTexture(), color, transparent: true, opacity: 0, depthWrite: false, fog: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, rotation: this.rnd() * 6 }));
      s.renderOrder = 4;
      this.scene.add(s);
      items.push(s);
    }
    this.updaters.push((t) => {
      items.forEach((s, i) => {
        const k = (t * 0.35 + i / n) % 1;
        s.position.set(x + Math.sin(i * 7 + t * 0.6) * 0.25 * k + k * 0.6, y + k * rise, z + Math.cos(i * 5) * 0.2 * k);
        s.scale.setScalar(size * (0.35 + k));
        s.material.opacity = opacity * Math.sin(k * Math.PI);
      });
    });
  }

  /** Merge every batch into one mesh per material. */
  finish() {
    for (const [mat, list] of this.batches) {
      const g = mergeGeometries(list, false);
      list.forEach((l) => l.dispose());
      if (!g) continue;
      const m = new THREE.Mesh(g, mat);
      m.castShadow = !mat.userData.noShadow;
      m.receiveShadow = !mat.userData.noShadow;
      m.matrixAutoUpdate = false;
      this.scene.add(m);
    }
    this.batches.clear();
    this.world.bake();
    this.later.forEach((f) => f());
    // Doors join after baking so paths always lead through the gates
    this.world.colliders.push(...this.doors);
  }
}

export const SKY_NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}`;

export function skyDome(b: MapBuilder, body: string, uniforms: Record<string, THREE.IUniform> = {}) {
  const u = { t: { value: 0 }, ...uniforms };
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: u,
    vertexShader: `varying vec3 d; void main(){ d=normalize(position); vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `uniform float t; uniform vec3 sun; varying vec3 d; ${SKY_NOISE} void main(){ vec3 v=normalize(d); vec3 col; ${body} gl_FragColor=vec4(col,1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  b.scene.add(mesh);
  b.updaters.push((t) => { u.t.value = t; });
  return mesh;
}
