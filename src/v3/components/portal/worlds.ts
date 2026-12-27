import { formatDecimal, t } from "../../i18n";
// O portal lê a carreira de técnico, a solo ou uma prévia sem save pelo mesmo formato.
import { getCalendarWeek, VENUE_THEMES } from "../../data/tournaments";
import { REAL_CLUBS } from "../../data/realTeams";
import type { RealClub } from "../../data/realTeams";
import * as F from "../../engine/career/fmCareer";
import { getFmDesk, getFmMatch } from "../../engine/career/pressDesk";
import type { PortalDesk } from "../../engine/hltv/desk";
import { findIn } from "../../engine/hltv/pages";
import type { ClubTitle, FoundPlayer, MatchSheet } from "../../engine/hltv/pages";
import {
  buildCoverage,
  buildWorldRanking,
  createHltvPortal,
  getStatLeaders,
  getStatTable,
} from "../../engine/hltv/hltvEngine";
import type {
  HltvCoverage,
  HltvLeaderboard,
  HltvMetric,
  HltvPortal,
  HltvRankingRow,
  HltvStatTable,
} from "../../engine/hltv/hltvEngine";
import { pressureMoraleShift } from "../../engine/immersion/backstagePhone";
import type { PhoneEffects, PhoneReply } from "../../engine/immersion/backstagePhone";
import type { ImmersionState } from "../../engine/immersion/immersion";
import type {
  PickemBoard,
  PickemWorld,
} from "../../engine/immersion/pickemBoard";
import type { StickerSlot } from "../../engine/immersion/stickers";
import { getSoloDesk, getSoloMatch, getSoloPlayer, getSoloPressClubs, previewDesk } from "../../engine/solo/pressDesk";
import * as S from "../../engine/solo/soloCareer";
import { fmHref } from "../career/fmRoutes";
import { boldText, effectTags } from "../solo/soloText";
import type { EffectTag } from "../solo/soloText";

/** O que só existe com carreira salva: conversa, palpite, memória. */
export interface PortalLife {
  immersion: ImmersionState;
  pickem: PickemWorld;
  answerInterview: (id: string, optionId: string) => void;
  answerPhone: (id: string, replyId: string) => void;
  /** O que uma resposta do celular mexe se for dada agora. */
  phoneMoves: (id: string, reply: PhoneReply) => PhoneEffects;
  /** O que a pressão de agora faz no próximo jogo. */
  pressureNote: string;
  /** Carreira solo: o que a resposta mexe e põe na chance do próximo jogo, em etiquetas, e o que ele cobra dela. */
  answerWeight?: (id: string, answerId: string) => { tags: EffectTag[]; atStake: string | null };
  readPhone: (id: string) => void;
  /** Só a carreira de técnico: o celular dela lê ligações e comentários direto do save. */
  career?: { s: F.FmCareerState; set: (s: F.FmCareerState) => void };
  setPickem: (boards: PickemBoard[]) => void;
  equip: (slot: StickerSlot, stickerId: string | null) => void;
}
export interface PortalWorld {
  id: "carreira" | "solo" | "previa";
  label: string;
  protagonist: string;
  clubId: string | null;
  season: number;
  week: number;
  absWeek: number;
  /** O dia da semana, contando de 0. Só a carreira de técnico anda por dia. */
  day?: number;
  clubs: RealClub[];
  hltv: HltvPortal;
  ranking: HltvRankingRow[];
  /** A cidade em que o clube da pessoa mora, quando ele saiu do país de origem. */
  livesIn?: string;
  coverage: HltvCoverage;
  leaders: (metric: HltvMetric) => HltvLeaderboard;
  /** Todos os titulares do circuito com os cinco números. Só é montada quando alguém pede. */
  stats: () => HltvStatTable;
  /** Partidas, negócios e campeonatos. Só é montada quando alguém pede. */
  desk: () => PortalDesk;
  /** A partida por inteiro. null quando o save já não a tem. */
  match: (id: string) => MatchSheet | null;
  player: (id: string) => FoundPlayer | null;
  /** As taças do clube nesta carreira, da mais nova à mais antiga. A solo só guarda as que o atleta levantou. */
  titles: (clubId: string) => ClubTitle[];
  /** Só o clube da pessoa: as marcas que assinaram as metas do save. */
  partners?: (clubId: string) => string[] | undefined;
  /** Página do campeonato, onde a carreira tem uma. */
  eventHref?: (id: string) => string;
  /** Onde a carreira cuida do jogador: o elenco ou o mercado. */
  playerHref?: (id: string) => string;
  /** O relatório de um jogo do clube. */
  reportHref?: (matchId: string) => string;
  /** Para onde vai quem tem jogo marcado ou em andamento. */
  play?: { href: string; live: boolean };
  life: PortalLife | null;
  /** Coletivas do técnico. Quem não é técnico dá entrevista ao portal. */
  press?: PressLine[];
}
export interface PressLine {
  id: string;
  season: number;
  week: number;
  opponentName: string;
  question: string;
  said: string | null;
  outcome: string | null;
  /** O que o placar fez com a frase citada na pergunta. */
  recall?: F.PressRecall;
  /** A carta, enquanto dá para responder. */
  href: string | null;
}

