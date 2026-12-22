import { t, formatNumber } from "../../i18n";
// Situação da semana do Manager: um retrato puro do save, compartilhado pela barra, início e tática.
import * as F from "../../engine/career/fmCareer";
import { ACTIVE_DUTY_MAPS } from "../../data/maps";
import {
  getActiveTournamentForWeek,
  SEASON_CALENDAR,
  VENUE_THEMES,
} from "../../data/tournaments";
import type { MapId } from "../../types";

export const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
export const mapCode = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.code ?? id.slice(3, 6);

export type WeekAction =
  "RETOMAR" | "RESULTADO" | "AVANCAR_JOGADO" | "JOGAR" | "AVANCAR_PAUSA";

export function fmWeek(s: F.FmCareerState) {
  const club = F.getUserClub(s),
    tournament = getActiveTournamentForWeek(s),
    opponent = F.getNextFmOpponent(s),
    played = F.hasPlayedThisWeek(s),
    live = s.liveMatch,
    lastThisWeek = played
      ? s.matchHistory.find((m) => m.season === s.season && m.week === s.week)
      : undefined,
    vetoStarted = s.veto.steps.length > 0,
    mapId: MapId =
      live?.mapId ??
      lastThisWeek?.mapId ??
      (s.veto.completed ? s.veto.pickedMaps[0] : s.selectedMapId),
    mapConfirmed = !!live || !!lastThisWeek || s.veto.completed,
    chance = opponent && !played ? F.estimateFmWinProbability(s, mapId) : null,
    crowd = opponent && !played ? F.getFmMatchPickem(s) : null,
    starters = club.players.filter((p) => p.isStarter),
    mean = (of: (p: (typeof starters)[number]) => number) =>
      starters.reduce((sum, p) => sum + of(p), 0) /
      Math.max(1, starters.length),
    board = F.getBoardReport(s),
    action: WeekAction =
      live && !live.finished
        ? "RETOMAR"
        : live?.finished
          ? "RESULTADO"
          : played
            ? "AVANCAR_JOGADO"
            : tournament && opponent
              ? "JOGAR"
              : "AVANCAR_PAUSA",
    lastWeek = s.week >= SEASON_CALENDAR.length;
  return {
    club,
    tournament,
    venue: tournament ? VENUE_THEMES[tournament.venue] : null,
    opponent,
    played,
    lastThisWeek,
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
    action,
    nextLabel: lastWeek
      ? t("career.temporadaSemana1", { season: s.season + 1 })
      : t("calendar.semana2", { week: s.week + 1 }),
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
