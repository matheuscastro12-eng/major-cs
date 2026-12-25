// A mesa de negociação: três propostas, o preço e mais uma coisa por vez, limite escondido, risco com a chance que a tela mostra e memória.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../../engine/rng.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import type { ClubTerms, NegotiationTable, PlayerTerms } from './types.ts';
import { advance, career, expectHealthy, noDiary, pass, patch, quiet, rich } from './testKit.ts';

const top = (s: FmCareerState): NegotiationTable => F.getDepth(s).tables[0];
const others = (s: FmCareerState) => s.clubs.filter((c) => c.id !== s.userClubId).flatMap((c) => c.players);
/** Mesas de compra abertas uma a uma, a partir do mesmo save. */
const tables = (s: FmCareerState, limit = 400) => others(s).map((p) => F.openTable(s, p.id)).filter((x) => x !== s).slice(0, limit);
const cash = (t: NegotiationTable, cashK: number): ClubTerms => ({ ...t.club, cashK });
/** Dinheiro à vista que dá esta parte do limite deles. */
const offer = (s: FmCareerState, share: number): FmCareerState => {
  const t = top(s);
  const base = F.baseTerms(t) as ClubTerms;
  const rest = F.packageK(s, F.getTableView(s, t.id)!.player, { ...base, cashK: 0 }, t.temper);
  return F.sendTerms(s, t.id, { ...base, cashK: Math.max(0, Math.round(t.limitK * share - rest)) });
};
const mibr = (weeks = 0) => rich(advance(F.createFmCareer('mibr'), weeks), 60000);

/** Joga a mesa com sorteios próprios: números, jogadas e aceites ao acaso. */
function playRandomly(start: FmCareerState, seed: number): FmCareerState[] {
  const rng = makeRng(seed);
  const path = [start];
  for (let i = 0; i < 12; i++) {
    const s = path.at(-1)!;
    const t = top(s);
    if (t.status !== 'ABERTA') break;
    const base = F.baseTerms(t);
    const swing = 0.6 + rng() * 0.8;
    const dice = rng();
    const next = dice < 0.12 ? F.playBluff(s, t.id) : dice < 0.2 ? F.playPressure(s, t.id) : dice < 0.3 ? F.acceptCounter(s, t.id)
      : F.sendTerms(s, t.id, 'cashK' in base ? { ...base, cashK: Math.round(base.cashK * swing) } : { ...base, salaryK: Math.max(0.5, Math.round(base.salaryK * swing * 2) / 2) });
    path.push(next);
  }
  return path;
}

