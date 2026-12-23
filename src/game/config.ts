export type MapId = "neon" | "warehouse" | "canyon";
export type WeaponId = "rifle" | "shotgun" | "sniper" | "smg" | "hmg" | "blaster" | "launcher";
export type PowerId = "rapid" | "speed" | "aegis";
export type PickupId = "health" | "shield" | "ammo" | PowerId;
export type EnemyId =
  | "zombie"
  | "marauder"
  | "runner"
  | "skeleton"
  | "archer"
  | "stalker"
  | "brute"
  | "drake"
  | "elder";

export interface MapInfo {
  id: MapId;
  name: string;
  tag: string;
  desc: string;
  difficulty: number;
  threat: string;
  image: string;
  accent: string;
}

export const MAPS: MapInfo[] = [
  {
    id: "neon",
    name: "SECTOR 7 ROOFTOP",
    tag: "NEO-TOKYO SPIRES // NIGHT",
    desc: "Four rooftops joined by steel bridges, high above the traffic. Hold a bridge, or lose the high ground.",
    difficulty: 2,
    threat: "ROOFTOPS · BRIDGES",
    image: "/images/map-neon.jpg",
    accent: "#00e5ff",
  },
  {
    id: "warehouse",
    name: "RUSTWORKS DEPOT",
    tag: "CLOSE-QUARTERS // INDUSTRIAL",
    desc: "Tight lanes between shipping containers and stacked crates. Take the catwalk stairs before they box you in.",
    difficulty: 3,
    threat: "HEAVY COVER · SHORT SIGHTLINES",
    image: "/images/map-warehouse.jpg",
    accent: "#ffb340",
  },
  {
    id: "canyon",
    name: "RED HOLLOW OUTPOST",
    tag: "DESERT CANYON // GOLDEN HOUR",
    desc: "A sandbagged outpost between canyon walls and dunes. Hold the watchtower and use the long sightlines.",
    difficulty: 1,
    threat: "LONG SIGHTLINES · WATCHTOWER",
    image: "/images/map-canyon.jpg",
    accent: "#ff8a3a",
  },
];

export interface WeaponDef {
  id: WeaponId;
  slot: number;
  name: string;
  kind: string;
  color: string;
  damage: number;
  pellets: number;
  /** rounds per second */
  rate: number;
  mag: number;
  reserve: number;
  reload: number;
  /** hip spread, radians */
  spread: number;
  adsSpread: number;
  bloom: number;
  recoil: number;
  kick: number;
  shake: number;
  /** effective range in metres before damage falls off */
  falloff: number;
  pierce: number;
  headMult: number;
  /** movement speed multiplier while carried */
  move: number;
  /** field of view when aimed */
  adsFov: number;
  /** seconds to raise the sights */
  adsTime: number;
  scope?: boolean;
  spinUp?: number;
  shellReload?: boolean;
  /** heat added per shot (0..1); energy weapons use this instead of ammunition */
  heat?: number;
  blast?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  sniper: {
    id: "sniper", slot: 1, name: "LONGBOW .50", kind: "SNIPER RIFLE", color: "#b7ff4a",
    damage: 210, pellets: 1, rate: 0.85, mag: 5, reserve: 30, reload: 2.6,
    spread: 0.045, adsSpread: 0, bloom: 0, recoil: 0.075, kick: 3.2, shake: 0.4,
    falloff: 999, pierce: 4, headMult: 2.5, move: 0.92, adsFov: 16, adsTime: 0.36, scope: true,
  },
  rifle: {
    id: "rifle", slot: 2, name: "VK-7 VANGUARD", kind: "ASSAULT RIFLE", color: "#00e5ff",
    damage: 25, pellets: 1, rate: 10, mag: 30, reserve: 210, reload: 1.9,
    spread: 0.014, adsSpread: 0.003, bloom: 0.0035, recoil: 0.0105, kick: 1, shake: 0.07,
    falloff: 60, pierce: 1, headMult: 2, move: 1, adsFov: 50, adsTime: 0.22,
  },
  shotgun: {
    id: "shotgun", slot: 3, name: "BREACHER-12", kind: "PUMP SHOTGUN", color: "#ff8a3a",
    damage: 16, pellets: 11, rate: 1.25, mag: 8, reserve: 48, reload: 0.46,
    spread: 0.066, adsSpread: 0.045, bloom: 0, recoil: 0.052, kick: 2.6, shake: 0.34,
    falloff: 13, pierce: 1, headMult: 1.6, move: 0.98, adsFov: 60, adsTime: 0.2, shellReload: true,
  },
  smg: {
    id: "smg", slot: 4, name: "HORNET-9", kind: "SUBMACHINE GUN", color: "#ffe14a",
    damage: 15, pellets: 1, rate: 17, mag: 42, reserve: 294, reload: 1.35,
    spread: 0.024, adsSpread: 0.011, bloom: 0.0026, recoil: 0.0062, kick: 0.65, shake: 0.045,
    falloff: 26, pierce: 1, headMult: 1.8, move: 1.1, adsFov: 58, adsTime: 0.16,
  },
  hmg: {
    id: "hmg", slot: 5, name: "GOLIATH M9", kind: "HEAVY MACHINE GUN", color: "#ff4b3a",
    damage: 29, pellets: 1, rate: 13, mag: 150, reserve: 300, reload: 3.8,
    spread: 0.03, adsSpread: 0.015, bloom: 0.0012, recoil: 0.0085, kick: 0.95, shake: 0.11,
    falloff: 50, pierce: 2, headMult: 1.6, move: 0.76, adsFov: 58, adsTime: 0.34, spinUp: 0.3,
  },
  blaster: {
    id: "blaster", slot: 6, name: "ION LANCE", kind: "ENERGY BLASTER", color: "#d05bff",
    damage: 52, pellets: 1, rate: 4.4, mag: 1, reserve: 0, reload: 1.9,
    spread: 0.008, adsSpread: 0.002, bloom: 0.002, recoil: 0.02, kick: 1.5, shake: 0.12,
    falloff: 999, pierce: 1, headMult: 1.6, move: 1, adsFov: 52, adsTime: 0.22, heat: 0.085, blast: 2.7,
  },
  launcher: {
    id: "launcher", slot: 7, name: "RAMPART MGL", kind: "EXPLOSIVE LAUNCHER", color: "#ff5a2a",
    damage: 230, pellets: 1, rate: 1.05, mag: 4, reserve: 16, reload: 2.9,
    spread: 0.012, adsSpread: 0.003, bloom: 0, recoil: 0.062, kick: 3.4, shake: 0.42,
    falloff: 70, pierce: 1, headMult: 1, move: 0.84, adsFov: 58, adsTime: 0.32, blast: 6,
  },
};
export const WEAPON_ORDER: WeaponId[] = ["sniper", "rifle", "shotgun", "smg", "hmg", "blaster", "launcher"];

