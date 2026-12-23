import { useSyncExternalStore } from "react";

/** XP, levels, cosmetic unlocks and challenges. Everything persists in localStorage. */

export interface Camo { id: string; name: string; glow: number | null; tint: number; level: number; desc: string }
export const CAMOS: Camo[] = [
  { id: "stock", name: "Standard Issue", glow: null, tint: 0xffffff, level: 1, desc: "Factory finish." },
  { id: "solar", name: "Solar", glow: 0xffb340, tint: 0xffe0b0, level: 2, desc: "Amber glow, warm plates." },
  { id: "crimson", name: "Crimson", glow: 0xff3b4d, tint: 0xffc0c0, level: 3, desc: "Blood-red energy, pale body." },
  { id: "void", name: "Void", glow: 0x9a5cff, tint: 0xcfc0ff, level: 5, desc: "Violet glow, darkened plates." },
  { id: "arctic", name: "Arctic", glow: 0x7fe9ff, tint: 0xe8fbff, level: 7, desc: "Ice-blue glow, frosted plates." },
  { id: "gold", name: "Gold", glow: 0xffd23a, tint: 0xffe9a0, level: 10, desc: "Gilded energy and trim." },
];
export interface Badge { id: string; name: string; desc: string; earned: (p: Profile) => boolean }
export const BADGES: Badge[] = [
  { id: "wavebreaker", name: "Wavebreaker", desc: "Reach wave 5", earned: (p) => p.life.wave >= 5 },
  { id: "dragonslayer", name: "Dragonslayer", desc: "Land the killing blow on an Elder Dragon", earned: (p) => p.life.elders > 0 },
  { id: "extracted", name: "Extracted", desc: "Win a match", earned: (p) => p.life.wins > 0 },
  { id: "squad", name: "Squadmate", desc: "Win a match online with a teammate", earned: (p) => p.life.teamWins > 0 },
  { id: "legend", name: "Legend", desc: "Reach level 15", earned: (p) => levelFor(p.xp).level >= 15 },
];

/** XP needed to go from level n to n+1. */
export const xpNeed = (n: number) => Math.round(600 * Math.pow(n, 1.5));
export function levelFor(xp: number) {
  let level = 1, rest = xp;
  while (rest >= xpNeed(level)) { rest -= xpNeed(level); level++; }
  return { level, into: rest, next: xpNeed(level) };
}

export interface Stats { kills: number; headshots: number; bestStreak: number; brutes: number; drakes: number; zones: number; coreWaves: number; wave: number; score: number; wins: number; elders: number }
export const emptyStats = (): Stats => ({ kills: 0, headshots: 0, bestStreak: 0, brutes: 0, drakes: 0, zones: 0, coreWaves: 0, wave: 0, score: 0, wins: 0, elders: 0 });

export interface ChallengeDef { id: string; name: string; target: number; xp: number; stat: keyof Stats }
export const MATCH_CHALLENGES: ChallengeDef[] = [
  { id: "kills30", name: "Eliminate 30 hostiles", target: 30, xp: 200, stat: "kills" },
  { id: "heads8", name: "Land 8 headshot kills", target: 8, xp: 200, stat: "headshots" },
  { id: "streak10", name: "Reach a 10 kill streak", target: 10, xp: 200, stat: "bestStreak" },
  { id: "brutes2", name: "Destroy 2 Juggernauts", target: 2, xp: 250, stat: "brutes" },
  { id: "drakes1", name: "Kill an Ember Drake", target: 1, xp: 250, stat: "drakes" },
  { id: "zones3", name: "Capture 3 zones", target: 3, xp: 200, stat: "zones" },
  { id: "corehold", name: "Keep the core untouched for a full wave", target: 1, xp: 250, stat: "coreWaves" },
  { id: "wave6", name: "Reach wave 6", target: 6, xp: 250, stat: "wave" },
];
export const DAILY_CHALLENGES: ChallengeDef[] = [
  { id: "dkills", name: "Eliminate 75 hostiles", target: 75, xp: 300, stat: "kills" },
  { id: "dheads", name: "Land 15 headshot kills", target: 15, xp: 300, stat: "headshots" },
  { id: "dwave", name: "Reach wave 6 in one match", target: 6, xp: 300, stat: "wave" },
  { id: "dzones", name: "Capture 5 zones", target: 5, xp: 300, stat: "zones" },
  { id: "dscore", name: "Score 20,000 in one match", target: 20000, xp: 300, stat: "score" },
  { id: "dwin", name: "Win a match", target: 1, xp: 400, stat: "wins" },
];
/** Deterministic pick so a day's challenges are the same in every match. */
function seededPick<T>(pool: T[], n: number, seed: string) {
  let s = 0;
  for (const c of seed) s = (s * 31 + c.charCodeAt(0)) % 2147483647;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), out: T[] = [];
  const list = [...pool];
  while (out.length < n && list.length) out.push(list.splice(Math.floor(rnd() * list.length), 1)[0]);
  return out;
}
export const dailyChallenges = (date = new Date().toISOString().slice(0, 10)) => seededPick(DAILY_CHALLENGES, 3, date);
export function matchChallenges(kind: "defend" | "capture") {
  const relevant = MATCH_CHALLENGES.filter((c) => (kind === "capture" ? c.id === "zones3" : c.id === "corehold"));
  const rest = MATCH_CHALLENGES.filter((c) => !relevant.includes(c));
  return [...relevant, ...seededPick(rest, 2, kind + Date.now())];
}

