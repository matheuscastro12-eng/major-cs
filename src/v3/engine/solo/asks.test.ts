// A semana pede uma coisa por vez: o que toma a cena, o que o coach pede e a conta que o radar mostra.
import { describe, expect, it } from 'vitest';
import { getSoloAsks, getSoloWeekAsk, soloAskOptions } from './asks.ts';
import type { SoloAsk } from './asks.ts';
import {
  ACTIONS_PER_WEEK, advanceSoloWeek, chooseSoloAction, createSoloCareer, createSoloMatch, getScoutRadar, getSoloReputation, getSoloReputationParts, getSoloSquadStatus,
  OFFER_WEEKS, respondSoloOffer, runSoloWeek, SOLO_ACTIONS, soloAbsWeek, soloActionPoints, soloWeekSalary, suggestSoloRoutine,
} from './soloCareer.ts';
import type { SoloAction, SoloCareerState, SoloContract } from './soloCareer.ts';

const rookie = (seed = 7) => createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed });
const signed = (state = rookie(), contract: Partial<SoloContract> = {}): SoloCareerState => ({
  ...state, coachTrust: 80, contract: { clubId: 'pain', rolePromise: 'ESTRELA', salaryK: 10, monthsLeft: 24, ...contract },
});
const tired = (s: SoloCareerState, fatigue: number): SoloCareerState => ({ ...s, player: { ...s.player, fatigue } });

/** Uma temporada no piloto: faz o que o coach pede, dá a primeira resposta de cada momento e assina a primeira proposta. */
function play(seed: number, weeks: number, look: (s: SoloCareerState, ask: SoloAsk | null) => void): void {
  let s = rookie(seed);
  for (let i = 0; i < weeks; i++) {
    const ask = getSoloWeekAsk(s);
    look(s, ask);
    if (ask?.kind === 'OFERTA') s = respondSoloOffer(s, ask.offer.id, 'ACEITAR');
    else if (ask) s = soloAskOptions(s, ask)[0].after;
    s = advanceSoloWeek(runSoloWeek(s, suggestSoloRoutine(s)));
  }
}

describe('uma coisa por vez', () => {
  it('cada momento tem saída, a resposta fecha o assunto e a semana não puxa outro da vida fora do jogo', () => {
    const seen = new Set<string>();
    for (const seed of [3, 7, 11]) play(seed, 45, (s, ask) => {
      if (!ask) return;
      seen.add(ask.kind);
      expect(getSoloAsks(s)).toContainEqual(ask);
      const options = soloAskOptions(s, ask);
      if (ask.kind === 'OFERTA') return expect(options).toEqual([]);
      expect(options.length).toBeGreaterThan(1);
      for (const { after, label, outcome } of options) {
        expect(label && outcome).toBeTruthy();
        expect(after.receipts![0]).toMatchObject({ kind: ask.kind, week: s.week });
        expect(getSoloAsks(after).map((a) => a.id)).not.toContain(ask.id);
        expect([undefined, 'OFERTA']).toContain(getSoloWeekAsk(after)?.kind);
      }
    });
    expect([...seen].sort()).toEqual(['CELULAR', 'CENA', 'DILEMA', 'ENTREVISTA', 'OFERTA']);
  });

  it('a proposta toma a cena só na semana em que chega, e depois espera na lista', () => {
    let s = rookie();
    while (!s.offers.length) s = advanceSoloWeek(runSoloWeek(s, suggestSoloRoutine(s)));
    const [offer] = s.offers;
    expect(offer.expiresAbsWeek - soloAbsWeek(s)).toBe(OFFER_WEEKS);
    expect(getSoloWeekAsk(s)).toMatchObject({ kind: 'OFERTA', id: offer.id });
    const later = { ...s, week: s.week + 1 };
    expect(getSoloWeekAsk(later)?.id).not.toBe(offer.id);
    expect(getSoloAsks(later).map((a) => a.id)).toContain(offer.id);
  });

  it('coletiva e celular se revezam, uma semana sim e outra não', () => {
    const base = rookie(),
      asked = (week: number) => {
        const [message] = base.immersion.phone.messages.filter((m) => m.replies.length > 0),
          s = { ...base, week, immersion: { ...base.immersion, phone: { ...base.immersion.phone, messages: [{ ...message, week, answeredId: null }] } } };
        expect(getSoloAsks(s).map((a) => a.kind)).toEqual(['ENTREVISTA', 'CELULAR']);
        return getSoloWeekAsk(s)?.kind ?? null;
      };
    expect([1, 2, 3, 4, 5, 6].map(asked)).toEqual([null, 'CELULAR', null, 'ENTREVISTA', null, 'CELULAR']);
  });
});

