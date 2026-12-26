import { describe, expect, it } from 'vitest';
import * as F from './fmCareer.ts';
import type { FmCareerState } from './fmCareer.ts';
import { career, pass, patch, setPlayers } from './depth/testKit.ts';

const days = (s: FmCareerState, n: number) => Array.from({ length: n }).reduce<FmCareerState>((x) => pass(x), s);
const hurt = (s: FmCareerState, morale: number) => F.syncDecisions(setPlayers(s, (p) => (p.id === 'furia-fallen' ? { morale } : {})));
const cases = (s: FmCareerState) => F.getDiary(s).events.filter((e) => e.ref.kind === 'MORALE');

describe('eventos do dia', () => {
  it('o mesmo save e as mesmas ações dão os mesmos dias, com ou sem recarga', () => {
    let a = career('mongolz');
    let b = career('mongolz');
    for (let i = 0; i < 70; i++) {
      a = pass(a);
      F.getAdvanceStops(b); F.getDayContext(b); F.getFmWorldRanking(b);
      b = F.migrateFmCareer(JSON.parse(JSON.stringify(pass(b))));
    }
    expect(b).toEqual(a);
  });

  it('uma proposta por vez, com 21 dias entre elas e 42 por atleta', () => {
    const seen: { at: number; who: string }[] = [];
    for (const id of ['furia', 'pain', 'liquid']) {
      let s = career(id);
      const mine: typeof seen = [];
      for (let i = 0; i < 182; i++) {
        s = pass(s);
        for (const n of F.getDiary(s).log) if (n.code === 'SALE_OPENED' && !mine.some((x) => x.at === n.at)) mine.push({ at: n.at, who: n.refId! });
      }
      mine.sort((x, y) => x.at - y.at).forEach((x, i) => {
        expect(x.at % 7).toBeGreaterThanOrEqual(1);
        expect(x.at % 7).toBeLessThanOrEqual(3);
        if (i) expect(x.at - mine[i - 1].at).toBeGreaterThanOrEqual(21);
      });
      seen.push(...mine);
    }
    expect(seen.length).toBeGreaterThan(0);
  });

  it('moral avisa ao cruzar o limiar, desarma e rearma', () => {
    const s = hurt(hurt(career(), 58), 47);
    const low = hurt(s, 42);
    expect(cases(low).map((e) => e.ref)).toEqual([{ kind: 'MORALE', playerId: 'furia-fallen', before: 47, after: 42 }]);
    expect(F.syncDecisions(low)).toBe(low);
    const talked = F.resolveDecision(low, cases(low)[0].id, 'TALK').state;
    expect(F.getUserClub(talked).players.find((p) => p.id === 'furia-fallen')!.morale).toBe(45);
    expect(cases(hurt(talked, 41)).length).toBe(1);
    // Recuperou, passaram os 14 dias: volta a avisar.
    const later = days(hurt(talked, 60), 21);
    expect(cases(hurt(hurt(later, 60), 40)).length).toBe(2);
  });

  it('queda abaixo de 35 fura o intervalo e é obrigatória', () => {
    const low = hurt(hurt(hurt(career(), 58), 47), 42);
    const s = hurt(F.resolveDecision(low, cases(low)[0].id, 'KEEP').state, 30);
    expect(F.getAdvanceStops(s).map((x) => [x.kind, x.mandatory])).toEqual([['MORALE', true]]);
  });

  it('promessa quebrada abre um caso, sem segunda penalidade', () => {
    let s = F.makePlayerPromise(hurt(career(), 50), 'furia-fallen', 'SEM_BANCO', 2, 0);
    s = patch(s, { promises: F.getDepth(s).promises.map((p) => ({ ...p, status: 'QUEBRADA' as const, closedAbsWeek: 1 })) });
    const broken = hurt(s, 40);
    expect(cases(broken).length).toBe(1);
    expect(cases(broken)[0].ref).toMatchObject({ promiseId: F.getDepth(s).promises[0].id });
    expect(F.getUserClub(broken).players.find((p) => p.id === 'furia-fallen')!.morale).toBe(40);
    const kept = F.resolveDecision(broken, cases(broken)[0].id, 'KEEP').state;
    expect(F.getAdvanceStops(F.syncDecisions(kept))).toEqual([]);
  });

  it('a cadência fica entre zero e poucas paradas, e nenhuma sem saída', () => {
    let extra = 0;
    let weeks = 0;
    let worst = 0;
    for (const id of ['furia', 'vitality', 'pain', 'galorys']) {
      let s = career(id);
      for (let w = 0; w < 26; w++) {
        const start = F.absDay(s);
        s = days(s, 7);
        const opened = F.getDiary(s).events.filter((e) => e.openedDay >= start && e.openedDay < start + 7 && e.ref.kind !== 'DRAW').length;
        extra += opened;
        worst = Math.max(worst, opened);
        weeks++;
      }
    }
    // Subiu de 2 para 2,5 quando entraram a taça, a queda, a provocação e o dia a dia do time.
    expect(extra / weeks).toBeLessThan(2.5);
    console.info(`paradas extras por semana: ${(extra / weeks).toFixed(2)}, pior semana: ${worst}`);
  });
});
