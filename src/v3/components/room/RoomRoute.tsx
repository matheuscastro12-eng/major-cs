// A carreira com um amigo, em /online?sala=CODIGO. É uma página à parte: não lê nem grava a carreira solo.
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { VENUE_THEMES } from "../../data/tournaments";
import * as P from "../../engine/profile";
import { I18nProvider } from "../../i18n";
import { Icon } from "../CsIcons";
import CrashGuard from "../report/CrashGuard";
import { roomCodeOf, roomHref } from "./address";
import { keepToken, tokenOf } from "./roomClient";
import RoomEntry from "./RoomEntry";
import RoomTable from "./RoomTable";
import { useRoomText } from "./roomText";
import "../../styles/cabine.css";
import "./room.css";

export default function RoomRoute() {
  return (
    <I18nProvider>
      <CrashGuard><Room /></CrashGuard>
    </I18nProvider>
  );
}

function Room() {
  const t = useRoomText();
  const [at, move] = useState(() => { const code = roomCodeOf(location) ?? ""; return { code, token: code && tokenOf(code) }; }),
    [profile, setProfile] = useState(() => P.loadProfile());
  const theme = VENUE_THEMES.rio, light = profile.colorMode === "light";
  useEffect(() => { document.title = `${t.entry.createTitle} · Road to Major`; }, [t]);
  const enter = (code: string, token: string) => {
    keepToken(code, token);
    history.replaceState(null, "", roomHref(code));
    move({ code, token });
  };
  const flip = () => {
    const next = P.updateProfile(P.loadProfile(), { colorMode: light ? "dark" : "light" });
    P.saveProfile(next);
    setProfile(next);
  };
  const tools: ReactNode = (
    <div className="sala-tools">
      <button className="fm-textlink" onClick={flip} aria-label={light ? t.dark : t.light} title={light ? t.dark : t.light}><Icon name={light ? "Escuro" : "Claro"} /></button>
      <a className="fm-textlink" href="/">{t.back}</a>
    </div>
  );
  return (
    <div className="rtm" data-color-mode={profile.colorMode} data-venue-theme="rio" style={{ "--accent": theme.accent, "--secondary": theme.accentSoft } as CSSProperties}>
      <div className="fm-shell sala">
        {at.token ? <RoomTable key={at.code} code={at.code} token={at.token} tools={tools} />
          : <RoomEntry key={at.code} code={at.code} nick={profile.nick} enter={enter} open={(code) => { history.replaceState(null, "", roomHref(code)); move({ code, token: tokenOf(code) }); }} tools={tools} />}
      </div>
    </div>
  );
}
