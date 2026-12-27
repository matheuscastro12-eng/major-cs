// O próximo evento do clube, pelo ranking de hoje: em que semana, o que abre a porta e quem deve estar lá.
import { SEASON_WEEKS } from "../../data/tournaments";
import type { Tournament } from "../../data/tournaments";
import { prepareCompetition } from "../../engine/career/competition";
import * as F from "../../engine/career/fmCareer";

export interface NextEvent {
  /** Edição do evento. */
  id: string;
  season: number;
  week: number;
  /** Semanas até lá: 1 = a que vem. */
  ahead: number;
  event: Tournament;
  /** Inscritos se a semana abrisse com o ranking de hoje, do melhor ao pior colocado. */
  field: string[];
}

export function nextEvent(s: F.FmCareerState): NextEvent | null {
  for (let ahead = 1; ahead <= SEASON_WEEKS; ahead++) {
    const over = s.week + ahead > SEASON_WEEKS,
      week = s.week + ahead - (over ? SEASON_WEEKS : 0),
      season = s.season + Number(over),
      event = F.likelyEvent(s, week);
    if (!event) continue;
    const id = F.competitionIdOf(season, event),
      // A semana de mentira passa pelo mesmo sorteio de inscritos do motor.
      there = F.getCompetitionView(prepareCompetition({ ...s, season, week }), id)?.field ?? [],
      rank = new Map(s.clubs.map((c) => [c.id, c.vrsRank]));
    return { id, season, week, ahead, event, field: there.map((f) => f.clubId).sort((a, b) => rank.get(a)! - rank.get(b)!) };
  }
  return null;
}
