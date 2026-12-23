import { useState, useSyncExternalStore } from "react";
import { ArrowLeft, Check, ChevronRight, Copy, LoaderCircle } from "lucide-react";
import { sound } from "@/game/audio";
import { HEROES, MAPS, type MapId } from "@/game/config";
import { getProfile } from "@/game/progression";
import { getName, saveName } from "@/game/storage";
import { MAX_PLAYERS, Session, cleanCode, cleanName } from "@/net/session";
import { cn } from "@/utils/cn";
import { GhostButton, MuteButton, NeonButton } from "./shared";

/** Re-renders whenever the room changes. */
export function useSession(s: Session | null) { useSyncExternalStore(s?.subscribe ?? none, s?.snapshot ?? zero); }
const none = () => () => undefined, zero = () => 0;

const field = "clip-btn w-full border border-white/35 bg-ink/80 px-4 py-3 text-xl font-semibold text-white placeholder:text-white/50 focus:border-cyan-300 focus:outline-none";

export function OnlineMenu({ hero, map, notice, onSession, onBack }: { hero: number; map: MapId; notice: string; onSession: (s: Session) => void; onBack: () => void }) {
  const [name, setName] = useState(getName), [code, setCode] = useState("");
  const self = () => { const n = cleanName(name) || "Player"; saveName(n); return { name: n, hero, camo: getProfile().camo }; };
  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-ink select-none">
      <img src="/images/hero-bg.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-30" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/80" />
      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-10"><GhostButton onClick={onBack} className="px-4 py-2.5"><ArrowLeft size={15} />BACK</GhostButton><MuteButton /></header>
      <div className="relative z-10 mx-auto w-full max-w-4xl px-5 pt-8 pb-10 sm:px-10">
        <h1 className="font-display text-4xl tracking-tight sm:text-5xl">PLAY <span className="neon-cyan">ONLINE</span></h1>
        <p className="mt-2 text-lg text-white/85">Team up with as many as three friends against a bigger horde.</p>
        {notice && <p role="alert" className="mt-5 border border-amber-300/60 bg-amber-400/10 px-4 py-3 text-lg text-amber-100">{notice}</p>}
        <label className="mt-7 block max-w-sm text-lg font-semibold">Your name<input className={cn(field, "mt-1.5")} value={name} maxLength={14} placeholder="Player" autoComplete="nickname" onChange={(e) => setName(e.target.value)} /></label>
        <div className="mt-8 grid gap-8 border-t border-white/15 pt-8 md:grid-cols-2">
          <section>
            <h2 className="font-orbitron text-xl font-bold">Start a room</h2>
            <p className="mt-1.5 text-lg text-white/85">You get a code to share. The match runs on your computer, so keep this page open.</p>
            <NeonButton onClick={() => onSession(Session.host(self(), map))} className="mt-5 w-full">CREATE ROOM</NeonButton>
          </section>
          <form onSubmit={(e) => { e.preventDefault(); if (cleanCode(code).length === 5) { sound.uiClick(); onSession(Session.join(code, self())); } }}>
            <h2 className="font-orbitron text-xl font-bold">Join a friend</h2>
            <label className="mt-1.5 block text-lg text-white/85">Enter their five-character code<input className={cn(field, "mt-3 font-orbitron text-2xl tracking-[0.3em] uppercase placeholder:tracking-[0.3em]")} value={code} placeholder="ABCDE" autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setCode(cleanCode(e.target.value))} /></label>
            <button type="submit" disabled={code.length !== 5} className="btn-neon clip-btn mt-3 w-full px-9 py-4 font-orbitron font-bold disabled:cursor-not-allowed disabled:opacity-45">JOIN ROOM</button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function Lobby({ session: s, onLeave }: { session: Session; onLeave: () => void }) {
  useSession(s);
  const [copied, setCopied] = useState(false);
  const map = MAPS.find((m) => m.id === s.map)!, mine = s.mine;
  const copy = async () => {
    sound.uiClick();
    try { await navigator.clipboard.writeText(s.code); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the code is on screen and selectable */ }
  };
  if (s.status === "connecting") return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-5 bg-ink p-6 text-center">
      <LoaderCircle size={36} className="animate-spin text-cyan-300" />
      <p className="text-xl">{s.isHost ? "Creating your room" : `Connecting to room ${s.code}`}</p>
      <GhostButton onClick={onLeave}>CANCEL</GhostButton>
    </div>
  );
  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-ink select-none">
      <img src={map.image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/80" />
      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-10"><GhostButton onClick={onLeave} className="px-4 py-2.5"><ArrowLeft size={15} />LEAVE ROOM</GhostButton><MuteButton /></header>
      <div className="relative z-10 mx-auto grid w-full max-w-6xl gap-8 px-5 pt-6 pb-10 sm:px-10 lg:grid-cols-[1fr_1.25fr]">
        <div>
          <p className="text-lg text-white/85">Room code</p>
          <div className="mt-1 flex flex-wrap items-center gap-4">
            <span className="neon-cyan font-orbitron text-5xl font-black tracking-[0.18em] select-text">{s.code}</span>
            <GhostButton onClick={() => void copy()} className="px-4 py-2.5">{copied ? <><Check size={15} />COPIED</> : <><Copy size={15} />COPY</>}</GhostButton>
          </div>
          <p className="mt-2 text-lg text-white/85">Friends open this game, choose Play online, and enter the code.</p>
          <h2 className="mt-7 font-orbitron text-lg font-bold">Players {s.members.length} of {MAX_PLAYERS}</h2>
          <ul className="mt-2">
            {s.members.map((m) => {
              const h = HEROES[m.hero];
              return <li key={m.id} className="flex items-baseline gap-3 border-b border-white/12 py-2.5 text-xl"><span className="font-semibold">{m.name}</span>{m.id === "host" && <span className="text-base text-white/75">Host</span>}{m.id === s.me && <span className="text-base text-white/75">You</span>}<span className="ml-auto font-orbitron text-base font-bold" style={{ color: h.color }}>{h.name}</span></li>;
            })}
          </ul>
        </div>
        <div>
          <h2 className="font-orbitron text-lg font-bold">Your fighter</h2>
          <div role="radiogroup" aria-label="Fighter" className="mt-2 grid grid-cols-2 gap-3">
            {HEROES.map((h, i) => {
              const on = mine?.hero === i;
              return (
                <button key={h.id} role="radio" aria-checked={on} onClick={() => { sound.uiClick(); s.setHero(i); }} className={cn("clip-btn border p-4 text-left transition-colors", on ? "bg-white/10" : "bg-ink/75 hover:bg-white/5")} style={{ borderColor: on ? h.color : "#ffffff38" }}>
                  <span className="font-orbitron text-lg font-bold" style={{ color: on ? h.color : undefined }}>{h.name}</span>
                  <span className="mt-0.5 block text-base leading-snug text-white/80">{h.role.charAt(0) + h.role.slice(1).toLowerCase()}</span>
                </button>
              );
            })}
          </div>
          <h2 className="mt-6 font-orbitron text-lg font-bold">Arena{!s.isHost && <span className="ml-3 font-sans text-base font-medium text-white/75">chosen by the host</span>}</h2>
          <div role="radiogroup" aria-label="Arena" className="mt-2 grid grid-cols-3 gap-3">
            {MAPS.map((m) => {
              const on = m.id === s.map;
              return (
                <button key={m.id} role="radio" aria-checked={on} disabled={!s.isHost} onClick={() => { sound.uiClick(); s.setMap(m.id); }} className={cn("clip-btn overflow-hidden border text-left", !s.isHost && "cursor-default", !on && "opacity-60 enabled:hover:opacity-100")} style={{ borderColor: on ? m.accent : "#ffffff38" }}>
                  <img src={m.image} alt="" className="h-20 w-full object-cover" />
                  <span className="block bg-ink/85 px-3 py-2 text-base leading-tight font-semibold">{m.name.charAt(0) + m.name.slice(1).toLowerCase()}</span>
                </button>
              );
            })}
          </div>
          {s.isHost ? <NeonButton onClick={() => s.start()} className="mt-7 w-full text-lg">START MATCH<ChevronRight size={22} strokeWidth={2.6} /></NeonButton> : <p className="mt-7 text-xl font-semibold text-cyan-100">Waiting for the host to start</p>}
          {s.isHost && s.members.length === 1 && <p className="mt-3 text-lg text-white/80">You can start alone, but friends cannot join a match that is already running.</p>}
        </div>
      </div>
    </div>
  );
}
