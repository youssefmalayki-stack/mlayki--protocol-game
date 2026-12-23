import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { sound } from "@/game/audio";
import type { Preview } from "@/game/characters/preview";
import { HEROES, MAPS, WEAPONS, type MapId } from "@/game/config";
import { cn } from "@/utils/cn";
import { AbilityIcon, GhostButton, MuteButton, NeonButton, WeaponIcon } from "./shared";

export function HeroSelect({ map, initial, onBack, onStart }: { map: MapId; initial: number; onBack: () => void; onStart: (hero: number) => void }) {
  const [sel, setSel] = useState(initial);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const canvas = useRef<HTMLCanvasElement>(null), preview = useRef<Preview | null>(null), chosen = useRef(initial);
  const info = MAPS.find((m) => m.id === map)!, h = HEROES[sel], w = WEAPONS[h.weapon];

  useEffect(() => {
    let live = true;
    void import("@/game/characters/preview").then(({ Preview }) => {
      if (!live || !canvas.current) return;
      const p = new Preview(canvas.current, () => live && setState("ready"));
      preview.current = p;
      const c = HEROES[chosen.current];
      p.show(c.id, c.weapon);
      if (import.meta.env.DEV) (window as unknown as { __preview: Preview }).__preview = p;
    }).catch((e) => { console.error(e); if (live) setState("failed"); });
    return () => { live = false; preview.current?.dispose(); preview.current = null; };
  }, []);
  const pick = (i: number) => { sound.uiClick(); chosen.current = i; setSel(i); preview.current?.show(HEROES[i].id, HEROES[i].weapon); };

  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-ink select-none">
      <img src={info.image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-20" />
      <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/85" />
      <header className="relative z-10 flex items-center justify-between gap-4 px-5 pt-5 sm:px-10">
        <GhostButton onClick={onBack} className="px-4 py-2.5"><ArrowLeft size={15} />ARENAS</GhostButton>
        <h1 className="hidden font-display text-3xl tracking-tight sm:block">CHOOSE YOUR <span className="neon-cyan">FIGHTER</span></h1>
        <MuteButton />
      </header>
      <div className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 gap-6 px-5 pt-5 pb-6 sm:px-10 lg:min-h-0 lg:grid-cols-[13rem_minmax(0,1fr)_25rem]">
        <div className="grid grid-cols-2 content-center gap-3 lg:grid-cols-1" role="radiogroup" aria-label="Fighter">
          {HEROES.map((c, i) => (
            <button key={c.id} role="radio" aria-checked={i === sel} onClick={() => pick(i)} onDoubleClick={() => onStart(i)} onMouseEnter={() => sound.uiHover()} className={cn("clip-btn border p-4 text-left transition-colors", i === sel ? "bg-white/10" : "bg-ink/75 hover:bg-white/5")} style={{ borderColor: i === sel ? c.color : "#ffffff2e" }}>
              <span className="block font-orbitron text-xl font-bold" style={{ color: i === sel ? c.color : undefined }}>{c.name}</span>
              <span className="text-base text-white/80">{c.role.charAt(0) + c.role.slice(1).toLowerCase()}</span>
            </button>
          ))}
        </div>
        <div className="relative min-h-96 lg:min-h-0">
          <canvas ref={canvas} aria-label={`${h.name}, drag to turn`} className={cn("absolute inset-0 h-full w-full cursor-grab touch-none transition-opacity duration-500 active:cursor-grabbing", state !== "ready" && "opacity-0")} />
          {state === "loading" && <p className="absolute inset-0 flex items-center justify-center text-lg text-white/75">Loading model</p>}
          {state === "failed" && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-lg text-white/75">The 3D preview needs WebGL 2. Check that hardware acceleration is on.</p>}
        </div>
        <div className="clip-card flex flex-col self-center border border-white/15 bg-panel/90 p-6">
          <h2 className="font-orbitron text-3xl font-bold" style={{ color: h.color }}>{h.name}</h2>
          <p className="mt-1.5 text-lg leading-snug text-white/90">{h.desc}</p>
          <ul className="mt-4 space-y-3.5 border-t border-white/10 pt-4">
            {h.abilities.map((a) => (
              <li key={a.id} className="flex gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center border" style={{ color: a.color, borderColor: `${a.color}80` }}><AbilityIcon id={a.id} size={22} /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2"><span className="font-orbitron text-sm font-bold">{a.name}</span><span className="font-tech text-sm text-white/75">{a.key}, {a.cooldown}s</span></div>
                  <p className="text-base leading-snug text-white/80">{a.desc}</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center gap-4 border-t border-white/10 pt-4">
            <WeaponIcon id={h.weapon} className="h-8 w-20 shrink-0" />
            <p className="text-base leading-snug text-white/80">Starts with the <b style={{ color: w.color }}>{w.name}</b> and deals 15% more with it. All seven weapons are carried.</p>
          </div>
          <div className="mt-4 flex gap-6 text-base text-white/80"><span><b className="text-white">{h.hp}</b> health</span><span><b className="text-white">{h.shield}</b> shield</span><span><b className="text-white">{Math.round(h.speed * 100)}%</b> speed</span></div>
          <NeonButton onClick={() => onStart(sel)} className="mt-5 w-full">ENTER {info.name.split(" ")[0]}<ChevronRight size={20} strokeWidth={2.6} /></NeonButton>
        </div>
      </div>
    </div>
  );
}
