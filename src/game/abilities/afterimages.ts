import * as THREE from "three";
import type { Avatar } from "../characters/avatar";
import { makeGhost } from "../characters/looks";
import type { SkinRig } from "../characters/skin";
import type { HeroId } from "../config";

/** A fixed pool of translucent body copies for dash trails. */
export class Afterimages {
  private pool: { r: SkinRig; m: THREE.MeshBasicMaterial; life: number; max: number }[] = [];
  private i = 0;
  constructor(scene: THREE.Scene, hero: HeroId, n = 6) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), r = makeGhost(hero, m);
      r.root.visible = false;
      r.root.renderOrder = 6;
      scene.add(r.root);
      this.pool.push({ r, m, life: 0, max: 1 });
    }
  }
  drop(from: Avatar, color: THREE.ColorRepresentation, life: number) {
    const g = this.pool[this.i];
    this.i = (this.i + 1) % this.pool.length;
    from.copyTo(g.r);
    g.m.color.set(color);
    g.life = g.max = life;
    g.r.root.visible = true;
  }
  update(dt: number, cam: THREE.Vector3) {
    for (const g of this.pool) {
      if (g.life <= 0) continue;
      g.life -= dt;
      const k = Math.max(0, g.life / g.max), p = g.r.root.position;
      g.m.opacity = k * k * 0.5;
      // A copy wrapped around the camera would only fog the view
      g.r.root.visible = g.life > 0 && Math.hypot(p.x - cam.x, p.z - cam.z) > 0.9;
    }
  }
  get live() { return this.pool.filter((g) => g.r.root.visible).length; }
  dispose() { for (const g of this.pool) { g.r.root.removeFromParent(); g.m.dispose(); g.r.skeleton.dispose(); } }
}
