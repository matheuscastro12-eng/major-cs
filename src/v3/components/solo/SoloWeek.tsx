// A semana do atleta: o confronto no palco, uma coisa a fazer por vez e a chance explicada. O comando principal mora na barra da casca.
import { useMemo, useState } from "react";
import type { ReactNode, Ref } from "react";
import { getOpponentScore, getUserScore } from "../../engine/liveMatch";
import * as S from "../../engine/solo/soloCareer";
import { REAL_CLUBS } from "../../data/realTeams";
import { VENUE_THEMES } from "../../data/tournaments";
import { formatDecimal, formatPercent, td, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { MapId } from "../../types";
import { MapScene } from "../career/FmDuel";
import { dayFull } from "../career/fmText";
import { mapName } from "../career/fmWeek";
import { SOLO_PORTAL } from "../clubHref";
import ClubLink from "../ClubLink";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { stageName } from "../stageName";
import WatchChoice from "../WatchChoice";
import NightAfter from "./glory/NightAfter";
import { matchStakes, rivalTag } from "./shell/stakes";
import type { SoloWeekHand } from "./shell/useSoloWeek";
import SoloChance from "./SoloChance";
import SoloLines, { SoloAsks, SoloRoom } from "./SoloLines";
import SoloMoment, { SoloAnswered } from "./SoloMoment";
import { SoloRoutine } from "./SoloPick";
import { MatchCauses, MatchSheet, ReceiptList, SoloEffects, SoloMatchReceipt } from "./SoloReceipts";
import SoloSkills from "./SoloSkills";
import { arenaText, chanceText } from "./soloText";
import "../career/overview.css";
import "../career/cup.css";
import "./solo.css";

export type SoloPanel = {
  s: S.SoloCareerState;
  set: (s: S.SoloCareerState) => void;
};

/** O calendário grita a fase em maiúsculas; aqui ela se lê numa frase. */
const calmCase = (x: string) => (x === x.toLocaleUpperCase() ? x.slice(0, 1) + x.slice(1).toLocaleLowerCase() : x);

/** O jogo de sábado: ele de um lado, o adversário do outro, e o que o placar mexe. Jogada a semana, o placar entra no meio. */
function Stage({ s, mapId }: { s: S.SoloCareerState; mapId: MapId | null }) {
  const { t } = useI18n();
  // Jogada a semana, a tabela já sorteia outro adversário: o que vale é o do jogo que passou.
  const m = S.hasPlayedSoloWeek(s) ? s.history.at(0) : undefined,
    fixture = m?.fixture ?? S.getSoloFixture(s),
    map = m?.mapId ?? mapId;
  if (!fixture)
    return (
      <section className="solo-head" data-empty>
        <div className="solo-when">
          <h2>{t("hub.semanaSemPartida")}</h2>
          <p>{t("solo.chance.none")}</p>
        </div>
      </section>
    );
  const crowd = m ? null : S.getSoloMatchPickem(s, fixture),
    chance = m ? null : S.getSoloChance(s, mapId),
    stakes = m ? null : matchStakes(s, fixture),
    club = s.clubs.find((c) => c.id === fixture.opponentId),
    name = td(fixture.opponentName),
    line = m ? null : fixture.duel ? t("solo.wk.duel", { name: s.nemesis.nick }) : arenaText(s.player, fixture) ?? (crowd && t("solo.wk.crowd", { pct: formatPercent(crowd.userPct / 100) })),
    round = calmCase(stageName(fixture.tournamentName, fixture.stageLabel)),
    { arena, city } = VENUE_THEMES[fixture.venue];
  return (
    <section className="solo-head" data-travel-from="jogo" aria-labelledby="solo-game">
      {map && <MapScene mapId={map} />}
      <div className="solo-when">
        <h2 id="solo-game">{m ? t(m.result === "V" ? "solo.rc.won" : "solo.rc.lost", { us: m.scoreUser, them: m.scoreOpponent, name }) : t("solo.contra", { opponentName: name, value: "" })}</h2>
        <p>{[dayFull(5), td(fixture.tournamentName), round].filter(Boolean).join(" · ")}</p>
        <p>{[map && mapName(map), fixture.crowdSize > 0 && `${td(arena)}, ${td(city)}`].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="solo-duel">
        <div className="fm-duel">
          <span className="fm-duel-side" data-side="me">
            <b>{s.player.nick}</b>
            <small>OVR {S.getSoloOverall(s.player)}</small>
            <span className="solo-face"><Portrait size="sm" nick={s.player.nick} displayClubId={s.contract?.clubId ?? ""} /></span>
          </span>
          <span className="fm-duel-mid">
            {m ? <b className="fm-duel-score" data-result={m.result}>{m.scoreUser}–{m.scoreOpponent}</b> : <span className="fm-cross" aria-hidden="true">×</span>}
          </span>
          <span className="fm-duel-side" data-side="rival">
            {club && <span className="fm-crest"><ClubLink id={club.id} base={SOLO_PORTAL} clubs={REAL_CLUBS} crest><Logo id={club.id} /></ClubLink></span>}
            <b title={name}>{rivalTag(fixture) ?? name}</b>
            {club && <small>VRS #{club.vrsRank}</small>}
          </span>
        </div>
        {chance && (
          <div className="fm-estimate">
            <b>{chanceText(chance.chance)}</b>
            <span>{t("rp.week.chance")}</span>
            <b>{chanceText(1 - chance.chance)}</b>
            <progress value={chance.chance} max={1} aria-label={`${t("rp.week.chance")}: ${s.player.nick}`} />
          </div>
        )}
        {line && <p className="solo-duel-line">{line}</p>}
      </div>
      {m ? (
        <div className="solo-rating"><b>{formatDecimal(m.rating, 2)}</b> <span>{t("solo.rc.rating")}</span> <small>{m.kills}–{m.deaths} · ADR {formatDecimal(m.adr, 0)}</small></div>
      ) : stakes && (
        <dl className="cup-stakes">
          {([["up", "cup.ifWin", stakes.win], ["down", "cup.ifLose", stakes.lose]] as const).map(([tone, key, { fact, rows }]) => (
            <div key={key} data-tone={tone}>
              <dt>{t(key)}</dt>
              <dd>{fact && <strong>{fact}</strong>}<SoloEffects rows={rows} /></dd>
            </div>
          ))}
        </dl>
      )}
    </section>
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

/** Em uma frase, em que pé está a semana. */
function nowKey(s: S.SoloCareerState, { beat }: SoloWeekHand): TranslationKey {
  if (beat !== "ROUTINE") return `rp.week.now.${beat}`;
  if (S.hasPlayedSoloWeek(s) || !S.getSoloFixture(s)) return "rp.week.now.TRAIN";
  return s.weekActions.length ? "rp.week.now.TRAIN1" : "rp.week.now.TRAIN2";
}

/** children: as notícias dele, que fecham a página. */
export default function SoloWeek({ s, w, title, asked, children }: {
  s: S.SoloCareerState;
  w: SoloWeekHand;
  title: Ref<HTMLHeadingElement>;
  asked: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { view, beat, ask, scene, quiet, skip, mapId } = w,
    /** A tela já entra se mexendo: a cena só se anima quando troca com ela aberta. */
    [first] = useState(scene);
  const receipt = useMemo(() => s.receipts?.find((r) => r.kind === "PARTIDA" && r.matchId === s.history[0]?.id), [s]),
    played = S.hasPlayedSoloWeek(s),
    sessions = (s.receipts ?? []).filter((r) => r.kind === "ROTINA" && S.soloAbsWeek(r) === S.soloAbsWeek(s)).reverse(),
    form = s.history.slice(0, 5);
  return (
    <div className="solo-week">
      <div className="fm-ov-title">
        <h1 ref={title} tabIndex={-1}>{t("rp.week.title", { n: s.week })}</h1>
        <div className="fm-day-line">
          <p>{t(nowKey(s, w))}</p>
          {/* Na pergunta, adiar já está no lugar do comando. */}
          {quiet && w.command && <button className="fm-outline" onClick={(e) => e.detail < 2 && w.press(quiet)}>{w.text(quiet)}</button>}
        </div>
        {form.length > 0 && (
          <div className="fm-ov-form">
            {t("rp.week.form")}
            <span className="fm-formline">{form.map((h) => <b key={h.id} className={h.result} title={`${h.scoreUser}–${h.scoreOpponent} ${td(h.fixture.opponentName)}`}>{td(h.result)}</b>)}</span>
          </div>
        )}
      </div>
      <Stage s={s} mapId={mapId} />
      <SoloAsks s={s} showing={ask?.id} open={w.open} />
      <div className="solo-body">
        <div className="solo-now" key={scene} data-beat={beat} data-in={scene !== first || undefined}>
          {view.told ? <SoloAnswered s={s} told={view.told} />
            : ask ? <SoloMoment s={s} ask={ask} title={asked} choose={(o) => w.answer(ask, o)} />
            : beat === "LIVE" && s.liveMatch ? (
              <>
                <h2>{t("solo.wk.live")}</h2>
                <p className="solo-score">{getUserScore(s.liveMatch)}–{getOpponentScore(s.liveMatch)}</p>
              </>
            ) : beat === "RESULT" ? (
              <>
                {s.history[0] && <NightAfter s={s} record={s.history[0]} />}
                {receipt ? <MatchSheet s={s} r={receipt} /> : <p>{t("solo.partidaDaSemanaJaJogada")}</p>}
              </>
            ) : beat === "ROUTINE" ? <SoloRoutine s={s} set={w.choose} skip={skip && (() => w.press(skip))} />
            : (
              <>
                <h2>{t("solo.rotina")}{" "}<small>{t("solo.deAcoes", { count: s.weekActions.length, actionsPerWeek: S.ACTIONS_PER_WEEK })}</small></h2>
                <ReceiptList s={s} list={sessions} />
                {beat === "READY" && <WatchChoice />}
              </>
            )}
        </div>
        <Side s={s} mapId={mapId} />
      </div>
      <div className="solo-more">
        <div>
          {receipt && !played && <SoloMatchReceipt key={receipt.n} s={s} r={receipt} />}
          {children}
        </div>
        <div>
          <SoloLines s={s} />
          <SoloRoom s={s} />
        </div>
      </div>
    </div>
  );
}
