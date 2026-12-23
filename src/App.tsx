import { useEffect, useState } from "react";
import type { MapId } from "@/game/config";
import type { Session } from "@/net/session";
import { GameView } from "@/ui/GameView";
import { HeroSelect } from "@/ui/HeroSelect";
import { MainMenu, MapSelect } from "@/ui/Menus";
import { Lobby, OnlineMenu, useSession } from "@/ui/Online";

type Screen = "menu" | "map" | "hero" | "game" | "online";

export default function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [map, setMap] = useState<MapId>("neon");
  const [hero, setHero] = useState(0);
  const [run, setRun] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState("");
  useSession(session);

  const closed = session?.status === "closed";
  useEffect(() => {
    if (!closed || !session) return;
    setNotice(session.notice);
    setHero(session.mine?.hero ?? 0);
    setSession(null);
  }, [closed, session]);

  if (screen === "online") {
    if (!session || closed) return <OnlineMenu hero={hero} map={map} notice={notice} onSession={(s) => { setNotice(""); setSession(s); }} onBack={() => { setNotice(""); setScreen("menu"); }} />;
    if (session.status !== "playing") return <Lobby session={session} onLeave={session.leave} />;
    return <GameView key={`online-${session.run}`} map={session.map} hero={session.mine?.hero ?? 0} session={session} onRestart={() => session.start()} onMaps={() => session.toLobby()} onLobby={() => session.toLobby()} onMenu={session.leave} />;
  }
  if (screen === "map") return <MapSelect onBack={() => setScreen("menu")} onSelect={(m) => { setMap(m); setScreen("hero"); }} />;
  if (screen === "hero") return <HeroSelect map={map} initial={hero} onBack={() => setScreen("map")} onStart={(c) => { setHero(c); setRun((r) => r + 1); setScreen("game"); }} />;
  if (screen === "game") return <GameView key={run} map={map} hero={hero} onRestart={() => setRun((r) => r + 1)} onMaps={() => setScreen("map")} onMenu={() => setScreen("menu")} />;
  return <MainMenu onDeploy={() => setScreen("map")} onOnline={() => setScreen("online")} />;
}