export type HeroId = "kairo" | "ragna" | "noct" | "epoch";
export type AbilityKey = "Q" | "E" | "X";
export type AbilityId = "phase" | "null" | "lance" | "rend" | "cleave" | "shadowstep" | "arise" | "timestep" | "stasis";
export interface AbilityDef {
  id: AbilityId;
  key: AbilityKey;
  name: string;
  desc: string;
  color: string;
  /** seconds of wind-up before the effect lands */
  cast: number;
  /** seconds the effect stays alive; everything it made is gone when this ends */
  active: number;
  cooldown: number;
}
export interface HeroDef {
  id: HeroId;
  name: string;
  role: string;
  color: string;
  accent: string;
  desc: string;
  weapon: WeaponId;
  hp: number;
  speed: number;
  shield: number;
  abilities: AbilityDef[];
}
export const HEROES: HeroDef[] = [
  {
    id: "kairo", name: "KAIRO", role: "SPATIAL FIGHTER", color: "#4fd8ff", accent: "#1b7cff",
    desc: "Bends the space around him. Nothing reaches him unless he allows it.",
    weapon: "rifle", hp: 100, speed: 1.04, shield: 50,
    abilities: [
      { id: "phase", key: "Q", name: "PHASE STEP", desc: "Blink-fast dash in your movement direction. Untouchable while moving.", color: "#4fd8ff", cast: 0, active: 0.2, cooldown: 3.5 },
      { id: "null", key: "E", name: "NULL FIELD", desc: "A barrier that pushes enemies back, slows them and stops projectiles.", color: "#4fd8ff", cast: 0.25, active: 6, cooldown: 14 },
      { id: "lance", key: "X", name: "HOLLOW LANCE", desc: "Short wind-up, then a beam that pierces everything in line.", color: "#b48cff", cast: 0.7, active: 0.55, cooldown: 18 },
    ],
  },
  {
    id: "ragna", name: "RAGNA", role: "SLASH FIGHTER", color: "#ff3148", accent: "#7a0614",
    desc: "A marked brawler who cuts from a distance and hits hardest up close.",
    weapon: "shotgun", hp: 140, speed: 1, shield: 25,
    abilities: [
      { id: "rend", key: "Q", name: "REND", desc: "Three fast blade waves that pass through every enemy they touch.", color: "#ff3148", cast: 0.1, active: 1, cooldown: 5 },
      { id: "cleave", key: "E", name: "WORLD CLEAVE", desc: "Heavy overhead strike. Splits the ground ahead and throws enemies into the air.", color: "#ff3148", cast: 0.6, active: 1.1, cooldown: 14 },
    ],
  },
  {
    id: "noct", name: "NOCT", role: "SHADOW SUMMONER", color: "#9a5cff", accent: "#3a1680",
    desc: "Commands the fallen. His soldiers draw enemies away while he repositions.",
    weapon: "smg", hp: 100, speed: 1.06, shield: 35,
    abilities: [
      { id: "shadowstep", key: "Q", name: "SHADOW STEP", desc: "Dissolve into wisps and reappear a few metres away.", color: "#9a5cff", cast: 0, active: 0.24, cooldown: 4 },
      { id: "arise", key: "E", name: "ARISE", desc: "Raise three shadow soldiers. They fight until time runs out or they fall.", color: "#9a5cff", cast: 0.5, active: 14, cooldown: 18 },
    ],
  },
  {
    id: "epoch", name: "EPOCH", role: "TIME SPECIALIST", color: "#ffc850", accent: "#3fe0e8",
    desc: "Carries a chrono rig that turns a crossfire into a walk.",
    weapon: "sniper", hp: 100, speed: 1, shield: 50,
    abilities: [
      { id: "timestep", key: "Q", name: "TIME STEP", desc: "Skip forward along your movement direction, leaving a trail of past selves.", color: "#ffc850", cast: 0, active: 0.2, cooldown: 4 },
      { id: "stasis", key: "E", name: "STASIS FIELD", desc: "A dome where enemies crawl and projectiles hang in the air.", color: "#3fe0e8", cast: 0.3, active: 7, cooldown: 16 },
    ],
  },
];