const weighs = (key: "backstage.pesaNaForca" | "backstage.pesaNoElenco", by: number, digits: number) =>
  Math.abs(by) < 0.5 / 10 ** digits ? t("backstage.naoPesa") : t(key, { value: (by > 0 ? "+" : "−") + formatDecimal(Math.abs(by), digits) });

function pressLines(s: F.FmCareerState): PressLine[] {
  const open = new Map(s.inbox.flatMap((m) => (m.pressId && !m.answered ? [[m.pressId, m.id] as const] : [])));
  return F.getDepth(s).press.map((p) => {
    const answer = p.answers.find((a) => a.tone === p.answeredTone),
      mail = open.get(p.id);
    return {
      id: p.id, season: p.season, week: p.week, opponentName: p.opponentName, question: p.question,
      said: answer?.label ?? null, outcome: answer?.outcome ?? null, recall: p.recall,
      href: !answer && mail ? fmHref("inbox", mail) : null,
    };
  });
}

export function fmWorld(
  s: F.FmCareerState,
  set: (s: F.FmCareerState) => void,
): PortalWorld {
  const club = F.getUserClub(s),
    { fixture } = F.getDayContext(s),
    home = F.cityOffer(F.baseOf(s).city);
  return {
    id: "carreira",
    label: t("app.manager"),
    protagonist: club.name,
    clubId: club.id,
    season: s.season,
    week: s.week,
    absWeek: F.absWeek(s),
    day: F.getDiary(s).day,
    clubs: s.clubs,
    hltv: s.hltv,
    ranking: F.getFmWorldRanking(s),
    ...(home && { livesIn: VENUE_THEMES[home.venue].city }),
    coverage: F.getFmCoverage(s),
    leaders: (metric) => F.getFmStatLeaders(s, metric, 10),
    stats: () => F.getFmStatTable(s),
    desk: () => getFmDesk(s),
    match: (id) => getFmMatch(s, id),
    player: (id) => F.findPlayer(s, id),
    partners: (id) => {
      const names = id === s.userClubId ? [...new Set(F.getSponsorGoalViews(s).filter((g) => !g.arcId && !g.advance && g.status === "ATIVA").map((g) => g.sponsor))] : [];
      return names.length ? names : undefined;
    },
    titles: (id) => (s.honours ?? []).filter((h) => h.championId === id).map((h) => ({ ...h, major: F.isMajorId(h.id) })),
    eventHref: (id) => fmHref("torneio", id),
    playerHref: (id) => fmHref(club.players.some((p) => p.id === id) ? "elenco" : "mercado", id),
    reportHref: (id) => fmHref("resultado", id),
    ...(s.liveMatch ? { play: { href: fmHref("partida"), live: true } } : fixture && { play: { href: fmHref("pre-jogo", fixture.key), live: false } }),
    press: pressLines(s),
    life: {
      immersion: s.immersion,
      pickem: F.fmPickemWorld(s),
      answerInterview: (id, option) => set(F.answerFmInterview(s, id, option)),
      answerPhone: (id, reply) => set(F.answerFmPhone(s, id, reply)),
      phoneMoves: (id, reply) => F.previewFmPhone(s, id, reply),
      pressureNote: weighs("backstage.pesaNoElenco", pressureMoraleShift(s.immersion.phone), 0),
      readPhone: (id) => set(F.readFmPhone(s, id)),
      career: { s, set },
      setPickem: (boards) => set(F.setFmPickem(s, boards)),
      equip: (slot, id) => set(F.equipFmSticker(s, slot, id)),
    },
  };
}

