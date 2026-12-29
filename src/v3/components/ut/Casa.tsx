// A Casa do clube: o que fazer agora e o que se ganha com isso; embaixo, o que vem depois, a semana e o que mudou desde a
// última visita. O que entra no palco, e em que ordem, é regra de `engine/ut/home.ts`.
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, Ref } from "react";
import * as H from "../../engine/ut/home";
import { battlesMode } from "../../engine/ut/modes";
import * as U from "../../engine/ut/utEngine";
import { syncUtClubCompleteSbc, syncUtClubOpenPack, syncUtClubStartCardEvo, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { claimDueAuthoritative, runAuthoritativeAction } from "./serverAction";
import { td, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { PlayerRole } from "../../types";
import Bust from "../Bust";
import { Icon } from "../CsIcons";
import { arrive } from "../motion/screen";
import Portrait from "../PlayerJerseyPortrait";
import { mapName, num, pct, photoFirst, roleName, ROLES, signed, type Run } from "./adapters";
import { PlayButton } from "./CompetitivePanel";
import DebutTrail from "./DebutTrail";
import Foil from "./Foil";
import Fresh, { FRESH_MS } from "./Fresh";
import { lastVisit, noteVisit } from "./lastVisit";
import MatchRead, { Reading } from "./MatchRead";
import { Countdown, Phrase } from "./UtParts";
import { useNow } from "./useNow";
import { useReadyDme } from "./useReadyDme";
import "./casa.css";

type Club = { s: U.UtState; run: Run; now: number; onSync?: (club: ServerClubSnapshot) => void };

// ─── Objetos do palco ────────────────────────────────────────────────────────

type Face = Pick<U.UtCard, "nick" | "realClubId" | "overall" | "role">;
/** Gente em pé, lado a lado. Quem falta fica em silhueta, com o nome da vaga; `swaps` marca quem acaba de entrar. */
export function Lineup({ label, five, color, swaps }: { label: string; five: (Face | PlayerRole)[]; color?: string; swaps?: H.BenchPick["swaps"] }) {
  const { t } = useI18n();
  return (
    <ul className="uth-five" aria-label={label} style={color ? ({ "--club": color } as CSSProperties) : undefined}>
      {five.map((c, i) => {
        if (typeof c === "string")
          return (
            <li key={i} data-empty>
              <Bust nick={c} clubId="" />
              <b>{roleName(c)}</b>
            </li>
          );
        const swap = swaps?.find((x) => x.card === c);
        return (
          <li key={i} data-in={swap && true}>
            <Portrait ut nick={c.nick} displayClubId={c.realClubId} />
            <b>{c.nick}</b>
            <small>
              {c.overall} {roleName(c.role)}
            </small>
            {swap?.out && <small>{t("ut.casa.bench.out", { nick: swap.out.nick, overall: swap.out.overall })}</small>}
          </li>
        );
      })}
    </ul>
  );
}

/** O pack fechado, com a estrela que pode sair dele. */
function Sachet({ pack }: { pack: U.UtPack }) {
  const { t } = useI18n(),
    [star] = photoFirst(U.packHighlights(pack, 12));
  return (
    <div className="uth-sachet" data-pack={pack.id} aria-hidden="true">
      <Portrait ut nick={star.nick} displayClubId={star.realClubId} />
      <b>{td(pack.name)}</b>
      <span>{t("ut.store.cards", { n: pack.cards })}</span>
    </div>
  );
}

/** O prêmio como objeto: moedas, packs, cápsulas e tickets somados, e o resto por escrito. */
export function Loot({ rewards }: { rewards: U.UtReward[] }) {
  const { t } = useI18n(),
    { coins, packs = {}, capsules = {}, evoTickets } = H.sumRewards(rewards),
    others = rewards.flatMap(({ templateId, draw, coachId, cosmeticIds }) => (templateId || draw || coachId || cosmeticIds ? U.describeReward({ templateId, draw, coachId, cosmeticIds }) : []));
  return (
    <ul className="uth-loot">
      {!!coins && (
        <li>
          <i className="ut-coin" aria-hidden="true" />
          <b>{num(coins)}</b>
          <small>{t("ut.moedas2")}</small>
        </li>
      )}
      {(Object.entries(packs) as [U.UtPackId, number][]).map(([id, n]) => (
        <li key={id}>
          <Sachet pack={U.getUtPack(id)!} />
          <b>{n}×</b>
          <small>{td(U.getUtPack(id)!.name)}</small>
        </li>
      ))}
      {(Object.entries(capsules) as [U.UtCapsuleId, number][]).map(([id, n]) => (
        <li key={id}>
          <i className="ut-can" aria-hidden="true" />
          <b>{n}×</b>
          <small>{td(U.getUtCapsule(id)!.name)}</small>
        </li>
      ))}
      {!!evoTickets && (
        <li>
          <span className="ut-ticket" aria-hidden="true">{td("EVO")}</span>
          <b>{evoTickets}×</b>
          <small>{td("Ticket EVO")}</small>
        </li>
      )}
      {others.map((text) => (
        <li key={text}>
          <i className="ut-award" aria-hidden="true" />
          <small>{td(text)}</small>
        </li>
      ))}
    </ul>
  );
}

/** As cinco que saem do clube, e o que entra no lugar delas. */
function Deal({ s, ids, star, children }: { s: U.UtState; ids: string[]; star?: true; children: ReactNode }) {
  return (
    <div className="uth-trade" data-star={star}>
      <ul className={star ? "uth-rows" : "uth-five"}>
        {s.clubCards.filter((c) => ids.includes(c.id)).map((c) => (
          <li key={c.id}>
            <Portrait ut nick={c.nick} displayClubId={c.realClubId} />
            <b>{c.nick}</b>
            <small>{c.overall}</small>
          </li>
        ))}
      </ul>
      <Icon name="Avançar" size={40} />
      {children}
    </div>
  );
}

/** Quem vem no prêmio: a carta, quando é certa; no sorteio, todos os que podem vir e o que cada um soma. */
function Prize({ star: { cards } }: { star: H.StarDme }) {
  const { t } = useI18n();
  if (cards.length === 1) return <Foil c={cards[0].card} />;
  return (
    <ul className="uth-five" data-pool>
      {cards.map(({ card, points }) => (
        <li key={card.templateId}>
          <Portrait ut nick={card.nick} displayClubId={card.realClubId} />
          <b>{card.nick}</b>
          <small>{card.overall} {roleName(card.role)}</small>
          <small data-up>{t("ut.casa.star.adds", { points: signed(Math.round(points)) })}</small>
        </li>
      ))}
    </ul>
  );
}

/** Quanto o botão espera pelo segundo toque. */
const ASKED_MS = 6_000;
/** O que não volta pede dois toques no mesmo botão: o primeiro só muda o texto. Sair dele, ou esperar, desfaz. */
function Sure({ label, sure, onSure }: { label: string; sure: string; onSure: () => void }) {
  const [asked, ask] = useState<number | null>(null);
  useEffect(() => {
    if (asked === null) return;
    const id = setTimeout(() => ask(null), ASKED_MS);
    return () => clearTimeout(id);
  }, [asked]);
  return (
    <button
      className="action"
      onClick={() => {
        const now = performance.now();
        if (asked === null) ask(now);
        else if (now - asked >= FRESH_MS) onSure();
      }}
      onBlur={() => ask(null)}
      // No toque, o dedo "sai" do botão a cada vez que levanta.
      onPointerLeave={(e) => e.pointerType === "mouse" && ask(null)}
    >
      {asked === null ? label : sure}
    </button>
  );
}

// ─── O palco de cada passo ───────────────────────────────────────────────────

const DUE_TITLE: Record<H.UtDue["id"], TranslationKey> = {
  RIVALS: "ut.casa.due.RIVALS", CHECKPOINT: "ut.casa.due.CHECKPOINT", WEEKEND: "ut.casa.due.WEEKEND", DRAFT: "ut.casa.due.DRAFT", TABLE: "ut.casa.due.TABLE", PASS: "ut.casa.due.PASS",
};
/** O nome do passo: título do palco e botão do "depois". */
function useTitle({ s, now }: Pick<Club, "s" | "now">) {
  const { t } = useI18n(),
    wins = (n: number) => t(n === 1 ? "ut.wins.one" : "ut.wins.other", { n });
  return (step: H.UtStep): string => {
    if (step.kind === "LIVE") {
      const { userSide, scoreTR, scoreCT, opponent } = s.liveMatch!;
      return t("ut.casa.live", { score: userSide === "TR" ? `${scoreTR} × ${scoreCT}` : `${scoreCT} × ${scoreTR}`, rival: opponent.name });
    }
    if (step.kind === "SQUAD") return t("ut.casa.squad", { roles: step.missing.map(roleName).join(", ") });
    if (step.kind === "DUE") {
      const { due } = step;
      if (due.id === "CHECKPOINT") return t(DUE_TITLE[due.id], { division: td(U.divisionLabel(due.division)) });
      return t(DUE_TITLE[due.id], due.id === "PASS" ? { n: Math.max(...due.levels) } : { wins: wins(due.wins) });
    }
    if (step.kind === "PACK") return t("ut.casa.pack", { pack: td(U.getUtPack(step.packId)!.name) });
    if (step.kind === "CAPSULE") return t("ut.casa.capsule", { capsule: td(U.getUtCapsule(step.capsuleId)!.name) });
    if (step.kind === "BENCH") {
      const [{ card, out }] = step.bench.swaps;
      return step.bench.swaps.length === 1 && out ? t("ut.casa.bench.one", { nick: card.nick, out: out.nick }) : t("ut.casa.bench.many", { n: step.bench.swaps.length });
    }
    if (step.kind === "STAR") {
      const { cards } = step.star;
      return cards.length === 1 ? t("ut.casa.star.card", { nick: cards[0].card.nick }) : t("ut.casa.star.draw");
    }
    if (step.kind === "WEEKEND") return t("ut.casa.weekend", { n: U.WEEKEND_MAJOR_MATCHES - step.left + 1, max: U.WEEKEND_MAJOR_MATCHES });
    if (step.kind === "EVO") return t("ut.casa.evo", { nick: step.evo.card.nick, from: step.evo.card.overall, to: step.evo.after.overall });
    if (step.kind === "GOAL") return t("ut.casa.goal");
    if (step.kind === "DRAFT") {
      const next = U.draftFixture(s);
      return next ? t("ut.casa.draft", { round: td(next.round), rival: next.rival.name }) : t("ut.casa.draft.picks", { n: U.draftPicksMade(s.draft!), max: U.DRAFT_PICKS });
    }
    if (step.kind === "DME") return t("ut.casa.dme", { name: td(U.getSbcChallenge(step.dme.challengeId, now)?.name) });
    if (step.kind === "BATTLES") return t("ut.casa.battles", { rival: td(battlesMode(s, now).squad.name) });
    return t("ut.casa.rivals", { rival: U.rivalsFixture(s, now).rival.name });
  };
}

/** Quem está na trilha e sobe hoje, se jogar como costuma. */
function Near({ s }: { s: U.UtState }) {
  const { t } = useI18n(),
    near = H.evoNear(s);
  if (!near) return null;
  const goals = near.left.map((o) => `${td(o.label)} (${o.current}/${o.target})`).join(", ");
  return <p>{t("ut.casa.near", { nick: near.card.nick, n: near.after.overall, goals })}</p>;
}

type Scene = {
  /** A imagem atrás de tudo. */
  art: string;
  where: ReactNode;
  children: ReactNode;
  act: ReactNode;
  thing: ReactNode;
};
/** Uma partida contra a casa: eles em pé, a chance, e o botão que já abre o veto. */
function matchScene({ s, run }: Club, rival: U.UtRival, create: Parameters<typeof PlayButton>[0]["create"]): Pick<Scene, "act" | "thing"> & { read: ReactNode } {
  return {
    read: (
      <>
        <MatchRead s={s} run={run} rival={rival} />
        <Near s={s} />
      </>
    ),
    act: <PlayButton s={s} run={run} rival={rival} create={create} />,
    thing: <Lineup label={rival.name} five={rival.squad} color={rival.color} />,
  };
}

/** Valor de leilão é estimativa: vai na centena. */
const near = (coins: number) => num(Math.round(coins / 100) * 100);

function useScene(step: H.UtStep, club: Club): Scene {
  const { t } = useI18n(),
    { s, run, now, onSync } = club;
  if (step.kind === "LIVE") {
    const m = s.liveMatch!;
    return {
      art: `/maps/${mapArt(m.mapId)}`,
      where: td(m.stageLabel),
      children: <p>{t("ut.casa.live.at", { n: m.round, map: mapName(m.mapId) })}</p>,
      act: <a className="action" href="#ut/partida">{t("career.retomarPartida")}</a>,
      thing: <Lineup label={s.clubName} five={U.getActiveSquad(s)} />,
    };
  }
  if (step.kind === "SQUAD") {
    const five = ROLES.map((role) => s.clubCards.find((c) => c.id === s.activeSquad[role]) ?? role);
    return {
      art: "/art/hero-arena.webp",
      where: t("ut.elencoEQuimica"),
      children: <p>{t("ut.casa.squad.why")}</p>,
      act: step.fill ? (
        <button className="action" onClick={() => run(U.autoBuildSquad(s))}>{t("ut.casa.squad.fill")}</button>
      ) : (
        <a className="action" href="#ut/mercado">{t("ut.squad.market")}</a>
      ),
      thing: <Lineup label={s.clubName} five={five} />,
    };
  }
  if (step.kind === "DUE")
    return {
      art: "/art/mode-ut.webp",
      where: t(DUE_WHERE[step.due.id]),
      children: <p>{t("ut.casa.due.why")}</p>,
      act: <button className="action" onClick={() => void claimDueAuthoritative(s, run, onSync, step.due)}>{t("ut.casa.due.take")}</button>,
      thing: <Loot rewards={step.due.rewards} />,
    };
  if (step.kind === "PACK") {
    const pack = U.packNow(s, U.getUtPack(step.packId)!, now),
      sure = U.promisedCards(s, pack.id);
    return {
      art: "/art/mode-ut.webp",
      where: t("ut.packs"),
      children: (
        <>
          <p>
            {sure ? <b>{t("ut.casa.pack.sure")}</b> : <Phrase text={t("ut.casa.pack.why")} parts={{ pct: <b>{pct(U.packUpgrade(s, pack))}</b> }} />}
          </p>
          <dl className="uth-odds" aria-label={t("ut.store.odds")}>
            {U.packOverallBands(pack, sure).map(({ id, perPack }) => (
              <div key={id} style={{ "--p": perPack } as CSSProperties}>
                <dt>{id}</dt>
                <dd>{pct(perPack)}</dd>
              </div>
            ))}
          </dl>
        </>
      ),
      act: <button className="action" onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.openStorePack(s, pack.id), server: () => syncUtClubOpenPack(pack.id), revealTitle: pack.name })}>{t("ut.abrirNoEstoque", { unopenedPacks: step.total })}</button>,
      thing: <Sachet pack={pack} />,
    };
  }
  if (step.kind === "CAPSULE") {
    const best = photoFirst(U.capsuleHighlights(step.capsuleId, 12)).slice(0, 5);
    return {
      art: "/art/mode-ut.webp",
      where: t("ut.inStock", { n: step.total }),
      children: <p>{t("ut.casa.capsule.why")}</p>,
      act: <a className="action" href="#ut/capsulas">{t("ut.casa.capsule.go")}</a>,
      thing: (
        <ul className="uth-five">
          {best.map((c) => (
            <li key={c.templateId}>
              <Portrait ut nick={c.nick} displayClubId="" />
              <b>{c.nick}</b>
              <small>{pct(c.chance)}</small>
            </li>
          ))}
        </ul>
      ),
    };
  }
  if (step.kind === "BENCH") {
    const { state, swaps, points } = step.bench;
    return {
      art: "/art/hero-arena.webp",
      where: t("ut.elencoEQuimica"),
      children: <p>{t("ut.card.grown", { points: signed(points) })}</p>,
      act: <button className="action" onClick={() => run({ state, ok: true, message: t("ut.casa.bench.done", { nicks: swaps.map((x) => x.card.nick).join(", ") }) })}>{t("ut.stage.play")}</button>,
      thing: <Lineup label={s.clubName} five={U.getActiveSquad(state)} swaps={swaps} />,
    };
  }
  if (step.kind === "STAR") {
    const { star } = step,
      { cards, gives } = star,
      challenge = U.getSbcChallenge(star.challengeId, now)?.name,
      points = num(star.points),
      back = star.reward.coins;
    return {
      art: "/art/mode-ut.webp",
      where: td(challenge),
      children: (
        <>
          <p>
            {cards.length === 1
              ? t("ut.casa.star.card.why", { nick: cards[0].card.nick, points, out: cards[0].out?.nick ?? "" })
              : t("ut.casa.star.draw.why", { n: cards.length, points })}
          </p>
          <p>{back ? t("ut.casa.star.back", { gives: near(gives), coins: num(back) }) : t("ut.casa.star.gives", { gives: near(gives) })}</p>
        </>
      ),
      act: <Sure label={t("ut.casa.dme.go")} sure={t("ut.casa.dme.sure")} onSure={() => void runAuthoritativeAction(s, run, onSync, { local: () => H.deliverDme(s, star), server: () => syncUtClubCompleteSbc(star.challengeId, star.ids), revealTitle: challenge })} />,
      thing: (
        <Deal s={s} ids={star.ids} star>
          <Prize star={star} />
        </Deal>
      ),
    };
  }
  if (step.kind === "EVO") {
    const { card, after, trackId, points, cost } = step.evo,
      track = U.getEvoTrack(trackId)!;
    return {
      art: "/maps/ancient.jpg",
      where: td(track.name),
      children: (
        <>
          <p>{t("ut.card.grown", { points: signed(points) })}</p>
          <p>{t("ut.evo.at", { n: 1 })}: {track.stages[0].objectives.map((o) => td(o.label)).join(", ")}</p>
          <p>{t("ut.evo.locks")}</p>
        </>
      ),
      act: (
        <button className="action" onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.startCardEvolution(s, card.id, trackId), server: () => syncUtClubStartCardEvo(card.id, trackId) })}>
          {cost ? t("ut.evo.startCoins", { n: num(cost) }) : t("ut.evo.startTicket")}
        </button>
      ),
      thing: (
        <div className="uth-trade" data-cards>
          <Foil c={card} />
          <Icon name="Avançar" size={40} />
          <Foil c={after} />
        </div>
      ),
    };
  }
  if (step.kind === "DME") {
    const { ids, reward, gets, gives } = step.dme;
    return {
      art: "/art/hero-arena.webp",
      where: t("ut.sbcs"),
      children: (
        <>
          <p>{t(reward.packs || reward.capsules ? "ut.casa.dme.why" : "ut.casa.dme.coins", { gets: near(gets), gives: near(gives) })}</p>
          <p>{t("ut.sbc.consumed")}</p>
        </>
      ),
      act: <Sure label={t("ut.casa.dme.go")} sure={t("ut.casa.dme.sure")} onSure={() => void runAuthoritativeAction(s, run, onSync, { local: () => H.deliverDme(s, step.dme), server: () => syncUtClubCompleteSbc(step.dme.challengeId, step.dme.ids) })} />,
      thing: (
        <Deal s={s} ids={ids}>
          <Loot rewards={[reward]} />
        </Deal>
      ),
    };
  }
  if (step.kind === "DRAFT") {
    const d = s.draft!,
      next = U.draftFixture(s);
    // Escolher as sete é no Draft, com as quatro cartas de cada função na mesa.
    if (!next)
      return {
        art: "/art/hero-arena.webp",
        where: t("ut.utDraft"),
        children: <p>{t("ut.comp.draftIntro")}</p>,
        act: <a className="action" href="#ut/draft">{t("ut.comp.draftGo")}</a>,
        thing: <Lineup label={t("ut.utDraft")} five={ROLES.map((role) => d.offers[role].find((c) => c.id === d.picks[role]) ?? role)} />,
      };
    return {
      art: `/maps/${mapArt(next.mapId)}`,
      where: t("ut.utDraft"),
      children: (
        <>
          <p>{t("ut.casa.draft.why", { reward: td(U.describeReward(U.DRAFT_REWARDS[d.wins + 1])) })}</p>
          <Reading chance={U.draftForecast(d, U.draftRivals(s), now).chances[d.results.length]} map={next.mapId} coachId={d.coachId} rival={next.rival} />
        </>
      ),
      act: <a className="action" href="#ut/draft">{t("ut.mode.enterOnline")}</a>,
      thing: <Lineup label={next.rival.name} five={next.rival.squad} color={next.rival.color} />,
    };
  }
  if (step.kind === "WEEKEND") {
    const at = U.enterWeekend(s, now),
      { rival } = U.weekendMajorFixture(at, now)!,
      next = U.WEEKEND_MAJOR_TIERS.find((x) => x.minWins > step.wins && x.minWins - step.wins <= step.left),
      { read, thing } = matchScene({ s: at, run, now }, rival, (map) => U.createWeekendMajorMatch(at, undefined, map)),
      // Weekend Major é online: a Casa leva para a fila, não abre partida contra a casa.
      act = <a className="action" href="#ut/major">{t("ut.mode.enterOnline")}</a>;
    return {
      art: "/art/arena/austin.webp",
      where: <Phrase text={t("ut.clock.closes")} parts={{ time: <Countdown to={step.closesAt} /> }} />,
      children: (
        <>
          <p>
            {next
              ? t("ut.casa.weekend.next", { n: next.minWins, reward: td(U.describeReward(next.reward)), now: step.wins })
              : t("ut.casa.weekend.each", { n: num(U.WEEKEND_MAJOR_WIN.coins) })}
          </p>
          {read}
        </>
      ),
      act,
      thing,
    };
  }
  if (step.kind === "BATTLES") {
    const { state: at, squad, difficulty, game, win } = battlesMode(s, now),
      { read, act, thing } = matchScene({ s: at, run, now }, game!.rival, (map) => U.createFeaturedMatch(at, squad.id, difficulty.id, map!));
    return {
      art: "/art/arena/cologne.webp",
      where: `${t("ut.dificuldade")}: ${td(difficulty.label)}`,
      children: (
        <>
          <p>{t("ut.casa.battles.why", { coins: num(win.coins), n: num(win.points) })}</p>
          {read}
        </>
      ),
      act,
      thing,
    };
  }
  const ladder = U.rivalsLadder(s, now),
    { rival } = U.rivalsFixture(s, now),
    { read, thing } = matchScene(club, rival, (map) => U.createRivalsMatch(s, undefined, map)),
    // Division Rivals é online: a Casa leva para a fila ranqueada, não abre partida contra a casa.
    act = <a className="action" href="#ut/online">{t("ut.mode.enterOnline")}</a>,
    double = ladder.streak.bonusActive,
    points = U.RIVALS_HOUSE_POINTS * (double ? U.RIVALS_STREAK_MULTIPLIER : 1);
  return {
    art: "/art/arena/katowice.webp",
    where: `${td(U.divisionLabel(s.division))} · ${t("ut.points", { n: num(ladder.points) })}`,
    children: (
      <>
        <p>
          {step.kind === "GOAL"
            ? t("ut.casa.goal.why", { n: step.milestone, reward: td(U.describeReward(step.reward)) })
            : t(double ? "ut.rv.houseWinDouble" : "ut.rv.houseWin", { win: num(U.RIVALS_HOUSE_COINS), n: points, loss: num(500) })}
        </p>
        {read}
      </>
    ),
    act,
    thing,
  };
}
const DUE_WHERE: Record<H.UtDue["id"], TranslationKey> = {
  RIVALS: tk("ut.divisionRivals"), CHECKPOINT: tk("ut.divisionRivals"), WEEKEND: tk("ut.majorDeFimDeSemana"), DRAFT: tk("ut.utDraft"), TABLE: tk("ut.arenaPvp"), PASS: tk("ut.door.pass"),
};
const JPG = new Set(["de_ancient", "de_anubis"]);
const mapArt = (id: string) => `${id.replace("de_", "")}.${JPG.has(id) ? "jpg" : "webp"}`;