describe('a mesa', () => {
  it('abre com faixa, não com preço: o limite cai dentro dela e o olheiro estreita', () => {
    const s = mibr();
    const known = (k: number) => patch(s, { knowledge: Object.fromEntries(others(s).map((p) => [p.id, k])) });
    const width = (state: FmCareerState) => tables(state).map((x) => {
      const { range: [low, high], table } = F.getTableView(x, top(x).id)!;
      expect([table.playerNick, low <= table.limitK && table.limitK <= high]).toEqual([table.playerNick, true]);
      return (high - low) / table.limitK;
    });
    const dark = width(s);
    const seen = width(known(100));
    expect(Math.max(...dark)).toBeGreaterThan(0.45);
    expect(Math.max(...seen)).toBeLessThan(0.16);
    expect(dark.length).toBeGreaterThan(150);
  });

  it('a primeira resposta nunca entrega o limite: pede mais do que aceitaria', () => {
    for (const x of tables(mibr(), 120)) {
      const t = top(offer(x, 0.85));
      expect([t.playerNick, t.status, t.askK! > t.limitK * 1.02, t.counter !== null]).toEqual([t.playerNick, 'ABERTA', true, true]);
      expect(t.turns.at(-1)).toMatchObject({ by: 'ELES' });
    }
  });

  it('no máximo três propostas por lado, e depois da primeira resposta mexe no preço e em mais uma coisa só', () => {
    for (const [i, x] of tables(mibr()).entries()) {
      const end = top(playRandomly(x, 100 + i).at(-1)!);
      for (const stage of ['CLUBE', 'JOGADOR'] as const) {
        const ours = end.turns.filter((t) => t.by === 'NOS' && t.code === 'OFERTA' && t.stage === stage);
        expect(ours.length).toBeLessThanOrEqual(F.TABLE_ROUNDS);
      }
    }
    const s = offer(tables(mibr())[0], 0.85);
    const t = top(s);
    const base = t.counter as ClubTerms;
    const two = { ...base, laterK: base.laterK + 10, goalBonusK: base.goalBonusK + 20 };
    expect(F.termsProblem(s, t, two)).toBe('UMA_COISA');
    expect(F.sendTerms(s, t.id, two)).toBe(s);
    expect(F.termsProblem(s, t, { ...base, cashK: base.cashK - 5 })).toBeNull();
    // Trocar dinheiro por outra alavanca é uma jogada só.
    expect(F.termsProblem(s, t, { ...base, cashK: base.cashK - 20, goalBonusK: base.goalBonusK + 20 })).toBeNull();
  });

  it('a mesma semente dá a mesma mesa, e um save no meio da conversa continua igual', () => {
    for (const [i, x] of tables(mibr(), 40).entries()) {
      const path = playRandomly(x, i);
      expect(playRandomly(x, i).at(-1)).toEqual(path.at(-1));
      const middle = path[Math.floor(path.length / 2)];
      const loaded = F.hydrateDepth(JSON.parse(JSON.stringify(middle)) as FmCareerState);
      expect(loaded).toEqual(middle);
    }
  });

  it('mais dinheiro nunca esfria, e cada alavanca empurra para o lado que a tela diz', () => {
    const s = mibr();
    for (const x of tables(s, 60)) {
      const t = top(x);
      const heat = [0.5, 0.7, 0.9, 1.1, 1.4].map((k) => F.forecastTerms(x, t.id, cash(t, Math.round(t.limitK * k)))!.heat);
      for (let i = 1; i < heat.length; i++) expect(heat[i][0] >= heat[i - 1][0] && heat[i][1] >= heat[i - 1][1]).toBe(true);
      const base = F.forecastTerms(x, t.id, t.club)!.packK;
      const plus = (change: Partial<ClubTerms>) => F.forecastTerms(x, t.id, { ...t.club, ...change })!.packK;
      for (const change of [{ laterK: 60 }, { goalBonusK: 60 }, { sellOnPct: 15 }]) expect(plus(change)).toBeGreaterThan(base);
    }
  });

  it('oferta que ofende gasta duas rodadas, não abaixa o pedido e fica na memória', () => {
    for (const x of tables(mibr(), 30)) {
      const s = offer(x, 0.4);
      const t = top(s);
      expect([t.patience, t.turns.at(-1)!.code]).toEqual([1, 'OFENSA']);
      expect(F.dealMemoryOf(s, t.clubId)).toMatchObject({ code: 'OFENDEU', playerNick: t.playerNick });
      const again = top(F.openTable(patch(s, { tables: [] }), t.playerId));
      expect(again.limitK).toBeGreaterThan(top(x).limitK);
    }
  });

  it('blefe, pressão e saída acontecem na chance que a tela mostra', () => {
    const shown = { BLEFE: 0, PRESSAO: 0, SAIDA: 0 };
    const real = { BLEFE: 0, PRESSAO: 0, SAIDA: 0 };
    const count = { BLEFE: 0, PRESSAO: 0, SAIDA: 0 };
    for (const id of ['mibr', 'imperial', 'furia', 'mouz']) {
      const s = rich(F.createFmCareer(id), 60000);
      for (const x of tables(s)) for (const share of [0.7, 0.84, 0.95]) {
        const y = offer(x, share);
        const t = top(y);
        if (t.status !== 'ABERTA' || !t.counter) continue;
        const { odds } = F.getTableView(y, t.id)!;
        const results = { BLEFE: top(F.playBluff(y, t.id)).turns.at(-1)!.code === 'BLEFE_COLOU', PRESSAO: top(F.playPressure(y, t.id)).turns.some((u) => u.code === 'ACEITOU'), SAIDA: top(F.leaveTable(y, t.id)).status === 'LIGAM' };
        for (const k of ['BLEFE', 'PRESSAO', 'SAIDA'] as const) { shown[k] += odds[k]!; real[k] += Number(results[k]); count[k]++; }
      }
    }
    for (const k of ['BLEFE', 'PRESSAO', 'SAIDA'] as const) {
      expect(count[k]).toBeGreaterThan(1500);
      expect([k, Math.abs(shown[k] - real[k]) / count[k] < 0.03]).toEqual([k, true]);
    }
  });

  it('blefe que cola baixa o limite; o que não cola custa paciência e memória', () => {
    let worked = 0;
    let caught = 0;
    for (const x of tables(mibr(), 120)) {
      const before = offer(x, 0.85);
      const after = F.playBluff(before, top(before).id);
      const [a, b] = [top(before), top(after)];
      if (b.turns.at(-1)!.code === 'BLEFE_COLOU') {
        worked++;
        expect(b.limitK).toBeLessThan(a.limitK);
        expect(b.patience).toBe(a.patience);
      } else {
        caught++;
        expect(b.patience).toBe(a.patience - 1);
        expect(F.dealMemoryOf(after, a.clubId)!.score).toBeLessThan(0);
      }
      expect(F.getTableView(after, b.id)!.odds.BLEFE).toBeNull();
    }
    expect(Math.min(worked, caught)).toBeGreaterThan(15);
  });

  it('com o clube resolvido falta o jogador, e ele olha ranking, vaga, idioma e palavra', () => {
    const s = mibr();
    const x = tables(s).map((y) => F.acceptCounter(offer(y, 0.9), top(y).id)).find((y) => top(y).stage === 'JOGADOR')!;
    const t = top(x);
    expect([t.status, t.round, t.patience]).toEqual(['ABERTA', 0, F.TABLE_ROUNDS]);
    const { will } = F.getTableView(x, t.id)!;
    expect(will.reasons.map((r) => r.code)).toEqual(expect.arrayContaining([expect.stringMatching(/^RANKING_/)]));
    const liar = patch(x, { promises: [1, 2].map((n) => ({
      id: `p${n}`, playerId: 'x', playerNick: 'x', kind: 'TITULAR_FIXO' as const, madeAbsWeek: 0, weeks: 8, deadlineAbsWeek: 1, target: 6, progress: 0, evaluatedWeeks: 8, baselineSpot: null, status: 'QUEBRADA' as const, closedAbsWeek: 1,
    })) });
    const player = F.getTableView(x, t.id)!.player;
    expect(F.getPlayerWill(liar, player).score).toBeLessThan(will.score);
    const promised = { ...t.player, promise: F.promiseOptions(x, player)[0] } as PlayerTerms;
    expect(F.leverWorth(liar, player, promised, t.temper).promise).toBeCloseTo(F.leverWorth(x, player, promised, t.temper).promise / 4);
  });

  it('titular do topo não senta com um clube do fim da lista, por mais caixa que tenha', () => {
    const last = [...F.createFmCareer('mibr').clubs].sort((a, b) => b.vrsRank - a.vrsRank)[0];
    const s = rich(F.createFmCareer(last.id), 60000);
    const stars = s.clubs.filter((c) => c.vrsRank <= 3).flatMap((c) => c.players.filter((p) => p.isStarter));
    expect(stars.map((p) => F.tableBlocker(s, 'COMPRA', p.id))).toEqual(stars.map(() => 'NAO_QUER'));
    expect(F.openTable(s, stars[0].id)).toBe(s);
  });
});

