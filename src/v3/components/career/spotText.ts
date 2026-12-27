// Por que o clube entra num evento: o ranking, a região e a vaga ganha (ou perdida) num qualificatório.
import { getActiveTournamentForWeek } from "../../data/tournaments";
import type { Tournament } from "../../data/tournaments";
import * as F from "../../engine/career/fmCareer";
import { t, td } from "../../i18n";
import { fmHref } from "./fmRoutes";
import { moneyK } from "./fmWeek";

export interface SpotLine { text: string; href: string }

/** "semana 10", e a temporada só quando é a que vem. */
export const when = (s: F.FmCareerState, at: { season: number; week: number }) =>
  t(at.season > s.season ? "spot.whenSeason" : "spot.when", { week: at.week, season: at.season });
/** O valor não se parte entre duas linhas. */
export const cash = (k: number) => moneyK(k).replaceAll(" ", "\u00a0");
/** A página do evento, ou o calendário quando ele é da temporada que vem. */
const eventHref = (s: F.FmCareerState, season: number, event: Tournament) =>
  season === s.season ? fmHref("torneio", F.competitionIdOf(season, event)) : fmHref("calendario");

const heldLine = (s: F.FmCareerState, { spot, event }: F.HeldSpot): SpotLine => {
  const feeK = F.spotFeeK(event),
    said = { event: td(event.name), when: when(s, spot) };
  return { text: feeK ? t("spot.held", { ...said, fee: cash(feeK) }) : t("spot.seat", said), href: eventHref(s, spot.season, event) };
};
const fromLine = (s: F.FmCareerState, { spot, event }: F.HeldSpot): SpotLine =>
  ({ text: t("spot.from", { from: td(spot.from.name), week: spot.from.week }), href: eventHref(s, spot.season, event) });

/** A semana em curso: o que o qualificatório vale antes da queda ou da taça, o que ele deu depois, ou de onde veio o lugar no evento. */
export function weekSpotLines(s: F.FmCareerState): SpotLine[] {
  const q = F.weekQualifier(s);
  if (!q) return F.heldSpots(s).filter(({ spot }) => F.absWeek(spot) === F.absWeek(s)).map((held) => fromLine(s, held));
  if (q.won) return [heldLine(s, q.won)];
  const said = { event: td(q.prize.event.name), when: when(s, q.prize), fee: cash(q.prize.feeK), title: cash(q.prize.titleK) },
    href = eventHref(s, q.prize.season, q.prize.event);
  // Sem a vaga, quem está bem no ranking joga o evento assim mesmo: a linha diz isso, como a carta da segunda.
  if (F.hasPlayedThisWeek(s)) return [{ text: t("spot.gone", said) + (F.getUserClub(s).vrsRank <= q.prize.event.maxVrsRank ? " " + t("data.spot.still") : ""), href }];
  return [
    { text: t("spot.stake", said), href },
    ...(q.second ? [{ text: t("spot.second", { event: td(q.second.event.name), when: when(s, q.second) }), href: eventHref(s, q.second.season, q.second.event) }] : []),
  ];
}
/** As mesmas linhas, embaixo da campanha a que elas pertencem. */
export function campaignSpotLines(s: F.FmCareerState, competitionId: string): SpotLine[] {
  const event = getActiveTournamentForWeek(s);
  return event && F.competitionIdOf(s.season, event) === competitionId ? weekSpotLines(s) : [];
}

/** Tudo sobre vagas que interessa hoje: a semana primeiro, depois os lugares que já são do clube mais adiante. */
export const spotLines = (s: F.FmCareerState): SpotLine[] =>
  [...weekSpotLines(s), ...F.heldSpots(s).filter(({ spot }) => F.absWeek(spot) > F.absWeek(s)).map((held) => heldLine(s, held))]
    .filter((x, i, all) => all.findIndex((y) => y.text === x.text) === i);

/** Um evento que ainda vai abrir: de onde veio o lugar nele, quem levou, ou por onde o qualificatório chega até ele. */
export function aheadSpot(s: F.FmCareerState, event: Tournament, likely: boolean): string {
  const held = F.heldSpots(s).find((x) => x.event.id === event.id && x.spot.season === s.season),
    lost = F.lostSpot(s, event.id),
    q = F.weekQualifier(s),
    from = getActiveTournamentForWeek(s);
  if (held) return fromLine(s, held).text;
  if (lost) return t("spot.taken", { from: td(lost.spot.from.name), club: s.clubs.find((c) => c.id === lost.spot.clubId)?.name ?? "—" });
  if (q && from && !F.hasPlayedThisWeek(s) && q.prize.season === s.season && q.prize.event.id === event.id) return t("spot.via", { from: td(from.name) });
  const prize = likely ? F.qualifierPrize(s, event) : null;
  return prize ? t("spot.opens", { event: td(prize.event.name), when: when(s, prize) }) : "";
}
function entryText(s: F.FmCareerState, event: Tournament, likely: boolean): string {
  const bar = F.entryBar(s, event);
  if (bar) return bar.why === "REGION" ? t("entry.region") : bar.why === "CUT" ? t("entry.cut") : bar.why === "ABOVE" ? t("entry.above", { rank: bar.rank }) : t(bar.points === 1 ? "entry.rankOne" : "entry.rank", { rank: bar.rank, points: bar.points });
  if (event.kind === "MAJOR" && s.majorSpot === event.majorCycle) return t("entry.spot");
  if (event.opensAt || event.majorStage === "LEGENDS") return t("calendar.secondWeek");
  return t(likely ? "entry.likely" : "entry.other");
}
/** Por que o clube entra ou não num evento desta temporada que ainda vai abrir. */
export const entryLines = (s: F.FmCareerState, event: Tournament, week: number): string[] => {
  const likely = F.likelyEvent(s, week)?.id === event.id;
  return [entryText(s, event, likely), aheadSpot(s, event, likely)].filter(Boolean);
};
