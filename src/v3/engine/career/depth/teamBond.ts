// A química de um time no primeiro dia: o que cada dupla já traz de casa.
import type { RealPlayer } from '../../../data/realTeams.ts';

const BOND = { base: 48, mates: 3, nation: 1 };
/**
 * Cada dupla que já jogava junta soma mais que a que só fala a mesma língua. Cinco do mesmo time começam em 78;
 * quatro, perto de 66; três, perto de 57; cinco nomes avulsos, entre 48 e 58. Serve à line comprada e à montagem um por um.
 */
export function startingChemistry(players: readonly RealPlayer[], together: (a: RealPlayer, b: RealPlayer) => boolean): number {
  return players.reduce((sum, a, i) => players.slice(i + 1).reduce((n, b) => n + (together(a, b) ? BOND.mates : a.nationality === b.nationality ? BOND.nation : 0), sum), BOND.base);
}