export interface EnemyDef {
  id: EnemyId;
  name: string;
  cls: string;
  color: string;
  desc: string;
  wave: number;
  hp: number;
  speed: number;
  damage: number;
  range: number;
  cooldown: number;
  radius: number;
  height: number;
  score: number;
  dodge: number;
  knock: number;
  cost: number;
}

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  zombie: { id: "zombie", name: "ZOMBIE", cls: "UNDEAD // WAVE 01+", color: "#9dff5a", wave: 1,
    desc: "Shambles out of the gates in packs, then lunges for a bite. Later waves break into a run.",
    hp: 80, speed: 2.3, damage: 11, range: 1.9, cooldown: 1.3, radius: 0.45, height: 1.8, score: 60, dodge: 0, knock: 1, cost: 1 },
  marauder: { id: "marauder", name: "MARAUDER", cls: "GRUNT // WAVE 02+", color: "#ff5a3c", wave: 2,
    desc: "Armoured raider. Balanced speed and a two-fist slam.",
    hp: 110, speed: 3.5, damage: 13, range: 2, cooldown: 1.2, radius: 0.5, height: 1.9, score: 90, dodge: 0.12, knock: 1.4, cost: 1.4 },
  skeleton: { id: "skeleton", name: "SKELETON KNIGHT", cls: "UNDEAD // WAVE 02+", color: "#7fe9ff", wave: 2,
    desc: "Fast blade fighter. Sidesteps your aim, blocks with its shield and leaps in with an overhead cut.",
    hp: 105, speed: 4.3, damage: 16, range: 2.3, cooldown: 1.15, radius: 0.42, height: 1.85, score: 120, dodge: 0.4, knock: 1, cost: 1.8 },
  runner: { id: "runner", name: "SABLE RUNNER", cls: "LIGHT // WAVE 03+", color: "#ffc21c", wave: 3,
    desc: "Zig-zagging speed demon. Circles your flank and lunges before you blink.",
    hp: 62, speed: 6.6, damage: 10, range: 1.8, cooldown: 0.9, radius: 0.4, height: 1.65, score: 110, dodge: 0.5, knock: 0.8, cost: 1.6 },
  archer: { id: "archer", name: "BONE ARCHER", cls: "UNDEAD // WAVE 03+", color: "#ff7ad9", wave: 3,
    desc: "Keeps its distance and looses glowing arrows that lead your movement.",
    hp: 85, speed: 3.2, damage: 15, range: 30, cooldown: 2.2, radius: 0.42, height: 1.85, score: 130, dodge: 0.35, knock: 1, cost: 2 },
  stalker: { id: "stalker", name: "WRAITH STALKER", cls: "RANGED // WAVE 04+", color: "#c95bff", wave: 4,
    desc: "Strafes hard and fires three-round plasma bursts. Break line of sight.",
    hp: 120, speed: 3.7, damage: 10, range: 28, cooldown: 2.4, radius: 0.48, height: 2, score: 170, dodge: 0.45, knock: 1.2, cost: 2.4 },
  brute: { id: "brute", name: "JUGGERNAUT", cls: "HEAVY // WAVE 05+", color: "#ff2828", wave: 5,
    desc: "Walking bunker. Absorbs magazines and sends out a ground shockwave. Jump over it.",
    hp: 620, speed: 2.5, damage: 32, range: 3.4, cooldown: 2.1, radius: 0.95, height: 2.9, score: 400, dodge: 0, knock: 5, cost: 5 },
  drake: { id: "drake", name: "EMBER DRAKE", cls: "DRAGON // WAVE 04+", color: "#ff7a1c", wave: 4,
    desc: "Young dragon. Circles overhead, spits fireballs and swoops at your head.",
    hp: 420, speed: 8.5, damage: 20, range: 34, cooldown: 2.6, radius: 1.1, height: 1.4, score: 500, dodge: 0.3, knock: 4, cost: 5 },
  elder: { id: "elder", name: "ELDER DRAGON", cls: "BOSS // EVERY 5TH WAVE", color: "#ff3d14", wave: 5,
    desc: "Rains fire in sweeping breaths, dives across the arena and slams the ground. Shoot the head.",
    hp: 2700, speed: 9.5, damage: 26, range: 44, cooldown: 2.4, radius: 2.3, height: 2.8, score: 3000, dodge: 0, knock: 30, cost: 14 },
};

