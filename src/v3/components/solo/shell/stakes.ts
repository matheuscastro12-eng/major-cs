// O que o placar do jogo da semana mexe, antes de ele acontecer. As parcelas são as do motor em `applySoloResult`: o teste compara com o recibo.
import { getClubById } from "../../../data/realTeams";
import * as S from "../../../engine/solo/soloCareer";
import { t, td } from "../../../i18n";

export interface Stakes {
  /** O que muda de verdade na carreira, quando muda: título, Major. */
  fact?: string;
  rows: S.SoloReceiptRow[];
}
const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function resultRows(s: S.SoloCareerState, fixture: S.SoloFixture, won: boolean): S.SoloReceiptRow[] {
  const official = fixture.kind === "OFICIAL",
    hype = won && official ? { 1: 2, 2: 1, 3: 0 }[fixture.tier] : 0,
    // A parte dele na premiação. Título paga mais e mexe em mais coisa, e isso está dito em `fact`.
    prize = official ? fixture.prizePoolK * 1000 * (won ? (fixture.phase === "FINAL" ? 0.05 : 0.012) : 0.003) : won ? 25 : 0,
    row = (gauge: S.SoloReceiptRow["gauge"], from: number, by: number): S.SoloReceiptRow => ({ gauge, from, to: clamp(from + by) });
  return [
    ...(s.contract ? [row("COACH", s.coachTrust, won ? 2 : -1)] : []),
    row("QUIMICA", s.chemistry, won ? 3 : -1),
    row("MORAL", s.player.morale, won ? 4 : -5),
    ...(hype ? [row("HYPE", s.mediaHype, hype)] : []),
    ...(prize ? [{ gauge: "DINHEIRO" as const, from: s.wealth, to: s.wealth + Math.round(prize) }] : []),
  ].filter((r) => r.from !== r.to);
}

export function matchStakes(s: S.SoloCareerState, fixture: S.SoloFixture): { win: Stakes; lose: Stakes } {
  const major = !!fixture.majorCycle,
    final = fixture.kind === "OFICIAL" && fixture.phase === "FINAL";
  return {
    win: { fact: final ? t("rp.week.title.win", { name: td(fixture.tournamentName) }) : major ? t("rp.week.major.win") : undefined, rows: resultRows(s, fixture, true) },
    lose: { fact: major ? t("rp.week.major.lose") : undefined, rows: resultRows(s, fixture, false) },
  };
}
export const rivalTag = (fixture?: Pick<S.SoloFixture, "opponentId">) => getClubById(fixture?.opponentId ?? "")?.tag;
