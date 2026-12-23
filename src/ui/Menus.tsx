import { useState } from "react";
import { ArrowLeft, Award, ChevronRight, Crosshair, Settings as Cog, Skull, Trophy, Users } from "lucide-react";
import { BADGES, CAMOS, dailyChallenges, dailyProgress, levelFor, setCamo, useProfile } from "@/game/progression";
import { cn } from "@/utils/cn";
import { ENEMIES, HEROES, MAPS, PICKUPS, WEAPONS, WEAPON_ORDER, type MapId } from "@/game/config";
import { sound } from "@/game/audio";
import { getBest, getScores } from "@/game/storage";
import { GhostButton, Modal, MuteButton, NeonButton, SettingsForm, WeaponIcon } from "./shared";


export function MainMenu({ onDeploy, onOnline }: { onDeploy: () => void; onOnline: () => void }) {
  const [modal, setModal] = useState<"brief" | "settings" | "scores" | "profile" | null>(null);
  const profile = useProfile(), lv = levelFor(profile.xp);
  const best = Math.max(...MAPS.map((m) => getBest(m.id).score));
  return (
    <div className="relative h-full w-full overflow-hidden bg-ink select-none">
      <img src="/images/hero-bg.jpg" alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover object-[62%_center]" />
      <div className="absolute inset-0 bg-gradient-to-r from-ink via-ink/75 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-transparent to-ink/60" />
      <div className="cyber-grid absolute inset-0 opacity-60" />
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-5 sm:px-10">
        <div className="flex items-center gap-3 font-orbitron text-xs tracking-[0.22em] text-cyan-200"><Crosshair size={20} />IN B</div>
        <div className="flex items-center gap-3">
          {best > 0 && <div className="flex items-center gap-2 font-orbitron text-sm text-amber-200"><Trophy size={15} />{best.toLocaleString()}</div>}
          <button onClick={() => { sound.uiClick(); setModal("profile"); }} className="btn-ghost clip-btn flex h-10 items-center gap-2 px-3 font-orbitron text-xs font-bold"><Award size={15} />LV {lv.level}</button>
          <button onClick={() => { sound.uiClick(); setModal("settings"); }} aria-label="Settings" className="btn-ghost clip-btn flex h-10 w-10 items-center justify-center"><Cog size={17} /></button>
          <MuteButton />
        </div>
      </header>
      <main className="relative z-10 flex h-full max-w-4xl flex-col justify-center px-5 pt-12 sm:px-10 lg:px-16">
        <h1 className="anim-fade-up font-display leading-[0.9] tracking-tight">
          <span className="neon-cyan block text-[clamp(5rem,min(22vw,32vh),14rem)]">IN B</span>
          <span className="mt-3 block text-[clamp(1.3rem,4.2vw,2.8rem)] tracking-[0.28em] text-white/90">ARENA <span className="neon-magenta">PROTOCOL</span></span>
        </h1>
        <p className="anim-fade-up mt-6 max-w-lg text-lg leading-snug font-medium text-white/85" style={{ animationDelay: ".1s" }}>
          Four fighters with powers that bend space, time and shadow. Seven weapons, three arenas, and a horde that ends in dragons. <span className="text-cyan-200">How long can you hold?</span>
        </p>
        <div className="anim-fade-up mt-8 flex flex-wrap items-center gap-3" style={{ animationDelay: ".2s" }}>
          <NeonButton onClick={onDeploy} className="px-12 text-lg">DEPLOY<ChevronRight size={22} strokeWidth={2.6} /></NeonButton>
          <NeonButton onClick={onOnline} className="px-8 text-lg"><Users size={20} />PLAY ONLINE</NeonButton>
          <GhostButton onClick={() => setModal("brief")}>FIELD BRIEFING</GhostButton>
          <GhostButton onClick={() => setModal("scores")}>HIGH SCORES</GhostButton>
        </div>
        <p className="mt-6 text-sm text-white/65">Mouse and keyboard required.</p>
      </main>
      {modal === "settings" && <Modal title="SETTINGS" onClose={() => setModal(null)}><SettingsForm /></Modal>}
      {modal === "profile" && <Modal title="PROFILE" wide onClose={() => setModal(null)}><Profile /></Modal>}
      {modal === "scores" && <Modal title="HIGH SCORES" wide onClose={() => setModal(null)}><Scores /></Modal>}
      {modal === "brief" && <Modal title="FIELD BRIEFING" wide onClose={() => setModal(null)}><Briefing /></Modal>}
    </div>
  );
}