function Stage({ step, title, ref, ...club }: Club & { step: H.UtStep; title: string; ref: Ref<HTMLElement> }) {
  const { art, where, children, act, thing } = useScene(step, club);
  return (
    <section className="uth-stage" ref={ref} data-kind={step.kind} style={{ "--scene": `url(${art})` } as CSSProperties}>
      <div className="uth-say">
        <p className="uth-where">{where}</p>
        <h2 tabIndex={-1}>{title}</h2>
        {children}
        <Fresh key={keyOf(step)} className="uth-act">{act}</Fresh>
      </div>
      <div className="uth-thing">{thing}</div>
    </section>
  );
}

/** O passo e o assunto dele: a próxima carta a evoluir e o próximo DME são outro passo, com o mesmo botão no mesmo lugar. */
const keyOf = (step: H.UtStep) => {
  if (step.kind === "DUE") return `DUE-${H.dueKey(step.due)}`;
  if (step.kind === "EVO") return `EVO-${step.evo.trackId}-${step.evo.card.id}`;
  if (step.kind === "DME") return `DME-${step.dme.challengeId}-${step.dme.ids}`;
  if (step.kind === "STAR") return `STAR-${step.star.challengeId}-${step.star.ids}`;
  return step.kind === "PACK" ? `PACK-${step.packId}` : step.kind;
};
const STEP_ICON: Record<H.UtStep["kind"], string> = {
  LIVE: "MAJOR", SQUAD: "Equipe", DUE: "Caixa", PACK: "Cartas", CAPSULE: "Cartas", BENCH: "Equipe", STAR: "Folha", WEEKEND: "MAJOR", EVO: "Tática", GOAL: "MAJOR", DRAFT: "Cartas", DME: "Folha", RIVALS: "MAJOR", BATTLES: "MAJOR",
};

