import { useCallback, useEffect, useMemo, useState } from "react";
import { MAP_IDS } from "../../../data/maps";
import { blankPlay, NAME_SIZE } from "../../../engine/playDesign";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import type { MapId, PlayerRole, Side } from "../../../types";
import { REST } from "../fmRoutes";
import { mapName } from "../fmWeek";
import type { FmWeek } from "../fmWeek";
import TacticTabs from "../calls/TacticTabs";
import MapStrip from "./MapStrip";
import PlayDesigner from "./PlayDesigner";
import type { Design } from "./PlayDesigner";
import PlayDetail from "./PlayDetail";
import PlayList from "./PlayList";
import PlayRadar from "./PlayRadar";
import { playTitle } from "./playTitle";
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
    asked = F.livePlay(s, initialPane),
    [map, view] = useState<MapId>(asked?.mapId ?? (isMap(initialMap) ? initialMap : w.mapId)),
    [side, turn] = useState<Side>(asked?.side ?? "TR"),
    [picked, pick] = useState(asked?.id ?? ""),
    [cue, roll] = useState(0),
    [lit, light] = useState<PlayerRole | null>(null),
    [design, open] = useState<Design | null>(null),
    /** O estado de antes de "deixar com o assistente" ou de apagar uma jogada: dá para voltar enquanto nada mais mudou. */
    [before, keep] = useState<{ from: F.FmCareerState; to: F.FmCareerState; said: string } | null>(null);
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
    roll((n) => n + 1);
  };
  // O mapa novo abre na melhor jogada dele, quieto.
  const travel = (id: MapId) => {
    view(id);
    pick("");
  };
  const hand = () => {
    const to = F.withAssistant(s, map);
    keep({ from: s, to, said: t("plays.assistant.done", { map: mapName(map) }) });
    set(to);
  };
  const drop = (id: string) => {
    const to = F.dropPlay(s, id);
    keep({ from: s, to, said: t("design.dropped", { name: playTitle(id, F.ownPlays(s)) }) });
    pick("");
    set(to);
  };
  const draw = () => open({ start: blankPlay(map, side), base: {} }),
    /** Mudar e copiar partem do que o time joga hoje. A cópia já nasce com outro nome. */
    redraw = (id: string, how: "edit" | "copy") => {
      const from = F.livePlay(s, id)!, name = playTitle(id, F.ownPlays(s));
      open({ start: { ...F.drawnNow(s, from), name: [...(how === "copy" ? `${name} 2` : name)].slice(-NAME_SIZE.max).join("").trim() }, base: { [how]: id } });
    },
    saved = useCallback((next: F.FmCareerState, id: string) => {
      const play = F.playOf(next, id)!;
      set(next);
      open(null);
      view(play.mapId);
      turn(play.side);
      pick(id);
      roll((n) => n + 1);
    }, [set]);
  const day = /^\d$/.test(initialPane) ? (Number(initialPane) as F.FmWorkday) : initialPane === REST ? null : undefined,
    toWeek = initialPane === "treino" || day !== undefined;
  useEffect(() => {
    if (toWeek) document.getElementById("pl-week")?.scrollIntoView({ block: "nearest" });
  }, [toWeek]);
  return (
    <div className="pl-page" data-design={!!design || undefined}>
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
        {!design && (can ? (
          <p className="pl-handed" role="status">
            {before!.said}
            <button type="button" className="fm-textlink" onClick={() => set(before!.from)}>{t("tactics.desfazer")}</button>
          </p>
        ) : (
          <button type="button" disabled={usual} onClick={hand}>{t(usual ? "plays.assistant.on" : "coach.leave")}</button>
        ))}
      </div>
      {design ? <PlayDesigner s={s} w={w} design={design} onSave={saved} onLeave={() => open(null)} /> : <>
      <MapStrip s={s} set={set} w={w} map={map} view={travel} />
      <div className="pl-stage">
        <PlayList s={s} set={set} w={w} map={map} side={side} turn={(k) => (turn(k), pick(""))} plays={mine} picked={on.play.id} pick={choose} draw={draw} />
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
        <PlayDetail s={s} set={set} on={on} men={men} spots={spots} stops={stops} light={light} design={{ redraw, drop }} />
      </div>
      <div id="pl-week"><WeekStrip s={s} set={set} map={map} focus={day} /></div>
      </>}
    </div>
  );
}