function Scores() {
  return (
    <div className="grid gap-6 md:grid-cols-3">
      {MAPS.map((m) => {
        const list = getScores(m.id);
        return (
          <section key={m.id}>
            <h3 className="border-b pb-2 font-orbitron text-sm font-bold" style={{ borderColor: `${m.accent}80`, color: m.accent }}>{m.name}</h3>
            {list.length === 0 ? <p className="mt-3 text-base text-white/65">No runs yet. Deploy here to set the first score.</p> : (
              <ol className="mt-2">
                {list.map((s, i) => (
                  <li key={s.at} className="flex items-baseline gap-3 border-b border-white/5 py-2">
                    <span className="font-tech text-white/60">{i + 1}</span>
                    <span className="font-orbitron text-base font-bold tabular-nums">{s.score.toLocaleString()}</span>
                    <span className="ml-auto text-right text-sm text-white/70">Wave {s.wave}, {s.cls.charAt(0) + s.cls.slice(1).toLowerCase()}{s.team ? `, team of ${s.team}` : ""}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </div>
  );
}

export const CONTROLS: [string, string][] = [
  ["W A S D", "Move"], ["Shift", "Sprint, or hold breath when scoped"], ["Space", "Jump (hold for height)"], ["C", "Crouch, or slide from a sprint"], ["Z", "Go prone"], ["Q  E  X", "Abilities"],
  ["Left mouse", "Fire"], ["Right mouse", "Aim down sights"], ["R", "Reload, or vent the Ion Lance"], ["1 to 7, wheel", "Switch weapon"], ["F", "Last weapon"], ["V", "First or third person"], ["M", "Mute"], ["Esc", "Pause"],
];
function Briefing() {
  return (
    <div className="space-y-8">
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">CONTROLS</h3>
        <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
          {CONTROLS.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-white/5 pb-1.5 text-base"><dt className="font-tech text-cyan-100">{k}</dt><dd className="text-right text-white/80">{v}</dd></div>)}
        </dl>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">FIGHTERS</h3>
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {HEROES.map((h) => <div key={h.id}><span className="font-orbitron text-sm font-bold" style={{ color: h.color }}>{h.name}</span><ul className="mt-1 space-y-1 text-base leading-snug text-white/80">{h.abilities.map((a) => <li key={a.id}><span className="mr-2 font-tech text-cyan-100">{a.key}</span><b className="text-white">{a.name}.</b> {a.desc}</li>)}</ul></div>)}
        </div>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">OBJECTIVE</h3>
        <p className="text-base leading-snug text-white/85">Every match ends at <b className="text-white">wave 10</b>, when extraction arrives. Clear it to win. On the rooftop and in the canyon, a quarter of the horde comes for the <b className="text-white">core</b> instead of you: if it falls, the match is lost. In the warehouse, <b className="text-white">capture zones</b> as they rotate for points, health and XP.</p>
        <p className="mt-2 text-base leading-snug text-white/85">Kills, captures and challenges earn <b className="text-white">XP</b>. Level up to unlock weapon finishes, and earn badges for feats.</p>
        <p className="mt-2 text-base leading-snug text-white/85"><b className="text-white">Play online</b> with up to three friends using a room code. The horde grows with the team. If you go down, a teammate can revive you by standing next to you, and clearing the wave brings everyone back.</p>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">WEAPONS</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-3xl text-left text-base">
            <thead className="text-white/70"><tr>{["", "Damage", "Rounds/s", "Capacity", "Reload", "Range", "Recoil", "Move", "Zoom"].map((h) => <th key={h} className="pb-2 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {WEAPON_ORDER.map((id) => {
                const w = WEAPONS[id];
                return (
                  <tr key={id} className="border-t border-white/5">
                    <th className="flex items-center gap-3 py-2 pr-4 font-semibold" style={{ color: w.color }}><WeaponIcon id={id} className="h-5 w-12" />{w.name}</th>
                    <td>{w.damage}{w.pellets > 1 && ` x ${w.pellets}`}</td><td>{w.rate}</td><td>{w.heat ? "Heat" : w.mag}</td><td>{w.shellReload ? `${w.reload}s each` : `${w.reload}s`}</td>
                    <td>{w.falloff > 200 ? "Unlimited" : `${w.falloff} m`}</td><td>{w.recoil > 0.05 ? "Heavy" : w.recoil > 0.015 ? "Medium" : w.recoil > 0.008 ? "Steady" : "Light"}</td><td>{Math.round(w.move * 100)}%</td><td>{w.adsFov}°</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">HOSTILES</h3>
        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {Object.values(ENEMIES).sort((a, b) => a.wave - b.wave || a.hp - b.hp).map((e) => (
            <div key={e.id} className="flex gap-3">
              <Skull size={20} className="mt-0.5 shrink-0" style={{ color: e.color }} />
              <div>
                <div className="flex flex-wrap items-baseline gap-x-3"><span className="font-orbitron text-sm font-bold">{e.name}</span><span className="font-tech text-xs text-white/65">{e.cls}</span></div>
                <p className="mt-0.5 text-base leading-snug text-white/80">{e.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">PICKUPS</h3>
        <div className="grid gap-x-8 gap-y-2 sm:grid-cols-3">
          {Object.values(PICKUPS).map((p) => <div key={p.id} className="text-base"><span className="font-semibold" style={{ color: p.css }}>{p.name}</span><div className="text-white/80">{p.hint}</div></div>)}
        </div>
      </section>
    </div>
  );
}

export function MapSelect({ onBack, onSelect }: { onBack: () => void; onSelect: (m: MapId) => void }) {
  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-ink select-none">
      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-10">
        <GhostButton onClick={onBack} className="px-4 py-2.5"><ArrowLeft size={15} />BACK</GhostButton>
        <MuteButton />
      </header>
      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col px-5 pb-8 sm:px-10">
        <h1 className="anim-fade-up mt-4 font-display text-4xl tracking-tight sm:text-5xl">CHOOSE YOUR <span className="neon-cyan">ARENA</span></h1>
        <div className="mt-6 grid flex-1 grid-cols-1 gap-5 md:grid-cols-3">
          {MAPS.map((m, i) => {
            const best = getBest(m.id);
            return (
              <button key={m.id} onClick={() => { sound.uiClick(); onSelect(m.id); }} onMouseEnter={() => sound.uiHover()} aria-label={`Select ${m.name}`} className="map-card clip-card anim-fade-up group flex min-h-80 flex-col overflow-hidden border bg-panel text-left" style={{ borderColor: `${m.accent}55`, animationDelay: `${i * 0.08}s` }}>
                <div className="relative min-h-40 w-full flex-1 overflow-hidden">
                  <img src={m.image} alt="" draggable={false} className="map-img absolute inset-0 h-full w-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-panel via-transparent to-transparent" />
                  <div className="absolute top-3 left-3 flex gap-1 bg-ink/80 px-2 py-1.5" title={`Difficulty ${m.difficulty} of 3`}>
                    {[1, 2, 3].map((k) => <Skull key={k} size={14} className={k <= m.difficulty ? "text-red-400" : "text-white/25"} />)}
                  </div>
                </div>
                <div className="w-full p-5">
                  <div className="font-tech text-xs" style={{ color: m.accent }}>{m.tag}</div>
                  <h2 className="mt-1.5 font-orbitron text-xl font-bold">{m.name}</h2>
                  <p className="mt-2 text-base leading-snug text-white/80">{m.desc}</p>
                  <div className="mt-4 flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-1.5 text-amber-200">{best.score > 0 ? <><Trophy size={14} />{best.score.toLocaleString()}, wave {best.wave}</> : <span className="text-white/65">No runs yet</span>}</span>
                    <span className="flex items-center gap-1 font-orbitron text-xs font-bold tracking-wider" style={{ color: m.accent }}>SELECT<ChevronRight size={16} strokeWidth={3} className="transition-transform group-hover:translate-x-1" /></span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}


function Profile() {
  const p = useProfile(), lv = levelFor(p.xp), daily = dailyChallenges(p.daily.date);
  return (
    <div className="space-y-7">
      <div>
        <div className="flex items-baseline justify-between"><span className="font-orbitron text-2xl font-bold">Level {lv.level}</span><span className="text-base text-white/75 tabular-nums">{lv.into} / {lv.next} XP</span></div>
        <div className="mt-2 h-2.5 bg-white/15"><div className="h-full bg-amber-400 transition-[width]" style={{ width: `${(lv.into / lv.next) * 100}%` }} /></div>
        <p className="mt-2 text-base text-white/75">{p.xp.toLocaleString()} lifetime XP</p>
      </div>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">WEAPON FINISHES</h3>
        <div className="grid gap-2 sm:grid-cols-3">
          {CAMOS.map((c) => {
            const locked = lv.level < c.level, on = p.camo === c.id;
            return (
              <button key={c.id} disabled={locked} onClick={() => { setCamo(c.id); sound.uiClick(); }} className={cn("border p-3 text-left transition-colors", on ? "border-cyan-300 bg-cyan-400/15" : "border-white/20 hover:border-white/50", locked && "cursor-not-allowed opacity-50")}>
                <span className="flex items-center gap-2"><span className="h-4 w-4 shrink-0" style={{ background: c.glow ? `#${c.glow.toString(16).padStart(6, "0")}` : "#9aa4b4" }} /><span className="font-orbitron text-sm font-bold">{c.name}</span></span>
                <span className="mt-1 block text-sm leading-snug text-white/75">{locked ? `Unlocks at level ${c.level}` : c.desc}</span>
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">BADGES</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          {BADGES.map((b) => {
            const locked = !b.earned(p);
            return (
              <div key={b.id} className={cn("flex items-center gap-3 border p-3", locked ? "border-white/15 opacity-55" : "border-amber-400/50 bg-amber-400/5")}>
                <Award size={22} className={locked ? "text-white/50" : "text-amber-300"} />
                <div><div className="font-orbitron text-sm font-bold">{b.name}</div><div className="text-sm text-white/75">{b.desc}</div></div>
              </div>
            );
          })}
        </div>
      </section>
      <section>
        <h3 className="mb-3 font-orbitron text-sm font-bold text-cyan-200">TODAY'S CHALLENGES</h3>
        <div className="space-y-2">
          {daily.map((c) => {
            const cur = Math.min(c.target, dailyProgress(c)), done = p.daily.done.includes(c.id);
            return (
              <div key={c.id} className={cn("border p-3", done ? "border-emerald-400/50 bg-emerald-400/5" : "border-white/15")}>
                <div className="flex items-baseline justify-between gap-3"><span className="text-base font-semibold">{c.name}</span><span className="text-base tabular-nums text-white/75">{cur}/{c.target}</span></div>
                <div className="mt-1.5 h-1.5 bg-white/15"><div className={cn("h-full", done ? "bg-emerald-400" : "bg-cyan-400")} style={{ width: `${(cur / c.target) * 100}%` }} /></div>
                <div className="mt-1 text-sm text-white/70">{done ? "Complete" : `Reward ${c.xp} XP`}</div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
