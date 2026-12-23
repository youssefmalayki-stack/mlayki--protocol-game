import type { DataConnection, Peer as PeerType } from "peerjs";
import type { MapId } from "@/game/config";

/**
 * Online co-op room. The host's browser is the server: guests connect straight to it over WebRTC,
 * and the public PeerJS broker is only used to introduce the browsers to each other.
 */
export const MAX_PLAYERS = 4;
const VERSION = 1, PREFIX = "inb-coop-v1-", LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", SILENCE = 30000, LOADING_SILENCE = 150000;

export interface Member { id: string; name: string; hero: number; camo: string; /** run number this player has finished loading */ loaded: number }
type Wire =
  | { t: "hello"; v: number; name: string; hero: number; camo: string }
  | { t: "lobby"; you: string; members: Member[]; map: MapId; run: number; playing: boolean }
  | { t: "no"; why: string }
  | { t: "hero"; hero: number }
  | { t: "loaded"; run: number }
  | { t: "ping" }
  | { t: "bye" }
  | { t: "g"; run: number; from: string; e: unknown };
interface Link { conn: DataConnection; fast: RTCDataChannel | null; seen: number; joined: boolean }
export interface GameHooks { event: (from: string, e: unknown) => void; state: (from: string, d: unknown) => void; left: (id: string, name: string) => void }
export type Status = "connecting" | "lobby" | "playing" | "closed";

export const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => LETTERS[n % LETTERS.length]).join("");
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
export const cleanName = (s: string) => s.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 14);

export class Session {
  status: Status = "connecting";
  me = "";
  code = "";
  members: Member[] = [];
  map: MapId = "neon";
  run = 0;
  /** why the room closed, in words the player can act on */
  notice = "";
  version = 0;
  private peer: PeerType | null = null;
  private links = new Map<string, Link>();
  private subs = new Set<() => void>();
  private hooks: GameHooks | null = null;
  private beat = 0;
  private lastBeat = performance.now();
  private giveUp = 0;

  private constructor(readonly isHost: boolean, private self: { name: string; hero: number; camo: string }) {
    this.beat = window.setInterval(() => this.heartbeat(), 2000);
    window.addEventListener("pagehide", this.leave);
  }
  static host(self: Session["self"], map: MapId) {
    const s = new Session(true, self);
    s.map = map;
    void s.openHost(0);
    return s;
  }
  static join(code: string, self: Session["self"]) {
    const s = new Session(false, self);
    s.code = cleanCode(code);
    void s.openGuest();
    return s;
  }

  // --- subscriptions ------------------------------------------------------------
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  snapshot = () => this.version;
  private changed() { this.version++; this.subs.forEach((f) => f()); }
  /** Events that arrive while the arena is still loading are kept and replayed. */
  private early: [string, unknown][] = [];
  private event(from: string, e: unknown) { if (this.hooks) this.hooks.event(from, e); else this.early.push([from, e]); }
  attach(h: GameHooks) { this.hooks = h; const q = this.early; this.early = []; queueMicrotask(() => q.forEach(([f, e]) => h.event(f, e))); return () => { if (this.hooks === h) this.hooks = null; }; }
  get mine() { return this.members.find((m) => m.id === this.me); }

