// Só para testes: uma carreira solo em que o atleta joga partida oficial.
import { advanceSoloWeek, createSoloCareer, getSoloSquadStatus, respondSoloOffer, simulateSoloMatch } from '../solo/soloCareer.ts';
import type { SoloCareerState } from '../solo/soloCareer.ts';

/** O save de cada semana. Quem chama e quem é titular depende da lista de clubes: vale a primeira semente que chega lá, no menor clube que chamou. */
export function soloAsStarter(weeks: number): SoloCareerState[] {
  for (let seed = 1; seed <= 20; seed++) {
    const saves = [createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed })];
    while (saves.length < weeks) {
      let s = saves[saves.length - 1];
      const rankOf = (clubId: string) => s.clubs.find((c) => c.id === clubId)?.vrsRank ?? 0;
      const [offer] = s.contract ? [] : [...s.offers].sort((a, b) => rankOf(b.clubId) - rankOf(a.clubId));
      if (offer) s = respondSoloOffer(s, offer.id, 'ACEITAR');
      saves.push(advanceSoloWeek(simulateSoloMatch(s)));
    }
    if (saves.some((s) => getSoloSquadStatus(s) === 'TITULAR')) return saves;
  }
  throw new Error('nenhuma semente chegou a titular');
}
