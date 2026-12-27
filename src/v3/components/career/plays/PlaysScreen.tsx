import { useEffect, useMemo, useState } from "react";
import { MAP_IDS } from "../../../data/maps";
import { playById } from "../../../data/plays";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import type { MapId, PlayerRole, Side } from "../../../types";
import { REST } from "../fmRoutes";
import { mapName } from "../fmWeek";
import type { FmWeek } from "../fmWeek";
import TacticTabs from "../calls/TacticTabs";
import MapStrip from "./MapStrip";
import PlayDetail from "./PlayDetail";
import PlayList from "./PlayList";
import PlayRadar from "./PlayRadar";
import { vetoTurn } from "./playText";
import { usePlayBoard } from "./usePlayBoard";
import WeekStrip from "./WeekStrip";
import WeekTotal from "./WeekTotal";
import "../prep.css";
import "../week.css";
import "./plays.css";

const isMap = (id: string): id is MapId => (MAP_IDS as string[]).includes(id);

/**
 * Tática e treino numa página só: o mapa tem jogadas, a semana treina as jogadas, a partida usa as jogadas, e o resultado
 * volta para elas. Em cima, os sete mapas; no meio, a jogada escolhida; embaixo, a semana.
 */
export default function PlaysScreen({ s, set, w, initialMap, initialPane = "" }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  initialMap: string;
  /** O id de uma jogada, "treino", ou o dia da semana que um aviso pediu: "0" a "4", ou a folga. */
  initialPane?: string;
}) {
  const { t } = useI18n(),
    asked = playById(initialPane),
    [map, view] = useState<MapId>(asked?.mapId ?? (isMap(initialMap) ? initialMap : w.mapId)),
    [side, turn] = useState<Side>(asked?.side ?? "TR"),
    [picked, pick] = useState(asked?.id ?? ""),
    [cue, play] = useState(0),
    [lit, light] = useState<PlayerRole | null>(null),
    /** O estado de antes de "deixar com o assistente": dá para voltar enquanto nada mais mudou. */
    [before, keep] = useState<{ from: F.FmCareerState; to: F.FmCareerState } | null>(null);
  const all = useMemo(() => F.playsAgainst(s, w.opponent ?? null, map), [s, w.opponent, map]),
    rival = w.opponent ?? null,
    mine = all.filter((p) => p.play.side === side),
    best = mine.filter((p) => p.inBook).reduce<F.PlayOn | undefined>((a, b) => (a && a.pp >= b.pp ? a : b), undefined),
    on = mine.find((p) => p.play.id === picked) ?? best ?? mine[0],
    { spots, theirs, men, stops } = usePlayBoard(s, on.play, rival),
    usual = useMemo(() => F.isWithAssistant(s, map), [s, map]),
    can = before?.to === s,
    turnTo = vetoTurn(s, w);
  const choose = (id: string) => {
    pick(id);
    play((n) => n + 1);
  };
  // O mapa novo abre na melhor jogada dele, quieto.
  const travel = (id: MapId) => {
    view(id);
    pick("");
  };
  const hand = () => {
    const to = F.withAssistant(s, map);
    keep({ from: s, to });
    set(to);
  };
  const day = /^\d$/.test(initialPane) ? (Number(initialPane) as F.FmWorkday) : initialPane === REST ? null : undefined,
    toWeek = initialPane === "treino" || day !== undefined;
  useEffect(() => {
    if (toWeek) document.getElementById("pl-week")?.scrollIntoView({ block: "nearest" });
  }, [toWeek]);
  return (
    <div className="pl-page">
      <div className="pl-head">
        <h1>{t("career.taticaETreino")}</h1>
        <TacticTabs on="PLAYS" />
        {rival && (
          <p>
            {t("tactics.proximoVs", { tag: w.club.tag, tag2: rival.tag, mapId: mapName(w.mapId), value: w.mapConfirmed ? t("tactics.confirmada") : t("inbox.prevista") })} · {s.veto.format}
            {turnTo && <b> · {t("tactics.suaVezDe", { value: t(turnTo === "BAN" ? "tactics.banirMin" : "tactics.escolherMin") })}</b>}
          </p>
        )}
        <WeekTotal s={s} />
        {can ? (
          <p className="pl-handed" role="status">
            {t("plays.assistant.done", { map: mapName(map) })}
            <button type="button" className="fm-textlink" onClick={() => set(before!.from)}>{t("tactics.desfazer")}</button>
          </p>
        ) : (
          <button type="button" disabled={usual} onClick={hand}>{t(usual ? "plays.assistant.on" : "coach.leave")}</button>
        )}
      </div>
      <MapStrip s={s} set={set} w={w} map={map} view={travel} />
      <div className="pl-stage">
        <PlayList s={s} set={set} w={w} map={map} side={side} turn={(k) => (turn(k), pick(""))} plays={mine} picked={on.play.id} pick={choose} />
        <PlayRadar
          key={map}
          play={on.play}
          mastery={on.mastery}
          men={men}
          spots={spots}
          allowed={F.sideSpots(map, side)}
          theirs={theirs}
          clubId={w.club.id}
          clubs={s.clubs}
          cue={cue}
          lit={lit}
          onMove={(slot, to) => set(F.movePlay(s, on.play.id, slot, to))}
        />
        <PlayDetail s={s} set={set} on={on} men={men} spots={spots} stops={stops} light={light} />
      </div>
      <div id="pl-week"><WeekStrip s={s} set={set} map={map} focus={day} /></div>
    </div>
  );
}