export interface PickupDef { id: PickupId; name: string; color: number; css: string; duration?: number; hint: string }
export const PICKUPS: Record<PickupId, PickupDef> = {
  health: { id: "health", name: "MED KIT", color: 0x3dff8a, css: "#3dff8a", hint: "+40 health" },
  shield: { id: "shield", name: "SHIELD CELL", color: 0x3db8ff, css: "#3db8ff", hint: "+50 shield" },
  ammo: { id: "ammo", name: "AMMO CRATE", color: 0xffb340, css: "#ffb340", hint: "Refills every weapon" },
  rapid: { id: "rapid", name: "OVERCLOCK", color: 0xff3b6b, css: "#ff3b6b", duration: 10, hint: "Faster fire rate, 10s" },
  speed: { id: "speed", name: "ADRENALINE", color: 0xfff04a, css: "#fff04a", duration: 10, hint: "Speed and faster cooldowns, 10s" },
  aegis: { id: "aegis", name: "AEGIS FIELD", color: 0xb06bff, css: "#b06bff", duration: 8, hint: "Blocks all damage, 8s" },
};

/** Per-wave difficulty curve. */
export function waveScale(wave: number) {
  const w = wave - 1;
  return {
    hp: 1 + w * 0.16 + w * w * 0.006,
    damage: 1 + Math.min(1.8, w * 0.1),
    speed: 1 + Math.min(0.55, w * 0.045),
    dodge: Math.min(1, 0.45 + w * 0.09),
    cooldown: 1 / (1 + Math.min(0.7, w * 0.05)),
    budget: 7 + w * 3.4 + w * w * 0.18,
    maxAlive: Math.min(20, 8 + Math.floor(w * 0.9)),
    spawnGap: Math.max(0.35, 1.15 - w * 0.07),
  };
}

/** Extra enemies and toughness for each additional player. */
export const partyScale = (n: number) => ({ hp: 1 + (n - 1) * 0.45, budget: 1 + (n - 1) * 0.55, alive: (n - 1) * 4 });
export function buildWave(wave: number, players = 1): EnemyId[] {
  const out: EnemyId[] = [];
  let budget = waveScale(wave).budget * partyScale(players).budget;
  if (wave % 5 === 0) {
    const bosses = wave >= 15 ? 2 : 1;
    for (let i = 0; i < bosses; i++) out.push("elder");
    budget *= 0.6;
  }
  // Guarantee every newly introduced type shows up on its debut wave.
  const pool = (Object.values(ENEMIES) as EnemyDef[]).filter((e) => e.id !== "elder" && e.wave <= wave);
  for (const e of pool)
    if (e.wave === wave && !(wave === 5 && e.id === "drake")) {
      out.push(e.id);
      budget -= e.cost;
    }
  const weight = (e: EnemyDef) => {
    const age = wave - e.wave;
    if (e.id === "zombie") return Math.max(1.4, 5 - wave * 0.35);
    if (e.id === "brute") return 0.5 + age * 0.08;
    if (e.id === "drake") return wave % 5 === 0 ? 0.1 : 0.45 + age * 0.09;
    return 1.6 + Math.min(1, age * 0.2);
  };
  while (budget > 0) {
    const total = pool.reduce((s, e) => s + weight(e), 0);
    let r = Math.random() * total;
    let pick = pool[0];
    for (const e of pool) {
      r -= weight(e);
      if (r <= 0) { pick = e; break; }
    }
    out.push(pick.id);
    budget -= pick.cost;
  }
  // Shuffle so types arrive mixed, bosses near the front.
  const boss = out.filter((e) => e === "elder");
  const rest = out.filter((e) => e !== "elder");
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...rest.slice(0, 2), ...boss, ...rest.slice(2)];
}
