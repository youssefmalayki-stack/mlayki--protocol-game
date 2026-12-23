import * as THREE from "three";
import { groundMat, signTexture } from "../textures";
import { MapBuilder, skyDome, type BuiltMap } from "./builder";

const smooth = THREE.MathUtils.smoothstep;
function noise(a: number, b: number) {
  return Math.sin(a * 1.7 + b * 0.6) * 0.5 + Math.sin(a * 3.9 - b * 1.3 + 2) * 0.28 + Math.sin(a * 8.3 + b * 2.9 + 5) * 0.14 + Math.sin(a * 17.1 - b * 5.1) * 0.08;
}

export function buildCanyon(scene: THREE.Scene): BuiltMap {
  const b = new MapBuilder(scene, { minX: -35, maxX: 35, minZ: -35, maxZ: 35 }, 60606);
  scene.fog = new THREE.FogExp2(0xe2a06a, 0.0048);
  const sunDir = new THREE.Vector3(-0.74, 0.36, -0.5).normalize();
  skyDome(b, `
    float y=max(v.y,0.); float m=max(dot(v,sun),0.);
    vec3 hor=mix(vec3(.93,.5,.27),vec3(1.5,.9,.42),pow(m,3.)); col=mix(hor,vec3(.2,.34,.56),pow(smoothstep(0.,.62,y),.62));
    float c=fbm(v.xz/(v.y+.14)*.85+vec2(t*.006,0.)); float k=smoothstep(.46,.8,c)*smoothstep(.02,.2,y);
    col=mix(col,mix(vec3(.72,.42,.36),vec3(1.7,1.05,.62),pow(m,2.)+.25*c),k*.85);
    col+=vec3(1.,.72,.38)*pow(m,9.)*.55+vec3(1.,.82,.5)*pow(m,90.)*1.6+vec3(22.,17.,10.)*smoothstep(.9993,.9996,m);
    if(v.y<0.) col=hor*.8;`, { sun: { value: sunDir } });
  scene.add(new THREE.HemisphereLight(0xa8c0ea, 0xd08a58, 1.7));
  const sun = new THREE.DirectionalLight(0xffc27a, 4.6);
  sun.position.copy(sunDir).multiplyScalar(90);
  scene.add(sun);

  // Ground
  const gm = groundMat("sand", { tile: 7.5, second: "rock", tile2: 13, color: 0xf0d0b0, bump: 1.35, depth: 0.07 });
  const gg = new THREE.PlaneGeometry(110, 110, 160, 160);
  gg.rotateX(-Math.PI / 2);
  const gp = gg.attributes.position, gu = gg.attributes.uv;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i), r = Math.max(Math.abs(x), Math.abs(z));
    // Dunes roll up beyond the playable floor; inside, drifts stay ankle deep
    const crest = Math.pow(0.5 + 0.5 * Math.sin(x * 0.21 + z * 0.33 + noise(x * 0.12, z * 0.1) * 2.2), 2.2);
    gp.setY(i, smooth(r, 35.6, 44) * (0.7 + crest * 2.6) + 0.03 * noise(x * 0.25, z * 0.25) - 0.035 + smooth(r, 33, 36) * 0.12 * crest);
    gu.setXY(i, x / 7.5, z / 7.5);
  }
  gg.computeVertexNormals();
  const ground = new THREE.Mesh(gg, gm);
  ground.receiveShadow = true;
  scene.add(ground);

  const rock = b.mat("rock", 11, { color: 0xe8c0a4, bump: 1.6 });
  const boulder = b.mat("rock", 5, { color: 0xddb594, bump: 1.4 });

  // Canyon wall: a terraced ring that opens toward the sun
  {
    const A = 260, R = 34, open = Math.atan2(sunDir.z, sunDir.x);
    const pos: number[] = [], uvs: number[] = [], idx: number[] = [];
    for (let i = 0; i <= A; i++) {
      const a = (i / A) * Math.PI * 2;
      let d = Math.abs(((a - open + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      const gap = smooth(d, 0.16, 0.62);
      d = noise(Math.cos(a) * 4, Math.sin(a) * 4);
      const base = 45 + d * 3.4, height = (19 + noise(Math.cos(a) * 3 + 9, Math.sin(a) * 3) * 9) * gap + 1.2;
      let arc = 0, px = 0, py = 0;
      for (let j = 0; j <= R; j++) {
        const k = j / R, terr = 6, s = k * terr, f = Math.floor(s), q = s - f;
        // Near-vertical risers separated by short ledges
        const h = ((f + smooth(q, 0, 0.72)) / terr) * height;
        const rr = base + k * 9 + f * 0.6 + noise(a * 23 + f * 3, k * 9) * 1.1 + noise(a * 61, k * 23) * 0.35;
        if (j) arc += Math.hypot(rr - px, h - py);
        px = rr;
        py = h;
        pos.push(Math.cos(a) * rr, h - 0.6, Math.sin(a) * rr);
        uvs.push((a * 50) / 13, arc / 13);
      }
      const last = [70, 95];
      last.forEach((rr, n) => { pos.push(Math.cos(a) * rr, height + n * 3 * gap - 0.6, Math.sin(a) * rr); uvs.push((a * 50) / 13, (arc + n * 22) / 13); });
    }
    const S = R + 3;
    for (let i = 0; i < A; i++) for (let j = 0; j < S - 1; j++) { const o = i * S + j; idx.push(o, o + S, o + 1, o + 1, o + S, o + S + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    b.put(flat, rock, 0, 0, 0, { ao: true });
  }
  // Distant mesas
  const mesa = (x: number, z: number, r: number, h: number) => {
    const g = new THREE.CylinderGeometry(r * 0.78, r * 1.25, h, 44, 16);
    const p = g.attributes.position, u = g.attributes.uv, o = b.rnd() * 20;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i), a = Math.atan2(pz, px), k = py / h + 0.5;
      const rr = 1 + noise(a * 3 + o, 0.4) * 0.22 + noise(a * 9 + o, k * 5) * 0.06 + (Math.floor(k * 5) % 2) * 0.05;
      p.setXYZ(i, px * rr, py + noise(a * 2 + o, 1) * h * 0.05 * k, pz * rr);
      u.setXY(i, (a * r) / 16, (py + h) / 16);
    }
    const f = g.toNonIndexed();
    f.computeVertexNormals();
    b.put(f, rock, x, h / 2 - 3, z, { ao: false });
  };
  for (const [x, z, r, h] of [[-150, -45, 16, 62], [-118, -105, 13, 50], [-190, -120, 26, 80], [-175, -15, 11, 40], [-215, -70, 20, 58], [-95, -145, 14, 62], [70, -120, 24, 60], [-20, -130, 18, 66], [110, 60, 26, 58], [20, 125, 24, 54], [-90, 100, 22, 60]]) mesa(x, z, r, h);
  {
    const far = new THREE.Mesh(new THREE.CircleGeometry(420, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xb87a4a, roughness: 1 }));
    far.position.y = -1.4;
    scene.add(far);
  }

  const wood = b.mat("wood", 2, { color: 0xd8b898, rough: 0.98 });
  const post = b.mat("wood", 1.2, { color: 0xd0a880 });
  const corr = b.mat("corrugated", 3, { color: 0xc8a080, metal: 0.3, rough: 0.95 });
  const metal = b.mat("metal", 2.4, { color: 0xb08a68, metal: 0.4, rough: 0.9 });
  const steel = b.plain(0x3a2c22, 0.6, 0.7);
  const bag = b.mat("sand", 1.6, { color: 0xd8c0a0, bump: 0.8 });
  const cloth = b.mat("concrete", 3, { color: new THREE.Color(2.4, 1.75, 1.1), side: THREE.DoubleSide, bump: 1.4 });
  const red = b.mat("concrete", 2, { color: new THREE.Color(1.6, 0.25, 0.12), side: THREE.DoubleSide });
  const lamp = b.neon(0xffb060, 5);
  const green = b.plain(0x5c7038, 0.85);

  // Watchtower
  const T = 4.2, tx = -13, tz = -15;
  for (const i of [-2.4, 2.4]) for (const j of [-2.4, 2.4]) { b.box(post, 0.32, T + 3, 0.32, tx + i, 0, tz + j); }
  for (const j of [-2.4, 2.4]) { b.strut(post, [tx - 2.4, 0.3, tz + j], [tx + 2.4, T - 0.3, tz + j], 0.09); b.strut(post, [tx + 2.4, 0.3, tz + j], [tx - 2.4, T - 0.3, tz + j], 0.09); b.strut(post, [tx + j, 0.3, tz - 2.4], [tx + j, T - 0.3, tz + 2.4], 0.09); }
  b.box(wood, 6, 0.24, 6, tx, T - 0.24, tz);
  b.stairs(wood, tx + 11, tz, Math.PI, T, 1.8, 8);
  b.rail(post, tx - 2.9, tz - 2.9, tx + 2.9, tz - 2.9, T); b.rail(post, tx - 2.9, tz - 2.9, tx - 2.9, tz + 2.9, T); b.rail(post, tx - 2.9, tz + 2.9, tx + 2.9, tz + 2.9, T); b.rail(post, tx + 2.9, tz + 1.1, tx + 2.9, tz + 2.9, T); b.rail(post, tx + 2.9, tz - 2.9, tx + 2.9, tz - 1.1, T);
  {
    const g = new THREE.PlaneGeometry(7.4, 7.4, 12, 12), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 3.7, y = p.getY(i) / 3.7; p.setZ(i, 0.55 * x * x * y * y + 0.35 * (1 - Math.max(Math.abs(x), Math.abs(y))) - 0.2); }
    g.rotateX(-Math.PI / 2); g.computeVertexNormals();
    b.put(g, cloth, tx, T + 2.9, tz, { tint: 0xffa050, ao: false });
  }
  b.sandbags(tx, tz - 2.4, 0, 4, 2, bag);
  b.box(lamp, 0.22, 0.3, 0.22, tx + 2.4, T - 0.65, tz + 2.75, { collide: false });
  b.point(0xff9a40, 30, 14, tx + 2.8, T - 1, tz + 3.3, 1.7);

  // Tents
  const tent = (x: number, z: number, ry: number, w: number, d: number, h: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(-w * 0.4, h * 0.45); s.lineTo(0, h); s.lineTo(w * 0.4, h * 0.45); s.lineTo(w / 2, 0);
    s.lineTo(w * 0.17, 0); s.lineTo(0, h * 0.72); s.lineTo(-w * 0.17, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    const u = g.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) / 3, u.getY(i) / 3);
    b.put(g, cloth, x, 0, z, { ry });
    b.world.add(x, z, w * 0.94, d, 0, h * 0.5, ry);
    b.world.add(x, z, w * 0.4, d, 0, h * 0.95, ry);
    for (const i of [-1, 1]) for (const j of [-1, 1]) { const a = b.local(x, z, ry, i * w * 0.4, (j * d) / 2), c = b.local(x, z, ry, i * w * 0.72, j * d * 0.7); b.strut(steel, [a[0], h * 0.45, a[1]], [c[0], 0, c[1]], 0.015, 4); }
  };
  tent(-25, 2, Math.PI / 2 - 0.15, 6, 6.5, 3.6);
  tent(-23, 14.5, Math.PI / 2 + 0.3, 5, 5.5, 3.1);
  tent(18, 26, Math.PI + 0.1, 5.5, 6, 3.3);

  // Shacks with a walkable roof
  b.box(corr, 8, 3, 6, 23, 0, -14);
  b.box(corr, 8.8, 0.16, 6.8, 23, 3, -14, { tint: 0xa88468 });
  b.box(wood, 1.4, 2.2, 0.12, 21.6, 0, -10.96, { collide: false });
  b.box(lamp, 0.24, 0.24, 0.16, 23, 2.3, -10.9, { collide: false });
  b.point(0xff9a40, 26, 13, 23, 2.2, -10, 1.7);
  b.stairs(wood, 18.9, -8.6, -0.001, 3.1, 1.7, 0.01 + 6.4);
  b.box(wood, 2, 0.16, 3.2, 26.3, 2.98, -9.3);
  for (const [x, z] of [[27.2, -7.9], [25.4, -7.9]]) b.strut(post, [x, 0, z], [x, 3, z], 0.09);
  b.decal(signTexture("07", "#f0dcc0", { glow: false, w: 512, h: 512 }), 1.8, 1.8, 25, 1.7, -10.97, 0, 0.6);
  b.box(corr, 5, 2.7, 4, 28, 0, 12, { ry: 0.2, tint: 0xc07850 });
  b.put(new THREE.BoxGeometry(5.8, 0.12, 5), corr, 28, 2.95, 12, { ry: 0.2, rx: 0.12 });

  // Water tank
  for (const i of [-1.3, 1.3]) for (const j of [-1.3, 1.3]) b.strut(post, [2 + i, 0, -28 + j], [2 + i, 3.4, -28 + j], 0.13, 8);
  b.cyl(corr, 1.9, 1.9, 2.8, 2, 3.4, -28, { seg: 22, collide: false, tint: 0xd89a70 });
  b.put(new THREE.ConeGeometry(2.1, 0.8, 22), corr, 2, 6.6, -28);
  b.world.add(2, -28, 3, 3, 0, 6.2);

  // Sandbag redoubts
  for (const [x, z, f] of [[4.4, -1.6, 0], [-8.6, -9.4, 0.8], [15.6, -6.6, 0], [20.6, 9.6, 0]] as const) b.cone(x, z, 0, f);
  b.cable(b.plain(0x1a1512, 0.7), [[-10.6, 0.03, -11.6], [-8, 0.03, -7], [-3.4, 0.03, -6.4], [2, 0.03, -7.4], [9, 0.03, -11.6], [18.6, 0.03, -12.4]], 0.026);
  b.ladder(post, tx, tz + 2.98, 0, 0, T);
  b.sandbags(0, -5, 0, 5, 4, bag); b.sandbags(-2.9, -3.6, Math.PI / 2 - 0.3, 2.6, 4, bag); b.sandbags(2.9, -3.6, Math.PI / 2 + 0.3, 2.6, 4, bag);
  b.sandbags(11, 7, 0.7, 4.6, 4, bag); b.sandbags(-11, 9, -0.6, 4.6, 4, bag); b.sandbags(5, 19, 0.1, 5, 3, bag); b.sandbags(12.5, -10, 1.4, 4, 4, bag); b.sandbags(-6, 24.5, -0.2, 4.4, 3, bag);

  // Supplies
  for (const [x, z, s, y, ry] of [[8, -1.5, 1.6, 0, 0.3], [9.5, -0.6, 1.2, 0, 0.8], [-17, -6, 1.7, 0, 0.1], [-17.1, -6, 1.1, 1.7, 0.6], [-5.5, 3.5, 1.4, 0, 0.5], [18, 3, 1.8, 0, -0.2], [19.8, 3.6, 1.2, 0, 0.2], [-14, 22, 1.6, 0, 0.7], [20, -23, 1.7, 0, 0.1], [14.5, 15.6, 1.4, 0, 0.4]]) b.crate(wood, post, s, x, y, z, ry);
  for (const [x, z, t] of [[7, 1.2, 0xd05030], [-15.4, -4.7, 0x4a7898], [-18.6, -4.4, 0xd05030], [17, 4.8, 0xd89a40], [18.5, -9.4, 0xd05030], [17.7, -9.9, 0x4a7898], [-19.5, 8.8, 0xd05030], [-20.2, 9.6, 0xd89a40], [24, 8, 0x4a7898], [-4.6, 25.8, 0xd05030]] as const) b.barrel(metal, x, z, t);

  // Wrecked truck
  {
    const x0 = 6, z0 = 11.5, ry = 0.5, o = { ry, collide: false, tint: 0xf0a070 };
    const at = (lx: number, lz: number) => b.local(x0, z0, ry, lx, lz);
    let [x, z] = at(-0.9, 0); b.box(corr, 3.2, 0.9, 2, x, 0.7, z, o);
    [x, z] = at(1.6, 0); b.box(metal, 1.6, 1.7, 2, x, 0.6, z, o);
    [x, z] = at(2.8, 0); b.box(metal, 1.1, 0.85, 1.9, x, 0.6, z, o);
    [x, z] = at(2.05, 0); b.put(new THREE.BoxGeometry(0.1, 0.8, 1.7), steel, x, 1.85, z, { ry, rz: 0.35 });
    for (const [i, j] of [[-1.7, 1], [-1.7, -1], [2.6, 1], [2.6, -1]]) { [x, z] = at(i, j); b.put(new THREE.TorusGeometry(0.36, 0.15, 8, 18), steel, x, 0.45, z, { ry }); }
    b.world.add(...at(0.4, 0), 5.8, 2, 0, 1.6, ry);
  }

  // Rocks and cacti
  for (const [x, z, r] of [[-31, 26, 2.6], [31, 28, 2.4], [32, -28, 3], [-31, -29, 2.8], [-32, -19, 1.8], [10, 32, 1.5], [-5, 13.5, 1.15], [15, -29, 1.6], [-33, 9.5, 1.5], [12, -19, 1.1]]) b.rock(boulder, r, x, z);
  for (let i = 0; i < 70; i++) { const a = b.rnd() * 6.28, d = 12 + b.rnd() * 28; b.rock(boulder, 0.12 + b.rnd() * 0.32, Math.cos(a) * d, Math.sin(a) * d); }
  const cactus = (x: number, z: number, h: number) => {
    const arm = (r: number, len: number, px: number, py: number, pz: number, rz = 0) => {
      const g = new THREE.CapsuleGeometry(r, len, 6, 20), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.11 * Math.cos(a * 10); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
      g.computeVertexNormals();
      b.put(g, green, px, py, pz, { rz });
    };
    arm(0.32, h, x, h / 2 + 0.1, z);
    arm(0.2, 0.5, x + 0.55, h * 0.45, z, 1.5); arm(0.2, h * 0.32, x + 0.95, h * 0.45 + h * 0.2, z);
    arm(0.18, 0.45, x - 0.5, h * 0.6, z, 1.5); arm(0.18, h * 0.24, x - 0.85, h * 0.6 + h * 0.16, z);
    b.world.add(x, z, 0.65, 0.65, 0, h);
  };
  cactus(30, 20, 4.2); cactus(-31, -4, 3.6); cactus(8, -24, 4); cactus(-27, 22, 3.4); cactus(33, -17, 4.4); cactus(-9, 33, 3.8);

  // Desert trees, scrub and loose stone
  const bark = b.mat("wood", 0.9, { color: 0xa88a68, bump: 1.6 }), leaf = b.plain(0x8a9048, 0.85);
  for (const [x, z, h] of [[-21.5, -23, 4.6], [16.5, 11, 4.2], [-6, 29.5, 4.4], [29.5, -8.4, 3.8], [-33, 17, 4.8], [9.5, -31.5, 4], [38, 24, 5.2], [-39, -24, 5], [22, 38, 4.6]]) b.tree(bark, leaf, x, z, h);
  const yard = [{ x0: -35, x1: 35, z0: -35, z1: 35 }];
  b.grass(620, yard, [0xb89a58, 0xa08a4a, 0xc8a868, 0x8a8a48], 0.36);
  b.grass(90, yard, [0x7a7a40, 0x948a50], 0.62, 24);
  b.pebbles(1500, yard, [0xc8784a, 0xa85a34, 0xd8a070, 0x7a4a34], 0.055);
  b.litter(60, yard, [0xb89058, 0x9a7040]);

  // Rock arch landmark behind the outpost
  for (let i = 0; i <= 16; i++) { const t = i / 16, a = Math.PI * t; b.rock(rock, 4.6 + Math.sin(i * 2.3) * 0.9 - Math.sin(a) * 1.5, 30 + Math.cos(a) * 15, -56 + Math.sin(i) * 1.2, 1, Math.sin(a) * 21 - 2.5); }

  // Mine-tunnel gates, one per compass side
  b.gate("A", -5, 0, -32.6, 0, wood, post); b.gate("B", 32.8, 0, 1.5, -Math.PI / 2, wood, post); b.gate("C", -32.8, 0, -11, Math.PI / 2, wood, post); b.gate("D", 25, 0, 32.8, Math.PI, wood, post); b.gate("E", -21, 0, 32.8, Math.PI, wood, post);
  for (const [x, z, r] of [[-8.6, -34, 2.2], [-1.2, -34.2, 2], [34.6, 5, 2.1], [34.4, -2.2, 2], [-34.6, -14.6, 2.1], [-34.4, -7.4, 2], [21.4, 34.4, 2], [28.7, 34.6, 2.2], [-24.7, 34.4, 2], [-17.4, 34.6, 2.2]]) b.rock(boulder, r, x, z, 1.15);

  // Fence and flags
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + 0.1, x = Math.max(-36, Math.min(36, Math.cos(a) * 50)), z = Math.max(-36, Math.min(36, Math.sin(a) * 50));
    b.box(post, 0.16, 1.5, 0.16, x, 0, z, { collide: false, ry: a, rz: (b.rnd() - 0.5) * 0.2 });
  }
  const flags: { g: THREE.PlaneGeometry; o: number }[] = [];
  const flagTex = signTexture("IN B", "#f3dcb8", { glow: false, bg: "#a8301c", w: 512, h: 300, sub: "OUTPOST 07" });
  for (const [x, z, y, i] of [[tx - 2.4, tz + 2.4, T + 2.9, 0], [14.6, 23, 0, 1], [-19.4, -1.5, 0, 2]]) {
    b.cyl(steel, 0.05, 0.06, 4.8, x, y, z, { collide: false, seg: 8, ao: false });
    const g = new THREE.PlaneGeometry(2.6, 1.5, 16, 8);
    g.translate(1.3, 0, 0);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: flagTex, side: THREE.DoubleSide, roughness: 0.9 }));
    m.position.set(x, y + 3.95, z);
    m.castShadow = true;
    scene.add(m);
    flags.push({ g, o: i * 2 });
  }
  b.box(red, 0.05, 2.2, 1.3, 18.96, 0.5, -14, { collide: false });
  b.decal(signTexture("OUTPOST 07", "#f0dcc0", { glow: false, bg: "#4a3024", w: 1024, h: 256, sub: "RED HOLLOW // NO WATER 60 KM" }), 6, 1.5, -13, 3.2, -12.3, 0, 1);

  // Campfire
  const fx = -17, fz = 3;
  for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28; b.rock(boulder, 0.2, fx + Math.cos(a) * 0.75, fz + Math.sin(a) * 0.75); }
  for (let i = 0; i < 4; i++) { const a = i * 0.8; b.strut(post, [fx + Math.cos(a) * 0.55, 0.05, fz + Math.sin(a) * 0.55], [fx - Math.cos(a) * 0.3, 0.4, fz - Math.sin(a) * 0.3], 0.07); }
  b.steam(fx, 0.15, fz, 0xff7a1c, 0.9, 0.85, 1.3, 9, true);
  b.steam(fx, 1.2, fz, 0x6a5a50, 0.25, 1.8, 5);
  const fire = b.point(0xff7a28, 40, 14, fx, 0.9, fz, 1.6);

  // Tumbleweeds
  const weeds: { m: THREE.Mesh; v: number; o: number }[] = [];
  const wg = new THREE.IcosahedronGeometry(0.42, 2);
  const wm = new THREE.MeshStandardMaterial({ color: 0x8a6a40, wireframe: true, roughness: 1 });
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(wg, wm); m.position.set(-34 + i * 17, 0.4, -26 + i * 15); scene.add(m); weeds.push({ m, v: 2 + i * 0.5, o: i * 3 }); }

  b.shaft(0xffb060, 9, 16, 90, sunDir.x * 78, sunDir.y * 78 + 6, sunDir.z * 78, 0.12, { rz: -1.05, ry: Math.atan2(-sunDir.z, sunDir.x) * -1 });
  b.mist(8, 0xf0b078, 0.09, 90, 0.08, 28);
  b.field(420, [44, 8, 44], [4.4, -0.15, 1.6], 0xffd090, 0.4, { point: 0.03, sway: 0.8 });
  b.field(150, [44, 1.4, 44], [9, 0, 3], 0xffd8a0, 0.13, { streak: 1.5 });

  b.updaters.push((t, dt) => {
    for (const f of flags) {
      const p = f.g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, Math.sin(x * 2.6 - t * 5.5 + f.o) * 0.13 * x); }
      p.needsUpdate = true;
      f.g.computeVertexNormals();
    }
    fire.intensity = 38 + Math.sin(t * 11) * 6 + Math.sin(t * 23.7) * 6;
    for (const w of weeds) {
      w.m.position.x += w.v * dt;
      w.m.position.z += Math.sin(t * 0.4 + w.o) * 0.6 * dt;
      w.m.position.y = 0.4 + Math.abs(Math.sin(t * 3 + w.o)) * 0.4;
      w.m.rotation.z -= (w.v * dt) / 0.42;
      if (w.m.position.x > 40) w.m.position.x = -40;
    }
  });

  b.finish();
  return {
    world: b.world, spawn: new THREE.Vector3(1, 0, 15.5), spawnYaw: 0,
    gates: b.gates,
    pads: [[0, -2], [tx, tz + 0.6, T], [22, -14, 3.16], [21, 14], [-15, 16], [6, -16]].map(([x, z, y]) => new THREE.Vector3(x, y ?? 0, z)),
    update: (t, dt, cam) => b.updaters.forEach((f) => f(t, dt, cam)),
    sun, exposure: 0.92, envIntensity: 1, bloom: 0.3,
    grade: { lift: new THREE.Color(0.012, 0.004, 0.012), gain: new THREE.Color(1.05, 1, 0.94), sat: 1.06 },
    viewLight: { color: 0xffc890, intensity: 2.4 }, dust: 0xd8a068,
  };
}
