// A semana do atleta: contra quem é, qual a chance e por quê, e uma coisa a fazer por vez. O botão principal não sai do lugar.
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { getUserScore, getOpponentScore } from "../../engine/liveMatch";
import type { VetoSides } from "../../engine/mapVeto";
import type { SoloAsk, SoloAskOption } from "../../engine/solo/asks";
import * as S from "../../engine/solo/soloCareer";
import { getClubById, REAL_CLUBS } from "../../data/realTeams";
import { formatDecimal, formatPercent, td, useI18n } from "../../i18n";
import type { MapId } from "../../types";
import { mapName } from "../career/fmWeek";
import HouseVeto from "../HouseVeto";
import { dropVeto, readVeto } from "../houseVetoStore";
import { go } from "../motion/screen";
import { calm } from "../motion/tokens";
import { SOLO_PORTAL } from "../clubHref";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { stageName } from "../stageName";
import WatchChoice from "../WatchChoice";
import SoloChance from "./SoloChance";
import SoloLines from "./SoloLines";
import SoloMoment, { SoloAnswered } from "./SoloMoment";
import type { SoloTold } from "./SoloMoment";
import { SoloRoutine } from "./SoloPick";
import { MatchCauses, MatchSheet, ReceiptList } from "./SoloReceipts";
import SoloSkills from "./SoloSkills";
import { arenaText, askFrom, chanceText } from "./soloText";
import SoloTurn from "./SoloTurn";
import { leaveForLater, putOff, weekBeat, weekSteps } from "./weekBeat";
import type { WeekStep, WeekView } from "./weekBeat";
import "./solo.css";

export type SoloPanel = {
  s: S.SoloCareerState;
  set: (s: S.SoloCareerState) => void;
};

function Head({ s, mapId, title }: { s: S.SoloCareerState; mapId: MapId | null; title: Ref<HTMLHeadingElement> }) {
  const { t } = useI18n();
  // Jogada a semana, a tabela já sorteia outro adversário: o que vale é o do jogo que passou.
  const m = S.hasPlayedSoloWeek(s) ? s.history.at(0) : undefined,
    fixture = m?.fixture ?? S.getSoloFixture(s),
    crowd = fixture && !m && S.getSoloMatchPickem(s, fixture),
    map = m?.mapId ?? mapId;
  return (
    <div className="solo-head">
      {fixture && getClubById(fixture.opponentId) && <ClubLink id={fixture.opponentId} base={SOLO_PORTAL} clubs={REAL_CLUBS} crest><Logo id={fixture.opponentId} /></ClubLink>}
      <div>
        {fixture && <p>{[td(fixture.tournamentName), stageName(fixture.tournamentName, fixture.stageLabel), ...(m ? [mapName(m.mapId)] : [])].filter(Boolean).join(" · ")}</p>}
        <h1 ref={title} tabIndex={-1}>
          {m ? t(m.result === "V" ? "solo.rc.won" : "solo.rc.lost", { us: m.scoreUser, them: m.scoreOpponent, name: td(m.fixture.opponentName) })
            : fixture ? t("solo.contra", { opponentName: td(fixture.opponentName), value: "" }) : t("hub.semanaSemPartida")}
        </h1>
        {!m && <p>{!fixture ? t("solo.chance.none") : fixture.duel ? t("solo.wk.duel", { name: s.nemesis.nick }) : arenaText(s.player, fixture) ?? (crowd && t("solo.wk.crowd", { pct: formatPercent(crowd.userPct / 100) }))}</p>}
      </div>
      {m ? <b>{formatDecimal(m.rating, 2)} <small>{t("solo.rc.rating")}</small></b>
        : map && <img className="solo-map" src={`/maps/mini/${map}.webp`} alt="" />}
    </div>
  );
}