// ─── A semana e o que mudou ──────────────────────────────────────────────────

function Week({ s, now }: Pick<Club, "s" | "now">) {
  const { t } = useI18n(),
    ladder = U.rivalsLadder(s, now),
    { wins } = U.getRivalsWeek(s, now),
    goal = ladder.weekly.find((m) => m.status === "BLOQUEADO"),
    slot = U.swissWindow(now),
    major = s.weekendMajor?.week === slot.week ? s.weekendMajor : undefined,
    missions = U.getMissions(s, now).filter((m) => m.period === "DIARIA"),
    team = U.teamOfTheWeek(U.weekOf(now)),
    mine = new Set(s.clubCards.map((c) => c.playerId));
  return (
    <section className="uth-week">
      <h3>{t("hltv.thisWeek")}</h3>
      <div>
        <a href="#ut/online">
          <b>{t("ut.divisionRivals")}</b>
          <strong>{wins}<small>/{goal?.milestone ?? U.RIVALS_WEEKLY_MILESTONES.at(-1)}</small></strong>
          <span className="uth-pips" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => <i key={i} data-won={i < wins || undefined} data-goal={U.RIVALS_WEEKLY_MILESTONES.some((m) => m === i + 1) || undefined} />)}
          </span>
          <small>{goal ? td(U.describeReward(goal.current)) : t("ut.casa.week.done")}</small>
        </a>
        <a href="#ut/major">
          <b>{t("ut.majorDeFimDeSemana")}</b>
          <strong>{major ? `${major.wins}–${major.losses}` : <small>{t(slot.open ? "ut.comp.open" : "ut.comp.closed")}</small>}</strong>
          <span className="uth-pips" aria-hidden="true">
            {Array.from({ length: U.WEEKEND_MAJOR_MATCHES }, (_, i) => {
              const result = major?.results[i];
              return <i key={i} data-won={result?.won || undefined} data-lost={(result && !result.won) || undefined} />;
            })}
          </span>
          <small>
            {(major?.results.length ?? 0) >= U.WEEKEND_MAJOR_MATCHES ? (
              td(U.weekendMajorTier(major!.wins).label)
            ) : (
              <Phrase text={t(slot.open ? "ut.clock.closes" : "ut.clock.opens")} parts={{ time: <Countdown to={slot.open ? slot.closesAt : slot.opensAt} /> }} />
            )}
          </small>
        </a>
        <a href="#ut/objetivos">
          <b>{t("ut.objectives.tab")}</b>
          <span className="uth-missions">
            {missions.map((m) => (
              <span key={m.id} data-done={m.done || undefined}>
                {td(m.label)} <b>{m.current}/{m.target}</b>
              </span>
            ))}
          </span>
          <small>
            <Phrase text={t("ut.pass.renew")} parts={{ time: <Countdown to={U.nextDayReset(now)} /> }} />
          </small>
        </a>
        <a href="#ut/totw">
          <b>{t("ut.selecaoDaSemana")}</b>
          <span className="uth-faces">
            {team.map((p) => (
              <span key={p.playerId} data-mine={mine.has(p.playerId) || undefined}>
                <Portrait ut size="sm" nick={p.nick} displayClubId="" />
                {mine.has(p.playerId) ? `+${U.FIRE_BOOST}` : roleName(p.role)}
              </span>
            ))}
          </span>
          <small>{t("ut.totw.owned")}: {team.filter((p) => mine.has(p.playerId)).length}</small>
        </a>
      </div>
    </section>
  );
}

