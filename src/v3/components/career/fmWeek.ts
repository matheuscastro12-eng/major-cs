import { t, formatNumber } from "../../i18n";
// Situação da semana do Manager: um retrato puro do save, compartilhado pela barra, início e tática.
import * as F from "../../engine/career/fmCareer";
import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import {
  getCalendarWeek,
  VENUE_THEMES,
} from "../../data/tournaments";
import type { MapId } from "../../types";

export const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
export const mapCode = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.code ?? id.slice(3, 6);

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
    vetoStarted = s.veto.steps.length > 0,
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
    lastThisWeek,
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

/** Valores do save vêm em mil dólares: "US$ 4,35 mi" ou "US$ 45 mil". */
export const moneyK = (k: number) =>
  Math.abs(k) >= 1000
    ? t("career.usMi", { value: formatNumber(k / 1000, { maximumFractionDigits: 2 }) })
    : t("career.usMil2", { value: formatNumber(Math.round(k)) });

/** Número com casas fixas no formato daqui: 1.18 → "1,18". */
export const decimal = (n: number, digits: number) =>
  formatNumber(n, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
