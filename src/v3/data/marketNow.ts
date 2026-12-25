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

export const MARKET_NOW: readonly BenchedPlayer[] = [];
