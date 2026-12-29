// Situação da semana do Manager: um retrato puro do save, compartilhado pela barra, início e tática.
import * as F from "../../engine/career/fmCareer";
import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import {
  getCalendarWeek,
  SEASON_WEEKS,
  VENUE_THEMES,
} from "../../data/tournaments";
import type { MapId } from "../../types";
export { formatDecimal as decimal, formatMoneyK as moneyK } from "../../i18n";

export const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
export const mapCode = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.code ?? id.slice(3, 6);

/** Semana da temporada, a partir da contada desde o começo da carreira. */
export const weekOf = (abs: number) => ((abs - 1) % SEASON_WEEKS) + 1;

export function fmWeek(s: F.FmCareerState) {
  const club = F.getUserClub(s),
    // Depois do jogo vale o registro: a queda no VRS já pode ter trocado o evento e o rival da semana.
    context = F.getDayContext(s),
    { fixture } = context,
    tournament =
      getCalendarWeek(s.week).tournaments.find((e) => e.id === fixture?.tournamentId) ?? null,
    opponent = s.clubs.find((c) => c.id === fixture?.opponentId) ?? null,
    played = F.hasPlayedThisWeek(s),
    live = s.liveMatch,
    lastThisWeek = context.record ?? undefined,
    vetoStarted = s.veto.steps.some((x) => x.by === "TR"),
    // Mapas já jogados do confronto aberto.
    series = F.openSeries(s),
    mapId: MapId =
      live?.mapId ??
      lastThisWeek?.mapId ??
      ((s.veto.completed && s.veto.pickedMaps[series?.maps.length ?? 0]) || s.selectedMapId),
    mapConfirmed = !!live || !!lastThisWeek || s.veto.completed,
    chance = opponent && !played ? F.estimateFmSeriesProbability(s) : null,
    crowd = opponent && !played ? F.getFmMatchPickem(s) : null,
    starters = club.players.filter((p) => p.isStarter),
    mean = (of: (p: (typeof starters)[number]) => number) =>
      starters.reduce((sum, p) => sum + of(p), 0) /
      Math.max(1, starters.length),
    board = F.getBoardReport(s);
  return {
    club,
    context,
    tournament,
    venue: tournament ? VENUE_THEMES[tournament.venue] : null,
    opponent,
    played,
    series,
    mapId,
    mapConfirmed,
    vetoStarted,
    vetoPending: vetoStarted && !s.veto.completed,
    chance: chance === null ? null : Math.round(chance * 100),
    crowd,
    starters,
    morale: mean((p) => p.morale),
    fatigue: mean((p) => p.fatigue),
    board,
  };
}
export type FmWeek = ReturnType<typeof fmWeek>;

/** A chance no sábado com o treino que está marcado, em %. null sem jogo pela frente, ou quando não falta dia por treinar. */
export function saturdayPct(s: F.FmCareerState): number | null {
  const then = F.saturdayChance(s);
  return then === null ? null : Math.round(then * 100);
}