const AUCTION: Record<U.UtAuctionEventKind, TranslationKey> = {
  VENDIDA: tk("ut.market.event.sold"), NAO_VENDIDA: tk("ut.market.event.unsold"), ARREMATADA: tk("ut.market.event.won"), LANCE_SUPERADO: tk("ut.market.event.outbid"),
};
/** Uma notícia por linha: quem, o que houve e onde ver. */
function useNewsLine() {
  const { t } = useI18n();
  return (n: H.UtNews): { href: string; text: string; face?: { nick: string; realClubId: string }; icon?: string; gain?: number } => {
    if (n.kind === "AUCTION") return { href: "#ut/mercado", text: t(AUCTION[n.event.kind], { nick: n.event.nick }), icon: "Mercado", gain: n.event.coins };
    if (n.kind === "WEEKEND") return { href: "#ut/major", text: t("ut.casa.news.weekend"), icon: "MAJOR" };
    if (n.kind === "WEEK") return { href: "#ut/online", text: t("ut.casa.news.week"), icon: "Calendário" };
    if (n.kind === "DEAL") return { href: "#ut/packs/promocao", text: t("ut.casa.news.deal", { pack: td(n.deal.pack.name), price: num(n.deal.price) }), icon: "Cartas" };
    return { href: "#ut/totw", text: t(n.kind === "FIRE_IN" ? "ut.casa.news.fireIn" : "ut.casa.news.fireOut", { nick: n.card.nick, n: U.FIRE_BOOST }), face: n.card };
  };
}

