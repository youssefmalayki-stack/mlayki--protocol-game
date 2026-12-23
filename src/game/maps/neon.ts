import * as THREE from "three";
import type { Rect } from "../physics";
import { groundMat, puddleRoughness, signTexture, surface } from "../textures";
import { MapBuilder, skyDome, type BuiltMap } from "./builder";

/** Heights of the three outer roofs above the central one. */
const WEST = 2.4, EAST = 1.8, NORTH = 3;

export function buildNeon(scene: THREE.Scene): BuiltMap {
  const b = new MapBuilder(scene, { minX: -40, maxX: 40, minZ: -40, maxZ: 22 }, 4711);
  scene.fog = new THREE.FogExp2(0x150d2b, 0.0082);
  const sunDir = new THREE.Vector3(0.5, 0.62, -0.6).normalize();
  skyDome(b, `
    float y=max(v.y,0.); col=mix(vec3(.16,.05,.2),vec3(.012,.016,.05),smoothstep(0.,.42,y));
    col+=vec3(.0,.1,.15)*exp(-y*9.)*(.6+.4*sin(atan(v.z,v.x)*2.+1.));
    float c=fbm(v.xz/(v.y+.18)*1.4+t*.012); col=mix(col,vec3(.16,.07,.2)*(.5+c),smoothstep(.45,.85,c)*smoothstep(.02,.25,y)*.8);
    float s=step(.9975,h21(floor(v.xz/(v.y+.3)*170.))); col+=s*vec3(.6,.7,1.)*smoothstep(.25,.6,y)*(1.-smoothstep(.4,.6,c));
    float m=dot(v,sun); vec3 mc=vec3(.95,.93,1.05); float disc=smoothstep(.9966,.9971,m); float cr=fbm(v.xy*60.);
    col+=disc*mc*(1.1+.6*cr)+mc*pow(max(m,0.),220.)*.22+vec3(.35,.3,.6)*pow(max(m,0.),18.)*.12;
    if(v.y<0.) col=mix(vec3(.16,.05,.2),vec3(.05,.03,.1),smoothstep(0.,-.3,v.y));`, { sun: { value: sunDir } });
  scene.add(new THREE.HemisphereLight(0x6a7cd8, 0x4a2458, 1.35));
  const moon = new THREE.DirectionalLight(0xa9b8ff, 1.9);
  moon.position.copy(sunDir).multiplyScalar(80);
  scene.add(moon);

  const metal = b.mat("metal", 3, { color: 0xa4aec0, metal: 0.5, rough: 0.8 });
  const dark = b.mat("metal", 2.4, { color: 0x5a6274, metal: 0.6, rough: 0.7 });
  const conc = b.mat("concrete", 5, { color: 0xb0b6cc });
  const corr = b.mat("corrugated", 3, { color: 0xa8b4ca, metal: 0.4, rough: 0.8 });
  const wood = b.mat("wood", 1.6, { color: 0xb0a8b4 });
  const steel = b.plain(0x4a5264, 0.4, 0.85);
  const black = b.plain(0x0e1016, 0.55, 0.2);
  const glass = b.plain(0x0a2230, 0.06, 0.9, { emissive: 0x0a7f9c, emissiveIntensity: 0.55 });
  const cyan = b.neon(0x00e5ff, 2.6), pink = b.neon(0xff2ea6, 2.6), amber = b.neon(0xffa53a, 2.4), red = b.neon(0xff2a1c, 3.4);
  const deck = groundMat("concrete", { tile: 6, second: "metal", tile2: 7, color: 0xa0aac4, bump: 0.5, depth: 0.03, puddles: puddleRoughness(77, 0.62, 0.75), puddleTile: 17, env: 1.5, metal: 0.1 });

  // --- four rooftops --------------------------------------------------------
  const fac = surface("facade");
  const face = new THREE.MeshStandardMaterial({ map: fac.map, emissiveMap: fac.map, emissive: 0xffffff, emissiveIntensity: 2.6, roughness: 0.35, metalness: 0.4, vertexColors: true });
  face.userData.tile = 21;
  face.userData.noShadow = true;
  const wall = face.clone();
  wall.userData = { tile: 13, noShadow: true };
  const roofs: { r: Rect; y: number; trim: THREE.Material; gaps: [side: "n" | "s" | "w" | "e", at: number, half: number][] }[] = [
    { r: { x0: -18, x1: 18, z0: -16, z1: 20 }, y: 0, trim: cyan, gaps: [["w", 4, 1.65], ["e", -5, 1.65], ["e", 12, 1.4], ["n", -7, 1.65], ["n", 10, 1.4]] },
    { r: { x0: -39.5, x1: -24, z0: -12, z1: 18 }, y: WEST, trim: pink, gaps: [["e", 4, 1.65], ["n", -28, 1.7]] },
    { r: { x0: 24, x1: 39.5, z0: -14, z1: 16 }, y: EAST, trim: amber, gaps: [["w", -5, 1.65], ["w", 12, 1.4], ["n", 28, 1.7]] },
    { r: { x0: -16, x1: 16, z0: -39.5, z1: -22 }, y: NORTH, trim: cyan, gaps: [["s", -7, 1.65], ["s", 10, 1.4], ["w", -28, 1.9], ["e", -28, 1.9]] },
  ];
  b.world.grounds = [roofs[0].r];
  for (const { r, y, trim, gaps } of roofs) {
    const w = r.x1 - r.x0, d = r.z1 - r.z0, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const f = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), deck);
    f.position.set(cx, y, cz);
    f.receiveShadow = true;
    scene.add(f);
    b.box(wall, w - 0.3, 46, d - 0.3, cx, y - 46.9, cz, { collide: false, ao: false });
    b.box(conc, w + 0.2, 0.9, d + 0.2, cx, y - 0.93, cz, { collide: false, ao: false });
    if (y) b.world.add(cx, cz, w, d, y - 4, y);
    // Parapet, broken where the bridges land
    const edge = (side: "n" | "s" | "w" | "e") => {
      const horiz = side === "n" || side === "s", a0 = horiz ? r.x0 : r.z0, a1 = horiz ? r.x1 : r.z1, at = side === "n" ? r.z0 : side === "s" ? r.z1 : side === "w" ? r.x0 : r.x1;
      const cuts = gaps.filter((g) => g[0] === side).sort((p, q) => p[1] - q[1]);
      let from = a0;
      for (const [to, next] of [...cuts.map((g) => [g[1] - g[2], g[1] + g[2]]), [a1, a1]]) {
        const len = to - from, mid = (from + to) / 2;
        if (len > 0.1) {
          const px = horiz ? mid : at, pz = horiz ? at : mid, sx = horiz ? len : 0.5, sz = horiz ? 0.5 : len;
          b.box(conc, sx, 0.95, sz, px, y, pz, { floor: y });
          b.box(steel, sx + (horiz ? 0 : 0.14), 0.07, sz + (horiz ? 0.14 : 0), px, y + 0.95, pz, { collide: false, floor: y });
          const inn = side === "n" || side === "w" ? 0.28 : -0.28;
          b.box(trim, horiz ? len - 0.3 : 0.04, 0.045, horiz ? 0.04 : len - 0.3, px + (horiz ? 0 : inn), y + 0.78, pz + (horiz ? inn : 0), { collide: false });
        }
        from = next;
      }
    };
    (["n", "s", "w", "e"] as const).forEach(edge);
    // Roof seams and drains
    for (let x = r.x0 + 4; x < r.x1 - 2; x += 5.2) b.box(black, 0.05, 0.012, d - 1, x, y, cz, { collide: false, ao: false });
    for (const [gx, gz] of [[r.x0 + 1, r.z1 - 1], [r.x1 - 1, r.z0 + 1]]) { b.box(steel, 0.62, 0.025, 0.62, gx, y, gz, { collide: false }); for (let i = -2; i <= 2; i++) b.box(black, 0.05, 0.03, 0.5, gx + i * 0.11, y, gz, { collide: false }); }
  }

  // --- bridges and walkways ---------------------------------------------------
  const grate = b.mat("metal", 1.3, { color: 0x7a8498, metal: 0.65, rough: 0.6 });
  b.bridge(grate, steel, cyan, -17.2, 4, 0, -23.9, 4, WEST, 3);
  b.bridge(grate, steel, amber, 17.2, -5, 0, 23.9, -5, EAST, 3);
  b.bridge(grate, steel, pink, 17.2, 12, 0, 23.9, 12, EAST, 2.5);
  b.bridge(grate, steel, cyan, -7, -14.8, 0, -7, -21.9, NORTH, 3);
  b.bridge(grate, steel, pink, 10, -14.8, 0, 10, -21.9, NORTH, 2.5);
  b.bridge(dark, steel, pink, -28, -11.7, WEST, -16.1, -27.6, NORTH, 2.6);
  b.bridge(dark, steel, amber, 28, -13.7, EAST, 16.1, -27.6, NORTH, 2.6);

  // --- central roof: helipad and low cover ---------------------------------------
  const pad = document.createElement("canvas");
  pad.width = pad.height = 1024;
  const p = pad.getContext("2d")!;
  p.strokeStyle = "#f4d35a"; p.lineWidth = 22; p.beginPath(); p.arc(512, 512, 470, 0, 7); p.stroke();
  p.strokeStyle = "#e9edf5"; p.lineWidth = 12; p.setLineDash([70, 40]); p.beginPath(); p.arc(512, 512, 400, 0, 7); p.stroke();
  p.fillStyle = "#e9edf5"; p.fillRect(350, 300, 76, 424); p.fillRect(598, 300, 76, 424); p.fillRect(350, 474, 324, 76);
  p.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 1500; i++) { p.globalAlpha = Math.random() * 0.5; p.fillRect(Math.random() * 1024, Math.random() * 1024, Math.random() * 28, Math.random() * 4); }
  const padTex = new THREE.CanvasTexture(pad);
  padTex.colorSpace = THREE.SRGBColorSpace;
  padTex.anisotropy = 8;
  b.decal(padTex, 13, 13, 0, 0.012, 1.5, 0, 0.7, true);
  const beacons: THREE.Mesh[] = [], bg = new THREE.SphereGeometry(0.075, 12, 8);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, x = Math.cos(a) * 6.9, z = 1.5 + Math.sin(a) * 6.9;
    b.cyl(steel, 0.12, 0.16, 0.06, x, 0, z, { collide: false, seg: 12 });
    const m = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: 0x00e5ff }));
    m.position.set(x, 0.085, z);
    scene.add(m);
    beacons.push(m);
  }
  const fans: THREE.Mesh[] = [];
  const fanGeo = (() => { const s = new THREE.Shape(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; s.moveTo(0, 0); s.lineTo(Math.cos(a) * 0.62, Math.sin(a) * 0.62); s.lineTo(Math.cos(a + 0.62) * 0.62, Math.sin(a + 0.62) * 0.62); } return new THREE.ShapeGeometry(s); })();
  const fanMat = new THREE.MeshStandardMaterial({ color: 0x59637a, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide });
  const hvac = (x: number, y: number, z: number, ry: number) => {
    b.box(corr, 2.6, 1.45, 2, x, y, z, { ry, floor: y });
    for (const s of [-1, 1]) { const [a, c] = b.local(x, z, ry, 0, s * 1.01); for (let i = 0; i < 6; i++) b.box(black, 2.1, 0.06, 0.03, a, y + 0.35 + i * 0.15, c, { ry, collide: false, ao: false }); }
    b.box(steel, 2.7, 0.08, 2.1, x, y + 1.42, z, { ry, collide: false, ao: false });
    b.cyl(dark, 0.78, 0.78, 0.2, x, y + 1.5, z, { collide: false, seg: 22, open: true, ao: false });
    b.cyl(black, 0.74, 0.74, 0.02, x, y + 1.5, z, { collide: false, seg: 22, ao: false });
    for (let i = -3; i <= 3; i++) b.strut(steel, [x + i * 0.2, y + 1.7, z - 0.7], [x + i * 0.2, y + 1.7, z + 0.7], 0.012, 4);
    const f = new THREE.Mesh(fanGeo, fanMat);
    f.rotation.x = -Math.PI / 2;
    f.position.set(x, y + 1.6, z);
    scene.add(f);
    fans.push(f);
    const [q, w] = b.local(x, z, ry, 1.3, 0.5), [q2, w2] = b.local(x, z, ry, 2.2, 0.9);
    b.cable(black, [[q, y + 0.4, w], [q2, y + 0.12, w2], [q2 + 0.8, y + 0.04, w2 + 0.9], [q2 + 2, y + 0.04, w2 + 0.6]], 0.035);
  };
  hvac(-12.6, 0, -9.4, 0.1);
  hvac(13.4, 0, 5.2, 1.5);
  b.barrier(4.6, -9.4, 0.12, conc, 3.2); b.barrier(-3.6, -9, -0.2, conc, 3); b.barrier(-4.4, 11.6, 0.05, conc, 3.2); b.barrier(10.2, -2.6, 1.45, conc, 3); b.barrier(-11, 0.4, 1.5, conc, 3); b.barrier(5, 12.4, -0.35, conc, 2.6);
  b.crate(metal, steel, 1.6, 9.4, 0, 9.4, 0.2, 0x9facc8); b.crate(metal, steel, 1.15, 10.9, 0, 10.6, 0.6, 0xc08aa0); b.crate(wood, steel, 1.4, -11.6, 0, 9.6, -0.35); b.crate(metal, steel, 1.05, -10.2, 0, 10.9, 0.4, 0x9facc8); b.crate(metal, steel, 1.5, -13.8, 0, 15.4, 0.2, 0x8898b4);
  b.box(steel, 4.4, 0.7, 2.8, 13.4, 0, -11.4); b.box(glass, 4, 0.36, 2.4, 13.4, 0.7, -11.4); for (const i of [-1.3, 0, 1.3]) b.box(cyan, 0.05, 0.03, 2.4, 13.4 + i, 1.06, -11.4, { collide: false });
  for (const [x, z] of [[14.6, 17], [-15.4, -13.6]]) b.barrel(metal, x, z, 0x8a5a78);
  for (const [x, z, f] of [[-15.6, 6.4, 0], [-15.6, 1.8, 0], [15.4, -7.4, 0], [15.2, -2.8, 1.2], [15.6, 14.2, 0], [-4.6, -13.4, 0], [-9.6, -13.2, 0.5]] as const) b.cone(x, z, 0, f);
  b.cable(black, [[13.4, 0.03, -10], [9, 0.03, -6.4], [4, 0.03, -6.8], [-1, 0.03, -8], [-8, 0.03, -6.4], [-12, 0.03, -8]], 0.03);
  // Exhaust stacks
  for (const [x, z, h] of [[-16, 18, 2.2], [-15, 18.4, 1.6], [16.4, 1.4, 1.9]]) { b.cyl(corr, 0.28, 0.28, h, x, 0, z, { seg: 16 }); b.put(new THREE.ConeGeometry(0.42, 0.26, 16), dark, x, h + 0.24, z); }

  // --- west roof: machinery -------------------------------------------------------
  hvac(-35.6, WEST, -6.6, 0); hvac(-35.6, WEST, -2.6, 0); hvac(-30.4, WEST, 11, 1.57);
  b.box(metal, 4.2, 1.15, 1.6, -29.6, WEST, -1.4, { floor: WEST }); b.barrier(-27.4, 8, 1.5, conc, 2.8, WEST);
  for (const [z, r] of [[0.9, 0.2], [1.5, 0.14], [1.95, 0.1]] as const) { b.strut(metal, [-39, WEST + 0.34, z + 3], [-31.5, WEST + 0.34, z + 3], r, 12); b.strut(metal, [-31.5, WEST + 0.34, z + 3], [-31.5, WEST + 0.34, 15 + z], r, 12); }
  b.world.add(-35.2, 4.4, 7.6, 1.4, WEST, WEST + 0.48);
  b.ladder(steel, -24.35, -6, Math.PI / 2, WEST - 4, WEST + 0.8);
  // Antenna mast with dish
  b.box(dark, 1.7, 1.5, 1.7, -37, WEST, -10, { floor: WEST });
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.strut(steel, [-37 + Math.cos(a) * 0.6, WEST + 1.5, -10 + Math.sin(a) * 0.6], [-37, WEST + 15, -10], 0.05); }
  for (let y = 3; y < 13; y += 1.5) b.cyl(steel, 0.55 - y * 0.035, 0.58 - y * 0.035, 0.05, -37, WEST + y, -10, { collide: false, seg: 3, ao: false });
  b.put(new THREE.SphereGeometry(1.1, 20, 10, 0, 6.3, 0, 1), metal, -37, WEST + 8.6, -9.3, { rx: 1.9, ao: false });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2010 }));
  beacon.position.set(-37, WEST + 15.1, -10);
  scene.add(beacon);
  for (const [x, h] of [[-26, 3.4], [-25.4, 2.6], [-26.6, 4.2]]) { b.strut(steel, [x, WEST, -10.4], [x, WEST + h, -10.4], 0.025); for (let i = 0; i < 4; i++) b.strut(steel, [x - 0.4 + i * 0.05, WEST + h - 0.3 - i * 0.28, -10.4], [x + 0.4 - i * 0.05, WEST + h - 0.3 - i * 0.28, -10.4], 0.012, 4); }

  // --- east roof: garden deck and billboards ------------------------------------------
  b.box(wood, 7.4, 0.1, 9, 33.4, EAST, -1.4, { ao: false }); for (let i = 0; i < 12; i++) b.box(black, 7.4, 0.012, 0.03, 33.4, EAST + 0.1, -5.5 + i * 0.75, { collide: false, ao: false });
  const leafy = b.plain(0x2f6a4a, 0.8);
  for (const [x, z, l] of [[29.2, 2.8, 3.6], [36.6, 5.4, 4], [31, -8.4, 3.4]]) {
    b.box(conc, l, 0.75, 0.9, x, EAST, z, { floor: EAST }); b.box(black, l - 0.2, 0.03, 0.7, x, EAST + 0.74, z, { collide: false, ao: false });
    for (let i = 0; i < l * 7; i++) { const s = 0.5 + b.rnd() * 0.6; b.put(new THREE.ConeGeometry(0.05, s, 5), leafy, x - l / 2 + 0.2 + b.rnd() * (l - 0.4), EAST + 0.75 + s / 2, z + (b.rnd() - 0.5) * 0.6, { rx: (b.rnd() - 0.5) * 0.7, rz: (b.rnd() - 0.5) * 0.7, ao: false }); }
    b.box(pink, l - 0.3, 0.03, 0.03, x, EAST + 0.2, z + 0.47, { collide: false });
  }
  hvac(35.4, EAST, -11, 0.1); b.barrier(27.4, -0.6, 1.5, conc, 3, EAST); b.crate(metal, steel, 1.4, 29.4, EAST, 7.8, 0.3, 0x9facc8); b.crate(wood, steel, 1.1, 30.9, EAST, 8.6, 0.7);
  for (const [x, z] of [[36.4, 12.4], [30.6, 13.6]]) { b.put(new THREE.BoxGeometry(4, 0.09, 2.3), b.plain(0x0a1536, 0.15, 0.7), x, EAST + 1.15, z, { rx: 0.5, ao: false }); for (const i of [-1.6, 1.6]) { b.strut(steel, [x + i, EAST, z + 0.7], [x + i, EAST + 0.8, z + 0.7], 0.045); b.strut(steel, [x + i, EAST, z - 0.7], [x + i, EAST + 1.55, z - 0.7], 0.045); } b.world.add(x, z, 4, 1.9, EAST, EAST + 1.5); }

  // --- north roof: high ground ----------------------------------------------------
  b.box(corr, 5.4, 2.6, 4, -11.6, NORTH, -36.6, { floor: NORTH }); b.box(steel, 5.7, 0.14, 4.3, -11.6, NORTH + 2.6, -36.6, { collide: false }); b.box(amber, 1.4, 0.08, 0.06, -10.6, NORTH + 2.2, -34.55, { collide: false });
  b.box(dark, 1.1, 2, 0.08, -10.6, NORTH, -34.55, { collide: false, floor: NORTH });
  b.barrier(-2, -25.6, 0.1, conc, 3, NORTH); b.barrier(5.4, -26, -0.15, conc, 2.6, NORTH); hvac(-10.4, NORTH, -25.6, 0.2); b.crate(metal, steel, 1.5, 13.2, NORTH, -24.6, 0.2, 0x9facc8); b.crate(metal, steel, 1.1, 12.6, NORTH, -33.4, 0.5, 0xc08aa0);
  // Water tower
  const wx = 11.4, wz = -36.4;
  for (const i of [-1.7, 1.7]) for (const j of [-1.7, 1.7]) b.strut(steel, [wx + i, NORTH, wz + j], [wx + i * 0.8, NORTH + 4.4, wz + j * 0.8], 0.12, 8);
  b.strut(steel, [wx - 1.7, NORTH + 0.4, wz + 1.7], [wx + 1.5, NORTH + 4, wz + 1.5], 0.045); b.strut(steel, [wx + 1.7, NORTH + 0.4, wz + 1.7], [wx - 1.5, NORTH + 4, wz + 1.5], 0.045);
  b.cyl(corr, 2, 2, 2.9, wx, NORTH + 4.4, wz, { seg: 26, collide: false, ao: false }); b.put(new THREE.ConeGeometry(2.3, 1.2, 26), dark, wx, NORTH + 7.9, wz, { ao: false }); b.cyl(pink, 2.04, 2.04, 0.06, wx, NORTH + 4.6, wz, { seg: 26, collide: false });
  b.world.add(wx, wz, 3.8, 3.8, NORTH, NORTH + 4.4);

  // --- marked gates ------------------------------------------------------------------
  b.gate("A", 1, NORTH, -36.4, 0, conc, steel);
  b.gate("B", -36.4, WEST, 11.6, Math.PI / 2, conc, steel);
  b.gate("C", 36.6, EAST, 8.9, -Math.PI / 2, conc, steel);
  b.gate("D", -8.6, 0, 16.9, Math.PI, conc, steel);

  // --- signs and coloured bounce light --------------------------------------------------
  const inb = b.sign("IN B", "#00e5ff", 9.5, 3.8, -4, NORTH + 6.6, -39.4, 0, { power: 1.35 });
  for (const x of [-7.6, -0.4]) b.box(steel, 0.22, 5, 0.22, x, NORTH, -39.2, { collide: false });
  const volt = b.sign("VOLT", "#ff2ea6", 9, 4.2, 39.7, EAST + 5.4, -4, -Math.PI / 2, { frame: true });
  for (const z of [-7.6, -0.4]) b.box(steel, 0.22, 7.6, 0.22, 39.6, EAST, z, { collide: false });
  b.sign("NOODLES", "#ffb340", 2.3, 8, -39.7, WEST + 5.2, 0, Math.PI / 2, { vertical: true, frame: true });
  const kira = b.sign("KIRA", "#b45bff", 2.6, 6.8, 15.4, 4.6, 20.3, Math.PI, { vertical: true, frame: true });
  b.sign("HOLD THE LINE", "#00ffa8", 11, 2.1, 3.4, 3.6, 20.3, Math.PI, { frame: true });
  for (const x of [-1.6, 8.4]) b.box(steel, 0.18, 3, 0.18, x, 0, 20.1, { collide: false });
  b.point(0x00d8ff, 120, 34, -3, NORTH + 5, -34, 1.7);
  const voltL = b.point(0xff2ea6, 140, 36, 36, EAST + 4.6, -4, 1.7);
  b.point(0xffa040, 90, 28, -36.5, WEST + 4.4, 1, 1.7);
  b.point(0x9a4bff, 85, 30, 13.6, 4.4, 17.4, 1.7);
  b.point(0x18ffb0, 50, 24, 3, 3.6, 17.4, 1.7);
  b.point(0xc8dcff, 40, 28, 0, 7, 1, 1.5);

  // String lights across the gaps
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb265).multiplyScalar(2.6) }), 90), im = new THREE.Matrix4();
  let bi = 0;
  const lights = (a: THREE.Vector3, c: THREE.Vector3, sag: number, n: number) => {
    let prev = a.clone();
    for (let i = 1; i <= n; i++) { const k = i / n, q = a.clone().lerp(c, k); q.y -= Math.sin(k * Math.PI) * sag; b.strut(steel, [prev.x, prev.y, prev.z], [q.x, q.y, q.z], 0.013, 4); if (i < n) bulbs.setMatrixAt(bi++, im.makeTranslation(q.x, q.y - 0.12, q.z)); prev = q; }
  };
  lights(new THREE.Vector3(-17.6, 4.6, -15.6), new THREE.Vector3(-24.4, 6.2, 17.4), 1.4, 22); lights(new THREE.Vector3(17.6, 4.6, -15.6), new THREE.Vector3(24.4, 5.6, 15.4), 1.4, 22); lights(new THREE.Vector3(-17.6, 4.6, -15.6), new THREE.Vector3(17.6, 4.6, -15.6), 1.2, 24);
  for (const [x, y, z, t] of [[-17.6, 0, -15.6, 4.6], [17.6, 0, -15.6, 4.6], [-24.4, WEST, 17.4, 6.2], [24.4, EAST, 15.4, 5.6]]) b.strut(steel, [x, y, z], [x, t, z], 0.05);
  bulbs.count = bi;
  scene.add(bulbs);

  // --- small debris ------------------------------------------------------------------
  const areas = roofs.map(({ r, y }) => ({ ...r, y }));
  b.pebbles(620, areas, [0x7a8090, 0x50586a, 0x9a9aa8], 0.03);
  b.litter(130, areas, [0xc8c8d8, 0xd8a0b8, 0x88b8c8, 0x8a8078]);
  b.grass(70, areas, [0x4a7a58, 0x3a6a5a], 0.22);

  // --- the city below and beyond ----------------------------------------------------------
  const r = b.rnd, edge = [cyan, pink, amber];
  const street = new THREE.Mesh(new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0a0a14, roughness: 0.3, metalness: 0.4 }));
  street.position.y = -44;
  scene.add(street);
  for (const [x, z, w, d] of [[-21, 0, 0.5, 200], [21, 0, 0.5, 200], [0, -19, 200, 0.5], [0, 24, 200, 0.5]]) { b.box(amber, w, 0.1, d, x - 1, -43.9, z - 1, { collide: false }); b.box(red, w, 0.1, d, x + 1, -43.9, z + 1, { collide: false }); }
  for (let ring = 0; ring < 3; ring++) {
    const n = [22, 26, 30][ring];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.12, d = [72, 112, 168][ring] + r() * [18, 30, 50][ring], w = 11 + r() * 15, dp = 11 + r() * 15, h = [10, 34, 58][ring] + r() * r() * [48, 74, 110][ring];
      const x = Math.cos(a) * d, z = -9 + Math.sin(a) * d, ry = -a + (r() - 0.5) * 0.4;
      b.box(face, w, h + 60, dp, x, -60, z, { ry, collide: false, ao: false });
      if (r() < 0.5) b.box(face, w * 0.62, h * 0.3, dp * 0.62, x, h, z, { ry, collide: false, ao: false });
      if (r() < 0.55) b.box(edge[Math.floor(r() * 3)], w + 0.3, 0.35, dp + 0.3, x, h - 1 - r() * 6, z, { ry, collide: false });
      if (r() < 0.35) { b.box(steel, 0.5, 9, 0.5, x, h, z, { collide: false }); b.box(red, 0.6, 0.6, 0.6, x, h + 9, z, { collide: false }); }
    }
  }
  const ads: [string, string, number, number, number, number, number][] = [["NOVA", "#00e5ff", 54, 20, -46, 18, 7], ["SYNTH", "#ff2ea6", -60, 24, -36, 20, 7.5], ["ARENA 7", "#ffb340", -14, 32, -80, 28, 9], ["ZERO", "#7dff5a", 58, 22, 40, 18, 8], ["HALO", "#b45bff", -56, 20, 38, 18, 7]];
  for (const [t, c, x, y, z, w, h] of ads) b.sign(t, c, w, h, x, y, z, Math.atan2(-x, -z - 9), { power: 1.2, frame: true });
  const lanes: { m: THREE.InstancedMesh; r: number; y: number; v: number; off: number[] }[] = [];
  for (let l = 0; l < 5; l++) {
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.4, 0.9), new THREE.MeshBasicMaterial({ color: new THREE.Color(l % 2 ? 0xff5a3a : 0xbfe8ff).multiplyScalar(2.6) }), 24);
    m.frustumCulled = false;
    scene.add(m);
    lanes.push({ m, r: 60 + l * 15, y: [-24, 11, 20, -14, 38][l], v: (l % 2 ? -1 : 1) * (0.055 + 0.02 * r()), off: Array.from({ length: 24 }, () => r() * 6.283) });
  }
  const beams = [[-66, -80], [82, -66], [44, 90]].map(([x, z]) => b.shaft(0x6f9bff, 0.6, 7, 130, x, 0, z, 0.1));
  beams.forEach((m) => m.geometry.rotateX(Math.PI));

  b.steam(-12.6, 1.6, -9.4, 0x8fa8d8, 0.2, 2.6, 4); b.steam(16.4, 2.1, 1.4, 0xd88fc0, 0.22, 2.4, 4.5); b.steam(-35.6, WEST + 1.6, -2.6, 0x9fb8e0, 0.18, 2.4, 3.6); b.steam(-15.6, 2, 18.2, 0x9fb8e0, 0.2, 2, 4);
  b.mist(9, 0x5a48a8, 0.13, 120, -7, 40);
  b.field(1500, [46, 24, 46], [-1.6, -25, 0.8], 0x9fc4ff, 0.3, { streak: 0.55, floor: -30 });

  const tmp = new THREE.Object3D();
  b.updaters.push((t, dt) => {
    for (const f of fans) f.rotation.z += dt * 9;
    beacons.forEach((m, i) => { const k = Math.pow(Math.max(0, Math.sin(t * 2.4 - (i / 14) * Math.PI * 2)), 6); (m.material as THREE.MeshBasicMaterial).color.setRGB(0.05 + 0.3 * k, 0.9 + 3 * k, 1.1 + 3.4 * k); });
    (beacon.material as THREE.MeshBasicMaterial).color.setRGB(Math.sin(t * 3.4) > 0.3 ? 7 : 0.4, 0.05, 0.03);
    const v = Math.sin(t * 39.7) > 0.96 || Math.sin(t * 1.3) > 0.985 ? 0.25 : 1;
    volt(v);
    voltL.intensity = 140 * v;
    inb(0.92 + Math.sin(t * 2.1) * 0.08);
    kira(Math.sin(t * 27) > 0.97 ? 0.4 : 1);
    for (const l of lanes) {
      l.off.forEach((o, i) => { const a = o + t * l.v; tmp.position.set(Math.cos(a) * l.r, l.y + Math.sin(o * 9) * 2.5, -9 + Math.sin(a) * l.r); tmp.rotation.y = -a + Math.PI / 2; tmp.updateMatrix(); l.m.setMatrixAt(i, tmp.matrix); });
      l.m.instanceMatrix.needsUpdate = true;
    }
    beams.forEach((m, i) => { m.rotation.x = Math.sin(t * 0.23 + i * 2) * 0.4; m.rotation.z = Math.cos(t * 0.19 + i) * 0.4; });
  });
  b.decal(signTexture("07", "#e9edf5", { glow: false, w: 512, h: 512 }), 3.6, 3.6, -13.6, 0.013, 6, 0, 0.4, true);

  b.finish();
  return {
    world: b.world, spawn: new THREE.Vector3(5, 0, 15.6), spawnYaw: 0.1, gates: b.gates,
    pads: [[0, 1.5, 0], [-33, 8, WEST], [32, 1.4, EAST + 0.1], [2, -30, NORTH], [-14.6, -4, 0], [14.8, 15, 0]].map(([x, z, y]) => new THREE.Vector3(x, y, z)),
    update: (t, dt, cam) => b.updaters.forEach((f) => f(t, dt, cam)),
    sun: moon, exposure: 1.12, envIntensity: 0.75, bloom: 0.4,
    grade: { lift: new THREE.Color(0.012, 0.004, 0.03), gain: new THREE.Color(1, 0.98, 1.06), sat: 1.1 },
    viewLight: { color: 0x9fc8ff, intensity: 1.5 }, dust: 0x9aa4c0,
  };
}
