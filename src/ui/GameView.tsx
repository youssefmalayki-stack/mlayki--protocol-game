import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, HeartPulse, Heart, PersonStanding, Shield, Trophy } from "lucide-react";
import { ENEMIES, HEROES, MAPS, PICKUPS, WEAPONS, WEAPON_ORDER, type MapId, type PickupId } from "@/game/config";
import { Game, type Banner, type HudState, type RunStats } from "@/game/engine";
import { sound } from "@/game/audio";
import type { AbilityHud } from "@/game/abilities";
import { addScore, getBest } from "@/game/storage";
import type { Session } from "@/net/session";
import { cn } from "@/utils/cn";
import { AbilityIcon, GhostButton, NeonButton, SettingsForm, WeaponIcon } from "./shared";
import { CONTROLS } from "./Menus";

interface Props { map: MapId; hero: number; session?: Session | null; onLobby?: () => void; onRestart: () => void; onMaps: () => void; onMenu: () => void }
interface Feed { id: number; text: string; pts: number; color: string }
interface Hurt { id: number; angle: number; shield: boolean }

export function GameView({ map, hero, session = null, onRestart, onMaps, onMenu, onLobby }: Props) {
  const host = useRef<HTMLDivElement>(null), overlay = useRef<HTMLDivElement>(null), game = useRef<Game | null>(null);
  const [load, setLoad] = useState({ f: 0, label: "INITIALISING" });
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [mark, setMark] = useState<{ id: number; kind: string } | null>(null);
  const [feed, setFeed] = useState<Feed[]>([]);
  const [hurts, setHurts] = useState<Hurt[]>([]);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [got, setGot] = useState<{ id: number; p: PickupId } | null>(null);
  const [over, setOver] = useState<{ s: RunStats; rank: number; prev: number } | null>(null);
  const [xp, setXp] = useState<{ id: number; n: number; label: string; level?: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const info = MAPS.find((m) => m.id === map)!;
  // Panels shrink together on small windows instead of colliding
  useEffect(() => {
    const fit = () => setZoom(Math.max(0.5, Math.min(1.15, window.innerWidth / 1280, window.innerHeight / 700)));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  useEffect(() => {
    let live = true, n = 0;
    const g = new Game(host.current!, map, hero, {
      hud: (h) => live && setHud(h),
      hit: (kind) => live && setMark({ id: ++n, kind }),
      hurt: (angle, _a, shield) => { if (!live) return; const id = ++n; setHurts((l) => [...l.slice(-4), { id, angle, shield }]); setTimeout(() => live && setHurts((l) => l.filter((x) => x.id !== id)), 1000); },
      feed: (text, pts, color) => { if (!live) return; const id = ++n; setFeed((l) => [...l.slice(-4), { id, text, pts, color }]); setTimeout(() => live && setFeed((l) => l.filter((x) => x.id !== id)), 2800); },
      banner: (b) => { if (!live) return; setBanner(b); setTimeout(() => live && setBanner((x) => (x?.id === b.id ? null : x)), b.tone === "clear" ? 5000 : 3200); },
      pickup: (p) => { if (!live) return; const id = ++n; setGot({ id, p }); setTimeout(() => live && setGot((x) => (x?.id === id ? null : x)), 1800); },
      paused: (p) => { if (!live) return; if (!p) setStarted(true); setPaused(p); },
      over: (s) => { if (!live) return; const prev = getBest(map).score; setOver({ s, prev, rank: addScore(map, { score: s.score, wave: s.wave, kills: s.kills, cls: HEROES[hero].name, team: s.team.length || undefined, at: Date.now() }) }); },
      // Written straight to CSS so the reticle and scope move every frame without re-rendering
      reticle: (px, ads, scope) => { const e = overlay.current?.style; if (!e) return; e.setProperty("--g", `${Math.max(3, Math.min(90, px)).toFixed(1)}px`); e.setProperty("--ads", ads.toFixed(3)); e.setProperty("--scope", scope.toFixed(3)); },
      xp: (amount, label, level) => { if (!live) return; const id = ++n; setXp({ id, n: amount, label, level }); setTimeout(() => live && setXp((x) => (x?.id === id ? null : x)), 2400); },
    }, session);
    game.current = g;
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = g;
    g.load((f, label) => { if (live) { setLoad({ f, label }); if (f >= 1) setReady(true); } }).catch((e) => {
      console.error(e);
      if (live) setError("The arena could not start. This game needs WebGL 2: check that hardware acceleration is enabled in your browser, then reload.");
    });
    return () => { live = false; g.dispose(); game.current = null; };
  }, [map, hero, session]);

  const radar = useCallback((el: HTMLCanvasElement | null) => { if (game.current) game.current.radar = el; }, []);
  const engage = useCallback(() => game.current?.lock(), []);
  const w = hud ? WEAPONS[hud.weapon] : null, low = hud ? hud.hp / hud.maxHp < 0.3 : false;

  return (
    <div className="relative h-full w-full overflow-hidden bg-ink select-none">
      <div ref={host} className="absolute inset-0" />

      {/* HUD */}
      <div ref={overlay} className={cn("pointer-events-none absolute inset-0 z-10 transition-opacity", (!hud || paused || over) && "opacity-0")} style={{ "--g": "8px", "--ads": 0, "--scope": 0 } as React.CSSProperties}>
        <Scope breath={hud?.breath ?? 1} />
        <div className="absolute top-1/2 left-1/2" style={{ opacity: "calc(1 - var(--ads) * 1.8)" }}>
          {[0, 90, 180, 270].map((q) => <span key={q} className="absolute h-2.5 w-0.5 bg-white shadow-[0_0_3px_#000]" style={{ transform: `translate(-50%,-50%) rotate(${q}deg) translateY(calc(-1 * var(--g) - 5px))` }} />)}
          <span className="absolute h-0.5 w-0.5 -translate-1/2 bg-white shadow-[0_0_3px_#000]" />
        </div>
        {mark && <HitMark key={mark.id} kind={mark.kind} />}
        {hurts.map((h) => (
          <div key={h.id} className="anim-hurt absolute top-1/2 left-1/2" style={{ rotate: `${h.angle}rad` }}>
            <svg width="300" height="300" viewBox="-150 -150 300 300" className="-translate-1/2"><path d="M-46 -112 A121 121 0 0 1 46 -112 L30 -98 A102 102 0 0 0 -30 -98 Z" fill={h.shield ? "#3db8ff" : "#ff3b3b"} opacity=".85" /></svg>
          </div>
        ))}

        <div className="absolute inset-0" style={{ zoom }}>
        {hud && w && (
          <>
            <div className="absolute top-5 left-5 flex w-68 flex-col gap-3">
            <div className="hud-panel clip-btn px-5 py-3">
              <div className="flex items-baseline gap-3"><span className="font-orbitron text-4xl leading-none font-black tabular-nums">{String(hud.wave).padStart(2, "0")}</span><span className="font-orbitron text-sm font-semibold text-cyan-200">WAVE</span></div>
              {hud.waiting.length > 0 ? <div className="mt-2 text-base font-semibold text-amber-200">Waiting for {hud.waiting.join(", ")}</div> : hud.next > 0 ? <div className="mt-2 text-base font-semibold text-amber-200">Next wave in {hud.next}s</div> : (
                <>
                  <div className="mt-2 text-base font-semibold"><span className="tabular-nums">{hud.left}</span> {hud.left === 1 ? "hostile" : "hostiles"} left</div>
                  {hud.gates.length > 0 && <div className="mt-1 text-base font-semibold text-red-300">Entering: gate {hud.gates.join(", ")}</div>}
                  <div className="mt-1.5 h-1 w-40 bg-white/15"><div className="h-full bg-red-400 transition-[width]" style={{ width: `${(hud.left / Math.max(1, hud.total)) * 100}%` }} /></div>
                </>
              )}
            </div>

            <div className="hud-panel clip-btn px-5 py-3">
              <div className="font-orbitron text-xs font-bold tracking-wider text-cyan-200">{hud.objective.title}</div>
              <div className="mt-1 text-sm font-semibold text-white/85">{hud.objective.detail}</div>
              {hud.objective.kind === "defend" ? (
                <>
                  <div className="mt-2 h-2.5 bg-white/15"><div className={cn("h-full transition-[width]", hud.objective.progress > 0.4 ? "bg-cyan-400" : hud.objective.progress > 0.2 ? "bg-amber-400" : "bg-red-500")} style={{ width: `${hud.objective.progress * 100}%` }} /></div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{hud.objective.coreHp} / {hud.objective.coreMax}</div>
                </>
              ) : (
                <>
                  <div className="mt-2 h-2.5 bg-white/15"><div className="h-full bg-cyan-400 transition-[width]" style={{ width: `${hud.objective.progress * 100}%` }} /></div>
                  <div className="mt-1 text-sm font-semibold tabular-nums">{hud.objective.zoneT}s to rotate · {hud.objective.captured} captured</div>
                </>
              )}
              <div className="mt-2 border-t border-white/10 pt-2">
                <div className="flex items-center justify-between text-sm font-semibold"><span>Extraction</span><span className="tabular-nums">Wave {Math.min(hud.wave, hud.finalWave)} / {hud.finalWave}</span></div>
                <div className="mt-1 h-1.5 bg-white/15"><div className="h-full bg-emerald-400 transition-[width]" style={{ width: `${(Math.min(hud.wave, hud.finalWave) / hud.finalWave) * 100}%` }} /></div>
              </div>
              <div className="mt-2 border-t border-white/10 pt-2">
                <div className="flex items-center justify-between text-sm font-semibold"><span>Level {hud.level}</span><span className="tabular-nums">{hud.xpInto} / {hud.xpNext} XP</span></div>
                <div className="mt-1 h-1.5 bg-white/15"><div className="h-full bg-amber-400 transition-[width]" style={{ width: `${(hud.xpInto / hud.xpNext) * 100}%` }} /></div>
              </div>
            </div>
            {hud.team.length > 0 && (
              <ul className="hud-panel clip-btn space-y-2 px-5 py-3">
                {hud.team.map((t, i) => (
                  <li key={i}>
                    <div className="flex justify-between text-base leading-tight font-semibold"><span style={{ color: t.color }}>{t.name}</span>{t.down && <span className="text-red-300">{t.revive > 0 ? "Reviving" : "Down"}</span>}</div>
                    <div className="mt-1 h-1.5 bg-white/15"><div className={cn("h-full", t.down ? "bg-amber-300" : t.hp < 0.3 ? "bg-red-500" : "bg-emerald-400")} style={{ width: `${(t.down ? t.revive : t.hp) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
            </div>

            <div className="absolute top-5 right-5 flex w-72 flex-col items-end gap-3">
              <div className="hud-text text-right">
                <div className="font-orbitron text-3xl leading-none font-black tabular-nums">{hud.score.toLocaleString()}</div>
                {hud.combo > 1 && <div className="mt-1.5 font-orbitron text-sm font-bold text-amber-300">{hud.combo} STREAK{hud.mult > 1 && <span className="ml-2 text-white">x{hud.mult}</span>}</div>}
              </div>
              <div className="relative h-33 w-33 shrink-0 rounded-full border border-cyan-300/35 bg-ink/60"><div className="absolute inset-1/4 rounded-full border border-cyan-300/15" /><canvas ref={radar} width={132} height={132} className="absolute inset-0 h-full w-full" /></div>
            <div className="flex w-full flex-col gap-1.5">
              {hud.challenges.map((c, i) => (
                <div key={i} className={cn("hud-panel flex w-full items-center gap-2 px-3 py-1.5 text-sm font-semibold", c.done && "border-emerald-400/60")}>
                  <span className={cn("flex-1 text-right", c.done ? "text-emerald-300" : "text-white/90")}>{c.done ? "✓ " : ""}{c.name}</span>
                  <span className="tabular-nums text-white/75">{c.cur}/{c.target}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-col items-end gap-1">
              {feed.map((f) => <div key={f.id} className="anim-feed hud-text flex gap-3 text-base font-semibold"><span style={{ color: f.color }}>{f.text}</span><span className="tabular-nums">{f.pts > 0 && `+${f.pts}`}</span></div>)}
            </div>
            </div>

            {hud.boss && (
              <div className="absolute top-6 left-1/2 w-[min(38vw,34rem)] -translate-x-1/2 text-center">
                <div className="neon-red font-orbitron text-lg font-bold">{hud.boss.name}</div>
                <div className="mt-1.5 h-2.5 border border-red-400/60 bg-ink/80 p-px"><div className="h-full bg-red-500 transition-[width]" style={{ width: `${hud.boss.hp * 100}%` }} /></div>
              </div>
            )}

            <div className="absolute bottom-5 left-5 w-72">
              <div className="mb-3 flex gap-2">
                {hud.powers.map((p) => {
                  const d = PICKUPS[p.id];
                  return <div key={p.id} className="hud-panel px-3 py-1.5" style={{ borderColor: d.css }}><div className="font-orbitron text-xs font-bold" style={{ color: d.css }}>{d.name}</div><div className="mt-1 h-1 w-20 bg-white/15"><div className="h-full" style={{ width: `${(p.left / d.duration!) * 100}%`, background: d.css }} /></div></div>;
                })}
              </div>
              <div className="hud-panel clip-btn px-4 py-3">
                <div className="flex items-center gap-2.5 text-sky-300"><Shield size={16} fill="currentColor" /><div className="h-2 flex-1 bg-white/12"><div className="h-full bg-sky-400 transition-[width]" style={{ width: `${hud.shield}%` }} /></div><span className="w-9 text-right font-orbitron text-sm font-bold tabular-nums">{hud.shield}</span></div>
                <div className={cn("mt-2 flex items-center gap-2.5", low ? "text-red-400" : "text-emerald-300")}><Heart size={16} fill="currentColor" className={low ? "anim-pulse" : ""} /><div className="h-3.5 flex-1 bg-white/12"><div className={cn("h-full transition-[width]", low ? "bg-red-500" : "bg-emerald-400")} style={{ width: `${(hud.hp / hud.maxHp) * 100}%` }} /></div><span className="w-9 text-right font-orbitron text-lg font-black tabular-nums">{hud.hp}</span></div>
                <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-white/85"><StanceIcon stance={hud.sliding ? "slide" : hud.stance} />{hud.sliding ? "Sliding" : { stand: "Standing", crouch: "Crouched", prone: "Prone" }[hud.stance]}</div>
              </div>
            </div>

            <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-3">{hud.abilities.map((q) => <AbilitySlot key={q.id} a={q} />)}</div>

            <div className="absolute right-5 bottom-5 flex flex-col items-end gap-3">
              <div className="hud-panel clip-btn px-5 py-3 text-right">
                <div className="font-orbitron text-sm font-bold" style={{ color: w.color }}>{w.name}</div>
                {w.heat ? (
                  <>
                    <div className="mt-1 flex items-baseline justify-end gap-2"><span className={cn("font-orbitron text-5xl leading-none font-black tabular-nums", hud.heat > 0.7 && "text-orange-400")}>{Math.round(hud.heat * 100)}</span><span className="font-orbitron text-lg text-white/75">HEAT</span></div>
                    <div className="mt-2 h-1.5 w-44 bg-white/15"><div className="h-full" style={{ width: `${hud.heat * 100}%`, background: hud.heat > 0.7 ? "#ff7a2a" : w.color }} /></div>
                    <div className="mt-1.5 h-5 text-sm font-semibold text-white/85">{hud.venting ? "Venting" : hud.heat > 0.7 ? "R to vent" : ""}</div>
                  </>
                ) : (
                  <>
                    <div className="mt-1 flex items-baseline justify-end gap-2"><span className={cn("font-orbitron text-5xl leading-none font-black tabular-nums", hud.ammo <= w.mag * 0.25 && "text-red-400")}>{hud.ammo}</span><span className="font-orbitron text-lg text-white/75 tabular-nums">/ {hud.reserve}</span></div>
                    <div className="mt-2 h-1.5 w-44 bg-white/15"><div className="h-full" style={{ width: `${(hud.reloading > 0 ? hud.reloading : hud.ammo / w.mag) * 100}%`, background: hud.reloading > 0 ? "#fff" : w.color }} /></div>
                    <div className="mt-1.5 h-5 text-sm font-semibold text-white/85">{hud.reloading > 0 ? "Reloading" : hud.ammo + hud.reserve === 0 ? "Empty: switch weapon" : hud.ammo <= w.mag * 0.25 && hud.reserve > 0 ? "R to reload" : ""}</div>
                  </>
                )}
              </div>
              <div className="flex gap-1.5">
                {WEAPON_ORDER.map((id, i) => {
                  const on = id === hud.weapon, empty = hud.empty[id];
                  return <div key={id} className={cn("flex w-12 flex-col items-center border bg-ink/70 px-1 pt-1 pb-0.5", empty && "opacity-45")} style={{ borderColor: on ? WEAPONS[id].color : "#ffffff30", color: on ? WEAPONS[id].color : "#ffffffcc" }}><WeaponIcon id={id} className="h-5 w-9" /><span className="font-tech text-xs">{i + 1}</span></div>;
                })}
              </div>
            </div>

          </>
        )}

        {hud?.down && (
          <div className="absolute inset-x-0 top-[38%] text-center">
            <div className="neon-red font-display text-6xl">YOU'RE DOWN</div>
            <p className="hud-text mt-3 text-xl font-semibold">{hud.team.some((t) => !t.down) ? "A teammate can revive you by standing next to you" : "The whole team is down"}</p>
            <div className="mx-auto mt-4 flex w-64 items-center gap-3"><HeartPulse size={22} className="text-emerald-300" /><div className="h-2.5 flex-1 bg-white/20"><div className="h-full bg-emerald-400" style={{ width: `${hud.down.revive * 100}%` }} /></div></div>
          </div>
        )}
        {xp && <div key={xp.id} className="anim-feed hud-text absolute inset-x-0 bottom-[21%] text-center"><span className="font-orbitron text-lg font-bold text-amber-300">+{xp.n} XP</span><span className="ml-3 text-lg font-semibold">{xp.label}</span>{xp.level && <span className="ml-3 font-orbitron text-lg font-bold text-cyan-200">LEVEL {xp.level}</span>}</div>}
        {got && <div key={got.id} className="anim-feed hud-text absolute inset-x-0 bottom-[24%] text-center"><span className="font-orbitron text-lg font-bold" style={{ color: PICKUPS[got.p].css }}>{PICKUPS[got.p].name}</span><span className="ml-3 text-lg font-semibold">{PICKUPS[got.p].hint}</span></div>}
        {banner && (
          <div key={banner.id} className={cn("absolute inset-x-0 top-[17%] text-center", banner.tone === "clear" ? "anim-banner-long" : "anim-banner")}>
            <div className={cn("font-display text-6xl lg:text-7xl", banner.tone === "boss" ? "neon-red" : banner.tone === "clear" ? "neon-amber" : "neon-cyan")}>{banner.title}</div>
            <div className="hud-text mt-2 font-orbitron text-base font-semibold">{banner.sub}</div>
            {banner.gates && banner.gates.length > 0 && <div className="mt-4 flex justify-center gap-2">{banner.gates.map((q) => <span key={q} className="border border-red-400 bg-red-500/25 px-3 py-1 font-orbitron text-base font-bold">GATE {q}</span>)}</div>}
            {banner.lines && <div className="mx-auto mt-4 w-80 max-w-full">{banner.lines.map(([l, v]) => <div key={l} className="hud-text flex justify-between border-b border-white/20 py-1 text-lg font-semibold"><span>{l}</span><span className="text-amber-200 tabular-nums">+{v}</span></div>)}</div>}
          </div>
        )}
        </div>
      </div>

      {/* Loading */}
      {!ready && !error && (
        <div className="absolute inset-0 z-30 bg-ink">
          <img src={info.image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-55" />
          <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/30 to-transparent" />
          <div className="absolute inset-x-6 bottom-12 sm:inset-x-14">
            <h1 className="font-display text-4xl sm:text-6xl">{info.name}</h1>
            <div className="mt-5 h-1.5 bg-white/15" role="progressbar" aria-valuenow={Math.round(load.f * 100)} aria-valuemin={0} aria-valuemax={100}><div className="h-full transition-[width] duration-200" style={{ width: `${load.f * 100}%`, background: info.accent }} /></div>
            <div className="mt-3 font-tech text-sm text-white/80">{load.label}</div>
          </div>
        </div>
      )}
      {error && <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-6 bg-ink p-8 text-center"><p className="max-w-md text-lg">{error}</p><GhostButton onClick={onMenu}>MAIN MENU</GhostButton></div>}

      {/* Ready / pause */}
      {ready && paused && !over && (
        <div className="anim-fade-in absolute inset-0 z-30 flex overflow-y-auto bg-ink/75 p-5">
          {!started ? (
            <div className="m-auto max-w-2xl text-center">
              <h1 className="font-display text-5xl sm:text-6xl">{info.name}</h1>
              <NeonButton autoFocus onClick={engage} className="mx-auto mt-8 px-14 text-lg">START<ChevronRight size={22} strokeWidth={2.6} /></NeonButton>
              <dl className="mt-10 grid gap-x-10 gap-y-2 text-left sm:grid-cols-2">{CONTROLS.map(([k, v]) => <div key={k} className="flex justify-between gap-4 text-base"><dt className="font-tech text-cyan-100">{k}</dt><dd className="text-right text-white/85">{v}</dd></div>)}</dl>
            </div>
          ) : (
            <div className="clip-card m-auto grid w-full max-w-3xl gap-8 border border-cyan-400/30 bg-panel p-7 sm:grid-cols-[1fr_1.4fr]">
              <div className="flex flex-col">
                <h1 className="font-display text-4xl">{session ? "MENU" : "PAUSED"}</h1>
                {session && <p className="mt-2 text-lg leading-snug text-amber-200">The match is still running.</p>}
                {hud && <p className="mt-2 text-lg text-white/80">Wave {Math.max(1, hud.wave)}, {hud.score.toLocaleString()} points</p>}
                <div className="mt-6 flex flex-1 flex-col gap-3">
                  <NeonButton autoFocus onClick={engage} className="px-4">RESUME</NeonButton>
                  {session ? (
                    <>
                      {session.isHost && <GhostButton onClick={onLobby!}>END MATCH</GhostButton>}
                      <GhostButton onClick={onMenu}>LEAVE ROOM</GhostButton>
                    </>
                  ) : (
                    <>
                      <GhostButton onClick={onRestart}>RESTART</GhostButton>
                      <GhostButton onClick={onMaps}>CHANGE ARENA</GhostButton>
                      <GhostButton onClick={onMenu}>MAIN MENU</GhostButton>
                    </>
                  )}
                </div>
              </div>
              <SettingsForm />
            </div>
          )}
        </div>
      )}

      {over && <GameOver over={over} mapName={info.name} session={session} onRestart={onRestart} onMaps={session ? onLobby! : onMaps} onMenu={onMenu} />}
    </div>
  );
}

function HitMark({ kind }: { kind: string }) {
  const c = kind === "kill" ? "#ff3b4d" : kind === "head" ? "#ffd23c" : kind === "block" ? "#8fb4c8" : "#ffffff", big = kind === "kill" ? 15 : 11;
  return (
    <div className="absolute top-1/2 left-1/2 -translate-1/2">
      <svg className="anim-marker" width="64" height="64" viewBox="-32 -32 64 64" stroke={c} strokeWidth={kind === "kill" ? 3.4 : 2.4}>
        {[45, 135, 225, 315].map((a) => <line key={a} x1={0} x2={0} y1={-9} y2={-9 - big} transform={`rotate(${a})`} />)}
      </svg>
    </div>
  );
}
function Scope({ breath }: { breath: number }) {
  // Opacity and scale follow the aim, so the optic arrives with the weapon instead of popping in
  return (
    <div className="absolute inset-0" style={{ opacity: "var(--scope)", transform: "scale(calc(1.35 - .35 * var(--scope)))", background: "radial-gradient(circle at center, transparent 0 calc(41vh - 26px), #02050466 calc(41vh - 8px), #05070a calc(41vh - 1px), #000 calc(41vh + 5px))" }}>
      <svg className="absolute top-1/2 left-1/2 h-[82vh] w-[82vh] -translate-1/2" viewBox="-100 -100 200 200" stroke="#060906" strokeWidth=".35">
        <circle r="98" fill="none" stroke="#7fd0ff" strokeOpacity=".16" strokeWidth="1.2" />
        <line x1="-98" x2="-22" y1="0" y2="0" strokeWidth="1.5" /><line x1="22" x2="98" y1="0" y2="0" strokeWidth="1.5" /><line y1="40" y2="98" x1="0" x2="0" strokeWidth="1.5" />
        <line x1="-22" x2="-2.4" y1="0" y2="0" /><line x1="2.4" x2="22" y1="0" y2="0" /><line x1="0" x2="0" y1="-98" y2="-2.4" /><line x1="0" x2="0" y1="2.4" y2="40" />
        {[1, 2, 3, 4].map((i) => <g key={i}><line x1={i % 2 ? -1.6 : -3} x2={i % 2 ? 1.6 : 3} y1={i * 8} y2={i * 8} />{[-1, 1].map((q) => <line key={q} y1={i % 2 ? -1.2 : -2.2} y2={i % 2 ? 1.2 : 2.2} x1={q * i * 5} x2={q * i * 5} />)}</g>)}
        <circle r=".7" fill="#ff3020" stroke="none" />
      </svg>
      <div className="absolute bottom-[13%] left-1/2 w-40 -translate-x-1/2 text-center text-sm font-semibold text-white/90">Shift to hold breath<div className="mt-1 h-1 bg-white/25"><div className="h-full bg-white" style={{ width: `${breath * 100}%` }} /></div></div>
    </div>
  );
}
function AbilitySlot({ a }: { a: AbilityHud }) {
  const ready = a.state === "ready", active = a.state === "active", cool = a.state === "cooldown", turn = active ? 1 - a.k : cool || a.state === "cast" ? a.k : 1;
  return (
    <div className="flex w-20 flex-col items-center" aria-label={`${a.name}: ${a.state}`}>
      <div className="relative h-16 w-16 bg-ink/80" style={{ boxShadow: active ? `0 0 18px ${a.color}` : undefined }}>
        <div className="absolute inset-0" style={{ background: `conic-gradient(${cool ? "#ffffff70" : a.color} ${turn * 360}deg, #ffffff1f 0)` }} />
        <div className={cn("absolute inset-[3px] flex items-center justify-center", active ? "bg-ink/55" : "bg-ink/92")} style={{ color: cool ? "#ffffff80" : a.color }}><AbilityIcon id={a.id} /></div>
        {(cool || active) && <span className="hud-text absolute inset-0 flex items-center justify-center font-orbitron text-xl font-black tabular-nums">{a.left >= 9.95 ? Math.ceil(a.left) : a.left.toFixed(1)}</span>}
        <span className={cn("absolute -top-2 -left-2 flex h-6 w-6 items-center justify-center font-orbitron text-xs font-black", ready ? "text-ink" : "bg-slate-700 text-white")} style={ready ? { background: a.color } : undefined}>{a.key}</span>
      </div>
      <span className="hud-text mt-1.5 text-center text-xs leading-tight font-bold whitespace-nowrap" style={{ color: ready || active ? "#fff" : "#ffffffb0" }}>{a.name}</span>
    </div>
  );
}
function StanceIcon({ stance }: { stance: "stand" | "crouch" | "prone" | "slide" }) {
  if (stance === "stand") return <PersonStanding size={18} aria-hidden="true" />;
  const d = { crouch: "M9 4a2 2 0 1 0 .01 0M10 9l-3 5 5 2v5M10 9l5 3M7 14l-3 6", prone: "M4 13a2 2 0 1 0 .01 0M7 16h7l7 1M9 16l-1 4", slide: "M6 6a2 2 0 1 0 .01 0M7 10l4 6 10 2M8 12l-3 5M11 16l6-3" }[stance];
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function GameOver({ over, mapName, session, onRestart, onMaps, onMenu }: { over: { s: RunStats; rank: number; prev: number }; mapName: string; session: Session | null; onRestart: () => void; onMaps: () => void; onMenu: () => void }) {
  const { s, rank, prev } = over, record = s.score > prev && s.score > 0, win = s.win;
  const t = `${Math.floor(s.time / 60)}:${String(Math.floor(s.time % 60)).padStart(2, "0")}`;
  useEffect(() => { if (record) sound.waveClear(); }, [record]);
  return (
    <div className="anim-fade-in absolute inset-0 z-40 flex overflow-y-auto bg-ink/80 p-5">
      <div className="m-auto w-full max-w-3xl">
        <h1 className={cn("font-display text-6xl sm:text-7xl", win ? "neon-cyan" : "neon-red")}>{win ? "EXTRACTION COMPLETE" : s.reason === "core" ? "CORE DESTROYED" : session ? "TEAM WIPED" : "YOU FELL"}</h1>
        <p className="mt-2 text-xl text-white/85">{win ? `You held ${mapName} for all ${s.wave} waves` : s.reason === "core" ? `The objective fell on wave ${s.wave} at ${mapName}` : `Overrun on wave ${s.wave} at ${mapName}`}</p>
        <div className="mt-6 flex flex-wrap items-end gap-x-8 gap-y-2">
          <span className="font-orbitron text-5xl font-black tabular-nums sm:text-6xl">{s.score.toLocaleString()}</span>
          <span className="flex items-center gap-2 pb-1 text-lg font-semibold text-amber-200">{record ? <><Trophy size={20} />New high score</> : rank > 0 ? <><Trophy size={20} />Rank {rank} on this arena. Best is {prev.toLocaleString()}</> : `Best is ${prev.toLocaleString()}`}</span>
          <span className="pb-1 text-lg font-semibold text-cyan-200">+{s.xp.toLocaleString()} XP · Level {s.level}</span>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-3 border-t border-white/15 pt-5 sm:grid-cols-5">
          {([["Kills", s.kills], ["Headshots", s.headshots], ["Accuracy", `${Math.round(s.accuracy * 100)}%`], ["Best streak", s.bestCombo], ["Survived", t]] as const).map(([k, v]) => <div key={k}><dd className="font-orbitron text-2xl font-bold tabular-nums">{v}</dd><dt className="text-base text-white/75">{k}</dt></div>)}
        </dl>
        {s.byType.length > 0 && <div className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-base">{s.byType.map(([id, n]) => <span key={id} style={{ color: ENEMIES[id].color }}>{ENEMIES[id].name} <b className="text-white">{n}</b></span>)}</div>}
        {s.team.length > 0 && (
          <ol className="mt-5 border-t border-white/15 pt-4">
            {s.team.map((t, i) => <li key={i} className="flex items-baseline gap-4 py-1 text-lg"><span className="w-5 text-white/65 tabular-nums">{i + 1}</span><span className="font-semibold" style={{ color: t.color }}>{t.name}{t.you && " (you)"}</span><span className="ml-auto text-white/80 tabular-nums">{t.kills} kills</span><span className="w-24 text-right font-orbitron font-bold tabular-nums">{t.score.toLocaleString()}</span></li>)}
          </ol>
        )}
        {s.challenges.length > 0 && <div className="mt-4 text-base font-semibold text-emerald-300">Challenges complete: {s.challenges.length}</div>}
        <div className="mt-8 flex flex-wrap gap-3">
          {!session || session.isHost ? (
            <>
              <NeonButton autoFocus onClick={onRestart} className="px-12">FIGHT AGAIN</NeonButton>
              <GhostButton onClick={onMaps}>{session ? "BACK TO LOBBY" : "CHANGE ARENA"}</GhostButton>
            </>
          ) : <p className="self-center pr-3 text-lg font-semibold text-white/85">Waiting for the host to start the next match</p>}
          <GhostButton onClick={onMenu}>{session ? "LEAVE ROOM" : "MAIN MENU"}</GhostButton>
        </div>
      </div>
    </div>
  );
}