describe('o que o coach pede', () => {
  it('completa a semana sem repetir sessão, com descanso para o cansado e treino com o time para quem busca a vaga', () => {
    for (const seed of [1, 2, 3, 4, 5]) for (const s of [rookie(seed), signed(rookie(seed)), signed(rookie(seed), { rolePromise: 'ACADEMIA' })]) {
      for (const fatigue of [0, 20, 60, 95]) {
        const now = tired(s, fatigue),
          list = suggestSoloRoutine(now);
        expect(new Set(list).size).toBe(ACTIONS_PER_WEEK);
        expect(list.includes('DESCANSO_MENTAL')).toBe(fatigue >= 60);
        if (['ACADEMIA', 'RESERVA'].includes(getSoloSquadStatus(now))) expect(list).toContain('TREINO_TATICO');
        else expect(list.find((a) => a !== 'DESCANSO_MENTAL')).toBe((['DM_AIM', 'ESTUDO_DEMO', 'TREINO_TATICO'] as const).reduce((a, b) => (soloActionPoints(now, b) > soloActionPoints(now, a) ? b : a)));
        expect(runSoloWeek(now, list).weekActions).toEqual(list);
        for (const first of Object.keys(SOLO_ACTIONS) as SoloAction[]) {
          const rest = suggestSoloRoutine(chooseSoloAction(now, first));
          expect(rest).toHaveLength(1);
          expect(rest).not.toContain(first);
        }
      }
    }
    expect(suggestSoloRoutine(runSoloWeek(rookie(), ['STREAM', 'STREAM']))).toEqual([]);
    expect(suggestSoloRoutine({ ...signed(), liveMatch: createSoloMatch(signed(), 'de_mirage') })).toEqual([]);
  });
});

describe('a conta do radar', () => {
  it('as parcelas da reputação somam o total, com e sem clube', () => {
    for (const s of [rookie(), signed(), { ...signed(), mediaHype: 74 }, { ...rookie(), elo: 1980 }, advanceSoloWeek(signed())]) {
      const { total, overall, rating, hype, stage } = getSoloReputationParts(s);
      expect(total).toBe(getSoloReputation(s));
      expect(overall + rating + hype + stage).toBeCloseTo(total, 6);
    }
  });

  it('o que falta em número é o que falta na lista, e o nível inteiro pede as mesmas partidas', () => {
    let s = rookie();
    for (let i = 0; i < 26; i++) {
      const radar = getScoutRadar(s);
      for (const { requirements, status, gap, mapsLeft, wait } of radar) {
        const done = (id: string) => requirements.find((r) => r.id === id)?.done ?? true;
        expect([!gap, !mapsLeft, !wait]).toEqual([done('REPUTACAO'), done('MAPAS'), done('ESPERA')]);
        if (status !== 'PROPOSTA') expect(status === 'PRONTO').toBe(!gap && !mapsLeft && !wait);
      }
      expect(new Set(radar.map((r) => r.wait)).size).toBe(1);
      for (const tier of [1, 2, 3]) expect(new Set(radar.filter((r) => r.tier === tier).map((r) => r.mapsLeft)).size).toBeLessThan(2);
      s = advanceSoloWeek(runSoloWeek(s, suggestSoloRoutine(s)));
      if (s.offers.length) s = respondSoloOffer(s, s.offers[0].id, 'ACEITAR');
    }
    expect(s.contract).not.toBeNull();
    expect(soloWeekSalary(s)).toBe(s.contract!.salaryK * 250);
  });
});
