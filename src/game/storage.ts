import { useSyncExternalStore } from "react";
import type { MapId } from "./config";

export type Quality = "low" | "medium" | "high";
export interface Settings {
  sensitivity: number;
  volume: number;
  muted: boolean;
  quality: Quality;
  fov: number;
  shake: boolean;
  thirdPerson: boolean;
}
const KEY = "inb_settings_v2";
const defaults: Settings = { sensitivity: 1, volume: 0.7, muted: false, quality: "medium", fov: 80, shake: true, thirdPerson: false };

function load(): Settings {
  try {
    const muted = localStorage.getItem("inb_muted") === "1";
    return { ...defaults, muted, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { ...defaults };
  }
}
let current = load();
const subs = new Set<() => void>();
export const getSettings = () => current;
export function setSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
    localStorage.setItem("inb_muted", current.muted ? "1" : "0");
  } catch { /* storage unavailable: settings last for this session */ }
  subs.forEach((f) => f());
}
export function subscribeSettings(f: () => void) {
  subs.add(f);
  return () => { subs.delete(f); };
}
export const useSettings = () => useSyncExternalStore(subscribeSettings, getSettings);

export interface ScoreEntry { score: number; wave: number; kills: number; cls: string; at: number; /** players in the match, when online */ team?: number }
export function getName() { try { return localStorage.getItem("inb_name") ?? ""; } catch { return ""; } }
export function saveName(n: string) { try { localStorage.setItem("inb_name", n); } catch { /* session only */ } }
const scoreKey = (m: MapId) => `inb_scores_${m}`;
export function getScores(m: MapId): ScoreEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(scoreKey(m)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function getBest(m: MapId): { score: number; wave: number } {
  let best = { score: 0, wave: 0 };
  try {
    const old = JSON.parse(localStorage.getItem(`inb_best_${m}`) ?? "null");
    if (old?.score > 0) best = { score: old.score, wave: old.wave ?? 1 };
  } catch { /* ignore malformed legacy entry */ }
  const top = getScores(m)[0];
  return top && top.score >= best.score ? { score: top.score, wave: top.wave } : best;
}
/** Saves the run and returns its rank (1-based), or 0 when it missed the top five. */
export function addScore(m: MapId, e: ScoreEntry): number {
  if (e.score <= 0) return 0;
  const prevBest = getBest(m).score;
  const list = [...getScores(m), e].sort((a, b) => b.score - a.score).slice(0, 5);
  try {
    localStorage.setItem(scoreKey(m), JSON.stringify(list));
    if (e.score > prevBest) localStorage.setItem(`inb_best_${m}`, JSON.stringify({ score: e.score, wave: e.wave }));
  } catch { /* storage unavailable */ }
  return list.indexOf(e) + 1;
}
