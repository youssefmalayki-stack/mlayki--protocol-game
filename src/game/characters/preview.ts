import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { HEROES, type HeroId, type WeaponId } from "../config";
import { loadSurfaces } from "../textures";
import { Avatar } from "./avatar";

/** Turntable used by the character select screen. */
export class Preview {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(27, 1, 0.1, 30);
  private av: Avatar | null = null;
  private rim = new THREE.DirectionalLight(0xffffff, 5);
  private disc: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private raf = 0;
  private last = 0;
  private t = 0;
  private yaw = 0.45;
  private spin = 0;
  private drag = false;
  private dead = false;
  private want: { hero: HeroId; weapon: WeaponId } | null = null;
  private ready = false;
  private ro: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, onReady: () => void) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.05;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    const pm = new THREE.PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pm.dispose();
    const key = new THREE.DirectionalLight(0xfff0e0, 3);
    key.position.set(1.6, 3.4, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.4, bottom: -0.5, near: 0.5, far: 9 });
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    this.rim.position.set(-2.4, 2.2, -2.6);
    this.scene.add(key, this.rim, new THREE.HemisphereLight(0x9ab0d8, 0x2a2430, 0.7));
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1.4, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.5 }));
    ground.receiveShadow = true;
    this.disc = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.635, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }));
    this.disc.position.y = 0.002;
    this.scene.add(ground, this.disc);
    canvas.addEventListener("pointerdown", this.down);
    window.addEventListener("pointermove", this.move);
    window.addEventListener("pointerup", this.up);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    void loadSurfaces(["metal", "flesh", "wood"], () => undefined).then(() => {
      if (this.dead) return;
      this.ready = true;
      if (this.want) this.build();
      onReady();
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.loop);
    });
  }
  show(hero: HeroId, weapon: WeaponId) {
    this.want = { hero, weapon };
    if (this.ready) this.build();
  }
  private build() {
    const w = this.want!, h = HEROES.find((x) => x.id === w.hero)!;
    if (this.av?.hero !== w.hero) {
      this.av?.dispose();
      this.av = new Avatar(w.hero);
      this.av.addTo(this.scene);
      this.rim.color.set(h.color).lerp(new THREE.Color(0xffffff), 0.35);
      this.disc.material.color.set(h.color).multiplyScalar(1.6);
      for (let i = 0; i < 20; i++) this.pose(0.05);
    }
    this.pose(0.016);
  }
  private pose(dt: number) {
    // yaw is the facing of the body; adding PI turns the figure toward the camera
    this.av?.update({ dt, t: this.t, pos: _p, yaw: this.yaw + Math.PI, pitch: -0.12, vel: _v, grounded: true, crouch: 0, prone: 0, slide: 0, sprint: false, ads: 0, dash: 0, kick: 0, dead: 0, cast: null, castU: 0, weapon: this.want!.weapon }, null);
  }
  private down = (e: PointerEvent) => { this.drag = true; this.spin = 0; this.canvas.setPointerCapture(e.pointerId); };
  private move = (e: PointerEvent) => { if (this.drag) { this.yaw += e.movementX * 0.01; this.spin = e.movementX * 0.35; } };
  private up = () => { this.drag = false; };
  private resize() {
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight);
    this.r.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    const dist = Math.max(4.3, 2.35 / this.cam.aspect);
    this.cam.position.set(0, 1.12, dist);
    this.cam.lookAt(0, 0.98, 0);
    this.cam.updateProjectionMatrix();
  }
  private loop = () => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const n = performance.now(), dt = Math.min(0.05, (n - this.last) / 1000);
    this.last = n;
    this.render(dt);
  };
  render(dt: number) {
    this.t += dt;
    if (!this.drag) { this.yaw += this.spin * dt; this.spin *= Math.max(0, 1 - 2.5 * dt); }
    if (this.av) this.pose(dt);
    this.r.render(this.scene, this.cam);
  }
  /** Test hook. */
  view(yaw: number, y: number, dist: number, fov = 27) { this.yaw = yaw; this.spin = 0; this.cam.fov = fov; this.cam.position.set(0, y, dist); this.cam.lookAt(0, y, 0); this.cam.updateProjectionMatrix(); }
  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.canvas.removeEventListener("pointerdown", this.down);
    window.removeEventListener("pointermove", this.move);
    window.removeEventListener("pointerup", this.up);
    this.av?.dispose();
    this.scene.environment?.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
  }
}
const _p = new THREE.Vector3(), _v = new THREE.Vector3();
