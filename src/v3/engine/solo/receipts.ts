// Recibo da carreira solo: o que cada ação mexeu, de quanto para quanto e por quê. Só compara dois estados; quem muda é o motor.
import { roleScore } from '../career.ts';
import { SOLO_LADDER, SOLO_SPONSORS } from './content.ts';
import { getSoloAttributes } from './keyMoments.ts';
import type { SoloCareerState, SoloGauge, SoloPlayer, SoloReceipt, SoloReceiptNote, SoloReceiptRow } from './types.ts';

const KEPT = 16;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Atributos em jogo com a fração do próximo ponto: 75,4. */
export const soloSkillLevels = (player: SoloPlayer): number[] =>
  getSoloAttributes(player).map((v, i) => Math.min(99, round2(v + player.progress[i])));

const clubRank = (s: SoloCareerState) => s.clubs.find((c) => c.id === s.contract?.clubId)?.vrsRank ?? null;

/** null: o medidor não vale agora (coach sem clube, ELO com clube). */
const GAUGES: [gauge: SoloGauge, read: (s: SoloCareerState) => number | null][] = [
  ['OVR', (s) => roleScore(s.player.role, getSoloAttributes(s.player))],
  ['DINHEIRO', (s) => s.wealth],
  ['SALARIO', (s) => Math.round((s.contract?.salaryK ?? 0) * 1000)],
  ['XP', (s) => s.xp - s.xpSpent],
  ['MORAL', (s) => s.player.morale],
  ['COACH', (s) => (s.contract ? s.coachTrust : null)],
  ['QUIMICA', (s) => s.chemistry],
  ['HYPE', (s) => s.mediaHype],
  ['SEGUIDORES', (s) => s.followers],
  ['ELO', (s) => (s.contract ? null : s.elo)],
  ['RANKING', clubRank],
  ['FADIGA', (s) => s.player.fatigue],
  ['PRESSAO', (s) => s.immersion.phone.pressure],
];

/** Medidores que mudaram. `crossed` só mostra o atributo que virou ponto inteiro: a partida ensina um pouco de tudo. */
export function rowsBetween(before: SoloCareerState, after: SoloCareerState, crossed = false): SoloReceiptRow[] {
  const levels = (s: SoloCareerState) => soloSkillLevels(s.player).map((v) => (crossed ? Math.floor(v) : v));
  const old = levels(before);
  const rows = levels(after).flatMap((to, at): SoloReceiptRow[] => (to === old[at] ? [] : [{ gauge: 'ATRIBUTO', at, from: old[at], to }]));
  const moved = before.contract?.clubId !== after.contract?.clubId;
  for (const [gauge, read] of GAUGES) {
    const from = read(before);
    const to = read(after);
    // Clube novo: comparar o ranking dele com o do antigo não diz nada, e o coach começa do zero.
    if (to === null || to === from || (gauge === 'RANKING' && moved)) continue;
    rows.push(from === null || (gauge === 'COACH' && moved) ? { gauge, to } : { gauge, from, to });
  }
  return rows;
}

/** Proposta, patrocínio, degrau, prêmio e contrato que mudaram entre os dois estados. */
export function notesBetween(before: SoloCareerState, after: SoloCareerState): SoloReceiptNote[] {
  const notes: SoloReceiptNote[] = [];
  const club = after.offers.filter((o) => !before.offers.some((b) => b.id === o.id));
  for (const o of club) notes.push({ code: o.kind, name: o.clubName });
  if (before.contract?.rolePromise === 'ACADEMIA' && after.contract?.rolePromise === 'RESERVA' && before.contract.clubId === after.contract.clubId) notes.push({ code: 'PROMOVIDO' });
  if (before.contract && !after.contract) notes.push({ code: 'FIM_CONTRATO' });
  if (after.majorSpot && after.majorSpot !== before.majorSpot) notes.push({ code: 'VAGA_MAJOR' });
  for (const a of after.awards.slice(0, after.awards.length - before.awards.length)) notes.push({ code: 'PREMIO', name: a.label });
  for (const s of SOLO_SPONSORS) if (after.sponsors.includes(s.id) && !before.sponsors.includes(s.id)) notes.push({ code: 'PATROCINIO', name: s.name, value: s.weeklyIncome });
  for (const s of SOLO_LADDER) if (after.milestones.includes(s.id) && !before.milestones.includes(s.id)) notes.push({ code: 'DEGRAU', name: s.label, value: s.xp });
  return notes;
}

/** Recibos seguidos numa conta só, do primeiro valor ao último. Entra o mais novo na frente, como no save. */
export function mergeRows(receipts: SoloReceipt[]): SoloReceiptRow[] {
  const rows = new Map<string, SoloReceiptRow>();
  for (const row of [...receipts].reverse().flatMap((r) => r.rows)) {
    const key = `${row.gauge}${row.at ?? ''}`;
    const first = rows.get(key);
    rows.set(key, first ? { ...first, to: row.to } : row);
  }
  return [...rows.values()];
}

/** Guarda o recibo do que mudou de `before` para `after`. */
export function withReceipt(
  before: SoloCareerState, after: SoloCareerState, receipt: Pick<SoloReceipt, 'kind'> & Partial<SoloReceipt>,
): SoloCareerState {
  const list = after.receipts ?? [];
  const notes = [...(receipt.notes ?? []), ...notesBetween(before, after)];
  return {
    ...after,
    receipts: [{
      n: (list[0]?.n ?? 0) + 1, season: before.season, week: before.week, rows: rowsBetween(before, after), ...receipt, ...(notes.length ? { notes } : {}),
    }, ...list].slice(0, KEPT),
  };
}