function News({ s, news }: { s: U.UtState; news: H.UtNews[] }) {
  const { t } = useI18n(),
    line = useNewsLine();
  if (news.length)
    return (
      <section className="uth-news">
        <h3>{t("ut.casa.news")}</h3>
        <ul>
          {news.slice(0, 5).map((n, i) => {
            const { href, text, face, icon, gain } = line(n);
            return (
              <li key={i}>
                <a href={href}>
                  {face ? <Portrait ut size="sm" nick={face.nick} displayClubId={face.realClubId} /> : <Icon name={icon!} size={20} />}
                  <span>{text}</span>
                  {!!gain && <b className="good">+{num(gain)}</b>}
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    );
  if (!s.history.length) return null;
  return (
    <section className="uth-news">
      <h3>{t("solo.ultimasPartidas")}</h3>
      <ul>
        {s.history.slice(0, 4).map((m) => (
          <li key={m.id}>
            <a href="#ut/historico">
              <b className={m.result}>{td(m.result)}</b>
              <span>{m.scoreUser} × {m.scoreOpponent} {m.opponentName}</span>
              <small>{mapName(m.mapId)}</small>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A lenda abre o palco uma vez enquanto o jogo está aberto. Quem seguiu em frente a encontra como a próxima da fila. */
let offered = "";

export default function Casa({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (snap: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    now = useNow(60_000),
    seen = lastVisit(s.seed),
    titleOf = useTitle({ s, now }),
    star = useMemo(() => H.starDme(s), [s]),
    offer = star && `${s.seed}-${star.challengeId}`,
    dme = useReadyDme(s, star?.challengeId),
    steps = H.utSteps(s, now, { dme, star, starSeen: offer === offered }),
    [on, put] = useState(() => keyOf(steps[0])),
    step = steps.find((x) => keyOf(x) === on) ?? steps[0],
    key = keyOf(step),
    others = steps.filter((x) => x !== step).slice(0, 3),
    stage = useRef<HTMLElement>(null),
    shown = useRef(key);
  // O palco fica no passo em que está até ele se cumprir ou a pessoa escolher outro. O que se descobre depois, como o DME, entra
  // na fila, e não no lugar do botão que ela já ia apertar.
  if (key !== on) put(key);
  useEffect(() => noteVisit(s.seed, H.lookAround(s)), [s]);
  useEffect(() => {
    if (offer && step.kind === "STAR") offered = offer;
  }, [offer, step.kind]);
  // Agir ou escolher troca o palco no lugar: a pessoa continua onde estava, lendo o passo novo.
  useEffect(() => {
    if (shown.current === key) return;
    shown.current = key;
    arrive(stage.current, "next");
    if (document.querySelector("dialog[open]")) return;
    stage.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    stage.current?.scrollIntoView({ block: "nearest" });
  }, [key]);
  return (
    <div className="uth">
      <DebutTrail s={s} run={run} onSync={onSync} />
      <Stage ref={stage} step={step} title={titleOf(step)} s={s} run={run} now={now} />
      {others.length > 0 && (
        <Fresh key={key} className="uth-next">
          <h3>{t("story.ui.then")}</h3>
          {others.map((x) => (
            <button key={keyOf(x)} onClick={() => put(keyOf(x))}>
              <Icon name={STEP_ICON[x.kind]} size={20} />
              {titleOf(x)}
            </button>
          ))}
        </Fresh>
      )}
      <div className="uth-below">
        <Week s={s} now={now} />
        <News s={s} news={seen ? H.newsSince(s, seen, now) : []} />
      </div>
    </div>
  );
}
