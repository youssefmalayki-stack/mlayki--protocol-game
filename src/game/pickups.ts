import * as THREE from "three";
import { PICKUPS, type PickupId } from "./config";
import { Shape } from "./parts";
import { glowTexture, surfaceMat } from "./textures";

export interface Pickup { id: PickupId; pos: THREE.Vector3; root: THREE.Group; life: number; age: number; pad: boolean; model: THREE.Object3D; /** shared id in online matches */ nid: number }

const geoCache = new Map<PickupId, Map<string, THREE.BufferGeometry>>();
function shape(id: PickupId) {
  const hit = geoCache.get(id);
  if (hit) return hit;
  const s = new Shape(2.5), d = 0x2a2e36, l = 0xd8dce4;
  if (id === "health") s.box("m", l, 0.52, 0.36, 0.2, 0, 0, 0, [0, 0, 0], 0.05).box("m", d, 0.54, 0.05, 0.22, 0, -0.1, 0).torus("m", d, 0.09, 0.018, 0, 0.2, 0, [0, 0, 0], Math.PI).box("e", 0xffffff, 0.22, 0.07, 0.215, 0, 0.02, 0, [0, 0, 0], 0.01).box("e", 0xffffff, 0.07, 0.22, 0.215, 0, 0.02, 0, [0, 0, 0], 0.01);
  else if (id === "shield") {
    s.cyl("m", d, 0.17, 0.17, 0.07, 0, 0.24, 0, "y", 6).cyl("m", d, 0.17, 0.17, 0.07, 0, -0.24, 0, "y", 6).cyl("e", 0xffffff, 0.11, 0.11, 0.42, 0, 0, 0, "y", 12);
    for (let i = 0; i < 3; i++) s.box("m", l, 0.035, 0.44, 0.05, Math.cos(i * 2.094) * 0.14, 0, Math.sin(i * 2.094) * 0.14, [0, -i * 2.094, 0]);
  } else if (id === "ammo") {
    s.box("m", 0x5a6238, 0.56, 0.32, 0.32, 0, 0, 0, [0, 0, 0], 0.03).box("m", d, 0.58, 0.05, 0.34, 0, 0.13, 0).box("e", 0xffffff, 0.4, 0.035, 0.335, 0, -0.03, 0, [0, 0, 0], 0.005);
    for (let i = 0; i < 5; i++) s.cyl("m", 0xd8a850, 0.03, 0.03, 0.16, -0.18 + i * 0.09, 0.22, 0, "y", 10).add(new THREE.ConeGeometry(0.03, 0.08, 10), "m", 0xb0703a, [-0.18 + i * 0.09, 0.34, 0]);
  } else if (id === "rapid") {
    for (let i = 0; i < 3; i++) s.add(new THREE.ConeGeometry(0.17, 0.2, 4), "e", 0xffffff, [0, -0.2 + i * 0.2, 0]);
    s.torus("m", l, 0.32, 0.028).torus("m", d, 0.36, 0.018, 0, 0, 0, [Math.PI / 2, 0, 0]);
  } else if (id === "speed") {
    s.box("e", 0xffffff, 0.1, 0.34, 0.07, 0.05, 0.13, 0, [0, 0, -0.45], 0.01).box("e", 0xffffff, 0.24, 0.08, 0.07, 0, 0, 0, [0, 0, 0.2], 0.01).box("e", 0xffffff, 0.1, 0.34, 0.07, -0.05, -0.13, 0, [0, 0, -0.45], 0.01);
    s.torus("m", l, 0.35, 0.028).torus("m", d, 0.31, 0.018, 0, 0, 0, [0, Math.PI / 2, 0]);
  } else {
    s.add(new THREE.OctahedronGeometry(0.2), "e", 0xffffff).torus("m", l, 0.33, 0.026).torus("m", l, 0.33, 0.026, 0, 0, 0, [0, Math.PI / 2, 0]).torus("m", d, 0.33, 0.026, 0, 0, 0, [Math.PI / 2, 0, 0]);
  }
  const g = s.bake();
  geoCache.set(id, g);
  return g;
}

export class Pickups {
  list: Pickup[] = [];
  private scene: THREE.Scene;
  private metal: THREE.MeshStandardMaterial;
  private ring = new THREE.RingGeometry(0.42, 0.5, 32).rotateX(-Math.PI / 2);
  private beam: THREE.CylinderGeometry;
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.metal = surfaceMat("metal", { vertexColors: true, metal: 0.6, rough: 0.7, bump: 0.6, color: new THREE.Color(1.5, 1.5, 1.5) });
    this.beam = new THREE.CylinderGeometry(0.2, 0.34, 2.6, 16, 1, true).translate(0, 1.3, 0);
  }
  spawn(id: PickupId, at: THREE.Vector3, pad: boolean): Pickup {
    const c = new THREE.Color(PICKUPS[id].color), root = new THREE.Group(), model = new THREE.Group();
    const glow = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2.6) });
    for (const [k, g] of shape(id)) { const m = new THREE.Mesh(g, k === "e" ? glow : this.metal); m.castShadow = k !== "e"; model.add(m); }
    model.position.y = 0.85;
    const beam = new THREE.Mesh(this.beam, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: c } }, vertexShader: "varying float h; void main(){ h=uv.y; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "uniform vec3 c; varying float h; void main(){ gl_FragColor=vec4(c*pow(1.-h,2.)*.42,1.); }" }));
    const ring = new THREE.Mesh(this.ring, new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.y = 0.04;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: c, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.position.y = 0.85;
    halo.scale.setScalar(1.7);
    beam.renderOrder = ring.renderOrder = 5;
    root.add(model, beam, ring, halo);
    root.position.copy(at);
    this.scene.add(root);
    const q: Pickup = { id, pos: at.clone(), root, life: pad ? Infinity : 24, age: 0, pad, model, nid: 0 };
    this.list.push(q);
    return q;
  }
  remove(p: Pickup) {
    p.root.removeFromParent();
    p.root.traverse((o) => { if ((o instanceof THREE.Mesh || o instanceof THREE.Sprite) && o.material !== this.metal) (o.material as THREE.Material).dispose(); });
    this.list.splice(this.list.indexOf(p), 1);
  }
  update(dt: number, player: THREE.Vector3, take: (p: Pickup) => boolean) {
    for (const p of [...this.list]) {
      p.age += dt;
      p.life -= dt;
      const grow = Math.min(1, p.age * 3);
      p.root.scale.setScalar(grow);
      p.model.rotation.y += dt * 1.7;
      p.model.position.y = 0.85 + Math.sin(p.age * 2.4) * 0.09;
      p.root.visible = p.life > 5 || Math.sin(p.life * 14) > -0.3;
      const dx = player.x - p.root.position.x, dz = player.z - p.root.position.z, d = Math.hypot(dx, dz), dy = Math.abs(player.y - p.root.position.y);
      // Loose drops drift toward a nearby player
      if (!p.pad && d < 3.2 && dy < 2) { p.root.position.x += (dx / d) * dt * 5; p.root.position.z += (dz / d) * dt * 5; }
      if (p.life <= 0 || (d < 1.25 && dy < 1.7 && take(p))) this.remove(p);
    }
  }
}