  // --- connecting -----------------------------------------------------------------
  private async openHost(tries: number) {
    const { Peer } = await import("peerjs");
    if (this.status === "closed") return;
    this.code = makeCode();
    const p = (this.peer = new Peer(PREFIX + this.code, { debug: 0 }));
    p.on("open", () => {
      if (this.status !== "connecting") return;
      this.me = "host";
      this.members = [{ id: "host", ...this.self, loaded: 0 }];
      this.status = "lobby";
      this.changed();
    });
    p.on("connection", (c) => this.accept(c));
    p.on("error", (e) => {
      if (e.type === "unavailable-id" && tries < 4) { p.destroy(); void this.openHost(tries + 1); }
      else if (this.status === "connecting") this.close("The matchmaking server could not be reached. Check your connection and try again.");
    });
    this.keepBroker(p);
  }
  private async openGuest() {
    const { Peer } = await import("peerjs");
    if (this.status === "closed") return;
    const p = (this.peer = new Peer({ debug: 0 }));
    this.giveUp = window.setTimeout(() => { if (this.status === "connecting") this.close("Could not connect to the host. Some work, school and mobile networks block direct connections."); }, 25000);
    p.on("open", () => {
      if (this.status !== "connecting" || this.links.size) return;
      const c = p.connect(PREFIX + this.code, { reliable: true, serialization: "json" });
      this.wire(c, "host");
      c.on("open", () => c.send({ t: "hello", v: VERSION, ...this.self } satisfies Wire));
    });
    p.on("error", (e) => {
      if (this.status !== "connecting") return;
      this.close(e.type === "peer-unavailable" ? `No room found with code ${this.code}. Check it with the host.` : "The matchmaking server could not be reached. Check your connection and try again.");
    });
    this.keepBroker(p);
  }
  /** Losing the broker does not end a match, but new players need it, so keep trying. */
  private keepBroker(p: PeerType) {
    p.on("disconnected", () => { window.setTimeout(() => { if (this.peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 2500); });
  }
  private accept(c: DataConnection) { this.wire(c, c.peer); }
  private wire(conn: DataConnection, id: string) {
    const link: Link = { conn, fast: null, seen: performance.now(), joined: !this.isHost };
    this.links.set(id, link);
    conn.on("open", () => {
      // Second channel for position updates: a lost packet is skipped, never waited for
      try {
        const ch = conn.peerConnection.createDataChannel("state", { negotiated: true, id: 77, ordered: false, maxRetransmits: 0 });
        ch.onmessage = (m) => { link.seen = performance.now(); if (link.joined) this.hooks?.state(id, JSON.parse(m.data as string)); };
        link.fast = ch;
      } catch { /* the main channel carries state instead */ }
    });
    conn.on("data", (d) => { link.seen = performance.now(); this.receive(id, link, d as Wire & { fast?: unknown }); });
    conn.on("close", () => this.lost(id));
    conn.on("error", () => this.lost(id));
  }

  // --- messages -------------------------------------------------------------------
  private receive(id: string, link: Link, m: Wire & { fast?: unknown }) {
    if (!m || typeof m !== "object") return;
    if (m.fast !== undefined) { if (link.joined) this.hooks?.state(id, m.fast); return; }
    if (m.t === "bye") return this.lost(id);
    if (this.isHost) {
      if (m.t === "hello") {
        const why = m.v !== VERSION ? "The host is running a different version. Both players should reload the page." : this.status === "playing" ? "That match has already started. Ask the host to return to the lobby." : this.members.length >= MAX_PLAYERS ? "That room is full." : "";
        if (why) { link.conn.send({ t: "no", why } satisfies Wire); window.setTimeout(() => { this.links.delete(id); link.conn.close(); }, 800); return; }
        link.joined = true;
        const base = cleanName(String(m.name)) || "Player", taken = new Set(this.members.map((x) => x.name));
        let name = base;
        for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
        this.members = [...this.members, { id, name, hero: Math.max(0, Math.min(3, m.hero | 0)), camo: String(m.camo), loaded: 0 }];
        this.publish();
      } else if (!link.joined) return;
      else if (m.t === "hero") { this.patch(id, { hero: Math.max(0, Math.min(3, m.hero | 0)) }); this.publish(); }
      else if (m.t === "loaded") { this.patch(id, { loaded: m.run }); this.publish(); }
      else if (m.t === "g" && m.run === this.run) this.event(id, m.e);
      return;
    }
    if (m.t === "no") this.close(m.why);
    else if (m.t === "lobby") {
      window.clearTimeout(this.giveUp);
      this.me = m.you;
      const gone = this.members.filter((x) => !m.members.some((y) => y.id === x.id));
      this.members = m.members;
      this.map = m.map;
      if (m.run !== this.run) this.early = [];
      this.run = m.run;
      this.status = m.playing ? "playing" : "lobby";
      gone.forEach((x) => this.hooks?.left(x.id, x.name));
      this.changed();
    } else if (m.t === "g" && m.run === this.run) this.event(m.from, m.e);
  }
  private patch(id: string, p: Partial<Member>) { this.members = this.members.map((m) => (m.id === id ? { ...m, ...p } : m)); }
  private publish() {
    for (const [id, l] of this.links) if (l.joined && l.conn.open) l.conn.send({ t: "lobby", you: id, members: this.members, map: this.map, run: this.run, playing: this.status === "playing" } satisfies Wire);
    this.changed();
  }
  private lost(id: string) {
    const l = this.links.get(id);
    if (!l || this.status === "closed") return;
    this.links.delete(id);
    try { l.conn.close(); } catch { /* already closed */ }
    if (!this.isHost) { this.close(this.status === "connecting" ? "Could not connect to the host. Some work, school and mobile networks block direct connections." : "The connection to the host was lost."); return; }
    const m = this.members.find((x) => x.id === id);
    if (!m) return;
    this.members = this.members.filter((x) => x.id !== id);
    this.hooks?.left(id, m.name);
    this.publish();
  }
  private heartbeat() {
    const now = performance.now(), stalled = now - this.lastBeat > 5000;
    this.lastBeat = now;
    for (const [id, l] of [...this.links]) {
      // If this page itself froze, everyone's messages are still queued up unread: that is not silence
      if (stalled) l.seen = now;
      const loading = this.status === "playing" && this.members.find((m) => m.id === id)?.loaded !== this.run;
      if (now - l.seen > (loading ? LOADING_SILENCE : SILENCE)) this.lost(id);
      else if (l.conn.open) l.conn.send({ t: "ping" } satisfies Wire);
    }
  }

  // --- lobby actions --------------------------------------------------------------
  setHero(hero: number) {
    this.self.hero = hero;
    if (this.isHost) { this.patch(this.me, { hero }); this.publish(); }
    else this.links.get("host")?.conn.send({ t: "hero", hero } satisfies Wire);
  }
  setMap(map: MapId) { if (this.isHost) { this.map = map; this.publish(); } }
  start() { if (!this.isHost || this.status === "closed") return; this.run++; this.early = []; this.status = "playing"; this.publish(); }
  toLobby() { if (!this.isHost || this.status === "closed") return; this.status = "lobby"; this.publish(); }
  loaded() {
    if (this.isHost) { this.patch(this.me, { loaded: this.run }); this.publish(); }
    else this.links.get("host")?.conn.send({ t: "loaded", run: this.run } satisfies Wire);
  }
  get pending() { return this.members.filter((m) => m.loaded !== this.run); }

  // --- game traffic ----------------------------------------------------------------
  /** Reliable, ordered. Guests always talk to the host; the host may address one player or skip one. */
  send(e: unknown, o: { to?: string; skip?: string; from?: string } = {}) {
    const m: Wire = { t: "g", run: this.run, from: o.from ?? this.me, e };
    for (const [id, l] of this.links) if (l.joined && l.conn.open && (!o.to || o.to === id) && o.skip !== id) l.conn.send(m);
  }
  /** Unreliable, latest-wins. */
  sendState(d: unknown) {
    let text = "";
    for (const l of this.links.values()) {
      if (!l.joined) continue;
      if (l.fast?.readyState === "open") { if (l.fast.bufferedAmount < 64000) l.fast.send((text ||= JSON.stringify(d))); }
      else if (l.conn.open) l.conn.send({ fast: d });
    }
  }
  leave = () => {
    if (this.status === "closed") return;
    for (const l of this.links.values()) if (l.conn.open) l.conn.send({ t: "bye" } satisfies Wire);
    this.close("");
  };
  private close(notice: string) {
    if (this.status === "closed") return;
    this.status = "closed";
    this.notice = notice;
    window.clearInterval(this.beat);
    window.clearTimeout(this.giveUp);
    window.removeEventListener("pagehide", this.leave);
    const p = this.peer;
    this.peer = null;
    // Give the goodbye a moment to leave before tearing the connection down
    window.setTimeout(() => p?.destroy(), 250);
    this.changed();
  }
}
