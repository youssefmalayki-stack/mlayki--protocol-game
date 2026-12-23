import * as THREE from "three";
import { groundMat, puddleRoughness, signTexture } from "../textures";
import { MapBuilder, type BuiltMap } from "./builder";

export function buildWarehouse(scene: THREE.Scene): BuiltMap {
  const b = new MapBuilder(scene, { minX: -37, maxX: 37, minZ: -25, maxZ: 25 }, 9091);
  const H = 11;
  scene.background = new THREE.Color(0x15120e);
  scene.fog = new THREE.FogExp2(0x2a241d, 0.011);
  scene.add(new THREE.HemisphereLight(0xa8b4c8, 0x5a4530, 0.95));
  // Sun enters only through the skylight gaps, so roof panels carve real pools of light.
  const sun = new THREE.DirectionalLight(0xffdca8, 5.2);
  const dir = new THREE.Vector3(0.34, 1, 0.42).normalize();
  sun.position.copy(dir).multiplyScalar(50);
  scene.add(sun);

  const fm = groundMat("concrete", { tile: 5.6, second: "metal", tile2: 9, color: 0xc4b8a6, bump: 0.55, depth: 0.035, puddles: puddleRoughness(1234, 0.7, 0.5), puddleTile: 21, env: 1.2 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(78, 54).rotateX(-Math.PI / 2), fm);
  floor.receiveShadow = true;
  scene.add(floor);

  const corr = b.mat("corrugated", 3.4, { color: 0x8a877e, metal: 0.35, rough: 0.95 });
  const cont = b.mat("corrugated", 2.6, { metal: 0.3, rough: 0.9 });
  const metal = b.mat("metal", 2.6, { color: 0x9a948a, metal: 0.5, rough: 0.85 });
  const conc = b.mat("concrete", 4, { color: 0xb5aa9a });
  const wood = b.mat("wood", 1.9, { rough: 0.95 });
  const beam = b.mat("wood", 1.3, { color: 0xb8a58c });
  const steel = b.plain(0x35322e, 0.5, 0.8);
  const orange = b.mat("metal", 5, { color: 0xd8561e, metal: 0.35, rough: 0.7 });
  const yellow = b.mat("metal", 3, { color: 0xe0a020, metal: 0.3, rough: 0.7 });
  const rubber = b.plain(0x141312, 0.9);
  const lamp = b.neon(0xffb86a, 5), office = b.neon(0xffd59a, 1.5), sky = b.neon(0xfff1d6, 1.05), redL = b.neon(0xff3018, 4);

  // Shell
  for (const s of [-1, 1]) {
    b.box(corr, 78, H, 0.5, 0, 0, s * 26.2);
    b.box(corr, 0.5, H, 54, s * 38.2, 0, 0);
    b.box(conc, 76, 1.1, 0.35, 0, 0, s * 25.85);
    b.box(conc, 0.35, 1.1, 52, s * 37.85, 0, 0);
    for (let x = -32; x <= 32; x += 12.8) {
      b.box(steel, 0.42, H, 0.2, x, 0, s * 25.6);
      b.box(steel, 0.2, H, 0.62, x, 0, s * 25.6, { collide: false });
    }
    for (const z of [-13, 0, 13]) b.box(steel, 0.62, H, 0.3, s * 37.6, 0, z);
  }
  // Roof: solid strips with skylights between them
  const strips: [number, number][] = [[-27, -11.8], [-8.2, 6.2], [9.8, 27]];
  for (const [a, c] of strips) b.box(corr, 78, 0.3, c - a, 0, H, (a + c) / 2, { collide: false, tint: 0x6a645c, ao: false });
  for (const z of [-10, 8]) {
    b.box(sky, 74, 0.05, 3.5, 0, H + 0.45, z, { collide: false });
    for (let x = -37; x <= 37; x += 3.7) b.box(steel, 0.12, 0.16, 3.6, x, H + 0.1, z, { collide: false });
  }
  // Trusses
  for (let x = -32; x <= 32; x += 12.8) {
    b.box(steel, 0.24, 0.24, 52, x, H - 0.35, 0, { collide: false, ao: false });
    b.box(steel, 0.2, 0.2, 52, x, H - 1.75, 0, { collide: false, ao: false });
    for (let z = -26; z < 26; z += 3.25) b.strut(steel, [x, H - 1.65, z], [x, H - 0.3, z + 1.625], 0.05), b.strut(steel, [x, H - 0.3, z + 1.625], [x, H - 1.65, z + 3.25], 0.05);
  }
  // Light shafts under each skylight
  const shafts: THREE.Mesh[] = [];
  for (const z of [-10, 8])
    for (const x of [-25, -9, 7, 23]) {
      const m = b.shaft(0xffdcae, 2.1, 3.1, 13.5, x, H + 0.3, z, 0.04, { seg: 4, rx: 0.4, rz: -0.33 });
      shafts.push(m);
    }

  // Gantry crane
  for (const z of [-20.5, 20.5]) b.box(orange, 74, 0.55, 0.45, 0, 8.1, z, { collide: false, ao: false });
  b.box(orange, 1, 1.15, 41, -5.5, 8.35, 0, { collide: false, ao: false });
  b.box(yellow, 1.7, 1, 2, -5.5, 7.35, -4, { collide: false, ao: false });
  for (const i of [-0.25, 0.25]) b.strut(steel, [-5.5 + i, 7.4, -4], [-5.5 + i, 4.9, -4], 0.025);
  b.box(steel, 0.6, 0.6, 0.35, -5.5, 4.4, -4, { collide: false, ao: false });
  const cr = signTexture("CR-2", "#e8dfd0", { glow: false, w: 512, h: 160 });
  b.decal(cr, 4, 1.1, -4.98, 8.92, 7, Math.PI / 2, 0.8);

  // North catwalk with stairs at both ends
  const cy = 3.3;
  b.box(metal, 50, 0.18, 3, 0, cy - 0.18, -23.6);
  for (let x = -24; x <= 24; x += 8) { b.strut(steel, [x, 0, -22.3], [x, cy, -22.3], 0.09, 8); b.world.add(x, -22.3, 0.25, 0.25, 0, cy); }
  b.rail(yellow, -25, -22.1, 25, -22.1, cy);
  b.stairs(metal, -32.4, -23.6, 0, cy, 2.6, 7.4);
  b.stairs(metal, 32.4, -23.6, Math.PI, cy, 2.6, 7.4);

  // Office on the east wall
  b.box(corr, 7, 3.2, 9, 34, 0, 14, { tint: 0x9a8a70 });
  b.box(office, 0.06, 1.1, 6.6, 30.47, 1.35, 14, { collide: false });
  for (let z = 11; z <= 17.2; z += 1.55) b.box(steel, 0.1, 1.2, 0.1, 30.44, 1.3, z, { collide: false });
  b.box(steel, 7.4, 0.2, 9.4, 34, 3.2, 14);
  b.box(redL, 0.2, 0.2, 0.2, 30.4, 2.9, 9.8, { collide: false });

  // Containers
  b.container(cont, steel, -19, 0, -9, 0.06, 0x4f7f9a, "03");
  b.container(cont, steel, -18.6, 2.65, -8.9, -0.05, 0xb0573a, "B-12");
  b.container(cont, steel, 16, 0, -11.5, Math.PI / 2 + 0.05, 0xb8622e, "A-07");
  b.container(cont, steel, 24, 0, 2, 0.12, 0x5f8a62, "11");
  b.container(cont, steel, -26, 0, 8, Math.PI / 2, 0xa84438, "19");
  b.container(cont, steel, 2, 0, -14.4, -0.08, 0x8a8f94, "07-45");
  b.container(cont, steel, -9, 0, 13.5, 0.3, 0x3f6f92, "NX-4");
  // Step stacks so container roofs are reachable
  b.crate(wood, beam, 1.4, -14.6, 0, -9.4, 0.1);
  b.box(metal, 1.4, 0.5, 1.2, -13.2, 0, -9.5);
  b.crate(wood, beam, 1.35, 24.4, 0, 4.4, 0.12);
  b.box(metal, 1.3, 0.55, 1.1, 24.6, 0, 5.75);
  b.crate(wood, beam, 1.3, -5.2, 0, 14.6, 0.3);

  // Crate clusters
  const pile: [number, number, number, number, number][] = [
    [-3, 3, 1.9, 0, 0.15], [-1.1, 3.6, 1.4, 0, -0.5], [-2.8, 3.1, 1.2, 1.9, 0.6],
    [8.5, -3.5, 2, 0, 0.35], [10.4, -2.6, 1.5, 0, -0.1],
    [10, 11.5, 1.8, 0, 0.5], [8.2, 12.5, 1.3, 0, 0.1], [10.1, 11.4, 1.1, 1.8, 1.1],
    [-14, 1.5, 1.7, 0, -0.3], [-28.5, -18.6, 1.7, 0, 0.1], [-29.5, -5.6, 1.4, 0, 0.7], [30.5, -18.2, 1.8, 0, 0.2], [30.5, -18.2, 1.2, 1.8, 0.8], [16.6, 20.4, 1.5, 0, 0.3], [-26.4, 20.8, 1.6, 0, 0.05], [-13.6, 21.2, 1.3, 0, 0.5],
  ];
  for (const [x, z, s, y, ry] of pile) b.crate(b.rnd() < 0.3 ? metal : wood, b.rnd() < 0.3 ? steel : beam, s, x, y, z, ry, new THREE.Color().setHSL(0.08, 0.1, 0.75 + b.rnd() * 0.25));
  // Pallets with sacks
  for (const [x, z] of [[4, 21], [-33, 21.4], [14.5, 4.5]]) {
    for (let i = -2; i <= 2; i++) b.box(beam, 0.22, 0.06, 1.7, x + i * 0.36, 0.16, z, { collide: false });
    for (const i of [-0.7, 0, 0.7]) b.box(beam, 1.7, 0.14, 0.14, x, 0, z + i, { collide: false });
    b.sandbags(x, z + 0.35, 0, 1.6, 3, conc);
    b.sandbags(x, z - 0.25, 0, 1.6, 4, conc);
  }
  for (const [x, z, t] of [[-22, 0, 0xb03a24], [-21.1, 0.4, 0x3a5f86], [-21.6, -0.8, 0xb03a24], [19, -4.5, 0xc78a20], [19.9, -4.1, 0x3a5f86], [27, 19, 0xb03a24], [27.9, 18.4, 0xb03a24], [-7, -19, 0x3a5f86], [34, -5.4, 0xc78a20], [33.2, -6, 0xb03a24]] as const) b.barrel(metal, x, z, t);
  b.barrier(-8, -6.5, 0.35, conc);
  b.barrier(3, 9, -0.1, conc, 3);
  b.barrier(17, 13, 1.2, conc);
  b.barrier(-16, 6.5, 1.5, conc, 3);

  // Storage racks along the west wall
  for (const z of [-2.4, 16]) {
    for (const j of [-2.9, 0, 2.9]) for (const i of [-0.6, 0.6]) b.box(orange, 0.12, 5, 0.12, -35.6 + i, 0, z + j, { collide: false });
    for (const y of [0.9, 2.5, 4.1]) {
      b.box(steel, 1.5, 0.1, 6, -35.6, y, z, { collide: false });
      for (let k = 0; k < 4; k++) { const s = 0.7 + b.rnd() * 0.45; b.box(b.rnd() < 0.6 ? wood : metal, s, s, s, -35.6, y + 0.1, z - 2.2 + k * 1.45, { collide: false, ry: b.rnd() * 0.3, ao: false }); }
    }
    b.world.add(-35.6, z, 1.5, 6.1, 0, 5.2);
  }

  // Loading gates, one per wall section
  b.gate("A", -34.4, 0, -12, Math.PI / 2, corr, steel);
  b.gate("B", 34.4, 0, -12, -Math.PI / 2, corr, steel);
  b.gate("C", -20, 0, 22.9, Math.PI, corr, steel);
  b.gate("D", 23, 0, 22.9, Math.PI, corr, steel);

  // Structure and working detail
  for (const [x, z] of [[-12.8, -18.6], [12.8, -18.6], [-28, 15], [6, 4.6], [28.6, -9.6]]) b.pillar(conc, steel, x, z, 0.75, 0, H - 0.4);
  b.ladder(yellow, 25.4, -21.9, 0, 0, cy); b.ladder(steel, -37.5, 8.4, Math.PI / 2, 0, 9);
  for (const [y, r0, m] of [[8.9, 0.24, orange], [8.35, 0.15, metal], [9.45, 0.12, steel]] as const) { b.strut(m, [-37, y, 25.2], [37, y, 25.2], r0, 14); for (let x = -34; x <= 34; x += 6.8) b.box(steel, 0.12, 0.5, 0.7, x, y - 0.25, 25.4, { collide: false, ao: false }); }
  b.strut(metal, [-37.2, 7.2, -25], [-37.2, 7.2, 25], 0.5, 18); for (let z = -22; z < 24; z += 5.5) b.box(b.mat("metal", 1, { color: 0x6a645c, metal: 0.5 }), 0.2, 0.42, 0.9, -36.62, 6.7, z, { collide: false, ao: false });
  for (const [x, z, f] of [[-5.6, 7.4, 0], [-4.4, 8.6, 0], [5.4, -7.6, 0], [13.6, -2.2, 1.1], [-23.4, 3.6, 0], [21.4, 11.4, 0], [-15.4, -14.6, 0.6], [30, 6.6, 0], [-31, 1.8, 0]] as const) b.cone(x, z, 0, f);
  const black = b.plain(0x121214, 0.6, 0.1);
  b.cable(black, [[-22, 0.03, 24], [-19, 0.03, 18.6], [-14, 0.03, 18.8], [-11.4, 0.03, 9.6], [-6.4, 0.03, 8], [-3.4, 0.03, 4.6]], 0.024);
  b.cable(black, [[30.2, 0.03, 11], [26.8, 0.03, 9.2], [21.6, 0.03, 9.8], [18.8, 0.03, 6.4], [15.6, 0.03, 5.8]], 0.024);
  b.cable(black, [[-24, 9.4, -20.5], [-14, 8, -12], [-5.5, 8.6, -4], [6, 7.8, 6], [18, 9.4, 20.5]], 0.028);
  for (const [x, z, ry] of [[-9.6, -2.4, 0.4], [18.4, -2.6, -0.3]]) { b.box(orange, 1.5, 0.1, 0.7, x, 0.2, z, { ry, collide: false }); for (const j of [-0.24, 0.24]) { const [a, c] = b.local(x, z, ry, 0.15, j); b.box(steel, 1.7, 0.07, 0.16, a, 0.12, c, { ry, collide: false }); } const [a, c] = b.local(x, z, ry, -0.85, 0), [e, f] = b.local(x, z, ry, -1.2, 0); b.strut(steel, [a, 0.25, c], [e, 1.25, f], 0.028); }
  for (const [x, z] of [[-37.9, -4], [-37.9, 12]]) { b.box(metal, 0.3, 1.5, 1, x + 0.2, 1.1, z, { collide: false }); b.box(redL, 0.05, 0.07, 0.07, x + 0.38, 2.3, z + 0.3, { collide: false }); }
  const hall = [{ x0: -36, x1: 36, z0: -25, z1: 25 }];
  b.pebbles(520, hall, [0x8a7f70, 0x5c554c, 0x3c3834], 0.028);
  b.litter(150, hall, [0xb8a888, 0x8a7a60, 0xc8c0b0, 0x6a4a30]);
  b.scatter(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8).rotateZ(Math.PI / 2).translate(0, 0.012, 0), new THREE.MeshStandardMaterial({ metalness: 0.8, roughness: 0.4 }), 130, hall, { color: [0xb0a898, 0x8a6a40, 0x6a6e74], pad: 0.05 });

  // Forklift
  {
    const fx = 0, fz = -5.6, ry = 0.5, at = (lx: number, lz: number) => b.local(fx, fz, ry, lx, lz);
    const o = { ry, collide: false };
    let [x, z] = at(0, 0);
    b.box(yellow, 1.7, 0.75, 1.15, x, 0.35, z, o);
    [x, z] = at(-0.75, 0); b.box(steel, 0.5, 0.65, 1.1, x, 0.85, z, o);
    [x, z] = at(-0.2, 0); b.box(rubber, 0.55, 0.14, 0.6, x, 1.1, z, o);
    for (const i of [-0.5, 0.55]) for (const j of [-0.5, 0.5]) { [x, z] = at(i, j); b.box(steel, 0.07, 1.25, 0.07, x, 1, z, o); }
    [x, z] = at(0, 0); b.box(steel, 1.2, 0.08, 1.15, x, 2.2, z, o);
    for (const j of [-0.35, 0.35]) { [x, z] = at(0.98, j); b.box(steel, 0.1, 2.6, 0.12, x, 0.1, z, o); [x, z] = at(1.55, j); b.box(steel, 1.1, 0.06, 0.14, x, 0.18, z, o); }
    for (const i of [-0.6, 0.6]) for (const j of [-0.6, 0.6]) { [x, z] = at(i, j); b.put(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 16).rotateX(Math.PI / 2), rubber, x, 0.32, z, { ry }); }
    b.world.add(fx, fz, 2.1, 1.2, 0, 2.2, ry);
  }

  // Lamps
  const lights: THREE.PointLight[] = [];
  for (const [x, z] of [[-24, -1], [0, 0.5], [22, -7], [-13, 19], [14, 17]]) {
    b.strut(steel, [x, H - 1.7, z], [x, 6.6, z], 0.03);
    b.cyl(steel, 0.18, 0.75, 0.5, x, 6.15, z, { collide: false, seg: 20, open: true, ao: false });
    b.cyl(lamp, 0.42, 0.5, 0.08, x, 6.12, z, { collide: false, seg: 16 });
    b.shaft(0xffa850, 0.5, 3.6, 6, x, 6.1, z, 0.1);
    lights.push(b.point(0xffa450, 95, 24, x, 5.7, z, 1.6));
  }
  for (const x of [-19, -6, 6, 19]) b.box(lamp, 0.5, 0.14, 0.14, x, 5.6, -25.8, { collide: false });
  b.point(0xffb060, 45, 18, 28.5, 2.2, 14, 1.7);
  const alarm = b.point(0xff3018, 0, 22, -36, 6, 6, 1.6);

  // Markings and signage
  b.decal(signTexture("SECTOR 4", "#d8d0c0", { glow: false, w: 1024, h: 420, sub: "FREIGHT HUB 07 // IN B" }), 15, 6, 0, 7.2, -25.52, 0, 0.62);
  b.decal(signTexture("RUSTWORKS", "#d8d0c0", { glow: false, w: 1024, h: 256 }), 14, 3.4, 0, 6.4, 25.92, Math.PI, 0.5);
  b.decal(signTexture("07", "#d8d0c0", { glow: false, w: 512, h: 512 }), 5, 5, -37.92, 7, 7, Math.PI / 2, 0.5);
  const stripe = b.plain(0x8a6a20, 0.95, 0);
  stripe.userData.noShadow = true;
  const line = (w: number, d: number, x: number, z: number, t = 0xffffff) => b.put(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), stripe, x, 0.011, z, { tint: t, ao: false });
  for (const z of [-17.6, 17]) line(60, 0.14, 0, z);
  for (const x of [-29, 12.6]) line(0.14, 34, x, 0);
  for (let i = 0; i < 9; i++) line(1.5, 0.35, -27 + i * 3.6, -3.4, 0xd8d8d8);

  b.steam(-34, 0.2, -18, 0xb8a890, 0.18, 3, 5);
  b.steam(30, 0.2, 22, 0xb8a890, 0.18, 3, 5);
  b.mist(7, 0x8a6a48, 0.06, 76, 0.08, 24);
  b.field(700, [34, 10, 34], [0.12, -0.05, 0.08], 0xffdca0, 0.5, { point: 0.022, sway: 0.4 });
  b.field(90, [40, 10, 40], [0.05, -0.4, 0], 0xff9040, 0.5, { point: 0.03, sway: 0.7 });

  b.updaters.push((t) => {
    const f = Math.sin(t * 31.7) * Math.sin(t * 7.3 + 1.7) * Math.sin(t * 13.1);
    lights[2].intensity = f > 0.35 ? 18 : 95 + Math.sin(t * 23) * 5;
    alarm.intensity = Math.max(0, Math.sin(t * 2.6)) * 55;
    shafts.forEach((m, i) => { (m.material as THREE.ShaderMaterial).uniforms.a.value = 0.04 + 0.01 * Math.sin(t * 0.5 + i * 1.7); });
  });

  b.finish();
  return {
    world: b.world, spawn: new THREE.Vector3(0, 0, 14), spawnYaw: 0,
    gates: b.gates,
    pads: [[0, -24, cy], [-22, 12], [20, 8.5], [6, -8], [-9, -16], [-10, 7]].map(([x, z, y]) => new THREE.Vector3(x, y ?? 0, z)),
    update: (t, dt, cam) => b.updaters.forEach((f) => f(t, dt, cam)),
    sun, exposure: 1.08, envIntensity: 0.6, bloom: 0.42,
    grade: { lift: new THREE.Color(0.008, 0.007, 0.012), gain: new THREE.Color(1.05, 1, 0.92), sat: 1.04 },
    viewLight: { color: 0xffd2a0, intensity: 1.7 }, dust: 0xb09a7c,
  };
}
