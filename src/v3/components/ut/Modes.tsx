// Jogar: os cinco modos lado a lado. Cada um diz contra quem é a próxima, com que chance, o que a vitória paga e quanto falta
// para o prêmio. Os números e o modo da vez são regra de `engine/ut/modes.ts`.
import type { CSSProperties, ReactNode } from "react";
import * as H from "../../engine/ut/home";
import { claimDueAuthoritative } from "./serverAction";
import { hydrateUtStateFromServer, isUtAuthenticated, syncUtClubRollDraft, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { hasUtWsServer } from "../../engine/ut/onlineClient";
import * as M from "../../engine/ut/modes";
import * as U from "../../engine/ut/utEngine";
import { formatPercent, td, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { go } from "../motion/screen";
import Portrait from "../PlayerJerseyPortrait";
import WatchChoice from "../WatchChoice";
import { mapName, num, photoFirst, type Run } from "./adapters";
import { Loot } from "./Casa";
import { PlayButton } from "./CompetitivePanel";
import Fresh from "./Fresh";
import { Countdown, Phrase, Tag } from "./UtParts";
import { useNow } from "./useNow";
import "./modes.css";

const PAGE: Record<M.UtModeId, { name: TranslationKey; href: string; pays: H.UtDue["id"][] }> = {
  RIVALS: { name: tk("ut.divisionRivals"), href: "#ut/online", pays: ["RIVALS", "CHECKPOINT"] },
  BATTLES: { name: tk("ut.squadBattles"), href: "#ut/battles", pays: [] },
  WEEKEND: { name: tk("ut.majorDeFimDeSemana"), href: "#ut/major", pays: ["WEEKEND"] },
  DRAFT: { name: tk("ut.utDraft"), href: "#ut/draft", pays: ["DRAFT"] },
  ARENA: { name: tk("ut.arenaPvp"), href: "#ut/arena", pays: ["TABLE"] },
};
const ALL_IDS = Object.keys(PAGE) as M.UtModeId[];
const ONLINE_MODES = new Set<M.UtModeId>(["RIVALS", "WEEKEND", "DRAFT", "ARENA"]);
/** Até aqui dá para contar as casas de vitória uma a uma. */
const PIPS = 15;

/** Quanto falta e o que sai: vitórias em casas, pontos numa barra. */
function Goal({ goal: { at, target, unit, label, reward } }: { goal: M.ModeGoal }) {
  const { t } = useI18n(),
    left = target - at;
  return (
    <>
      {unit === "WINS" && target <= PIPS ? (
        <span className="uth-pips" aria-hidden="true">
          {Array.from({ length: target }, (_, i) => <i key={i} data-won={i < at || undefined} data-goal={i === target - 1 || undefined} />)}
        </span>
      ) : (
        <span className="utm-bar" aria-hidden="true" style={{ "--p": at / target } as CSSProperties} />
      )}
      <p>{unit === "WINS" ? t(left === 1 ? "ut.winsShort.one" : "ut.winsShort.other", { n: left }) : t("ut.league.toNext", { n: num(left), tier: td(label) })}</p>
      <Loot rewards={[reward]} />
    </>
  );
}

function Coins({ n }: { n: string }) {
  return (
    <b>
      <i className="ut-coin" aria-hidden="true" />
      {n}
    </b>
  );
}

type View = {
  /** Onde o clube está neste modo. */
  where: ReactNode;
  /** Ao lado da chance. Sem ela, é a chance antes do veto. */
  about?: ReactNode;
  /** O que a vitória paga além das moedas. */
  more?: ReactNode;
  act: ReactNode;
};

function Mode({ id, mode, view: { where, about, more, act }, due, best, run, s, onSync }: {
  id: M.UtModeId; mode: M.UtModes[M.UtModeId]; view: View; due?: H.UtDue; best: boolean; run: Run; s: U.UtState; onSync?: (club: ServerClubSnapshot) => void;
}) {
  const { t } = useI18n(),
    { name, href } = PAGE[id],
    { game, win, goal } = mode,
    [star] = game ? photoFirst([...game.rival.squad].sort((a, b) => b.overall - a.overall)) : [];
  return (
    <li data-now={best || undefined} data-shut={!game || undefined} style={game ? ({ "--club": game.rival.color } as CSSProperties) : undefined}>
      <a className="utm-face" href={href} tabIndex={-1} aria-hidden="true">
        {star ? <Portrait ut nick={star.nick} displayClubId={star.realClubId} /> : <img src={`/art/arena/trophy-${id === "WEEKEND" ? "major" : "cup"}.webp`} alt="" />}
      </a>
      <h2>
        <a href={href}>{t(name)}</a>{" "}
        <Tag tone={ONLINE_MODES.has(id) ? "hot" : undefined}>
          {t(ONLINE_MODES.has(id) ? "ut.mode.onlinePvp" : "ut.mode.offlineAi")}
        </Tag>
      </h2>
      <p className="utm-vs">
        {star && (
          <>
            {t("ut.sw.vs", { name: td(game!.rival.name) })}
            <small>{star.nick} {star.overall}</small>
          </>
        )}
      </p>
      <p className="utm-where">{where}</p>
      <p className="utm-chance">
        {game && game.chance !== null && (
          <>
            <b>{formatPercent(game.chance)}</b>
            <small>{about ?? t("ut.read.chance")}</small>
          </>
        )}
      </p>
      <p className="utm-win">
        {win.coins ? (
          <>
            <small>{t("ut.vitoria")}</small>
            <Coins n={`+${num(win.coins)}`} />
          </>
        ) : null}
        {more}
      </p>
      <div className="utm-goal">{due ? <Loot rewards={due.rewards} /> : goal && <Goal goal={goal} />}</div>
      {/* Prêmio esperando vem antes do próximo jogo: o botão entrega e vira o de jogar. */}
      <Fresh key={due && H.dueKey(due)} className="utm-act">
        {due ? <button className="action" onClick={() => void claimDueAuthoritative(s, run, onSync, due)}>{t("ut.casa.due.take")}</button> : act}
      </Fresh>
    </li>
  );
}

export default function Modes({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    now = useNow(60_000),
    modes = M.utModes(s, now),
    { RIVALS, BATTLES, WEEKEND, DRAFT, ARENA } = modes,
    dues = H.dueRewards(s, now),
    ready = U.getActiveSquad(s).length === 5,
    best = ready && !s.liveMatch ? M.modeOfNow(modes) : null;
  const points = (n: number) => <span>{t("ut.points", { n: `+${num(n)}` })}</span>,
    play = (state: U.UtState, rival: U.UtRival, create: Parameters<typeof PlayButton>[0]["create"]) => (
      <PlayButton s={state} run={run} rival={rival} create={create} disabled={!ready} />
    );
  const { stake, payout } = ARENA.table,
    short = U.DRAFT_ENTRY_COINS - s.utCoins;
  const views: Record<M.UtModeId, View> = {
    RIVALS: {
      where: `${td(U.divisionLabel(s.division))} · ${t("ut.points", { n: num(s.rivalsPoints) })}`,
      more: <>{points(RIVALS.win.points)}{RIVALS.double && <Tag tone="hot">×{U.RIVALS_STREAK_MULTIPLIER}</Tag>}</>,
      act: <a className="action" href="#ut/online">{t("ut.buscarPorElo")}</a>,
    },
    BATTLES: {
      where: t("ut.league.place", { n: num(BATTLES.points), pos: BATTLES.position }),
      about: `${t("ut.dificuldade")}: ${td(BATTLES.difficulty.label)}`,
      more: <span>{t("ut.mode.league", { n: num(BATTLES.win.points) })}</span>,
      act: play(BATTLES.state, BATTLES.game!.rival, (map) => U.createFeaturedMatch(BATTLES.state, BATTLES.squad.id, BATTLES.difficulty.id, map!)),
    },
    WEEKEND: {
      where: (
        <>
          {WEEKEND.game && `${t("ut.nOf", { n: WEEKEND.played + 1, max: U.WEEKEND_MAJOR_MATCHES })} · `}
          <Phrase text={t(WEEKEND.open ? "ut.clock.closes" : "ut.clock.opens")} parts={{ time: <Countdown to={WEEKEND.turnsAt} /> }} />
        </>
      ),
      more: points(WEEKEND.win.points),
      act: <a className="action" href="#ut/major">{t(WEEKEND.open ? "ut.mode.enterOnline" : "ut.comp.tiers")}</a>,
    },
    DRAFT: {
      where: t(DRAFT.status === "FORA" ? "ut.mode.draft" : DRAFT.status === "MONTANDO" ? "ut.comp.draftPicks" : DRAFT.status === "JOGANDO" ? "ut.comp.draftNext" : "ut.comp.draftDone", { round: td(U.DRAFT_ROUNDS[DRAFT.round]) }),
      about: DRAFT.game?.mapId ? t("ut.read.chanceMap", { map: mapName(DRAFT.game.mapId) }) : td(U.DRAFT_ROUNDS[0]),
      more: DRAFT.goal && (
        <>
          <small>{t("ut.mode.sure")}</small>
          <span>{td(U.describeReward(U.DRAFT_REWARDS[DRAFT.goal.at]))}</span>
        </>
      ),
      act: DRAFT.status === "JOGANDO" ? <a className="action" href="#ut/draft">{t("ut.mode.enterOnline")}</a>
        : DRAFT.status === "FORA" ? (
          <button className="action" disabled={short > 0 || !!s.liveMatch} aria-label={short > 0 ? undefined : t("ut.comp.enter", { n: num(U.DRAFT_ENTRY_COINS) })} onClick={() => {
            if (!isUtAuthenticated()) return go("#ut/draft", () => run(U.startUtDraft(s)));
            void syncUtClubRollDraft().then((res) => {
              if (!res.ok) return run({ state: s, ok: false, message: res.error });
              const hydrated = hydrateUtStateFromServer(s, res.club);
              onSync?.(res.club);
              go("#ut/draft", () => run(U.startUtDraftFromServerOffers(hydrated, res.offers)));
            });
          }}>
            {short > 0 ? t("ut.faltam", { price: num(short) }) : <>{t("ut.entrar")} <Coins n={num(U.DRAFT_ENTRY_COINS)} /></>}
          </button>
        ) : <a className="action" href="#ut/draft">{t("ut.comp.draftGo")}</a>,
    },
    ARENA: {
      where: t("ut.table.odds", { stake: num(stake), payout: num(payout) }),
      about: t("ut.table.even", { chance: formatPercent(stake / payout) }),
      // Sem moeda para a aposta, a Arena ainda tem o treino.
      act: s.utCoins < stake ? <a className="action" href="#ut/arena">{t("ut.arena.freeTab")}</a>
        : <a className="action" href="#ut/arena/mesas" aria-label={t("ut.table.bet", { n: num(stake) })}>{t("ut.mode.bet")} <Coins n={num(stake)} /></a>,
    },
  };
  return (
    <div className="utm-page">
      {!ready && <a className="action" href="#ut/elenco">{t("ut.completeOQuinteto")}</a>}
      <ul className="utm" style={{ "--cols": (hasUtWsServer() ? ALL_IDS : ALL_IDS.filter((id) => id !== "ARENA")).map((id) => (id === best ? "minmax(0,1.5fr)" : "minmax(0,1fr)")).join(" ") } as CSSProperties}>
        {(hasUtWsServer() ? ALL_IDS : ALL_IDS.filter((id) => id !== "ARENA")).map((id) => (
          <Mode key={id} id={id} mode={modes[id]} view={views[id]} due={dues.find((d) => PAGE[id].pays.includes(d.id))} best={id === best} run={run} s={s} onSync={onSync} />
        ))}
      </ul>
      <footer>
        <WatchChoice />
        {s.history.length > 0 && (
          <a href="#ut/historico">
            {t("solo.ultimasPartidas")}
            <span>{s.history.slice(0, 10).map((m) => <b key={m.id} className={m.result}>{td(m.result)}</b>)}</span>
          </a>
        )}
      </footer>
    </div>
  );
}
