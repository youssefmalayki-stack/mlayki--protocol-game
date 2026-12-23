import type { AbilityId, EnemyId, MapId, PickupId, WeaponId } from "./config";
import { getSettings, subscribeSettings } from "./storage";

type Filter = BiquadFilterType;
interface NoiseOpt { d: number; f: Filter; from: number; to?: number; q?: number; g: number; at?: number; wet?: number }
interface ToneOpt { t: OscillatorType; from: number; to?: number; d: number; g: number; at?: number; wet?: number }

/** Fully synthesised sound: layered noise and oscillators into a shared reverb and compressor. */
class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private verb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private out!: AudioNode;
  private ambient: { stop: () => void } | null = null;
  private spin: { osc: OscillatorNode; gain: GainNode } | null = null;
  private last: Record<string, number> = {};

  constructor() {
    subscribeSettings(() => this.applyVolume());
  }
  private level() {
    const s = getSettings();
    return s.muted ? 0 : s.volume * 0.85;
  }
  private applyVolume() {
    if (this.ctx) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.02);
  }
  ensure() {
    if (!this.ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!C) return;
      const c = (this.ctx = new C());
      this.master = c.createGain();
      this.master.gain.value = this.level();
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.16;
      comp.connect(this.master).connect(c.destination);
      this.out = comp;
      const n = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, n, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const len = Math.floor(c.sampleRate * 1.3);
      const ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const a = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
      }
      this.verb = c.createConvolver();
      this.verb.buffer = ir;
      const vg = c.createGain();
      vg.gain.value = 0.5;
      this.verb.connect(vg).connect(comp);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }
  private route(node: AudioNode, wet = 0, pan = 0) {
    const c = this.ctx!;
    let n = node;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      n.connect(p);
      n = p;
    }
    n.connect(this.out);
    if (wet > 0) {
      const w = c.createGain();
      w.gain.value = wet;
      n.connect(w).connect(this.verb);
    }
  }
  private noise(o: NoiseOpt, pan = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + (o.at ?? 0);
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = o.f;
    f.Q.value = o.q ?? 0.8;
    f.frequency.setValueAtTime(o.from, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.d);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.max(0.0011, o.g * this.vol), t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + o.d);
    s.connect(f).connect(g);
    this.route(g, o.wet, pan || this.side);
    s.start(t, Math.random());
    s.stop(t + o.d + 0.02);
  }
  private tone(o: ToneOpt, pan = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + (o.at ?? 0);
    const s = c.createOscillator();
    s.type = o.t;
    s.frequency.setValueAtTime(o.from, t);
    if (o.to) s.frequency.exponentialRampToValueAtTime(Math.max(18, o.to), t + o.d);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0011, o.g * this.vol), t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0008, t + o.d);
    s.connect(g);
    this.route(g, o.wet, pan || this.side);
    s.start(t);
    s.stop(t + o.d + 0.02);
  }
  /** Rate-limits sounds that many enemies might trigger at once. */
  private vol = 1;
  private side = 0;
  /** Plays whatever `f` triggers as if it came from somewhere in the arena. */
  at(vol: number, pan: number, f: () => void) {
    this.vol = vol;
    this.side = pan;
    try { f(); } finally { this.vol = 1; this.side = 0; }
  }
  private limit(key: string, gap: number) {
    const now = performance.now() / 1000;
    if (now - (this.last[key] ?? -9) < gap) return false;
    this.last[key] = now;
    return true;
  }

  shoot(w: WeaponId) {
    this.ensure();
    const j = 0.95 + Math.random() * 0.1;
    switch (w) {
      case "rifle":
        this.noise({ d: 0.13, f: "bandpass", from: 2300 * j, to: 500, g: 0.75, wet: 0.35 });
        this.noise({ d: 0.03, f: "highpass", from: 4500, g: 0.5 });
        this.tone({ t: "triangle", from: 190 * j, to: 52, d: 0.12, g: 0.75 });
        break;
      case "shotgun":
        this.noise({ d: 0.42, f: "lowpass", from: 3800, to: 180, g: 1.25, wet: 0.7 });
        this.noise({ d: 0.05, f: "highpass", from: 3000, g: 0.7 });
        this.tone({ t: "sine", from: 130, to: 34, d: 0.32, g: 1.2 });
        this.mech(0.36, 620, 0.35);
        this.mech(0.52, 900, 0.4);
        break;
      case "sniper":
        this.noise({ d: 0.7, f: "lowpass", from: 6000, to: 160, g: 1.2, wet: 1 });
        this.noise({ d: 0.04, f: "highpass", from: 5000, g: 0.9 });
        this.tone({ t: "sine", from: 150, to: 28, d: 0.45, g: 1.3, wet: 0.3 });
        this.mech(0.45, 1100, 0.3);
        this.mech(0.62, 700, 0.3);
        this.mech(0.85, 1300, 0.35);
        break;
      case "smg":
        this.noise({ d: 0.075, f: "bandpass", from: 3100 * j, to: 1100, g: 0.6, wet: 0.2 });
        this.tone({ t: "square", from: 260 * j, to: 90, d: 0.06, g: 0.3 });
        break;
      case "hmg":
        this.noise({ d: 0.15, f: "bandpass", from: 1500 * j, to: 260, g: 0.95, wet: 0.35 });
        this.tone({ t: "sine", from: 120 * j, to: 42, d: 0.14, g: 1 });
        this.noise({ d: 0.03, f: "highpass", from: 3600, g: 0.35 });
        break;
      case "blaster":
        this.tone({ t: "sawtooth", from: 1500 * j, to: 130, d: 0.24, g: 0.35, wet: 0.5 });
        this.tone({ t: "sine", from: 760 * j, to: 70, d: 0.28, g: 0.55 });
        this.noise({ d: 0.16, f: "bandpass", from: 5200, to: 700, q: 4, g: 0.3 });
        break;
      case "launcher":
        this.tone({ t: "sine", from: 210, to: 38, d: 0.3, g: 1.3 });
        this.noise({ d: 0.3, f: "lowpass", from: 1700, to: 160, g: 1.1, wet: 0.6 });
        this.mech(0.34, 480, 0.4);
        break;
    }
  }
  private mech(at: number, f: number, g: number) {
    this.noise({ d: 0.045, f: "bandpass", from: f * 3, q: 3, g, at });
    this.tone({ t: "square", from: f, to: f * 0.6, d: 0.03, g: g * 0.3, at });
  }
  reloadStep(kind: "out" | "in" | "rack" | "shell" | "charge" | "lid") {
    if (kind === "out") this.mech(0, 520, 0.45);
    if (kind === "in") { this.mech(0, 420, 0.6); this.mech(0.06, 800, 0.35); }
    if (kind === "rack") { this.mech(0, 900, 0.5); this.mech(0.11, 1250, 0.5); }
    if (kind === "shell") { this.mech(0, 700, 0.4); this.mech(0.05, 460, 0.3); }
    if (kind === "lid") { this.mech(0, 330, 0.7); this.tone({ t: "triangle", from: 170, to: 90, d: 0.12, g: 0.4 }); }
    if (kind === "charge") {
      this.tone({ t: "sawtooth", from: 180, to: 1500, d: 0.55, g: 0.16, wet: 0.4 });
      this.tone({ t: "sine", from: 360, to: 2200, d: 0.55, g: 0.2 });
    }
  }
  setSpin(v: number) {
    if (!this.ctx) return;
    if (v > 0.02 && !this.spin) {
      const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
      osc.type = "sawtooth";
      gain.gain.value = 0;
      const f = this.ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 900;
      osc.connect(f).connect(gain).connect(this.out);
      osc.start();
      this.spin = { osc, gain };
    }
    if (this.spin) {
      const t = this.ctx.currentTime;
      this.spin.osc.frequency.setTargetAtTime(50 + v * 230, t, 0.04);
      this.spin.gain.gain.setTargetAtTime(v * 0.09, t, 0.04);
      if (v <= 0.02) {
        this.spin.osc.stop(t + 0.3);
        this.spin = null;
      }
    }
  }
  ability(id: AbilityId, phase: "cast" | "start" | "end" | "ready") {
    if (phase === "ready") { this.tone({ t: "sine", from: 988, d: 0.12, g: 0.16 }); this.tone({ t: "sine", from: 1480, d: 0.2, g: 0.16, at: 0.08, wet: 0.4 }); return; }
    const dash = id === "phase" || id === "shadowstep" || id === "timestep";
    if (phase === "end") { if (!dash) { this.tone({ t: "sine", from: 620, to: 170, d: 0.5, g: 0.22, wet: 0.7 }); this.noise({ d: 0.45, f: "bandpass", from: 2400, to: 300, q: 2, g: 0.25, wet: 0.5 }); } return; }
    if (dash) {
      this.noise({ d: 0.32, f: "bandpass", from: id === "shadowstep" ? 260 : 700, to: id === "shadowstep" ? 1500 : 5200, q: 1.5, g: 0.65, wet: 0.4 });
      this.tone({ t: "sine", from: id === "timestep" ? 1700 : 900, to: id === "timestep" ? 420 : 170, d: 0.24, g: 0.3, wet: 0.5 });
      if (id === "timestep") for (let i = 0; i < 4; i++) this.tone({ t: "square", from: 2600, to: 2100, d: 0.02, g: 0.12, at: i * 0.05 });
      return;
    }
    if (phase === "cast") {
      if (id === "lance") { this.tone({ t: "sawtooth", from: 90, to: 900, d: 0.7, g: 0.24, wet: 0.7 }); this.tone({ t: "sine", from: 200, to: 2400, d: 0.7, g: 0.24 }); }
      if (id === "cleave") { this.noise({ d: 0.6, f: "bandpass", from: 180, to: 1300, q: 1.4, g: 0.6, wet: 0.4 }); this.tone({ t: "sawtooth", from: 50, to: 130, d: 0.6, g: 0.4 }); }
      if (id === "arise") { this.tone({ t: "sawtooth", from: 55, to: 82, d: 1.3, g: 0.45, wet: 1 }); this.noise({ d: 1.2, f: "bandpass", from: 300, to: 700, q: 3, g: 0.5, wet: 1 }); }
      if (id === "stasis" || id === "null") this.tone({ t: "sine", from: 240, to: 960, d: 0.3, g: 0.3, wet: 0.6 });
      return;
    }
    if (id === "null") { this.tone({ t: "sine", from: 130, to: 65, d: 0.8, g: 0.8, wet: 0.8 }); this.tone({ t: "triangle", from: 780, to: 1170, d: 0.5, g: 0.22, wet: 0.8 }); }
    if (id === "lance") { this.noise({ d: 0.9, f: "lowpass", from: 7000, to: 160, g: 1.2, wet: 1 }); this.tone({ t: "sawtooth", from: 1300, to: 60, d: 0.7, g: 0.5, wet: 0.6 }); this.tone({ t: "sine", from: 80, to: 30, d: 0.8, g: 1.2 }); }
    if (id === "rend") for (let i = 0; i < 3; i++) { this.noise({ d: 0.2, f: "bandpass", from: 4200, to: 1100, q: 2.4, g: 0.85, at: i * 0.15, wet: 0.35 }); this.tone({ t: "triangle", from: 2300, to: 900, d: 0.14, g: 0.24, at: i * 0.15, wet: 0.4 }); }
    if (id === "cleave") { this.explosion(true, 1); this.noise({ d: 0.35, f: "bandpass", from: 5200, to: 500, q: 1.6, g: 1, wet: 0.6 }); }
    if (id === "arise") { this.tone({ t: "sawtooth", from: 65, to: 49, d: 1, g: 0.5, wet: 1 }); this.explosion(false, 0.4); }
    if (id === "stasis") { this.tone({ t: "sine", from: 880, to: 110, d: 0.9, g: 0.45, wet: 0.9 }); for (let i = 0; i < 6; i++) this.tone({ t: "square", from: 2200, to: 1700, d: 0.02, g: 0.13, at: i * (0.07 + i * 0.03), wet: 0.4 }); }
  }
  overheat() { this.noise({ d: 0.9, f: "highpass", from: 5200, to: 1600, g: 0.4, wet: 0.3 }); this.tone({ t: "square", from: 620, to: 180, d: 0.4, g: 0.2 }); }
  gate() { this.tone({ t: "sawtooth", from: 440, d: 0.2, g: 0.13, wet: 0.7 }); this.tone({ t: "sawtooth", from: 330, d: 0.25, g: 0.13, at: 0.22, wet: 0.7 }); this.noise({ d: 0.8, f: "bandpass", from: 240, to: 520, q: 4, g: 0.4, wet: 0.5 }); }
  slide() { this.noise({ d: 0.6, f: "bandpass", from: 900, to: 260, q: 0.9, g: 0.5 }); }
  stance(down: boolean) { this.noise({ d: 0.16, f: "lowpass", from: down ? 700 : 420, to: down ? 180 : 800, g: 0.25 }); }
  dryFire() { this.mech(0, 1500, 0.35); }
  switchWeapon() { this.noise({ d: 0.12, f: "bandpass", from: 900, to: 2400, g: 0.2 }); this.mech(0.12, 800, 0.35); }
  scope(on: boolean) { this.tone({ t: "sine", from: on ? 700 : 1100, to: on ? 1100 : 700, d: 0.07, g: 0.12 }); }
  hit(head: boolean) {
    if (!this.limit("hit", 0.03)) return;
    if (head) {
      this.tone({ t: "triangle", from: 2300, to: 1700, d: 0.09, g: 0.5 });
      this.tone({ t: "sine", from: 3300, to: 2500, d: 0.12, g: 0.25, at: 0.02 });
    } else {
      this.tone({ t: "triangle", from: 1500, to: 900, d: 0.05, g: 0.38 });
      this.noise({ d: 0.05, f: "bandpass", from: 900, g: 0.3 });
    }
  }
  block() { this.tone({ t: "triangle", from: 2600, to: 1900, d: 0.22, g: 0.32, wet: 0.4 }); this.noise({ d: 0.05, f: "highpass", from: 5000, g: 0.3 }); }
  kill() {
    this.tone({ t: "triangle", from: 880, to: 1320, d: 0.09, g: 0.32 });
    this.tone({ t: "triangle", from: 1320, to: 1760, d: 0.14, g: 0.3, at: 0.07 });
  }
  hurt() {
    this.noise({ d: 0.2, f: "lowpass", from: 900, to: 150, g: 0.8 });
    this.tone({ t: "sawtooth", from: 150, to: 60, d: 0.2, g: 0.4 });
  }
  shieldHit() { this.tone({ t: "sawtooth", from: 1300, to: 420, d: 0.16, g: 0.2 }); this.noise({ d: 0.12, f: "bandpass", from: 3000, q: 5, g: 0.4 }); }
  shieldBreak() { this.noise({ d: 0.5, f: "highpass", from: 2500, g: 0.55, wet: 0.5 }); this.tone({ t: "sawtooth", from: 1600, to: 90, d: 0.45, g: 0.3 }); }
  explosion(big = false, vol = 1) {
    if (!this.limit("boom", 0.05)) return;
    this.noise({ d: big ? 1.3 : 0.7, f: "lowpass", from: big ? 1100 : 1700, to: 50, g: 1.15 * vol, wet: 0.7 });
    this.tone({ t: "sine", from: 95, to: 26, d: big ? 1 : 0.5, g: 1.1 * vol });
  }
  jump() { this.noise({ d: 0.12, f: "bandpass", from: 500, to: 900, g: 0.2 }); }
  land(hard: number) { this.noise({ d: 0.13, f: "lowpass", from: 500, to: 90, g: 0.3 + hard * 0.5 }); this.tone({ t: "sine", from: 90, to: 45, d: 0.1, g: 0.3 + hard * 0.4 }); }
  dash() { this.noise({ d: 0.3, f: "bandpass", from: 500, to: 3600, q: 1.4, g: 0.55, wet: 0.2 }); }
  step(run: boolean) {
    this.noise({ d: 0.07, f: "lowpass", from: 420 + Math.random() * 260, to: 110, g: run ? 0.3 : 0.19 });
    this.noise({ d: 0.025, f: "bandpass", from: 2100, g: 0.045 });
  }
  pickup(id: PickupId) {
    const base = { health: 523, shield: 659, ammo: 392, rapid: 784, speed: 880, aegis: 587 }[id];
    [1, 1.25, 1.5, 2].forEach((m, i) => this.tone({ t: "triangle", from: base * m, d: 0.16, g: 0.26, at: i * 0.055, wet: 0.3 }));
  }
  enemyVoice(id: EnemyId, vol: number, pan: number) {
    if (vol < 0.04 || !this.limit("voice", 0.22)) return;
    const j = 0.85 + Math.random() * 0.3;
    if (id === "zombie") {
      this.tone({ t: "sawtooth", from: 95 * j, to: 62 * j, d: 0.75, g: 0.3 * vol, wet: 0.4 }, pan);
      this.noise({ d: 0.7, f: "bandpass", from: 420 * j, to: 260, q: 5, g: 0.7 * vol, wet: 0.4 }, pan);
    } else if (id === "skeleton" || id === "archer") {
      for (let i = 0; i < 5; i++) this.tone({ t: "square", from: (700 + Math.random() * 700) * j, to: 400, d: 0.028, g: 0.16 * vol, at: i * 0.055, wet: 0.4 }, pan);
    } else if (id === "drake" || id === "elder") {
      const big = id === "elder";
      this.tone({ t: "sawtooth", from: (big ? 105 : 230) * j, to: big ? 48 : 110, d: big ? 1.5 : 0.8, g: 0.6 * vol, wet: 0.9 }, pan);
      this.noise({ d: big ? 1.6 : 0.8, f: "bandpass", from: big ? 650 : 1200, to: 220, q: 1.6, g: 1.1 * vol, wet: 0.9 }, pan);
    } else {
      this.tone({ t: "square", from: (id === "brute" ? 58 : 150) * j, to: id === "brute" ? 40 : 240, d: 0.28, g: 0.24 * vol }, pan);
      this.noise({ d: 0.18, f: "bandpass", from: 1200, q: 6, g: 0.3 * vol }, pan);
    }
  }
  swing(vol: number, pan: number) { if (this.limit("swing", 0.08)) this.noise({ d: 0.2, f: "bandpass", from: 500, to: 1700, q: 1.8, g: 0.5 * vol }, pan); }
  arrow(vol: number, pan: number) { this.noise({ d: 0.22, f: "bandpass", from: 2600, to: 900, q: 3, g: 0.6 * vol }, pan); this.tone({ t: "triangle", from: 260, to: 140, d: 0.09, g: 0.4 * vol }, pan); }
  plasma(vol: number, pan: number) { this.tone({ t: "sawtooth", from: 820, to: 190, d: 0.2, g: 0.3 * vol, wet: 0.3 }, pan); }
  fireball(vol: number, pan: number) { this.noise({ d: 0.6, f: "lowpass", from: 1500, to: 220, g: 0.9 * vol, wet: 0.5 }, pan); }
  breath(vol: number) { if (this.limit("breath", 0.13)) this.noise({ d: 0.34, f: "lowpass", from: 900 + Math.random() * 500, to: 300, g: 0.55 * vol }); }
  flap(vol: number) { if (this.limit("flap", 0.18)) this.noise({ d: 0.26, f: "lowpass", from: 360, to: 90, g: 0.5 * vol }); }
  bones() { for (let i = 0; i < 7; i++) this.tone({ t: "triangle", from: 500 + Math.random() * 900, to: 300, d: 0.05, g: 0.2, at: i * 0.045 + Math.random() * 0.03, wet: 0.3 }); }
  waveStart(boss: boolean) {
    if (boss) {
      [0, 0.5, 1].forEach((a) => this.tone({ t: "sawtooth", from: 82, to: 72, d: 0.46, g: 0.5, at: a, wet: 0.8 }));
      this.enemyVoice("elder", 1, 0);
    } else {
      this.tone({ t: "sawtooth", from: 110, to: 220, d: 0.5, g: 0.3, wet: 0.6 });
      this.tone({ t: "sawtooth", from: 165, to: 330, d: 0.5, g: 0.22, at: 0.08, wet: 0.6 });
    }
  }
  waveClear() { [523, 659, 784, 1046].forEach((f, i) => this.tone({ t: "triangle", from: f, d: 0.35, g: 0.3, at: i * 0.11, wet: 0.7 })); }
  gameOver() { [392, 330, 262, 196].forEach((f, i) => this.tone({ t: "sawtooth", from: f, to: f * 0.94, d: 0.6, g: 0.25, at: i * 0.28, wet: 0.8 })); }
  countdown() { this.tone({ t: "sine", from: 880, d: 0.09, g: 0.25 }); }
  uiClick() { this.ensure(); this.tone({ t: "square", from: 800, to: 1000, d: 0.045, g: 0.14 }); }
  uiHover() { this.tone({ t: "sine", from: 1400, to: 1500, d: 0.03, g: 0.05 }); }

  startAmbient(map: MapId) {
    this.stopAmbient();
    if (!this.ctx) return;
    const c = this.ctx, g = c.createGain(), src = c.createBufferSource(), f = c.createBiquadFilter();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const cfg = { neon: ["highpass", 2600, 0.028], warehouse: ["lowpass", 170, 0.16], canyon: ["bandpass", 420, 0.075] } as const;
    f.type = cfg[map][0];
    f.frequency.value = cfg[map][1];
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(cfg[map][2], c.currentTime + 2);
    const lfo = c.createOscillator(), lg = c.createGain();
    lfo.frequency.value = 0.11;
    lg.gain.value = map === "canyon" ? 210 : map === "neon" ? 300 : 30;
    lfo.connect(lg).connect(f.frequency);
    const drone = c.createOscillator(), dg = c.createGain();
    drone.type = "sine";
    drone.frequency.value = map === "warehouse" ? 50 : map === "neon" ? 73 : 58;
    dg.gain.value = 0.035;
    drone.connect(dg).connect(g);
    src.connect(f).connect(g).connect(this.out);
    src.start();
    lfo.start();
    drone.start();
    this.ambient = {
      stop: () => {
        const t = c.currentTime;
        g.gain.cancelScheduledValues(t);
        g.gain.setTargetAtTime(0, t, 0.15);
        [src, lfo, drone].forEach((n) => n.stop(t + 0.8));
      },
    };
  }
  stopAmbient() {
    this.ambient?.stop();
    this.ambient = null;
    this.setSpin(0);
  }
}
export const sound = new Sound();