describe('o tempo e os outros', () => {
  /** Mesas em que outro clube entrou depois da nossa proposta. */
  const contested = (s: FmCareerState) => tables(s).map((x) => offer(x, 0.9)).filter((x) => top(x).turns.at(-1)!.code === 'RIVAL_NA_MESA');

  it('o rival na mesa é um clube de verdade: tem caixa, sobe o piso e leva se a gente demorar', () => {
    const cases = contested(mibr(1));
    expect(cases.length).toBeGreaterThanOrEqual(12);
    let lost = 0;
    for (const x of cases.slice(0, 12)) {
      const t = top(x);
      const move = F.getDepth(x).moves.find((m) => m.id === t.rivalMoveId)!;
      const buyer = x.clubs.find((c) => c.id === move.toClubId)!;
      expect(buyer.balanceK).toBeGreaterThanOrEqual(move.priceK);
      expect(t.limitK).toBeGreaterThan(move.priceK);
      expect(t.turns.at(-1)!.data).toMatchObject({ club: buyer.name });
      // Se um dos dois clubes chegou aos playoffs, o negócio deles sai na semana seguinte.
      const later = advance(x, 2);
      const now = F.findTable(later, t.id)!;
      if (now.status !== 'PERDIDA') continue;
      lost++;
      expect(later.clubs.find((c) => c.id === move.toClubId)!.players.some((p) => p.id === t.playerId)).toBe(true);
      expect(later.inbox.some((m) => m.subject === `${buyer.name} levou ${t.playerNick} antes de nós`)).toBe(true);
      expectHealthy(later);
    }
    expect(lost).toBeGreaterThanOrEqual(9);
  });

  it('sair da mesa perto do acordo faz o telefone tocar em até três dias, por menos', () => {
    const left = tables(mibr()).map((x) => offer(x, 0.95)).filter((x) => top(x).status === 'ABERTA').map((x) => ({ x, after: F.leaveTable(x, top(x).id) })).find((c) => top(c.after).status === 'LIGAM')!;
    const asked = (top(left.x).counter as ClubTerms).cashK;
    let s = quiet(left.after);
    for (let day = 0; day < 3 && top(s).status === 'LIGAM'; day++) s = pass(s);
    const t = top(s);
    expect([t.status, t.patience, t.turns.at(-1)!.code]).toEqual(['ABERTA', 1, 'LIGOU_DE_VOLTA']);
    expect((t.counter as ClubTerms).cashK).toBeLessThan(asked);
    expect(F.getAdvanceStops(s).map((x) => x.kind)).toContain('TABLE');
    expect(F.acceptCounter(s, t.id)).not.toBe(s);
  });

  it('conversa sem resposta para o relógio no último dia e depois esfria por uma semana', () => {
    const open = tables(mibr()).map((x) => offer(x, 0.85)).find((x) => !top(x).rivalMoveId)!;
    let s = quiet(open);
    const { playerId } = top(s);
    let stops = 0;
    for (let day = 0; day < 4; day++) {
      stops += Number(F.getAdvanceStops(s).some((x) => x.kind === 'TABLE'));
      s = pass(s);
    }
    expect([stops, top(s).status]).toEqual([1, 'ESFRIOU']);
    expect(F.tableBlocker(s, 'COMPRA', playerId)).toBe('ESFRIOU');
  });

  it('save de antes da mesa abre, e a virada em lote também cobra o prazo', () => {
    const s = mibr();
    const old = { ...F.getDepth(s) } as Partial<ReturnType<typeof F.getDepth>>;
    for (const k of ['tables', 'dealMemory', 'ties', 'riders', 'debts', 'soldShares', 'arrivals', 'listed'] as const) delete old[k];
    const loaded = F.hydrateDepth({ ...s, depth: old as ReturnType<typeof F.getDepth> });
    expect(F.getDepth(loaded).tables).toEqual([]);
    const opened = F.openTable(noDiary(loaded), others(s).find((p) => !F.tableBlocker(s, 'COMPRA', p.id))!.id);
    expect(top(opened).status).toBe('ABERTA');
    expect(['ESFRIOU', 'PERDIDA']).toContain(top(advance(opened)).status);
  });

  it('três conversas por vez, e outra aberta para a mesma função dá força ao blefe', () => {
    const s = career('mibr');
    const role = others(s).filter((p) => p.role === 'AWP' && !F.tableBlocker(s, 'COMPRA', p.id));
    const one = offer(F.openTable(s, role[0].id), 0.85);
    const id = top(one).id;
    const alone = F.getTableView(one, id)!.odds.BLEFE!;
    const two = F.openTable(one, role[1].id);
    expect(F.getTableView(two, id)!.odds.BLEFE!).toBeGreaterThan(alone);
    const three = F.openTable(two, role[2].id);
    expect(F.tableBlocker(three, 'COMPRA', role[3].id)).toBe('MESAS_CHEIAS');
  });
});
