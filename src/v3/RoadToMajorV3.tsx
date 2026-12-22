import { useEffect, useRef, useState, lazy, Suspense } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { CareerState } from "./types";
import { createInitialCareerState } from "./data/initialState";
import { computeChemistry, createLiveMatch } from "./engine/simulation";
import { ClubCrest, Icon } from "./components/CsIcons";
import HubScreen from "./components/HubScreen";
import RosterScreen from "./components/RosterScreen";
import "./styles/cabine.css";
const Live = lazy(() => import("./components/LiveMatchScreen"));
export type Props = {
  s: CareerState;
  set: Dispatch<SetStateAction<CareerState>>;
};
const key = "cabine-v3.1";
function read(): CareerState {
  try {
    const s = JSON.parse(localStorage.getItem(key) || "null");
    if (s?.roster?.length === 5 && s.userClub && s.veto) return s;
  } catch {
    /* storage disabled */
  }
  return createInitialCareerState();
}
function route() {
  return location.hash || "#hub";
}
function enter(s: CareerState) {
  return route().split("?")[0] === "#partida" && !s.liveMatch
    ? { ...s, liveMatch: createLiveMatch(s) }
    : s;
}
function Countdown() {
  const [left, tick] = useState(900);
  useEffect(() => {
    const timer = setInterval(() => tick((x) => Math.max(0, x - 1)), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      PRÓXIMA PARTIDA • T−{String(Math.floor(left / 60)).padStart(2, "0")}:
      {String(left % 60).padStart(2, "0")}
    </>
  );
}
export default function RoadToMajorV3() {
  const [s, set] = useState(() => enter(read())),
    [hash, go] = useState(route);
  const page = hash.split("?")[0],
    live = page === "#partida";
  useEffect(() => {
    if (!location.hash) location.hash = "hub";
    const change = () => {
      set(enter);
      go(route());
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  const idle = live ? null : s;
  const latest = useRef(s);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  const matchId = s.liveMatch?.id,
    paused = s.liveMatch?.paused,
    finished = s.liveMatch?.finished;
  useEffect(() => {
    function save() {
      try {
        localStorage.setItem(key, JSON.stringify(latest.current));
      } catch {
        /* private mode */
      }
    }

    save();
    const timer = setInterval(save, 1000);
    window.addEventListener("pagehide", save);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [live, matchId, paused, finished, idle]);
  const c = s.userClub,
    e = s.economy;
  return (
    <>
      <header>
        <strong>
          <Icon name="VRS" size={29} /> ROAD TO MAJOR <em>// CABINE V3</em>
        </strong>
        {["hub", "elenco", "partida"].map((p, i) => (
          <a key={p} className={page === "#" + p ? "on" : ""} href={"#" + p}>
            {
              [
                "Hub da temporada",
                "Elenco, cartas & mercado",
                "Partida 3D ao vivo",
              ][i]
            }
          </a>
        ))}
        <small>
          <i /> AO VIVO SEMANA {String(s.week).padStart(2, "0")} • {s.stage}{" "}
          {s.stage === "RMR" && "AMÉRICAS"}
        </small>
      </header>
      <nav>
        <b>
          <ClubCrest club={c} size={27} /> {c.name}
        </b>{" "}
        VRS #{c.vrsRank}{" "}
        <span>
          Caixa <b>${e.balanceK}k</b>
        </span>
        <span>
          Folha <b>${e.monthlyPayrollK}k</b>
        </span>{" "}
        Moral {Math.round(s.roster.reduce((a, p) => a + p.morale, 0) / 5)}%
        Química {computeChemistry(s.roster).overall}%
        <em>
          {s.liveMatch ? (
            "TRANSMISSÃO • " +
            (s.liveMatch.finished ? "FINAL" : "R" + s.liveMatch.round)
          ) : (
            <Countdown />
          )}
        </em>
        <button
          onClick={() => {
            if (confirm("Apagar a carreira e recomeçar?")) {
              set(createInitialCareerState());
              location.hash = "hub";
            }
          }}
        >
          Resetar carreira
        </button>
      </nav>
      {live ? (
        <Suspense fallback="Carregando cabine…">
          {s.liveMatch && (
            <Live s={s} set={set} timeout={hash.includes("?timeout=1")} />
          )}
        </Suspense>
      ) : page === "#elenco" ? (
        <RosterScreen s={s} set={set} />
      ) : (
        <HubScreen s={s} set={set} />
      )}
    </>
  );
}
