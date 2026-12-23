import * as THREE from "three";

/** Yaw-rotated box collider with a vertical extent. */
export interface Collider {
  x: number; z: number; hx: number; hz: number; y0: number; y1: number;
  c: number; s: number;
  /** false = shots pass through (railings) */
  solid: boolean;
  /** part of a stair or sloped bridge: climbable even though each step is raised */
  ramp: boolean;
  /** gate doors never count as obstacles for pathfinding */
  door?: boolean;
}
export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }
export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface Hit { t: number; nx: number; ny: number; nz: number }

const CELL = 1, FAR = 65535, NONE = -999;
export const VOID_Y = -40;

export class World {
  colliders: Collider[] = [];
  bounds: Bounds;
  /** When set, solid ground at y=0 exists only inside these rectangles. */
  grounds: Rect[] | null = null;
  private gw: number;
  private gh: number;
  /** Two standable layers per cell (lowest and highest), so walkways can cross over floors. */
  private h: Float32Array;
  private rampy: Uint8Array;
  /** one distance field per target: each player, plus the objective */
  private fields = new Map<string, Uint16Array>();
  private queue: Int32Array;

  constructor(bounds: Bounds) {
    this.bounds = bounds;
    this.gw = Math.ceil((bounds.maxX - bounds.minX) / CELL) + 1;
    this.gh = Math.ceil((bounds.maxZ - bounds.minZ) / CELL) + 1;
    const n = this.gw * this.gh * 2;
    this.h = new Float32Array(n).fill(NONE);
    this.rampy = new Uint8Array(n);
    this.queue = new Int32Array(n);
  }

  add(x: number, z: number, w: number, d: number, y0: number, y1: number, rot = 0, solid = true, ramp = false) {
    this.colliders.push({ x, z, hx: w / 2, hz: d / 2, y0, y1, c: Math.cos(rot), s: Math.sin(rot), solid, ramp });
  }
  private inside(c: Collider, x: number, z: number, pad: number) {
    const dx = x - c.x, dz = z - c.z;
    return Math.abs(dx * c.c - dz * c.s) < c.hx + pad && Math.abs(dx * c.s + dz * c.c) < c.hz + pad;
  }
  base(x: number, z: number) {
    if (!this.grounds) return 0;
    for (const r of this.grounds) if (x > r.x0 - 0.25 && x < r.x1 + 0.25 && z > r.z0 - 0.25 && z < r.z1 + 0.25) return 0;
    return VOID_Y;
  }

