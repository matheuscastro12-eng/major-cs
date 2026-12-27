// Quem os clubes já tinham deixado de lado no dia em que a carreira começa, como cada um anunciou. Vale para carreira nova.

/**
 * BANCO: saiu do time com contrato de pé.
 * A_VENDA: o clube avisou que ouve proposta.
 * SAINDO: já foi embora. Aqui ainda tem um mês de contrato, que não renova.
 * Sem outro nome para a vaga, o clube segue jogando com ele em qualquer um dos três.
 */
export type BenchReason = 'BANCO' | 'A_VENDA' | 'SAINDO';

export interface BenchedPlayer {
  /** O id do elenco dele em realTeams: 'falcons-karrigan'. */
  playerId: string;
  /** Dia do anúncio: AAAA-MM-DD. */
  since: string;
  reason: BenchReason;
}

/** Situação de 24/12/2026, pela rostermania da HLTV (notícia 46270). */
export const MARKET_NOW: readonly BenchedPlayer[] = [
  { playerId: 'falcons-karrigan', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'falcons-kyousuke', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'tyloo-jee', since: '2026-12-24', reason: 'BANCO' },
  { playerId: 'sinners-kisserek', since: '2026-12-16', reason: 'BANCO' },
  { playerId: 'alliance-twist', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'alliance-eraa', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'alliance-bobeksde', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'alliance-upe', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'alliance-avid', since: '2026-12-09', reason: 'BANCO' },
  { playerId: 'astralis-staehr', since: '2026-12-22', reason: 'SAINDO' },
  { playerId: 'wildcard-fr3nd', since: '2026-12-03', reason: 'SAINDO' },
  { playerId: 'jijiehao-0samas', since: '2026-12-23', reason: 'SAINDO' },
];