/** Ao lado do que fazer: antes do jogo, a chance; depois, de onde veio cada parte; sem jogo, o caminho das habilidades. */
function Side({ s, mapId }: { s: S.SoloCareerState; mapId: MapId | null }) {
  const { t } = useI18n();
  const played = S.hasPlayedSoloWeek(s),
    r = played ? s.receipts?.find((x) => x.kind === "PARTIDA" && x.matchId === s.history[0]?.id) : undefined;
  if (!played && S.getSoloFixture(s)) return <SoloChance s={s} mapId={mapId} />;
  return r?.causes?.length ? (
    <div className="solo-why">
      <h2>{t("solo.rc.why")}</h2>
      <MatchCauses r={r} />
    </div>
  ) : <SoloSkills s={s} />;
}

/** children: o que fecha a página, dentro da semana. No celular o botão principal fica preso embaixo até o fim dela. */
export default function SoloWeek({ s, set, children }: SoloPanel & { children?: ReactNode }) {
  const { t } = useI18n();
  // O veto vale para jogar e para simular: quem decidiu o mapa e avançou joga nele.
  const week = `solo-${s.seed}-${S.soloAbsWeek(s)}`,
    kept = readVeto(week),
    mapId = s.liveMatch?.mapId ?? S.getSoloSimMap(s, kept);
  const [veto, openVeto] = useState<VetoSides | null>(null),
    /** O save de antes da virada, enquanto a semana nova entra em cena. */
    [past, turn] = useState<S.SoloCareerState | null>(null),
    [seen, show] = useState<Omit<WeekView, "told"> & { week: string; told?: SoloTold }>({ week, later: putOff(week) }),
    title = useRef<HTMLHeadingElement>(null),
    asked = useRef<HTMLHeadingElement>(null),
    main = useRef<HTMLButtonElement>(null),
    /** Quem recebe o foco quando a cena troca: quem estava com ele sai da tela. */
    next = useRef<"main" | "asked" | null>(null);
  const view = seen.week === week ? seen : { week, later: putOff(week) },
    { beat, ask } = weekBeat(s, { ...view, told: !!view.told }),
    scene = `${week}-${beat}-${ask?.id ?? view.told?.n ?? ""}`,
    /** A tela já entra se mexendo: a cena só se anima quando troca com ela aberta. */
    [first] = useState(scene);
  useLayoutEffect(() => {
    const to = next.current;
    next.current = null;
    if (to) (to === "asked" ? asked : main).current?.focus({ preventScroll: true });
  }, [scene]);

  const arrive = () => {
      turn(null);
      // A semana nova começa do alto, e não no meio da rolagem da que passou.
      title.current?.focus({ preventScroll: true });
    },
    advance = (from: S.SoloCareerState) => {
      set(S.advanceSoloWeek(from, kept));
      dropVeto(week);
      window.scrollTo(0, 0);
      if (calm()) arrive();
      else turn(from);
    },
    choose = (to: S.SoloCareerState) => {
      // A segunda sessão fecha a rotina e leva as cinco linhas embora.
      if (to.weekActions.length >= S.ACTIONS_PER_WEEK) next.current = "main";
      set(to);
    },
    answer = (from: SoloAsk, { label, outcome, after }: SoloAskOption) => {
      next.current = "main";
      show({ ...view, opened: undefined, told: { from: askFrom(from), label, outcome, n: after.receipts?.[0]?.n ?? -1 } });
      set(after);
    },
    putAway = (id: string) => {
      next.current = "main";
      show({ ...view, opened: undefined, later: leaveForLater(week, id) });
    },
    open = ({ id }: SoloAsk) => {
      next.current = "asked";
      show({ ...view, told: undefined, opened: id });
      window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
    },
    press = (step: WeekStep) => {
      const routine = () => S.runSoloWeek(s, S.suggestSoloRoutine(s));
      switch (step) {
        case "RESUME": return go("#solo/partida");
        case "OFFER": return go("#solo/radar", () => ask && putAway(ask.id));
        case "LATER": return ask ? putAway(ask.id) : undefined;
        case "COACH": return choose(routine());
        case "PLAY": return openVeto(S.getSoloVetoSides(s));
        case "SIMULATE": return advance(beat === "ROUTINE" ? routine() : s);
        case "ADVANCE": return advance(s);
        case "CONTINUE":
        case "TRAIN":
          next.current = "main";
          show({ ...view, told: undefined, training: view.training || step === "TRAIN" });
      }
    };

  /** O texto do botão e, no celular, o curto. */
  const text = (step: WeekStep): [label: string, short?: string] => {
    switch (step) {
      case "RESUME": return [t("career.retomarPartida")];
      case "CONTINUE": return [t("moment.go")];
      case "OFFER": return [t("solo.wk.offer")];
      case "LATER": return [t("solo.wk.later")];
      case "TRAIN": return [t("solo.wk.train")];
      case "COACH": return [t(s.contract ? "solo.wk.coach" : "solo.wk.plan")];
      case "PLAY": return [t("landing.jogar")];
      case "ADVANCE": return [t("solo.avancarSemana")];
      case "SIMULATE": return [beat === "READY" && mapId ? t("solo.wk.simIn", { map: mapName(mapId) }) : t("solo.wk.simWeek"), t("solo.wk.sim")];
    }
  };
  const { main: lead, quiet, skip } = weekSteps(s, { beat, ask }),
    [discreet, short] = quiet ? text(quiet) : [],
    chance = S.getSoloChance(s, mapId),
    played = S.hasPlayedSoloWeek(s) ? s.receipts?.find((r) => r.kind === "PARTIDA" && r.matchId === s.history[0]?.id) : undefined,
    sessions = (s.receipts ?? []).filter((r) => r.kind === "ROTINA" && S.soloAbsWeek(r) === S.soloAbsWeek(s)).reverse();
  return (
    <div className="solo-week">
      {past && <SoloTurn s={s} from={past} onDone={arrive} />}
      {veto && (
        <HouseVeto
          {...veto}
          id={week}
          close={() => openVeto(null)}
          onReady={(map) => go("#solo/partida", () => set({ ...s, liveMatch: S.createSoloMatch(s, map) }))}
        />
      )}
      <div className="solo-stage">
        <Head s={s} mapId={mapId} title={title} />
        <div className="solo-now" key={scene} data-beat={beat} data-in={scene !== first || undefined}>
          {view.told ? <SoloAnswered s={s} told={view.told} />
            : ask ? <SoloMoment s={s} ask={ask} title={asked} choose={(o) => answer(ask, o)} />
            : beat === "LIVE" && s.liveMatch ? (
              <>
                <h2>{t("solo.wk.live")}</h2>
                <p className="solo-score">{getUserScore(s.liveMatch)}–{getOpponentScore(s.liveMatch)}</p>
              </>
            ) : beat === "RESULT" ? (played ? <MatchSheet s={s} r={played} /> : <p>{t("solo.partidaDaSemanaJaJogada")}</p>)
            : beat === "ROUTINE" ? <SoloRoutine s={s} set={choose} skip={skip && (() => press(skip))} />
            : (
              <>
                <h2>{t("solo.rotina")}{" "}<small>{t("solo.deAcoes", { count: s.weekActions.length, actionsPerWeek: S.ACTIONS_PER_WEEK })}</small></h2>
                <ReceiptList s={s} list={sessions} />
                {beat === "READY" && <WatchChoice />}
              </>
            )}
        </div>
        <div className="solo-go">
          {chance && <b aria-hidden="true">{chanceText(chance.chance)}</b>}
          {/* Clique duplo não atravessa a troca de cena: o botão deste lugar já é outro. */}
          {lead && <button ref={main} className="action" onClick={(e) => e.detail < 2 && press(lead)}>{text(lead)[0]}</button>}
          {quiet && (
            <button className="solo-quiet" aria-label={short && discreet} onClick={(e) => e.detail < 2 && press(quiet)}>
              {short ? <><span>{discreet}</span><span>{short}</span></> : discreet}
            </button>
          )}
        </div>
        <Side s={s} mapId={mapId} />
      </div>
      <SoloLines s={s} showing={ask?.id} open={open} />
      {children}
    </div>
  );
}
