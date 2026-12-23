import * as THREE from "three";

export type TexName = "concrete" | "sand" | "rock" | "corrugated" | "wood" | "metal" | "facade" | "scales" | "flesh";
export interface Surface { map: THREE.Texture; normal: THREE.Texture; rough: THREE.Texture }

const cache = new Map<TexName, Surface>();
const FALLBACK: Record<TexName, string> = {
  concrete: "#55585a", sand: "#c98f55", rock: "#9a4a28", corrugated: "#6d7c80", wood: "#7a5030",
  metal: "#6a6f76", facade: "#0a0c12", scales: "#777777", flesh: "#8f8a80",
};

function canvas(size: number, h = size) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = h;
  return { c, g: c.getContext("2d", { willReadFrequently: true })! };
}
function finish(c: HTMLCanvasElement, srgb: boolean) {
  const t = new THREE.CanvasTexture(c);
  // Mirroring hides any seam left in the photographic source.
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

async function loadImage(url: string): Promise<HTMLImageElement | null> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

/** Loads an albedo photo and derives matching normal and roughness maps from it. */
async function load(name: TexName): Promise<Surface> {
  const hit = cache.get(name);
  if (hit) return hit;
  const img = await loadImage(`/images/tex/${name}.jpg`);
  const { c, g } = canvas(1024);
  if (img) g.drawImage(img, 0, 0, 1024, 1024);
  else {
    g.fillStyle = FALLBACK[name];
    g.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${Math.random() > 0.5 ? "255,255,255" : "0,0,0"},${Math.random() * 0.08})`;
      g.fillRect(Math.random() * 1024, Math.random() * 1024, 3, 3);
    }
  }
  const N = 512;
  const small = canvas(N);
  small.g.drawImage(c, 0, 0, N, N);
  const src = small.g.getImageData(0, 0, N, N);
  const lum = new Float32Array(N * N);
  let avg = 0;
  for (let i = 0; i < N * N; i++) {
    lum[i] = (src.data[i * 4] * 0.3 + src.data[i * 4 + 1] * 0.59 + src.data[i * 4 + 2] * 0.11) / 255;
    avg += lum[i];
  }
  avg /= N * N;
  const strength = { concrete: 2.2, sand: 3, rock: 5, corrugated: 3.2, wood: 3.4, metal: 3, facade: 0.8, scales: 5, flesh: 3 }[name];
  const nm = canvas(N), rm = canvas(N);
  const nd = nm.g.createImageData(N, N), rd = rm.g.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const l = lum[y * N + ((x + N - 1) % N)], r = lum[y * N + ((x + 1) % N)];
      const u = lum[((y + N - 1) % N) * N + x], d = lum[((y + 1) % N) * N + x];
      const nx = (l - r) * strength, ny = (d - u) * strength, len = Math.hypot(nx, ny, 1);
      nd.data[i * 4] = (nx / len) * 127 + 128;
      nd.data[i * 4 + 1] = (ny / len) * 127 + 128;
      nd.data[i * 4 + 2] = (1 / len) * 127 + 128;
      nd.data[i * 4 + 3] = 255;
      const rough = THREE.MathUtils.clamp(0.8 - (lum[i] - avg) * 0.9, 0.3, 1) * 255;
      rd.data[i * 4] = rd.data[i * 4 + 1] = rd.data[i * 4 + 2] = rough;
      rd.data[i * 4 + 3] = 255;
    }
  nm.g.putImageData(nd, 0, 0);
  rm.g.putImageData(rd, 0, 0);
  const s = { map: finish(c, true), normal: finish(nm.c, false), rough: finish(rm.c, false) };
  cache.set(name, s);
  return s;
}

export async function loadSurfaces(names: TexName[], progress: (f: number) => void) {
  let done = 0;
  await Promise.all(names.map((n) => load(n).then(() => progress(++done / names.length))));
}
export const surface = (n: TexName) => cache.get(n)!;

export interface MatOpt {
  color?: THREE.ColorRepresentation;
  rough?: number;
  metal?: number;
  bump?: number;
  vertexColors?: boolean;
  env?: number;
  side?: THREE.Side;
}
export function surfaceMat(n: TexName, o: MatOpt = {}) {
  const s = surface(n);
  const m = new THREE.MeshStandardMaterial({
    map: s.map, normalMap: s.normal, roughnessMap: s.rough,
    color: o.color ?? 0xffffff, roughness: o.rough ?? 1, metalness: o.metal ?? 0,
    vertexColors: o.vertexColors ?? false, side: o.side ?? THREE.FrontSide,
  });
  m.normalScale.setScalar(o.bump ?? 1);
  m.envMapIntensity = o.env ?? 1;
  return m;
}

/** Adds soft fill and a rim highlight so characters stay readable when backlit. */
export function characterLight(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", `
      float rimK = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.6);
      outgoingLight += diffuseColor.rgb * (.2 + .95 * rimK) + vec3(.05) * rimK;
      #include <opaque_fragment>`);
  };
  return m;
}