export function soloWorld(
  s: S.SoloCareerState,
  set: (s: S.SoloCareerState) => void,
): PortalWorld {
  const fixture = S.getSoloFixture(s);
  return {
    id: "solo",
    label: t("app.jogadorSolo"),
    protagonist: s.player.nick,
    clubId: S.getSoloClub(s)?.id ?? null,
    season: s.season,
    week: s.week,
    absWeek: S.soloAbsWeek(s),
    clubs: getSoloPressClubs(s),
    hltv: s.hltv,
    ranking: S.getSoloWorldRanking(s),
    coverage: S.getSoloCoverage(s, fixture),
    leaders: (metric) => S.getSoloStatLeaders(s, metric, 10),
    stats: () => S.getSoloStatTable(s),
    desk: () => getSoloDesk(s, fixture),
    match: (id) => getSoloMatch(s, fixture, id),
    player: (id) => getSoloPlayer(s, fixture, id),
    titles: (id) => s.history.filter((r) => r.trophy && r.clubId === id)
      .map((r) => ({ id: r.id, name: r.fixture.tournamentName, season: r.season, week: r.week, major: r.fixture.tournamentKind === "MAJOR", runnerUpId: r.fixture.opponentId })),
    life: {
      immersion: s.immersion,
      pickem: S.soloPickemWorld(s),
      answerInterview: (id, option) =>
        set(S.answerSoloInterview(s, id, option)),
      answerPhone: (id, reply) => set(S.answerSoloPhone(s, id, reply)),
      phoneMoves: (id, reply) => S.previewSoloPhone(s, id, reply.id),
      pressureNote: weighs("backstage.pesaNaForca", S.soloPressurePoints(s), 1),
      answerWeight: (id, answer) => {
        const asked = s.hltv.interviews.some((i) => i.id === id);
        return {
          tags: effectTags(asked ? S.previewSoloInterview(s, id, answer) : [], S.soloPoints(s, asked ? S.answerSoloInterview(s, id, answer) : S.answerSoloPhone(s, id, answer))),
          atStake: S.isBoldAnswer(answer) ? boldText(s) : null,
        };
      },
      readPhone: (id) => set(S.readSoloPhone(s, id)),
      setPickem: (boards) => set(S.setSoloPickem(s, boards)),
      equip: (slot, id) => set(S.equipSoloSticker(s, slot, id)),
    },
  };
}

/** Sem carreira nenhuma, o portal abre na primeira semana do circuito real. */
export function previewWorld(favoriteClubId: string | null): PortalWorld {
  const when = { season: 1, week: 1 };
  const hltv = createHltvPortal({
    ...when,
    absWeek: 1,
    clubs: REAL_CLUBS,
    userClubId: favoriteClubId,
    protagonist: t("hltv.aSuaEstreia"),
  });
  return {
    ...when,
    id: "previa",
    label: t("hltv.previaDoCircuito"),
    protagonist: t("hltv.circuito2026"),
    clubId: favoriteClubId,
    absWeek: 1,
    clubs: REAL_CLUBS,
    hltv,
    ranking: buildWorldRanking(hltv, REAL_CLUBS, favoriteClubId),
    coverage: buildCoverage(hltv, {
      tournaments: getCalendarWeek(1).tournaments,
      clubs: REAL_CLUBS,
      userClubId: favoriteClubId,
      userTournament: null,
      opponentName: null,
      liveMatch: null,
      finished: null,
    }),
    leaders: (metric) =>
      getStatLeaders(hltv, REAL_CLUBS, metric, favoriteClubId, 10),
    stats: () => getStatTable(hltv, REAL_CLUBS, favoriteClubId),
    desk: () => previewDesk(REAL_CLUBS),
    match: () => null,
    player: (id) => findIn(REAL_CLUBS, id),
    titles: () => [],
    life: null,
  };
}
