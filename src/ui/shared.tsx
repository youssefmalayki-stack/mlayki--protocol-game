import { useEffect, type ReactNode } from "react";
import { Axe, ChevronsRight, FastForward, Ghost, Hexagon, Hourglass, Slice, Sparkles, Users, Volume2, VolumeX, X, type LucideIcon } from "lucide-react";
import type { AbilityId, WeaponId } from "@/game/config";
import { sound } from "@/game/audio";
import { setSettings, useSettings, type Quality } from "@/game/storage";
import { cn } from "@/utils/cn";

const click = (f?: () => void) => () => { sound.uiClick(); f?.(); };

export function NeonButton({ children, onClick, className, autoFocus }: { children: ReactNode; onClick: () => void; className?: string; autoFocus?: boolean }) {
  return (
    <button autoFocus={autoFocus} onClick={click(onClick)} onMouseEnter={() => sound.uiHover()} className={cn("btn-neon clip-btn flex items-center justify-center gap-3 px-9 py-4 font-orbitron text-base font-bold", className)}>
      {children}
    </button>
  );
}
export function GhostButton({ children, onClick, className }: { children: ReactNode; onClick: () => void; className?: string }) {
  return (
    <button onClick={click(onClick)} onMouseEnter={() => sound.uiHover()} className={cn("btn-ghost clip-btn flex items-center justify-center gap-2 px-6 py-3.5 font-orbitron text-xs font-semibold", className)}>
      {children}
    </button>
  );
}
export function MuteButton({ className }: { className?: string }) {
  const { muted } = useSettings();
  return (
    <button onClick={() => { setSettings({ muted: !muted }); sound.uiClick(); }} aria-label={muted ? "Unmute audio" : "Mute audio"} aria-pressed={muted} className={cn("btn-ghost clip-btn flex h-10 w-10 items-center justify-center", className)}>
      {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
    </button>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="anim-fade-in absolute inset-0 z-50 flex items-center justify-center bg-ink/85 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn("clip-card flex max-h-full w-full flex-col border border-cyan-400/30 bg-panel", wide ? "max-w-5xl" : "max-w-lg")}>
        <div className="flex items-center justify-between border-b border-white/10 py-4 pr-7 pl-6">
          <h2 className="font-orbitron text-lg font-bold tracking-wider">{title}</h2>
          <button autoFocus onClick={click(onClose)} aria-label="Close" className="p-1.5 text-white/70 hover:text-white"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-base font-semibold"><span>{label}</span><span className="font-tech text-cyan-200">{show}</span></span>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} style={{ "--v": `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} />
    </label>
  );
}
function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => { onChange(!on); sound.uiClick(); }} className="flex w-full items-center justify-between py-1 text-left text-base font-semibold">
      {label}
      <span className={cn("flex h-6 w-12 items-center border p-0.5 transition-colors", on ? "justify-end border-cyan-300 bg-cyan-400/30" : "justify-start border-white/30")}><span className={cn("h-full w-5", on ? "bg-cyan-100" : "bg-white/50")} /></span>
    </button>
  );
}
const QUALITY: { id: Quality; name: string; note: string }[] = [
  { id: "low", name: "LOW", note: "Fastest. No bloom, simple shadows." },
  { id: "medium", name: "MEDIUM", note: "Bloom, colour grading and sharp shadows." },
  { id: "high", name: "HIGH", note: "Adds ambient occlusion, 4K shadows and full resolution." },
];
export function SettingsForm() {
  const s = useSettings();
  return (
    <div className="space-y-5">
      <Slider label="Mouse sensitivity" value={s.sensitivity} min={0.2} max={3} step={0.05} show={s.sensitivity.toFixed(2)} onChange={(v) => setSettings({ sensitivity: v })} />
      <Slider label="Field of view" value={s.fov} min={65} max={105} step={1} show={`${s.fov}°`} onChange={(v) => setSettings({ fov: v })} />
      <Slider label="Volume" value={s.volume} min={0} max={1} step={0.05} show={`${Math.round(s.volume * 100)}%`} onChange={(v) => setSettings({ volume: v })} />
      <div className="space-y-2">
        <Toggle label="Mute audio" on={s.muted} onChange={(v) => setSettings({ muted: v })} />
        <Toggle label="Third-person view" on={s.thirdPerson} onChange={(v) => setSettings({ thirdPerson: v })} />
        <Toggle label="Screen shake" on={s.shake} onChange={(v) => setSettings({ shake: v })} />
      </div>
      <div>
        <div className="mb-2 text-base font-semibold">Graphics quality</div>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Graphics quality">
          {QUALITY.map((q) => (
            <button key={q.id} role="radio" aria-checked={s.quality === q.id} onClick={() => { setSettings({ quality: q.id }); sound.uiClick(); }} className={cn("border py-2.5 font-orbitron text-xs font-bold tracking-wider transition-colors", s.quality === q.id ? "border-cyan-300 bg-cyan-400/20 text-cyan-100" : "border-white/20 text-white/75 hover:border-white/50")}>{q.name}</button>
          ))}
        </div>
        <p className="mt-2 text-sm text-white/65">{QUALITY.find((q) => q.id === s.quality)!.note}</p>
      </div>
    </div>
  );
}

const SHAPES: Record<WeaponId, string> = {
  rifle: "M2 13h13l2-3h28l3-3h8v3h14v2h20v3H70v2H52l-1 2h-6l3 12h-8l-4-12h-5l-3 9h-7l3-10H16l-3 4H2z",
  shotgun: "M2 14l17-3 5-3h70v3H62v2h26v3H64v2H46v-1H34l-3 3-8 1-4-1L5 26H2z",
  sniper: "M2 12h16l4-2h10V8h-4V3h26v5h-5v2h6l2 1h43v3H60v3H48l1 5h-7l-1-5h-7l-3 8h-6l2-9h-9l-2 4H2z",
  smg: "M14 8h4v3h12V8h34v3h16v3H64v3h-9l2 8h-6l-2-8h-5l4 14h-8l-4-14h-3l-2 10h-7l2-10h-8v3h-4z",
  hmg: "M4 9h12l3-4h30l3 3h44v2H54v2h42v2H54v2h42v2H52l-3 3h-7v10H24V22h-4l-3 8h-6l2-10H4z",
  launcher: "M2 12h12l3-3h9V6h18v3h32v-2h12v12H66v-2H46v5H26v-4h-3l-4 11h-7l3-11H2z",
  blaster: "M10 8h38l6-3h28l10 4-10 2H58v3h24l10 2-10 4H54l-6-1h-5l2 9h-8l-2-9h-6l-4 10h-7l3-11h-8z",
};
export function WeaponIcon({ id, className }: { id: WeaponId; className?: string }) {
  return <svg viewBox="0 0 98 34" className={className} fill="currentColor" aria-hidden="true"><path d={SHAPES[id]} /></svg>;
}

const ABILITY_ICONS: Record<AbilityId, LucideIcon> = { phase: ChevronsRight, null: Hexagon, lance: Sparkles, rend: Slice, cleave: Axe, shadowstep: Ghost, arise: Users, timestep: FastForward, stasis: Hourglass };
export function AbilityIcon({ id, size = 26 }: { id: AbilityId; size?: number }) {
  const I = ABILITY_ICONS[id];
  return <I size={size} strokeWidth={1.8} aria-hidden="true" />;
}