/** Roughness with glossy puddles. Used unmirrored, tiled a few times over the deck. */
export function puddleRoughness(seed = 7, dry = 0.72, coverage = 0.5) {
  const N = 512, { c, g } = canvas(N);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const v = Math.round(dry * 255);
  g.fillStyle = `rgb(${v},${v},${v})`;
  g.fillRect(0, 0, N, N);
  g.filter = "blur(7px)";
  const blobs = Math.round(50 * coverage);
  for (let i = 0; i < blobs; i++) {
    const x = rnd() * N, y = rnd() * N, r = 16 + rnd() * 52, e = 0.35 + rnd() * 0.6, a = rnd() * 3;
    g.fillStyle = `rgba(14,14,14,${0.75 + rnd() * 0.25})`;
    for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) {
      g.beginPath();
      g.ellipse(x + ox, y + oy, r, r * e, a, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.filter = "none";
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export interface SignOpt { w?: number; h?: number; font?: string; sub?: string; bg?: string; frame?: boolean; vertical?: boolean; glow?: boolean }
export function signTexture(text: string, color: string, o: SignOpt = {}) {
  const w = o.w ?? 512, h = o.h ?? 256, { c, g } = canvas(w, h);
  if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, w, h); }
  if (o.frame) {
    g.strokeStyle = color;
    g.lineWidth = 7;
    g.shadowColor = color;
    g.shadowBlur = 24;
    g.strokeRect(16, 16, w - 32, h - 32);
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  const chars = o.vertical ? [...text] : [text];
  let size = o.vertical ? Math.min(w * 0.72, (h * 0.86) / chars.length) : h * (o.sub ? 0.46 : 0.62);
  const face = o.font ?? "'Black Ops One', 'Arial Black', sans-serif";
  g.font = `${size}px ${face}`;
  if (!o.vertical) {
    const m = g.measureText(text).width;
    if (m > w * 0.84) { size *= (w * 0.84) / m; g.font = `${size}px ${face}`; }
  }
  const draw = (fill: string, blur: number) => {
    g.shadowColor = color;
    g.shadowBlur = blur;
    g.fillStyle = fill;
    chars.forEach((ch, i) => {
      const y = o.vertical ? h / 2 + (i - (chars.length - 1) / 2) * size * 1.04 : h * (o.sub ? 0.4 : 0.52);
      g.fillText(ch, w / 2, y);
    });
  };
  if (o.glow !== false) { draw(color, 46); draw(color, 20); draw("#ffffff", 8); } else draw(color, 0);
  if (o.sub) {
    g.font = `${h * 0.16}px 'Share Tech Mono', monospace`;
    g.shadowBlur = o.glow !== false ? 14 : 0;
    g.fillStyle = color;
    g.fillText(o.sub, w / 2, h * 0.78);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Diagonal hazard stripes. */
export function hazardTexture() {
  const { c, g } = canvas(128);
  g.fillStyle = "#c99a1a";
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#15140f";
  for (let i = -1; i < 3; i++) {
    g.beginPath();
    g.moveTo(i * 64, 128); g.lineTo(i * 64 + 32, 128); g.lineTo(i * 64 + 160, 0); g.lineTo(i * 64 + 128, 0);
    g.fill();
  }
  g.globalAlpha = 0.25;
  for (let i = 0; i < 160; i++) g.fillRect(Math.random() * 128, Math.random() * 128, Math.random() * 7, 2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let glow: THREE.Texture | null = null;
export function glowTexture() {
  if (glow) return glow;
  const { c, g } = canvas(128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,255,255,.55)");
  r.addColorStop(0.6, "rgba(255,255,255,.12)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return (glow = new THREE.CanvasTexture(c));
}
let smoke: THREE.Texture | null = null;
export function smokeTexture() {
  if (smoke) return smoke;
  const { c, g } = canvas(256);
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2, d = Math.random() * 66, r = 24 + Math.random() * 42;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,.13)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
  }
  return (smoke = new THREE.CanvasTexture(c));
}
let flash: THREE.Texture | null = null;
export function flashTexture() {
  if (flash) return flash;
  const { c, g } = canvas(256);
  g.translate(128, 128);
  for (let i = 0; i < 9; i++) {
    g.rotate((Math.PI * 2) / 9 + (Math.random() - 0.5) * 0.3);
    const len = 60 + Math.random() * 62;
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, "rgba(255,255,255,.95)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -11); g.lineTo(len, 0); g.lineTo(0, 11);
    g.fill();
  }
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 52);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(-128, -128, 256, 256);
  return (flash = new THREE.CanvasTexture(c));
}
let hole: THREE.Texture | null = null;
export function holeTexture() {
  if (hole) return hole;
  const { c, g } = canvas(64);
  const r = g.createRadialGradient(32, 32, 1, 32, 32, 30);
  r.addColorStop(0, "rgba(0,0,0,1)");
  r.addColorStop(0.2, "rgba(6,5,4,.95)");
  r.addColorStop(0.35, "rgba(40,36,32,.55)");
  r.addColorStop(1, "rgba(20,18,16,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return (hole = new THREE.CanvasTexture(c));
}

let fabric: THREE.Texture | null = null;
/** Twill weave normal map for clothing. */
export function fabricNormal() {
  if (fabric) return fabric;
  const N = 128, { c, g } = canvas(N), d = g.createImageData(N, N);
  const h = (x: number, y: number) => {
    const u = ((x + N) % N) / 8, v = ((y + N) % N) / 8, warp = (Math.floor(u) + Math.floor(v)) % 4 < 2;
    const a = Math.abs((u % 1) - 0.5), b = Math.abs((v % 1) - 0.5);
    return warp ? 1 - a * 1.7 : 0.85 - b * 1.7;
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const nx = (h(x - 1, y) - h(x + 1, y)) * 1.5, ny = (h(x, y + 1) - h(x, y - 1)) * 1.5, l = Math.hypot(nx, ny, 1), i = (y * N + x) * 4;
      d.data[i] = (nx / l) * 127 + 128;
      d.data[i + 1] = (ny / l) * 127 + 128;
      d.data[i + 2] = (1 / l) * 127 + 128;
      d.data[i + 3] = 255;
    }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(9, 9);
  t.anisotropy = 4;
  return (fabric = t);
}

export interface GroundOpt { tile: number; second?: TexName; tile2?: number; color?: THREE.ColorRepresentation; bump?: number; depth?: number; rough?: number; puddles?: THREE.Texture; puddleTile?: number; env?: number; metal?: number }
/**
 * Layered floor. Projects from world space, blends two surfaces by noise, breaks up tiling with a
 * second rotated sample, and offsets the lookup by height so cracks and stones read as having depth.
 */
export function groundMat(n: TexName, o: GroundOpt) {
  const a = surface(n), b = surface(o.second ?? n);
  const m = new THREE.MeshStandardMaterial({ map: a.map, normalMap: a.normal, roughnessMap: a.rough, color: o.color ?? 0xffffff, roughness: o.rough ?? 1, metalness: o.metal ?? 0 });
  m.normalScale.setScalar(o.bump ?? 1);
  m.envMapIntensity = o.env ?? 1;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { mapB: { value: b.map }, nrmB: { value: b.normal }, puddle: { value: o.puddles ?? a.rough }, gP: { value: new THREE.Vector4(1 / o.tile, 1 / (o.tile2 ?? o.tile * 1.7), o.depth ?? 0.03, o.puddles ? 1 / (o.puddleTile ?? 18) : 0) } });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vGW;").replace("#include <fog_vertex>", "#include <fog_vertex>\nvGW=(modelMatrix*vec4(transformed,1.)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vGW; uniform sampler2D mapB,nrmB,puddle; uniform vec4 gP;
        float gh(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
        float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}
        const mat2 gR=mat2(.8,.6,-.6,.8);`)
      .replace("#include <map_fragment>", `
        vec3 gV=normalize(cameraPosition-vGW); vec2 gUv=vGW.xz*gP.x; vec2 gU2=gR*vGW.xz*gP.y;
        float gHt=dot(texture2D(map,gUv).rgb,vec3(.33)); gUv+=gV.xz/max(gV.y,.32)*(gHt-.45)*gP.z*gP.x*-2.;
        float gBig=gn(vGW.xz*.07)*.65+gn(vGW.xz*.21+7.)*.35; float gFine=gn(vGW.xz*1.3);
        float gMix=smoothstep(.42,.62,gBig+(gFine-.5)*.22+(gHt-.45)*.35);
        vec3 cA=mix(texture2D(map,gUv).rgb,texture2D(map,gR*gUv*.37+.31).rgb,.32); vec3 cB=texture2D(mapB,gU2).rgb;
        diffuseColor.rgb*=mix(cA,cB,gMix*.75)*(.78+.44*gn(vGW.xz*.045+3.));`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor=roughness*clamp(mix(texture2D(roughnessMap,gUv).g,1.,gMix*.3),.2,1.);
        float gWet=gP.w>0.?1.-smoothstep(.12,.5,texture2D(puddle,vGW.xz*gP.w).g):0.; roughnessFactor=mix(roughnessFactor,.05,gWet); diffuseColor.rgb*=1.-gWet*.45;`)
      .replace("#include <normal_fragment_maps>", `
        vec3 gA=texture2D(normalMap,gUv).xyz*2.-1.; vec3 gB=texture2D(nrmB,gU2).xyz*2.-1.; vec2 gXY=mix(gA.xy,gB.xy,gMix*.75)*normalScale*(1.-gWet);
        vec3 gN=inverseTransformDirection(normal,viewMatrix); gN=normalize(gN+vec3(gXY.x,0.,-gXY.y)); normal=normalize((viewMatrix*vec4(gN,0.)).xyz);`);
  };
  return m;
}
