import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { BuiltMap } from "./maps/builder";
import type { Quality } from "./storage";

/** Draws the first-person weapon over the world with a fresh depth buffer so it never clips into walls. */
class WeaponPass extends Pass {
  constructor(private s: THREE.Scene, private c: THREE.Camera) {
    super();
    this.needsSwap = false;
  }
  render(r: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const old = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.renderToScreen ? null : read);
    r.clearDepth();
    r.render(this.s, this.c);
    r.autoClear = old;
  }
}

const Grade = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, lift: { value: new THREE.Color(0, 0, 0) }, gain: { value: new THREE.Color(1, 1, 1) }, sat: { value: 1 },
    hurt: { value: 0 }, ca: { value: 0 }, low: { value: 0 },
  },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time,sat,hurt,ca,low; uniform vec3 lift,gain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453); }
    void main(){ vec2 q=vUv-.5; float r=dot(q,q); vec2 o=q*r*ca;
      vec3 c=vec3(texture2D(tDiffuse,vUv+o).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv-o).b);
      c=c*gain+lift*(1.-c); float l=dot(c,vec3(.299,.587,.114)); c=mix(vec3(l),c,sat*(1.-low*.55));
      c=mix(c,c*c*(3.-2.*c),.22); c*=1.-smoothstep(.2,.68,r)*.5;
      c=mix(c,vec3(.62,.02,.02),clamp(smoothstep(.1,.5,r)*(hurt+low*.4),0.,.75));
      c+=(h(vUv*937.)-.5)*.022; gl_FragColor=vec4(c,1.); }`,
};

export class Renderer {
  r: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private grade: ShaderPass | null = null;
  private target: THREE.WebGLRenderTarget | null = null;
  private quality: Quality = "medium";
  private scale = 1;
  private slow = 0;
  private fast = 0;
  private frame = 0;
  private w = 1;
  private h = 1;

  constructor(private host: HTMLElement, private scene: THREE.Scene, private cam: THREE.PerspectiveCamera, private weapon: THREE.Scene, private weaponCam: THREE.PerspectiveCamera, private map: BuiltMap) {
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = map.exposure;
    this.r.domElement.style.cssText = "display:block;width:100%;height:100%";
    host.appendChild(this.r.domElement);
  }

  /** Capture the finished arena into a reflection map so wet floors and metal mirror the real scene. */
  bakeEnvironment(at: THREE.Vector3) {
    const p = new THREE.PMREMGenerator(this.r), old = this.r.toneMapping;
    this.scene.environment = null;
    const rt = p.fromScene(this.scene, 0.01, 0.1, 500, { size: 256, position: at });
    this.r.toneMapping = old;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = this.map.envIntensity;
    p.dispose();
    return rt.texture;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.scale = 1;
    const sun = this.map.sun, size = { low: 1024, medium: 2048, high: 4096 }[q];
    sun.castShadow = true;
    sun.shadow.mapSize.set(size, size);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    const c = sun.shadow.camera;
    c.left = c.bottom = -47;
    c.right = c.top = 47;
    c.near = 1;
    c.far = 170;
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = q === "low" ? 0.09 : 0.05;
    sun.shadow.radius = q === "high" ? 2.5 : 1.6;
    this.r.shadowMap.autoUpdate = q !== "low";
    this.r.shadowMap.needsUpdate = true;
    this.build();
    this.resize();
  }

  private build() {
    this.composer?.passes.forEach((p) => p.dispose());
    this.composer?.dispose();
    this.target?.dispose();
    this.composer = this.grade = this.target = null;
    if (this.quality === "low") return;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.quality === "high" ? 4 : 2 });
    const c = (this.composer = new EffectComposer(this.r, this.target));
    c.addPass(new RenderPass(this.scene, this.cam));
    if (this.quality === "high") {
      const ao = new GTAOPass(this.scene, this.cam, 4, 4);
      ao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: 12, distanceFallOff: 1, screenSpaceRadius: false });
      ao.blendIntensity = 0.95;
      // Only opaque surfaces should occlude: skip glows, mist, signs and particles.
      const hidden: THREE.Object3D[] = [], run = ao.render.bind(ao);
      const solid = (o: THREE.Object3D) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        return !m || !(m.transparent || m.userData.ghost || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite || m instanceof THREE.ShaderMaterial);
      };
      ao.render = (...a: Parameters<typeof run>) => {
        this.scene.traverseVisible((o) => { if (!solid(o)) hidden.push(o); });
        for (const o of hidden) o.visible = false;
        run(...a);
        for (const o of hidden) o.visible = true;
        hidden.length = 0;
      };
      c.addPass(ao);
    }
    c.addPass(new WeaponPass(this.weapon, this.weaponCam));
    c.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), this.map.bloom, 0.55, 1));
    c.addPass(new OutputPass());
    this.grade = new ShaderPass(Grade);
    const u = this.grade.uniforms;
    u.lift.value = this.map.grade.lift;
    u.gain.value = this.map.grade.gain;
    u.sat.value = this.map.grade.sat;
    c.addPass(this.grade);
  }

  resize() {
    this.w = Math.max(1, this.host.clientWidth);
    this.h = Math.max(1, this.host.clientHeight);
    const cap = { low: 0.85, medium: 1.25, high: 1.75 }[this.quality], pr = Math.min(window.devicePixelRatio, cap) * this.scale;
    this.r.setPixelRatio(pr);
    this.r.setSize(this.w, this.h, false);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(this.w, this.h);
    this.cam.aspect = this.weaponCam.aspect = this.w / this.h;
    this.cam.updateProjectionMatrix();
    this.weaponCam.updateProjectionMatrix();
    return this.h * pr;
  }

  /** Drops internal resolution when the frame rate sags, and restores it once there is headroom. */
  adapt(dt: number) {
    if (dt > 0.2) return false;
    this.slow = dt > 1 / 42 ? this.slow + dt : Math.max(0, this.slow - dt * 0.7);
    this.fast = dt < 1 / 57 ? this.fast + dt : 0;
    if (this.slow > 1.4 && this.scale > 0.55) { this.scale = Math.max(0.55, this.scale - 0.12); this.slow = 0; return true; }
    if (this.fast > 14 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.12); this.fast = 0; return true; }
    return false;
  }

  render(t: number, hurt: number, ca: number, low: number) {
    if (!this.r.shadowMap.autoUpdate && this.frame++ % 2 === 0) this.r.shadowMap.needsUpdate = true;
    if (this.composer && this.grade) {
      const u = this.grade.uniforms;
      u.time.value = t % 10;
      u.hurt.value = hurt;
      u.ca.value = ca;
      u.low.value = low;
      this.composer.render();
    } else {
      this.r.autoClear = true;
      this.r.render(this.scene, this.cam);
      this.r.autoClear = false;
      this.r.clearDepth();
      this.r.render(this.weapon, this.weaponCam);
      this.r.autoClear = true;
    }
  }
  dispose() {
    this.composer?.passes.forEach((p) => p.dispose());
    this.composer?.dispose();
    this.target?.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
    this.r.domElement.remove();
  }
}