export interface Life { wave: number; elders: number; wins: number; teamWins: number }
export interface Profile { xp: number; camo: string; life: Life; daily: { date: string; progress: Partial<Stats>; done: string[] } }
const KEY = "inb_profile_v1";
const blank = (): Profile => ({ xp: 0, camo: "stock", life: { wave: 0, elders: 0, wins: 0, teamWins: 0 }, daily: { date: new Date().toISOString().slice(0, 10), progress: {}, done: [] } });
function load(): Profile {
  try {
    const p = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    const today = new Date().toISOString().slice(0, 10);
    if (p.daily.date !== today) p.daily = blank().daily;
    return p;
  } catch { return blank(); }
}
let current = load();
const subs = new Set<() => void>();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* session only */ }
  subs.forEach((f) => f());
}
export const getProfile = () => current;
export function subscribeProfile(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export const useProfile = () => useSyncExternalStore(subscribeProfile, getProfile);
export const camoById = (id: string): Camo | null => (id === "stock" ? null : CAMOS.find((x) => x.id === id) ?? null);
export const getCamo = (): Camo | null => { const c = CAMOS.find((x) => x.id === current.camo); return c && c.id !== "stock" ? c : null; };
export function setCamo(id: string) {
  const c = CAMOS.find((x) => x.id === id);
  if (!c || levelFor(current.xp).level < c.level) return;
  current = { ...current, camo: id };
  save();
}
/** Adds XP and reports any levels gained. */
export function addXp(n: number): { level: number; gained: number[] } {
  const before = levelFor(current.xp).level;
  current = { ...current, xp: current.xp + n };
  const after = levelFor(current.xp).level, gained: number[] = [];
  for (let l = before + 1; l <= after; l++) gained.push(l);
  save();
  return { level: after, gained };
}
/** Records a finished match: lifetime badges and today's challenges. Returns newly completed challenges. */
export function commitMatch(stats: Stats, players: number): ChallengeDef[] {
  const l = current.life, d = { ...current.daily, progress: { ...current.daily.progress }, done: [...current.daily.done] }, done: ChallengeDef[] = [];
  for (const c of dailyChallenges(d.date)) {
    if (d.done.includes(c.id)) continue;
    // Counts add up across the day; wave and score are single-match bests
    const was = d.progress[c.stat] ?? 0, v = c.stat === "wave" || c.stat === "score" ? Math.max(was, stats[c.stat]) : was + stats[c.stat];
    d.progress[c.stat] = v;
    if (v >= c.target) { d.done.push(c.id); done.push(c); }
  }
  current = { ...current, daily: d, life: { wave: Math.max(l.wave, stats.wave), elders: l.elders + stats.elders, wins: l.wins + stats.wins, teamWins: l.teamWins + (players > 1 ? stats.wins : 0) } };
  save();
  return done;
}
export const dailyProgress = (c: ChallengeDef) => current.daily.progress[c.stat] ?? 0;
