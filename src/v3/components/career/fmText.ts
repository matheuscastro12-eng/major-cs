// Frases do diário. O motor guarda códigos; o idioma entra só aqui, na hora de mostrar.
import { formatNumber, t, td, tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { playTitle } from "./plays/playTitle";
import type { DecisionChoice, FmStop } from "../../engine/career/fmCareer";
import type { DecisionRef, FmDecision, FmDiaryNote, InboxMessage } from "../../engine/career/types";
import { MAJOR_FIELD, SEASON_CALENDAR, SEASON_WEEKS } from "../../data/tournaments";
import { mapDisplayName } from "../../engine/simulation";
import type { MapId, MatchTopic } from "../../types";
import { causeText, TOPIC_NAME } from "../causeText";
import { stakeText } from "./bracket";
import type { RealPlayer } from "../../data/realTeams";
import { decimal, mapName, moneyK, weekOf } from "./fmWeek";
import { ROLE } from "./roles";
import { weekSpotLines } from "./spotText";

const SHORT = ["staff.seg", "staff.ter", "staff.qua", "staff.qui", "staff.sex", "fm.day.sat", "fm.day.sun"] as const;
const FULL = ["fm.day.full.mon", "fm.day.full.tue", "fm.day.full.wed", "fm.day.full.thu", "fm.day.full.fri", "fm.day.full.sat", "fm.day.full.sun"] as const;
/** Aceita dia da semana ou dia absoluto. */
export const dayShort = (day: number) => t(SHORT[day % 7]);
export const dayFull = (day: number) => t(FULL[day % 7]);
const pad = (n: number) => String(n).padStart(2, "0");
export const dayStamp = (s: F.FmCareerState) =>
  t("fm.day.stamp", { day: dayShort(F.getDiary(s).day), season: s.season, week: pad(s.week), total: SEASON_CALENDAR.length });
export const dayWeek = (s: F.FmCareerState) =>
  t("fm.day.week", { day: dayShort(F.getDiary(s).day), week: pad(s.week) });

/** "domingo", ou "domingo da semana 9" quando não é nesta. */
export const dayWhen = (s: F.FmCareerState, abs: number): string => {
  const week = Math.floor(abs / F.DAYS_PER_WEEK) + 1;
  return week === F.absWeek(s) ? dayFull(abs) : t("desk.dayOf", { day: dayFull(abs), week: weekOf(week) });
};
/** Quando o mercado reabre: um dia só, ou o primeiro possível e o último. */
export const opensText = (s: F.FmCareerState, { from, until }: F.DeskLock): string =>
  from === until ? t("desk.opens", { day: dayWhen(s, from) }) : t("desk.opensIf", { day: dayWhen(s, from), last: dayWhen(s, until) });
/** O mercado hoje, em uma frase: fechado e até quando, ou aberto e quando fecha. */
export function deskLine(s: F.FmCareerState): string {
  const lock = F.deskLock(s);
  if (lock) return t("mesa.block.MESA_FECHADA", { event: td(lock.name), opens: opensText(s, lock) });
  const { day } = F.getDiary(s),
    next = day < F.MATCH_DAY ? F.deskLock(s, undefined, F.MATCH_DAY) : null;
  return next ? t("desk.closes", { day: dayFull(F.MATCH_DAY), event: td(next.name) }) : t(day < F.MATCH_DAY ? "desk.openWeek" : "desk.open");
}

/** Prazo do contrato. Zero é de quem já foi embora e só cumpre o mês. */
export const monthsText = (value: number) => t(value <= 0 ? "roster.meses.last" : value === 1 ? "roster.meses.one" : "roster.meses", { value });
/** "até a semana 3", e a temporada só quando o prazo cai na que vem. */
export const untilText = (s: F.FmCareerState, abs: number): string => {
  const season = Math.ceil(abs / SEASON_WEEKS);
  return t(season > s.season ? "story.ui.untilSeason" : "story.ui.until", { week: weekOf(abs), season });
};
/** Os meses e a última semana: "12 meses, até a semana 10 da temporada 2". */
export const termText = (s: F.FmCareerState, months: number, end = F.termEnd(s, months)): string => t("roster.termo", { months: monthsText(months), until: untilText(s, end) });

export const VERDICT = { BETTER: "work.better", SAME: "work.same", WORSE: "work.worse" } as const satisfies Record<F.FmWorkResult["verdict"], TranslationKey>;

export const signed = (n: number) =>
  (n > 0 ? "+" : n < 0 ? "−" : "") + formatNumber(Math.abs(n));
export const signedDecimal = (n: number, digits = 2) => (n > 0 ? "+" : n < 0 ? "−" : "") + decimal(Math.abs(n), digits);

/** O atleta pode já ter mudado de clube: procura no mundo inteiro. */
export function findPlayer(s: F.FmCareerState, id: string) {
  for (const c of s.clubs) {
    const p = c.players.find((x) => x.id === id);
    if (p) return p;
  }
  return s.freeAgents.find((p) => p.id === id) ?? s.academy.find((p) => p.id === id);
}
export const nickOf = (s: F.FmCareerState, id: string) => findPlayer(s, id)?.nick ?? "—";
export const clubOf = (s: F.FmCareerState, id: string) => s.clubs.find((c) => c.id === id);
export const tagOf = (s: F.FmCareerState, id: string) => clubOf(s, id)?.tag ?? "—";

const warNick = (s: F.FmCareerState, id: string) =>
  F.getDepth(s).biddingWars.find((w) => w.id === id)?.playerNick ?? "—";
const trialNick = (s: F.FmCareerState, id: string) =>
  F.getDepth(s).trials.find((w) => w.id === id)?.playerNick ?? "—";
const tableNick = (s: F.FmCareerState, id: string) => F.findTable(s, id)?.playerNick ?? "—";
/** Os nomes da carta do mercado, do mais urgente ao que só estava marcado, sem repetir. */
export const namesOf = ({ tables, contracts, talks }: F.DeskLetter): string[] => [...new Set([...tables, ...contracts, ...talks])];
/** Quem a carta do mercado ainda espera. */
const waitingFor = (s: F.FmCareerState, letterId: string): string[] => {
  const letter = s.inbox.find((m) => m.id === letterId)?.desk;
  return letter ? namesOf(F.deskPending(s, letter)) : [];
};
/** A folga prometida que a parada cobra. */
const owedRest = (s: F.FmCareerState, id: string) => F.getDepth(s).promises.find((p) => p.id === id);
const owedNick = (s: F.FmCareerState, id: string) => owedRest(s, id)?.playerNick ?? "—";
const lineClub = (s: F.FmCareerState, id: string) => F.findLineDeal(s, id)?.clubName ?? "—";
const scrimTag = (s: F.FmCareerState, block: number) =>
  tagOf(s, F.getWeeklySchedule(s).blocks[block]?.opponentId ?? "");

/** Assunto da parada em poucas palavras: sublinha do botão. */
export function stopLabel(s: F.FmCareerState, stop: Pick<FmStop, "kind" | "ref">): string {
  const { ref } = stop;
  if (!ref) {
    if (stop.kind === "LINEUP") return t("fm.stop.lineup");
    const { fixture } = F.getDayContext(s);
    return `${F.getUserClub(s).tag} × ${tagOf(s, fixture?.opponentId ?? "")}`;
  }
  switch (ref.kind) {
    case "SALE":
      return t("fm.stop.sale", { nick: nickOf(s, ref.playerId) });
    case "MORALE":
      return t("fm.stop.morale", { nick: nickOf(s, ref.playerId) });
    case "DRAW":
      return t("fm.stop.draw");
    case "TRAINING":
      return ref.cause === "DATE" ? t("fm.stop.date", { tag: scrimTag(s, ref.block) }) : t("fm.stop.training");
    case "REST":
      return t("fm.stop.rest", { nick: owedNick(s, ref.sourceId) });
    case "CONTRACT":
      return t("fm.stop.contract", { nick: nickOf(s, ref.playerId) });
    case "WAR":
      return t("fm.stop.war", { nick: warNick(s, ref.sourceId) });
    case "TRIAL":
      return t("fm.stop.trial", { nick: trialNick(s, ref.sourceId) });
    case "TABLE":
      return t("fm.stop.table", { nick: tableNick(s, ref.sourceId) });
    case "LINE":
      return t("fm.stop.line", { club: lineClub(s, ref.sourceId) });
    case "MARKET":
      return t("fm.stop.market");
    case "COMMS":
      return t("fm.stop.comms");
    case "PHONE":
      return t("fm.stop.phone");
    case "INTERVIEW":
      return t("fm.stop.interview");
    case "MAIL":
      return t("fm.stop.mail", { name: td(s.inbox.find((m) => m.id === ref.sourceId)?.senderName ?? "—") });
    case "REVIEW":
      return t(TOPIC_NAME[ref.topic]);
    case "WEEK":
      return t("fm.stop.week");
    case "CUT":
      return t("fm.stop.cut");
    case "SEASON":
      return t("fm.stop.season");
    case "BOARD":
      return t("fm.stop.board");
  }
}

const weekSeries = (s: F.FmCareerState, c: F.FmCampaign) =>
  s.matchHistory.filter((m) => m.season === s.season && m.week === s.week && (m.competitionId ?? m.tournamentId) === c.id);
/** A taça da semana abre o domingo, com ou sem problema a atacar. */
function titleOf(s: F.FmCareerState): string | null {
  const [best] = F.weekCampaigns(s);
  return best && F.isTitle(best) ? t("week.champion", { name: td(best.name) }) : null;
}
/** Título da decisão, com quem e quanto. */
export function refTitle(s: F.FmCareerState, ref: DecisionRef): string {
  switch (ref.kind) {
    case "SALE":
      return t("fm.offer.subject", { buyer: clubOf(s, ref.buyerId)?.name ?? "—", nick: nickOf(s, ref.playerId) });
    case "MORALE":
      return ref.promiseId && ref.after >= ref.before
        ? t("fm.event.broken", { nick: nickOf(s, ref.playerId) })
        : t("fm.event.conflict", { nick: nickOf(s, ref.playerId), before: Math.round(ref.before), after: Math.round(ref.after) });
    case "DRAW":
      return t("fm.event.draw", { tag: tagOf(s, ref.opponentId) });
    case "TRAINING":
      return ref.cause === "DATE" ? t("fm.event.date", { tag: scrimTag(s, ref.block) }) : ref.cause === "SCRIM"
        ? t("fm.event.training", { tag: scrimTag(s, ref.block) })
        : t("fm.event.load", { day: dayFull(ref.block) });
    case "REST":
      return t("fm.event.rest", { nick: owedNick(s, ref.sourceId) });
    case "CONTRACT":
      return t("fm.event.contract", { nick: nickOf(s, ref.playerId) });
    case "WAR":
      return t("fm.event.war", { nick: warNick(s, ref.sourceId) });
    case "TRIAL":
      return t("fm.event.trial", { nick: trialNick(s, ref.sourceId) });
    case "TABLE": {
      const table = F.findTable(s, ref.sourceId);
      return table?.turns.at(-1)?.code === "LIGOU_DE_VOLTA"
        ? t("fm.event.tableBack", { nick: table.playerNick })
        : t("fm.event.table", { nick: tableNick(s, ref.sourceId) });
    }
    case "LINE":
      return t(F.findLineDeal(s, ref.sourceId)?.side === "VENDA" ? "fm.event.lineOurs" : "fm.event.line", { club: lineClub(s, ref.sourceId) });
    case "MARKET":
      return t(s.inbox.find((m) => m.id === ref.sourceId)?.desk?.event ? "fm.event.market" : "fm.event.marketOne");
    case "COMMS":
      return td(s.comms.find((c) => c.id === ref.sourceId)?.title ?? t("fm.stop.comms"));
    case "PHONE":
      return t("fm.event.phone", { name: td(s.immersion.phone.messages.find((m) => m.id === ref.sourceId)?.senderName ?? "—") });
    case "INTERVIEW":
      return td(s.hltv.interviews.find((i) => i.id === ref.sourceId)?.question ?? t("fm.stop.interview"));
    case "MAIL":
      return td(s.inbox.find((m) => m.id === ref.sourceId)?.subject ?? "—");
    case "REVIEW":
      return titleOf(s) ?? causeText({ topic: ref.topic, ...ref.tally });
    case "WEEK": {
      const runs = F.weekCampaigns(s),
        total = runs.reduce((n, c) => n + weekSeries(s, c).length, 0),
        won = runs.reduce((n, c) => n + weekSeries(s, c).filter((m) => m.result === "V").length, 0);
      return titleOf(s) ?? t("week.title", { won, total });
    }
    case "CUT": {
      const cut = F.cutLine(s, s.week - 1);
      return cut ? t(cut.inside ? "cut.in" : "cut.out", { name: td(cut.name) }) : t("fm.stop.cut");
    }
    case "SEASON": {
      const r = s.seasonReview;
      return r ? t("season.title", { season: r.season, from: r.fromRank, to: r.toRank }) : t("fm.stop.season");
    }
    case "BOARD":
      return t("fm.event.board");
  }
}
/** A proposta guarda só a referência: o assunto da carta sai no idioma de agora. */
export function mailSubject(s: F.FmCareerState, m: InboxMessage): string {
  const ref = m.decisionId ? F.findDecision(s, m.decisionId)?.ref : undefined;
  return ref?.kind === "SALE" ? refTitle(s, ref) : td(m.subject);
}
export const stopTitle = (s: F.FmCareerState, stop: Pick<FmStop, "kind" | "ref">) =>
  stop.ref ? refTitle(s, stop.ref) : stop.kind === "LINEUP" ? t("fm.event.lineup") : stopLabel(s, stop);

/** O que cada saída custa, em uma linha. */
export function stopDetail(s: F.FmCareerState, stop: Pick<FmStop, "kind" | "ref">): string {
  const { ref } = stop;
  if (!ref) return stop.kind === "LINEUP" ? t("fm.detail.lineup") : "";
  switch (ref.kind) {
    case "SALE":
      return "";
    case "MORALE":
      return t(ref.promiseId ? "fm.detail.broken" : "fm.detail.conflict");
    case "DRAW":
      return [stakes(s), ...weekSpotLines(s).map((x) => x.text)].join(" ");
    case "TRAINING":
      return ref.cause === "DATE" ? t("fm.detail.date") : ref.cause === "FATIGUE"
        ? t("fm.detail.load")
        : t(F.trainingNeed(s)?.invalidOpponent ? "fm.detail.scrimInvalid" : "fm.detail.scrim");
    case "REST": {
      const duty = F.restDuty(s);
      return duty ? t("fm.detail.rest", { need: duty.promise.target, week: weekOf(duty.promise.deadlineAbsWeek), have: duty.have }) : "";
    }
    case "CONTRACT": {
      const left = F.getUserClub(s).players.some((p) => p.id === ref.playerId && F.hasLeft(p)),
        sub = F.saleImpact(s, ref.playerId, 0)?.replacement;
      return [t(left ? "fm.detail.contractLeft" : "fm.detail.contract"), sub && t("fm.detail.contractSub", { nick: sub.nick })].filter(Boolean).join(" ");
    }
    case "WAR":
      return t("fm.detail.war");
    case "TRIAL":
      return t("fm.detail.trial");
    case "TABLE":
      return t("fm.detail.table");
    case "LINE":
      return t("fm.detail.line");
    case "MARKET":
      return t("fm.detail.market", { names: waitingFor(s, ref.sourceId).map((id) => nickOf(s, id)).join(", ") });
    case "COMMS":
      return t("fm.detail.comms");
    case "PHONE":
      return t("fm.detail.phone");
    case "INTERVIEW":
      return t("fm.detail.interview");
    case "MAIL":
      return t("fm.detail.mail");
    case "REVIEW":
      return [titleOf(s) && causeText({ topic: ref.topic, ...ref.tally }), t("fm.detail.review")].filter(Boolean).join(" · ");
    case "WEEK":
      // Cair na estreia é o assunto da semana, mesmo sem um erro que se destaque.
      return t(F.weekCampaigns(s).some((c) => c.place && !c.wins) ? "week.detailOut" : "week.detail");
    case "CUT": {
      const cut = F.cutLine(s, s.week - 1);
      return !cut ? "" : cut.inside
        ? t("cut.inDetail", { rank: cut.rank, points: cut.points, week: cut.startWeek, money: moneyK(F.computeMajorStickerMoney("CHALLENGERS", cut.rank).amountK) })
        : t("cut.outDetail", { rank: cut.rank, points: cut.points, last: MAJOR_FIELD });
    }
    case "SEASON": {
      const r = s.seasonReview;
      return r ? [...askLines(r), ...(r.verdict === "CORRE" ? [] : [t("season.next", { season: s.season, next: r.nextRank })])].join(" ") : "";
    }
    case "BOARD":
      return t("fm.detail.board");
  }
}

/** O que a diretoria pediu para o ano, como fechou e o que isso fez com a confiança e o patrocínio. Balanço de save antigo só tem a posição. */
function askLines({ ask, verdict, trust, early, askedRank, toRank: to, sponsorK }: F.FmSeasonReview): string[] {
  if (!ask || !verdict || !trust) return [t(to <= askedRank ? "season.met" : "season.missed", { asked: askedRank, to })];
  return [
    t("season.ask", { ask: td(ask), to }), t(`season.verdict.${verdict}`, { trust: trust[1] === trust[0] ? t("board.nota.igual") : signed(trust[1] - trust[0]), money: moneyK(sponsorK[1]) }),
    ...(early ? [t(early.done ? "season.early.done" : "season.early.missed", { ask: td(early.ask) })] : []),
  ];
}

/** O que o jogo desta semana vale. */
export function stakes(s: F.FmCareerState): string {
  const at = F.fixtureStakes(s),
    points = F.fixturePoints(s);
  if (at) return [t("cup.stakes", { win: stakeText(at.win), lose: stakeText(at.lose) }), points && t("cup.points", { win: signed(points.win), loss: signed(points.loss) })].filter(Boolean).join(" ");
  // Save antigo, sem chave: só o prêmio e os pontos.
  return F.currentCompetitionId(s) ? t("fm.bracket.conditionWeek") : "";
}

/** "3–4º": o bloco de colocação em que a campanha acabou. */
export const placeText = ([best, worst]: [number, number]) => t("cup.place", { place: best === worst ? best : `${best}–${worst}` });

/** O que a comissão vai fazer, com dia, mapa ou nome. */
export function answerLabel(s: F.FmCareerState, topic: MatchTopic, answer: F.FmWorkAnswer, days: number[], mapId: MapId, playerId?: string): string {
  if (answer === "TALK") return t("work.talk", { nick: nickOf(s, playerId ?? "") });
  if (answer === "BOARD") return t("work.board", { map: mapDisplayName(mapId) });
  return t("work.drill", { block: td(F.TRAINING_BLOCKS[F.TOPIC_BLOCK[topic]].label), days: days.map(dayFull).join(", ") });
}

/** "Retomada do A com flash dupla, no lugar de Stack no A · domínio 48 → 63 · +1,8 quando ela sai": o que a reunião muda no livro e quanto rende. */
export function boardFixText(s: F.FmCareerState, topic: MatchTopic, mapId: MapId): string {
  const fix = F.boardFix(s, topic, mapId);
  if (!fix) return "";
  if (fix.antiEco) return `${td(F.ANTI_ECO_PROTOCOLS[fix.antiEco])} · ${signed(fix.pp)} ${t("prep.when.ANTI_ECO")}`;
  const play = playTitle(fix.play!, F.ownPlays(s));
  return [
    fix.out ? t("playbook.swap", { play, out: playTitle(fix.out, F.ownPlays(s)) }) : play, t("playbook.level", { from: fix.from, to: fix.to }), `${signed(fix.pp)} ${t("prep.when.PLAY")}`,
  ].join(" · ");
}

/** "+6,3 contra eco": a mesma ficha que aparece no próximo jogo. */
const workGain = (topic: MatchTopic, answer: F.FmWorkAnswer): string => `${signed(F.workPp(topic, answer))} ${t(`prep.when.${topic}` as const)}`;

export function choiceLabel(s: F.FmCareerState, ref: DecisionRef, choice: DecisionChoice, day: string): string {
  if (ref.kind === "REVIEW" && choice !== "SKIP")
    return answerLabel(s, ref.topic, choice === "TALK" ? "TALK" : choice === "REBOARD" ? "BOARD" : "DRILL", F.drillDays(s), F.topicMatch(s, ref.topic)!.mapId, ref.playerId);
  if (ref.kind === "REST")
    return choice === "REST" ? t("fm.choice.restDays", { days: (F.restDuty(s)?.swap ?? []).map(dayFull).join(", ") }) : t("fm.choice.trainAnyway");
  if (ref.kind === "TRAINING" && ref.cause === "DATE") return t(choice === "REST" ? "fm.choice.dateOff" : "fm.choice.dateStaff");
  switch (choice) {
    case "ACCEPT":
      return t("fm.offer.review");
    case "DECLINE":
      return t("fm.offer.decline");
    case "DEFER":
      return t("fm.offer.defer", { day });
    case "LAPSE":
      return t("fm.offer.lapse");
    case "TALK":
      return t("fm.choice.talk");
    case "PROMISE":
      return t("fm.choice.promise");
    case "KEEP":
      return t("fm.choice.keep");
    case "CONFIRM":
      return t(ref.kind === "DRAW" ? "fm.choice.confirmDraw" : "fm.choice.confirmTraining");
    case "REST":
      return t("fm.choice.rest");
    case "INTERNAL":
      return t("fm.choice.internal");
    case "LET_GO":
      return t("fm.choice.letGo");
    case "HOLD":
      return t("fm.choice.hold");
    case "DRILL":
    case "REBOARD":
      return "";
    case "SKIP":
      if (ref.kind === "REVIEW") return t("work.leave");
      if (ref.kind === "SEASON") return t("season.start", { season: s.season });
      if (ref.kind === "WEEK" || ref.kind === "CUT") return t("fm.choice.seen");
      if (ref.kind === "MARKET") return t("fm.choice.later");
      return t(ref.kind === "BOARD" ? "fm.choice.read" : "fm.event.skip");
  }
}

/** Assuntos que se respondem na própria página, e não na barra que parou o tempo: ali a única saída é seguir sem responder. */
const ANSWERED_BELOW: DecisionRef["kind"][] = ["MAIL", "COMMS", "PHONE", "INTERVIEW", "TRIAL", "TABLE", "LINE"];
export const isWayOut = (ref: DecisionRef, choice: DecisionChoice) => choice === "SKIP" && ANSWERED_BELOW.includes(ref.kind);

/** O que a escolha custa, em letra menor. Só onde o rótulo não diz tudo. */
export function choiceNote(s: F.FmCareerState, ref: DecisionRef, choice: DecisionChoice): string {
  if (ref.kind === "REVIEW" && choice === "DRILL") return workGain(ref.topic, "DRILL");
  if (ref.kind === "REVIEW" && choice === "REBOARD") return `${boardFixText(s, ref.topic, F.topicMatch(s, ref.topic)!.mapId)} · ${workGain(ref.topic, "BOARD")}`;
  if (ref.kind === "REVIEW" && choice === "TALK") return t("work.talkNote", { gain: workGain(ref.topic, "TALK"), bond: signed(F.TALK_BOND) });
  const duty = ref.kind === "REST" ? F.restDuty(s) : null;
  if (!duty) return "";
  const { promise, swap } = duty,
    { bond, morale } = F.PROMISE_TOLL.QUEBRADA,
    { blocks } = F.getWeeklySchedule(s);
  return choice === "REST"
    ? t("fm.choice.restDaysNote", { blocks: swap.map((d) => td(F.TRAINING_BLOCKS[blocks[d].kind].label)).join(", "), week: weekOf(promise.deadlineAbsWeek) })
    : t("fm.choice.trainAnywayNote", { nick: promise.playerNick, morale: signed(morale), bond: signed(bond) });
}

const REASON: Record<string, string> = {
  PLAYER_GONE: tk("fm.reason.playerGone"),
  LOANED: tk("fm.reason.loaned"),
  NO_CONTRACT: tk("fm.reason.noContract"),
  FROZEN: tk("fm.reason.frozen"),
  LIVE: tk("fm.reason.live"),
  CLOSED: tk("fm.reason.closed"),
  MAJOR: tk("fm.reason.major"),
  BUYER_PLAYING: tk("fm.reason.buyerPlaying"),
  NO_REPLACEMENT: tk("fm.reason.noReplacement"),
  CLAUSE: tk("fm.reason.clause"),
  BUYER_GONE: tk("fm.reason.buyerGone"),
  BUYER_FUNDS: tk("fm.reason.buyerFunds"),
  BUYER_FULL: tk("fm.reason.buyerFull"),
  BUYER_LEFT: tk("fm.reason.buyerLeft"),
};
/** O que impede uma venda. */
export const saleReason = (code: F.SaleBlocker): string => td(REASON[code]);
const OUTCOME: Record<string, TranslationKey> = {
  DECLINED: "fm.result.declined",
  LAPSED: "fm.result.lapsed",
  TALKED: "fm.result.talked",
  PROMISED: "fm.result.promised",
  KEPT: "fm.result.kept",
  CONFIRMED: "fm.result.confirmed",
  RESTED: "fm.result.rested",
  REST_GRANTED: "fm.result.restGranted",
  WORKED: "fm.result.trainAnyway",
  INTERNAL: "fm.result.internal",
  LET_GO: "fm.result.letGo",
  HELD: "fm.result.held",
  DISMISSED: "fm.result.dismissed",
  SEEN: "fm.result.seen",
  DRILLED: "work.drilled",
  REBOARDED: "work.reboarded",
  WORK_TALKED: "work.talked",
  ANSWERED: "fm.result.answered",
  EXPIRED: "fm.result.expired",
};
/** Como a decisão terminou, ou ficou adiada. */
export function outcomeText(s: F.FmCareerState, d: FmDecision): string {
  if (d.status === "DEFERRED") return t("fm.result.deferred", { day: dayFull(d.wakeDay ?? d.openedDay) });
  const code = d.outcome ?? "ANSWERED",
    rest = d.ref.kind === "REST" ? owedRest(s, d.ref.sourceId) : undefined,
    nick = rest?.playerNick ?? ("playerId" in d.ref ? nickOf(s, d.ref.playerId ?? "") : "—");
  if (code === "SOLD" && d.ref.kind === "SALE")
    return t("fm.result.sold", { nick, amount: moneyK(d.ref.priceK) });
  if (code in REASON) return t("fm.offer.withdrawn", { reason: td(REASON[code]) });
  return t(OUTCOME[code] ?? "fm.advance.unavailable", { nick, week: rest ? weekOf(rest.deadlineAbsWeek) : 0 });
}

const GAIN: Record<Exclude<F.BlockGain["of"], "MAP" | "PLAY" | "CALL">, TranslationKey> = {
  UTILITY: "roster.utilitaria", RETAKE: "cause.retake", ANTI_ECO: "tactics.antiEco", PAIRS: "ut.entrosamento2", RIVAL: "training.rival",
  SKILL: "training.skill", FANS: "press.torcida", MORALE: "career.moral", FATIGUE: "roster.fadiga",
};
/** O nome de uma chamada pela chave de treino dela. */
export const callTitle = (key: string): string => t(`calls.name.${key as F.DrillKey}`);
/** O nome da medida e o quanto ela andou: "Rush B" e "71 → 74". Atributo é só o que somou. */
export const gainText = (s: F.FmCareerState, { of, from, to, mapId, playId, callId }: F.BlockGain): { name: string; value: string; bad: boolean } => ({
  name: of === "CALL" ? callTitle(callId!) : of === "PLAY" ? playTitle(playId!, F.ownPlays(s)) : of === "MAP" ? mapName(mapId!) : t(GAIN[of]),
  value: of === "SKILL" ? signed(to - from) : `${from} → ${to}`,
  bad: of === "FATIGUE" ? to > from : to < from,
});

/** O treino que puxou uma subida: "Aim e deathmatch" ou "sessão individual: Aim e deathmatch". Vazio quando nenhum puxou. */
export const growthCause = ({ by, solo, plan }: Pick<F.FmGrowth, "by" | "solo" | "plan">): string => {
  if (plan) return t("evo.title");
  if (!by) return "";
  const label = td(F.TRAINING_BLOCKS[by].label);
  return solo ? t("fm.note.grewSolo", { label }) : label;
};

const GROW_NAME = { PLAN_MIRA: "roster.mira", PLAN_UTILITARIA: "roster.utilitaria", PLAN_CLUTCH: "roster.clutch", PLAN_LIDERANCA: "roster.lideranca" } as const;

/** Linha do registro. */
export function noteText(s: F.FmCareerState, n: FmDiaryNote): string {
  const nick = nickOf(s, n.refId ?? ""),
    [, end, role] = /^ROLE_(DONE|FAILED)_(\w+)$/.exec(n.code) ?? [];
  if (role) return t(end === "DONE" ? "funcao.log.done" : "funcao.log.failed", { nick, role: td(ROLE[role as keyof typeof ROLE]) });
  switch (n.code) {
    case "WORK_BETTER":
    case "WORK_SAME":
    case "WORK_WORSE":
      return `${t(TOPIC_NAME[n.refId as MatchTopic])}: ${t(VERDICT[n.code.slice(5) as F.FmWorkResult["verdict"]]).toLocaleLowerCase()}`;
    case "SALE_OPENED":
      return t("fm.note.sale", { amount: moneyK(n.delta ?? 0), nick });
    case "SOLD":
      return t("fm.note.sold", { amount: moneyK(n.delta ?? 0), nick });
    case "RELEASED":
      return t("fm.note.released", { amount: moneyK(-(n.delta ?? 0)), nick });
    case "MORALE_DROP":
      return t("fm.note.morale", { nick, delta: signed(Math.round(n.delta ?? 0)) });
    case "REST_OVER":
      return t("fm.note.restOver", { nick });
    case "GREW": {
      const g = s.grown?.find((x) => !x.plan && x.playerId === n.refId && x.weekAbs === Math.floor(n.at / F.DAYS_PER_WEEK) + 1),
        line = t("fm.note.grew", { nick, overall: g?.overall ?? F.getUserClub(s).players.find((p) => p.id === n.refId)?.overall });
      return [line, g && growthCause(g)].filter(Boolean).join(" · ");
    }
    case "FELL":
      return t("fm.note.fell", { nick, overall: n.delta ?? 0 });
    case "PLAN_MIRA":
    case "PLAN_UTILITARIA":
    case "PLAN_CLUTCH":
    case "PLAN_LIDERANCA":
      return t("evo.done", { nick, topic: t(GROW_NAME[n.code]), overall: n.delta ?? 0 });
    case "FREE_SESSION":
      return t("fm.note.freeSession");
    case "CONTRACT_ENDING":
      return t("fm.note.contract", { nick });
    case "WAR_ENDING":
      return t("fm.note.war", { nick });
    case "DESK_OPEN":
      return t("fm.note.deskOpen");
    case "SQUAD_CALLS":
      return t(n.refId === "FECHOU" ? "fm.note.squadKept" : "fm.note.squadHunt");
    case "STAY_KEPT":
      return t("fm.note.stayKept");
    case "TALK_LEAKED":
      return t("fm.note.leaked", { nick });
    case "OUTING":
      return t("fm.note.outing", { what: t(`chem.out.${n.refId}` as TranslationKey) });
    case "MATCH_WON":
    case "MATCH_LOST": {
      const m = s.matchHistory.find((x) => x.id === n.refId);
      return m
        ? t(n.code === "MATCH_WON" ? "fm.note.won" : "fm.note.lost", { score: `${m.scoreUser}–${m.scoreOpponent}`, name: m.opponentName })
        : t(n.code === "MATCH_WON" ? "ut.vitoria" : "ut.derrota");
    }
    default: {
      const kind = n.code.replace("BLOCK_", "") as keyof typeof F.TRAINING_BLOCKS,
        line = n.refId ? t("fm.note.scrim", { tag: tagOf(s, n.refId) }) : t("fm.note.block", { label: td(F.TRAINING_BLOCKS[kind]?.label ?? kind) }),
        week = s.diary?.weekTraining,
        [gain] = (week && Math.floor(n.at / F.DAYS_PER_WEEK) === week.weekAbs - 1 && week.gains?.[(n.at % F.DAYS_PER_WEEK) as F.FmWorkday]) || [];
      if (!gain) return line;
      const { name, value } = gainText(s, gain);
      return `${line} · ${name} ${value}`;
    }
  }
}

/** Quanto da call ele entende, o que isso custa em campo e até quando. Vazio para quem fala o idioma do time. */
export function languageText(s: F.FmCareerState, player: RealPlayer): string {
  const pct = Math.round(F.getLanguageAdaptation(s, player));
  const toll = F.languageToll(s, player);
  if (pct >= 100) return "";
  return [t("mesa.close.language", { pct }), toll && t("mesa.close.languageCost", { skill: decimal(toll.skill, 1), weeks: toll.weeks }), toll?.chemistry && t("mesa.close.languageLost")].filter(Boolean).join(" ");
}

/** Diferença visível entre dois saves: moral, química, diretoria. */
export function effectRows(before: F.FmCareerState, after: F.FmCareerState, playerId?: string): [string, number][] {
  if (before === after) return [];
  const moraleOf = (s: F.FmCareerState) => {
      const list = F.getUserClub(s).players;
      return playerId
        ? list.find((p) => p.id === playerId)?.morale
        : list.reduce((a, p) => a + p.morale, 0) / Math.max(1, list.length);
    },
    a = moraleOf(before),
    b = moraleOf(after),
    heatOf = (s: F.FmCareerState) => Object.values(s.depth?.clubRivalries ?? {}).reduce((n, r) => n + r.heat, 0);
  return (
    [
      [t(playerId ? "inbox.moralDoJogador" : "inbox.moralDoElenco"), a === undefined || b === undefined ? 0 : Math.round(b - a)],
      [t("career.quimica"), Math.round(after.chemistry - before.chemistry)],
      [t("hltv.diretoria"), Math.round(after.board.confidence - before.board.confidence)],
      [t("press.torcida"), Math.round(after.hltv.fanSupport - before.hltv.fanSupport)],
      [t("press.rivalidade"), Math.round(heatOf(after) - heatOf(before))],
    ] as [string, number][]
  ).filter(([, v]) => v !== 0);
}

export const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T)[];
