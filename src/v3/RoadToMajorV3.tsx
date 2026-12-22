import { useEffect, useState, lazy, Suspense } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { CareerState, LiveMatchState } from "./types";
import * as P from "./engine/profile";
import * as F from "./engine/career/fmCareer";
import * as S from "./engine/solo/soloCareer";
import * as U from "./engine/ut/utEngine";
import { readSave, writeSave } from "./engine/storage";
import { computeHltvPostMatchSummary } from "./engine/liveMatch";
import { VENUE_THEMES } from "./data/tournaments";
import { setMuted } from "./audio/soundEngine";
import Landing from "./components/LandingPage";
import Hub from "./components/CentralHub";
import Profile from "./components/ProfileScreen";
import Manager from "./components/CareerFmShell";
import Solo from "./components/SoloCareerShell";
import UT from "./components/UltimateTeamShell";
import "./styles/cabine.css";
const Live = lazy(() => import("./components/LiveMatchScreen"));
export type Props = {
  s: CareerState;
  set: Dispatch<SetStateAction<CareerState>>;
};
const key = "rtm-v3-manager";
export default function RoadToMajorV3() {
  const [hash, route] = useState(location.hash),
    [p, profile] = useState(() => P.loadProfile()),
    [f, fm] = useState(() =>
      readSave<F.FmCareerState>(key, (v) => v.clubs?.length === 40 && !!v.veto),
    ),
    [s, solo] = useState(() => S.loadSoloCareer()),
    [u, ut] = useState(() => U.loadUtState());
  const [mode, tab = "hub"] = hash.slice(1).split("/");
  useEffect(() => {
    function change() {
      route(location.hash);
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  useEffect(() => {
    P.saveProfile(p);
    setMuted(p.audioMuted);
  }, [p]);
  useEffect(() => {
    if (f) writeSave(key, f);
  }, [f]);
  useEffect(() => {
    if (s) S.saveSoloCareer(s);
  }, [s]);
  useEffect(() => {
    if (u) U.saveUtState(u);
  }, [u]);
  useEffect(() => {
    const earned: P.AchievementId[] = [];
    if (s?.contract && s.contract.rolePromise !== "ACADEMIA")
      earned.push("PRIMEIRO_CONTRATO");
    for (const a of s?.awards ?? []) {
      if (a.kind === "MVP_MAJOR") earned.push("MVP_DO_MAJOR");
      if (a.kind === "HLTV_TOP20") {
        earned.push("TOP_20_HLTV");
        if (a.rank === 1) earned.push("NUMERO_1_DO_MUNDO");
      }
    }
    if (u) {
      if (Object.values(u.completedSbcs).some(Boolean))
        earned.push("PRIMEIRO_DME");
      if (U.computeUtChemistry(U.getActiveSquad(u)).total === 33)
        earned.push("QUIMICA_PERFEITA");
      if (u.clubCards.some((c) => c.rarity === "LENDA"))
        earned.push("CARTA_LENDA");
    }
    if (earned.length)
      profile((prev) =>
        earned.reduce((v, id) => P.unlockAchievement(v, id), prev),
      );
  }, [s, u]);
  const edit = (v: P.ProfilePatch) => profile(P.updateProfile(p, v));
  const record = (v: P.ProfileMatch) =>
    profile((prev) => P.recordMatchToProfile(prev, v));
  const match = (
    mode === "carreira" ? f : mode === "solo" ? s : mode === "ut" ? u : null
  )?.liveMatch;
  const venue =
    p.venuePreview ??
    match?.venueContext?.venueId ??
    (mode === "carreira" && f ? F.getCurrentVenueTheme(f).id : "rio");
  const controls = (
    <>
      <select
        aria-label="Arena"
        value={p.venuePreview ?? ""}
        onChange={(e) =>
          edit({
            venuePreview: (e.target.value ||
              null) as P.UserProfile["venuePreview"],
          })
        }
      >
        <option value="">Auto / {VENUE_THEMES[venue].city}</option>
        {Object.values(VENUE_THEMES).map((v) => (
          <option value={v.id} key={v.id}>
            {v.arena} · {v.city}
          </option>
        ))}
      </select>
      <button
        aria-label="Alternar tema"
        onClick={() =>
          edit({ colorMode: p.colorMode === "dark" ? "light" : "dark" })
        }
      >
        {p.colorMode === "dark" ? "Claro" : "Escuro"}
      </button>
      <button
        aria-pressed={!p.audioMuted}
        onClick={() => edit({ audioMuted: !p.audioMuted })}
      >
        Som {p.audioMuted ? "off" : "on"}
      </button>
    </>
  );
  function finish(m: LiveMatchState) {
    const lines = computeHltvPostMatchSummary(m).players.filter(
      (l) => l.team === "USER",
    );
    const result = {
      id: m.id,
      won: m.winner === "USER",
      rating: (lines.find((l) => l.id === S.SOLO_PLAYER_ID) ?? lines[0]).rating,
      clutchAgainst: Math.max(
        0,
        ...m.highlights
          .filter((h) => lines.some((l) => l.id === h.playerId))
          .map((h) => Number(h.label.match(/1v(\d)/)?.[1] ?? 0)),
      ),
      ace: m.highlights.some(
        (h) => h.kind === "ACE" && lines.some((l) => l.id === h.playerId),
      ),
    };
    if (mode === "carreira" && f) {
      const n = F.finishFmCareerMatch(f, m);
      fm(n);
      record({
        ...result,
        mode: "MANAGER",
        vrsRank: F.getUserClub(n).vrsRank,
        trophy:
          n.majorStickers.history.length > f.majorStickers.history.length &&
          n.majorStickers.history[0].stage === "CHAMPIONS"
            ? n.majorStickers.history[0].majorName
            : undefined,
      });
    }
    if (mode === "solo" && s) {
      const n = S.finishSoloMatch(s, m);
      solo(n);
      record({
        ...result,
        mode: "SOLO",
        trophy: n.awards.find(
          (a) => a.kind === "TROFEU" && !s.awards.includes(a),
        )?.label,
      });
    }
    if (mode === "ut" && u) {
      const n = U.finishSquadBattle(u, m).state;
      ut(n);
      record({ ...result, mode: "UT_SQUAD_BATTLE", utDivision: n.division });
    }
    location.hash = mode + "/hub";
  }
  const home =
    mode === "carreira" && f
      ? F.getUserClub(f)
      : mode === "solo" && s
        ? S.getSoloClub(s)
        : null;
  return (
    <div className="rtm" data-color-mode={p.colorMode} data-venue-theme={venue}>
      <header>
        <a className="brand" href="#hub">
          <em>///</em> RTM
        </a>
        <a className="modeLabel" href={"#" + mode}>
          {mode || "CS2"} / 26
        </a>
        {controls}
        <a className="pill" href="#perfil">
          {p.nick}{" "}
          <small>
            LV {p.level} · {p.xp} XP
          </small>
        </a>
      </header>
      {tab === "partida" && match ? (
        <Suspense fallback="Carregando arena…">
          <Live
            key={match.id}
            checkpoint={(liveMatch) => {
              if (mode === "carreira")
                fm((old) =>
                  old?.liveMatch?.id === liveMatch.id
                    ? { ...old, liveMatch }
                    : old,
                );
              if (mode === "solo")
                solo((old) =>
                  old?.liveMatch?.id === liveMatch.id
                    ? { ...old, liveMatch }
                    : old,
                );
              if (mode === "ut")
                ut((old) =>
                  old?.liveMatch?.id === liveMatch.id
                    ? { ...old, liveMatch }
                    : old,
                );
            }}
            initial={match}
            manager={mode === "carreira"}
            home={home?.id ?? ""}
            tag={home?.tag ?? (mode === "ut" ? u?.clubTag : "MIX") ?? "UT"}
            solo={mode === "solo" ? s : null}
            saveSolo={solo}
            finish={finish}
          />
        </Suspense>
      ) : mode === "hub" ? (
        <Hub p={p} saves={[!!f, !!s, !!u]} />
      ) : mode === "perfil" ? (
        <Profile p={p} edit={edit}>
          {controls}
        </Profile>
      ) : mode === "carreira" ? (
        <Manager s={f} set={fm} tab={tab} />
      ) : mode === "solo" ? (
        <Solo s={s} set={solo} nick={p.nick} />
      ) : mode === "ut" ? (
        <UT s={u} set={ut} tab={tab} record={record} />
      ) : (
        <Landing />
      )}
    </div>
  );
}