  // --- navigation -----------------------------------------------------------
  bake() {
    this.h.fill(NONE);
    this.rampy.fill(0);
    for (let j = 0; j < this.gh; j++)
      for (let i = 0; i < this.gw; i++) {
        const x = this.bounds.minX + i * CELL, z = this.bounds.minZ + j * CELL, k = (j * this.gw + i) * 2;
        const near = this.colliders.filter((c) => !c.door && this.inside(c, x, z, 0.4));
        const opts: { y: number; ramp: boolean }[] = [];
        if (this.base(x, z) === 0) opts.push({ y: 0, ramp: false });
        for (const c of near) if (this.inside(c, x, z, 0.02) && (c.ramp || (c.hx > 0.4 && c.hz > 0.4))) opts.push({ y: c.y1, ramp: c.ramp });
        const ok = opts.filter((o) => !near.some((c) => !c.ramp && c.y0 < o.y + 1.6 && c.y1 > o.y + 0.55) && !near.some((c) => c.ramp && c.y0 < o.y + 1.4 && c.y1 > o.y + 0.75)).sort((a, b) => a.y - b.y);
        if (!ok.length) continue;
        this.h[k] = ok[0].y;
        this.rampy[k] = +ok[0].ramp;
        const top = ok[ok.length - 1];
        if (top.y - ok[0].y > 0.6) { this.h[k + 1] = top.y; this.rampy[k + 1] = +top.ramp; }
      }
  }
  private cell(x: number, z: number) {
    const i = THREE.MathUtils.clamp(Math.round((x - this.bounds.minX) / CELL), 0, this.gw - 1);
    const j = THREE.MathUtils.clamp(Math.round((z - this.bounds.minZ) / CELL), 0, this.gh - 1);
    return j * this.gw + i;
  }
  /** Nearest navigation node to a standing position, or -1. */
  private node(x: number, z: number, y: number) {
    const c = this.cell(x, z), ci = c % this.gw, cj = (c / this.gw) | 0;
    let best = -1, bd = 1e9;
    for (let r = 0; r <= 2; r++) {
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= this.gw || j >= this.gh) continue;
          for (let l = 0; l < 2; l++) {
            const k = (j * this.gw + i) * 2 + l, d = Math.abs(this.h[k] - y) + r * 0.7;
            if (this.h[k] !== NONE && Math.abs(this.h[k] - y) < 2.2 && d < bd) { bd = d; best = k; }
          }
        }
      if (best >= 0) return best;
    }
    return best;
  }
  /** Can a walker step from node a to node b? */
  private step(a: number, b: number) {
    const ha = this.h[a], hb = this.h[b];
    if (ha === NONE || hb === NONE) return false;
    const up = hb - ha;
    return up <= (this.rampy[a] || this.rampy[b] ? 0.95 : 0.5) && up >= -4.5;
  }
  /** Breadth-first distance field from a target, shared by every ground enemy chasing it. */
  updateFlow(key: string, px: number, py: number, pz: number) {
    let dist = this.fields.get(key);
    if (!dist) this.fields.set(key, (dist = new Uint16Array(this.gw * this.gh * 2).fill(FAR)));
    const { queue, gw, gh } = this;
    const start = this.node(px, pz, py);
    if (start < 0) return;
    dist.fill(FAR);
    dist[start] = 0;
    queue[0] = start;
    let head = 0, tail = 1;
    while (head < tail) {
      const k = queue[head++], d = dist[k] + 1, c = k >> 1, i = c % gw, j = (c / gw) | 0;
      for (let q = 0; q < 4; q++) {
        const a = i + (q === 0 ? 1 : q === 1 ? -1 : 0), b = j + (q === 2 ? 1 : q === 3 ? -1 : 0);
        if (a < 0 || b < 0 || a >= gw || b >= gh) continue;
        for (let l = 0; l < 2; l++) {
          const n = (b * gw + a) * 2 + l;
          if (dist[n] === FAR && this.step(n, k)) { dist[n] = d; queue[tail++] = n; }
        }
      }
    }
  }
  flowDir(key: string, x: number, y: number, z: number, out: THREE.Vector3) {
    const k = this.node(x, z, y), dist = this.fields.get(key);
    if (k < 0 || !dist) return false;
    const c = k >> 1, i = c % this.gw, j = (c / this.gw) | 0;
    let best = dist[k], bi = 0, bj = 0;
    const open = (a: number, b: number) => { const n = (b * this.gw + a) * 2; return this.step(k, n) || this.step(k, n + 1); };
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= this.gw || b >= this.gh || (!di && !dj)) continue;
        if (di && dj && !(open(a, j) && open(i, b))) continue;
        for (let l = 0; l < 2; l++) {
          const n = (b * this.gw + a) * 2 + l;
          if (dist[n] < best && this.step(k, n)) { best = dist[n]; bi = di; bj = dj; }
        }
      }
    if (!bi && !bj) {
      // Standing off-grid beside cover: head for the node itself
      out.set(this.bounds.minX + i - x, 0, this.bounds.minZ + j - z);
      if (out.length() < 0.35 || dist[k] === 0) return false;
      out.normalize();
      return true;
    }
    out.set(this.bounds.minX + (i + bi) * CELL - x, 0, this.bounds.minZ + (j + bj) * CELL - z).normalize();
    return true;
  }
  /** True when a straight walk between two points stays on connected floor. */
  openLine(ax: number, ay: number, az: number, bx: number, bz: number) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.8);
    let y = ay;
    for (let i = 1; i <= n; i++) {
      const c = this.cell(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n) * 2;
      const a = this.h[c], b = this.h[c + 1];
      const h = b !== NONE && Math.abs(b - y) < Math.abs(a - y) ? b : a;
      if (h === NONE || Math.abs(h - y) > 0.95) return false;
      y = h;
    }
    return true;
  }
  /** Open ground for scattering small props. */
  free(x: number, z: number, pad = 0.3) {
    return this.base(x, z) === 0 && !this.colliders.some((c) => c.y0 < 1 && this.inside(c, x, z, pad));
  }

  // --- collision --------------------------------------------------------------
  /** Push a vertical cylinder out of every collider it overlaps. Low steps are walked onto instead. */
  collide(p: THREE.Vector3, r: number, height: number, step = 0.5) {
    const y = p.y;
    for (let pass = 0; pass < 2; pass++)
      for (const c of this.colliders) {
        if (y + step >= c.y1 || y + height <= c.y0) continue;
        const dx = p.x - c.x, dz = p.z - c.z;
        const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
        const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
        let ex = lx - qx, ez = lz - qz;
        const d2 = ex * ex + ez * ez;
        if (d2 >= r * r) continue;
        if (d2 < 1e-9) {
          const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
          if (px < pz) { ex = (Math.sign(lx) || 1) * (px + r); ez = 0; }
          else { ez = (Math.sign(lz) || 1) * (pz + r); ex = 0; }
        } else {
          const d = Math.sqrt(d2), k = (r - d) / d;
          ex *= k;
          ez *= k;
        }
        p.x += ex * c.c + ez * c.s;
        p.z += -ex * c.s + ez * c.c;
      }
    const b = this.bounds;
    p.x = Math.max(b.minX, Math.min(b.maxX, p.x));
    p.z = Math.max(b.minZ, Math.min(b.maxZ, p.z));
  }
  /** Highest surface at or below feet + step. */
  floor(x: number, z: number, y: number, r: number, step = 0.5) {
    let best = this.base(x, z);
    for (const c of this.colliders) {
      if (c.y1 > y + step || c.y1 <= best) continue;
      if (this.inside(c, x, z, r * 0.6)) best = c.y1;
    }
    return best;
  }
  ceiling(x: number, z: number, y: number, r: number) {
    let best = Infinity;
    for (const c of this.colliders) if (c.y0 >= y && c.y0 < best && this.inside(c, x, z, r * 0.6)) best = c.y0;
    return best;
  }

  raycast(o: THREE.Vector3, d: THREE.Vector3, max: number, out?: Hit): number {
    let best = max, nx = 0, ny = 1, nz = 0;
    if (d.y < -1e-6) {
      const t = -o.y / d.y;
      if (t > 0 && t < best && this.base(o.x + d.x * t, o.z + d.z * t) === 0) best = t;
    }
    for (const c of this.colliders) {
      if (!c.solid) continue;
      const ox = o.x - c.x, oz = o.z - c.z;
      const lx = ox * c.c - oz * c.s, lz = ox * c.s + oz * c.c;
      const dx = d.x * c.c - d.z * c.s, dz = d.x * c.s + d.z * c.c;
      let t0 = 0, t1 = best, ax = -1, sg = 1;
      const slab = (p: number, v: number, lo: number, hi: number, axis: number) => {
        if (Math.abs(v) < 1e-7) return p >= lo && p <= hi;
        let a = (lo - p) / v, b = (hi - p) / v, s = -1;
        if (a > b) { const q = a; a = b; b = q; s = 1; }
        if (a > t0) { t0 = a; ax = axis; sg = s; }
        if (b < t1) t1 = b;
        return t0 <= t1;
      };
      if (!slab(lx, dx, -c.hx, c.hx, 0) || !slab(o.y, d.y, c.y0, c.y1, 1) || !slab(lz, dz, -c.hz, c.hz, 2)) continue;
      if (ax < 0 || t0 >= best) continue;
      best = t0;
      if (ax === 1) { nx = 0; ny = sg; nz = 0; }
      else {
        const a = ax === 0 ? sg : 0, b = ax === 2 ? sg : 0;
        nx = a * c.c + b * c.s;
        ny = 0;
        nz = -a * c.s + b * c.c;
      }
    }
    if (out) { out.t = best; out.nx = nx; out.ny = ny; out.nz = nz; }
    return best;
  }
  private rd = new THREE.Vector3();
  /** True when nothing solid sits between the two points. */
  clear(a: THREE.Vector3, b: THREE.Vector3) {
    this.rd.subVectors(b, a);
    const len = this.rd.length();
    if (len < 0.01) return true;
    this.rd.divideScalar(len);
    return this.raycast(a, this.rd, len) >= len - 0.05;
  }
}
