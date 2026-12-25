// Assinar, vender e a conta que fica: o que a tela mostra é o que acontece, e nenhuma sequência de ofertas dá lucro garantido.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../../engine/rng.ts';
import { marketSalaryK } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek } from '../../../data/tournaments.ts';
import { closeDecision } from '../diary.ts';
import * as F from '../fmCareer.ts';
import { PP_STRENGTH } from '../prepCards.ts';
import { averagePp } from '../../prep.ts';
import type { FmCareerState } from '../fmCareer.ts';
import type { ClubTerms, NegotiationTable, PlayerTerms } from './types.ts';
import { advance, expectHealthy, patch, playWeek, quiet, rich, setPlayers, starters } from './testKit.ts';

const top = (s: FmCareerState): NegotiationTable => F.getDepth(s).tables[0];
const club = (s: FmCareerState, id = s.userClubId) => s.clubs.find((c) => c.id === id)!;
const money = (s: FmCareerState) => s.clubs.reduce((n, c) => n + c.balanceK, 0);
const others = (s: FmCareerState) => s.clubs.filter((c) => c.id !== s.userClubId).flatMap((c) => c.players);
const mibr = (balanceK = 60000) => rich(F.createFmCareer('mibr'), balanceK);
/** Conversa que chega ao acordo com estes termos por cima do pedido deles. */
function agree(s: FmCareerState, playerId: string, change: { club?: Partial<ClubTerms>; player?: Partial<PlayerTerms> } = {}, kind?: 'EMPRESTIMO'): FmCareerState {
  let next = F.openTable(s, playerId, kind);
  for (let i = 0; i < 2 && top(next).status === 'ABERTA'; i++) {
    const t = top(next);
    const { player } = F.getTableView(next, t.id)!;
    const terms = t.stage === 'CLUBE' ? { ...t.club, ...change.club } : { ...t.player, ...change.player };
    const lever = t.stage === 'CLUBE' ? 'cashK' : 'salaryK';
    const rest = F.packageK(next, player, { ...terms, [lever]: 0 } as ClubTerms | PlayerTerms, t.temper);
    next = F.sendTerms(next, t.id, { ...terms, [lever]: Math.max(1, Math.ceil(t.limitK - rest + 0.5)) } as ClubTerms | PlayerTerms);
  }
  expect([top(next).playerNick, top(next).status]).toEqual([top(next).playerNick, 'ACORDO']);
  return next;
}
const buyable = (s: FmCareerState, test: (p: ReturnType<typeof others>[number]) => boolean = () => true) => others(s).filter((p) => !F.tableBlocker(s, 'COMPRA', p.id) && test(p));
const sign = (s: FmCareerState, starter = false) => F.signTable(s, top(s).id, starter);

describe('assinatura', () => {
  it('à vista, parcelas, luvas e contrato: cada real sai de um lado e entra no outro', () => {
    const s = mibr();
    const target = buyable(s, (p) => p.isStarter)[3];
    const agreed = agree(s, target.id, { club: { laterK: 60, sellOnPct: 10 }, player: { signingK: 8, months: 36 } });
    const t = top(agreed);
    let next = sign(agreed);
    expect(club(next).balanceK).toBe(club(s).balanceK - t.club.cashK - 8);
    expect(club(next, t.clubId).balanceK).toBe(club(s, t.clubId).balanceK + t.club.cashK);
    const mine = club(next).players.find((p) => p.id === target.id)!;
    expect(mine).toMatchObject({ isStarter: false, contractMonths: 36, salaryK: t.player.salaryK, clubId: 'mibr' });
    expect(F.getDepth(next).ties[target.id]).toMatchObject({ paidK: t.club.cashK + 60 + 8, sellOn: { clubId: t.clubId, pct: 10 } });
    expect(next.negotiations[0]).toMatchObject({ playerId: target.id, status: 'ACEITA', kind: 'COMPRA' });
    expectHealthy(next);
    expect(F.signTable(next, t.id)).toBe(next);
    const before = money(next) + 60;
    next = [1, 2, 3, 4].reduce((x) => F.settleDebts(x), next);
    expect([money(next) + 60, F.getDepth(next).debts]).toEqual([before, []]);
    expect(club(next).balanceK).toBe(club(s).balanceK - t.club.cashK - 8 - 60);
  });

  it('a chance por round que a tela promete é a que o jogo usa', () => {
    // O palco fica fora: é traço escondido e só vale em LAN, a ficha da mesa não tem como prometer.
    const stage = (x: FmCareerState) => (getActiveTournamentForWeek(x)?.lan ? starters(x).reduce((n, p) => n + F.rivalSkillDelta(p, true), 0) / 5 : 0);
    // As jogadas do livro mudam de valor com quem as joga, e de mapa para mapa: a ficha da mesa não conta isso.
    const plays = (x: FmCareerState) => F.careerPrep(x, F.getNextFmOpponent(x)!, x.selectedMapId, true).reduce((sum, c) => sum + (c.play ? averagePp(c) : 0), 0) * PP_STRENGTH;
    const strength = (x: FmCareerState) => { const p = F.estimateFmWinProbability(x, undefined, true)!; return 6 * Math.log(p / (1 - p)) - stage(x) - plays(x); };
    for (const id of ['mibr', 'imperial', 'furia', 'mouz']) {
      const s = rich(F.createFmCareer(id), 60000);
      // Doze nomes por clube, espalhados pela lista: o circuito cresce, e a amostra não.
      for (const target of buyable(s).filter((_, i, all) => i % Math.ceil(all.length / 12) === 0)) {
        if (target.clubId === s.nextOpponentId) continue;
        const agreed = agree(s, target.id);
        const t = top(agreed);
        const impact = F.arrivalImpact(agreed, F.getTableView(agreed, t.id)!.player, t.player.salaryK, true, F.costNowK(t), t.club.swapId);
        const signed = sign(agreed, true);
        const measured = (strength(signed) - strength(agreed)) / PP_STRENGTH;
        // O preparo e os papéis se ajustam ao quinteto novo, e a ficha da mesa também não conta isso.
        expect([id, target.nick, Math.abs(measured - impact.fieldPp) < 0.55 + Math.abs(measured) * 0.2 || [measured, impact.fieldPp]]).toEqual([id, target.nick, true]);
        expect(signed.chemistry - agreed.chemistry).toBe(impact.chemistry);
        expect(starters(signed).some((p) => p.id === target.id)).toBe(true);
        if (impact.out) expect(club(signed).players.find((p) => p.id === impact.out!.id)).toMatchObject({ isStarter: false });
        expectHealthy(signed);
      }
    }
  });

  it('troca: o jogador vai de verdade, o preparo esquece e o valor dele entra no custo', () => {
    const s = mibr();
    const swap = club(s).players.find((p) => !p.isStarter)!;
    const target = buyable(s, (p) => p.overall > swap.overall + 2 && p.overall < swap.overall + 10)[0];
    const agreed = agree(s, target.id, { club: { swapId: swap.id } });
    const next = sign(agreed);
    expect(club(next, target.clubId).players.some((p) => p.id === swap.id)).toBe(true);
    expect(club(next).players.some((p) => p.id === swap.id)).toBe(false);
    expect(F.getDepth(next).ties[target.id].paidK).toBeGreaterThanOrEqual(swap.buyoutK);
    expectHealthy(next);
  });

  it('empréstimo: só reserva, no máximo dois, e o mesmo não volta na mesma temporada', () => {
    const s = mibr();
    const bench = others(s).filter((p) => !p.isStarter && !F.tableBlocker(s, 'EMPRESTIMO', p.id));
    expect(F.tableBlocker(s, 'EMPRESTIMO', others(s).find((p) => p.isStarter)!.id)).toBe('TITULAR');
    const one = sign(agree(s, bench[0].id, {}, 'EMPRESTIMO'));
    expect(club(one).players.find((p) => p.id === bench[0].id)!.loan).toMatchObject({ ownerClubId: bench[0].clubId, weeksLeft: F.LOAN_WEEKS });
    const two = sign(agree(one, bench[1].id, {}, 'EMPRESTIMO'));
    expect(['LIMITE_EMPRESTIMO', 'ELENCO_CHEIO']).toContain(F.tableBlocker(two, 'EMPRESTIMO', bench[2].id));
    const back = advance(one, F.LOAN_WEEKS);
    expect(club(back).players.some((p) => p.id === bench[0].id)).toBe(false);
    expect(F.tableBlocker(back, 'EMPRESTIMO', bench[0].id)).toBe('JA_EMPRESTADO');
  });

  it('renovar mexe no contrato, anima e não vira fábrica de moral', () => {
    const s = setPlayers(mibr(), () => ({ contractMonths: 5, morale: 60 }));
    const p = starters(s)[0];
    const next = sign(agree(s, p.id));
    expect(club(next).players.find((x) => x.id === p.id)).toMatchObject({ morale: 66, contractMonths: 24 });
    expect(F.tableBlocker(next, 'RENOVACAO', p.id)).toBe('RECEM_ASSINADO');
    expect(F.getDepth(next).ties[p.id]).toBeUndefined();
    expectHealthy(next);
  });

  it('promessa feita na mesa segura o salário; quebrada, o contrato cobra e a carta diz por quê', () => {
    const s = mibr();
    const target = buyable(s, (p) => p.isStarter && p.role !== 'AWP' && F.playerTemper(p) === 'AMBICIOSO')[0];
    const agreed = agree(s, target.id, { player: { promise: 'TITULAR_FIXO' } });
    const signed = sign(agreed);
    const salary = club(signed).players.find((p) => p.id === target.id)!.salaryK;
    const rider = F.getDepth(signed).riders[target.id];
    expect(rider.salaryK).toBeGreaterThan(salary);
    const broken = advance(signed, 5);
    expect(F.getDepth(broken).promises.find((p) => p.id === rider.promiseId)!.status).toBe('QUEBRADA');
    expect(club(broken).players.find((p) => p.id === target.id)!.salaryK).toBe(rider.salaryK);
    expect(broken.inbox.some((m) => m.subject === 'Estava no contrato' && m.playerId === target.id)).toBe(true);
    expect(F.dealMemoryOf(broken, target.id)).toMatchObject({ code: 'PROMESSA' });
    expectHealthy(broken);
  });

  it('a mesma promessa feita de novo numa conversa leva junto o aumento do contrato', () => {
    const s = mibr();
    const free = s.freeAgents.find((p) => F.openTable(s, p.id) !== s && p.role !== 'AWP')!;
    const signed = quiet(sign(agree(s, free.id, { player: { promise: 'TITULAR_FIXO' } })));
    const rider = F.getDepth(signed).riders[free.id];
    const salary = (x: FmCareerState) => club(x).players.find((p) => p.id === free.id)!.salaryK;
    const again = F.pledge(signed, free.id, 'TITULAR_FIXO', 8, 'conversa');
    expect(F.getDepth(again).promises.filter((p) => p.playerId === free.id).map((p) => p.status)).toEqual(['ATIVA', 'CANCELADA']);
    expect([salary(advance(again)), salary(advance(again, 5))]).toEqual([salary(signed), rider.salaryK]);
    // "Você fica no banco": a palavra cai na hora, e o contrato cobra na virada da semana.
    expect(salary(advance(F.breakWord(signed, free.id, 'TITULAR_FIXO', 'conversa')))).toBe(rider.salaryK);
    const other = F.pledge(signed, free.id, 'RENOVAR', 3, 'conversa');
    expect(F.getDepth(other).riders[free.id]).toEqual(rider);
  });

  it('as três parcelas somam o combinado, dos dois lados', () => {
    const { club: terms, ...table } = top(F.openTable(mibr(), buyable(mibr())[0].id));
    for (let laterK = 0.5; laterK <= 2000; laterK += laterK < 70 ? 0.5 : 13) for (const sign of [1, -1] as const) {
      const [debt] = F.installments({ ...table, club: { ...terms, laterK } }, sign);
      expect([laterK, sign * (debt.perMonthK * 2 + debt.lastK!), sign * debt.lastK! >= 0, Object.is(debt.perMonthK, -0)]).toEqual([laterK, laterK, true, false]);
      if (laterK >= 3) expect(Math.abs(debt.lastK! - debt.perMonthK)).toBeLessThanOrEqual(1.5);
    }
    expect(F.installments({ ...table, club: terms }, -1)).toEqual([]);
    // Parcela de save antigo não tem a última: paga como sempre pagou.
    const old = patch(mibr(), { debts: [{ id: 'velha', playerNick: 'x', clubId: 'furia', perMonthK: 20, monthsLeft: 1 }] });
    expect(club(F.settleDebts(old)).balanceK).toBe(club(old).balanceK - 20);
  });

  it('o crédito é um só: o que uma mesa combinou em parcelas não sobra para a outra', () => {
    const s = mibr();
    const [one, two] = buyable(s, (p) => p.buyoutK > 200);
    const limit = F.creditLeftK(s);
    expect(limit).toBeGreaterThan(20);
    const first = agree(s, one.id, { club: { laterK: limit - 6 } });
    expect([F.creditLeftK(first), F.creditLineK(first), F.signProblem(first, top(first))]).toEqual([6, limit, null]);
    const both = F.openTable(first, two.id);
    const ask = (x: FmCareerState, laterK: number) => F.termsProblem(x, top(x), { ...top(x).club, cashK: 100, laterK });
    expect([ask(both, 6), ask(both, 7)]).toEqual([null, 'CREDITO']);
    // Desistiu da primeira: o crédito volta. Assinou: vira parcela.
    expect(F.creditLeftK(F.leaveTable(both, top(first).id))).toBe(limit);
    expect(F.creditLeftK(sign(first))).toBeLessThanOrEqual(8);
    // Duas combinadas antes desta regra: a primeira assina, e a segunda diz por que não.
    const old = agree(s, two.id, { club: { laterK: limit } });
    const pair = patch(first, { tables: [...F.getDepth(first).tables, { ...top(old), id: 'velha' }] });
    const done = F.signTable(pair, top(first).id);
    expect([F.signProblem(pair, F.findTable(pair, 'velha')!), F.signProblem(done, F.findTable(done, 'velha')!)]).toEqual([null, 'CREDITO']);
  });

  it('bônus de meta só é pago com a vaga no Major, uma vez', () => {
    const s = mibr();
    const target = buyable(s)[5];
    const signed = sign(agree(s, target.id, { club: { goalBonusK: 100 } }));
    expect(F.payGoalBonuses(signed)).toBe(signed);
    const major = { ...signed, majorRun: { cycle: 1, stage: 'CHALLENGERS', eliminated: false } as unknown as NonNullable<FmCareerState['majorRun']> };
    const paid = F.payGoalBonuses(major);
    expect([club(paid).balanceK, club(paid, target.clubId).balanceK]).toEqual([club(major).balanceK - 100, club(major, target.clubId).balanceK + 100]);
    expect(club(F.payGoalBonuses(paid)).balanceK).toBe(club(paid).balanceK);
  });

  it('Major perdido não conta mais: nem paga o bônus novo, nem anima quem vem, nem impede prometer o próximo', () => {
    const run = (cycle: 'austin' | 'shanghai', eliminated: boolean) => ({ cycle, stage: 'CHALLENGERS' as const, eliminated });
    const s = mibr();
    const lost: FmCareerState = { ...s, majorSpot: 'austin', majorRun: run('austin', true) };
    const target = buyable(lost)[5];
    const signed = sign(agree(lost, target.id, { club: { goalBonusK: 100 } }));
    expect(F.payGoalBonuses(signed)).toBe(signed);
    const next = { ...signed, majorRun: run('shanghai', false) };
    expect(club(F.payGoalBonuses(next)).balanceK).toBe(club(next).balanceK - 100);
    const read = (x: FmCareerState) => [
      F.leverWorth(x, target, { ...F.NO_CLUB_TERMS, goalBonusK: 100 }, 'DURO').goalBonusK, F.promiseOptions(x, target).includes('VAGA_MAJOR'), F.getPlayerWill(x, target).reasons.some((r) => r.code === 'MAJOR'),
    ];
    expect(read(lost)).toEqual(read(s));
    // Vaga na mão: o bônus é certo. Campanha em curso: o que se assina hoje só vale na próxima.
    const [spot, running] = [{ ...s, majorSpot: 'austin' as const }, { ...s, majorSpot: 'austin' as const, majorRun: run('austin', false) }];
    expect([read(spot)[0] > read(s)[0], read(running)[0], read(spot).slice(1), read(running).slice(1)]).toEqual([true, read(s)[0], [false, true], [false, true]]);
  });
});

describe('estreia e veredito', () => {
  it('a primeira série vira carta e a oitava vira conclusão, com o antes e o depois', () => {
    const s = mibr();
    const target = buyable(s, (p) => p.isStarter && p.overall >= 78)[0];
    let next = playWeek(quiet(sign(agree(s, target.id), true)), true);
    const [arrival] = F.getDepth(next).arrivals;
    expect(arrival).toMatchObject({ playerId: target.id, debut: { won: true }, outNick: expect.any(String) });
    expect(next.inbox.filter((m) => m.subject === `A estreia de ${target.nick}`)).toHaveLength(1);
    for (let week = 0; week < 16 && !F.getDepth(next).arrivals[0].verdict; week++) next = advance(next);
    const done = F.getDepth(next).arrivals[0];
    expect(done.since.total).toBe(F.VERDICT_SERIES);
    expect(done.verdict).toBe(F.readVerdict(done));
    expect(next.inbox.some((m) => m.playerId === target.id && m.body.startsWith(`Desde que chegou: ${done.since.won} vitórias em 8`))).toBe(true);
    expect(F.getDepth(next).ties[target.id].series).toBeGreaterThanOrEqual(8);
  });

  it('o veredito lê rating e vitórias', () => {
    const read = (won: number, rating: number) => F.readVerdict({ before: { won: 4, total: 8 }, since: { won, total: 8, ratingSum: rating * 8 } });
    expect([read(3, 1.15), read(6, 1.02), read(4, 1.02), read(3, 0.9), read(6, 0.9)]).toEqual(['VALEU', 'VALEU', 'NORMAL', 'PESOU', 'NORMAL']);
  });
});

describe('venda', () => {
  /** Alguém liga pelo jogador, pelo preço mais alto que o sorteio do dia permite. */
  function ring(s: FmCareerState, playerId: string, factor = 1.15): FmCareerState {
    const p = club(s).players.find((x) => x.id === playerId)!;
    const priceK = Math.min(Math.round(F.saleValueK(s, p) * factor), F.saleCapK(s, p));
    const buyer = F.interestedClubs(s, s.userClubId, p, priceK, 40)[0];
    return buyer ? F.openSaleOffer(quiet(s), { playerId, buyerId: buyer.id, priceK }) : s;
  }
  const decision = (s: FmCareerState) => F.pendingSale(s)!;

  it('contraproposta sobe o preço até onde o comprador vai, e só isso', () => {
    let better = 0;
    for (const id of ['mibr', 'furia', 'mouz', 'imperial']) for (const p of club(F.createFmCareer(id)).players) {
      const s = ring(rich(F.createFmCareer(id)), p.id, 0.95);
      if (!F.pendingSale(s)) continue;
      const opened = F.openSaleTable(s, decision(s).id);
      const t = top(opened);
      const { priceK, buyerId } = decision(s).ref;
      expect([t.askK, t.limitK >= priceK, t.limitK <= club(s, buyerId).balanceK]).toEqual([priceK, true, true]);
      const greedy = F.sendTerms(opened, t.id, { ...t.club, cashK: Math.round(t.limitK * 1.8) });
      expect(top(greedy).turns.at(-1)!.code).toBe('OFENSA');
      const fair = F.sendTerms(opened, t.id, { ...t.club, cashK: t.limitK });
      expect(top(fair).status).toBe('ACORDO');
      better += Number(t.limitK > priceK);
      const sold = F.closeSaleTable(fair, t.id);
      expect([club(sold).balanceK - club(s).balanceK, money(sold)]).toEqual([t.limitK, money(s)]);
      expect(F.pendingSale(sold)).toBeNull();
      expectHealthy(sold);
    }
    expect(better).toBeGreaterThan(12);
  });

  it('combinado acima da multa do contrato assina; o que impede a venda aparece pelo nome', () => {
    const s = ring(mibr(), club(mibr()).players.find((p) => !p.isStarter)!.id, 0.95);
    const opened = F.openSaleTable(s, decision(s).id);
    const t = top(opened);
    const tied = patch(opened, { clauses: { [t.playerId]: { ...F.NO_CLAUSES, releaseClauseK: t.askK! + 1 } } });
    const agreed = F.sendTerms(tied, t.id, { ...t.club, cashK: Math.max(t.limitK, t.askK! + 1) });
    expect([top(agreed).status, F.saleProblem(agreed, top(agreed))]).toEqual(['ACORDO', null]);
    const sold = F.closeSaleTable(agreed, t.id);
    expect(club(sold).balanceK - club(s).balanceK).toBe(top(agreed).club.cashK);
    expect(F.findTable(sold, t.id)!.status).toBe('ASSINADA');
    const short = { ...agreed, clubs: agreed.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter || p.id === t.playerId).slice(-5) } : c)) };
    expect([F.saleProblem(short, top(short)), F.closeSaleTable(short, t.id) === short]).toEqual(['NO_REPLACEMENT', true]);
  });

  it('o clube de onde ele veio recebe a parte dele sobre a venda toda, com as parcelas', () => {
    const base = mibr();
    const spare = club(base).players.find((p) => !p.isStarter)!;
    const s = patch(ring(base, spare.id, 0.95), { ties: { [spare.id]: { paidK: spare.buyoutK, absWeek: -60, series: 40, sellOn: { clubId: 'furia', clubName: 'FURIA', pct: 20 } } } });
    const opened = F.openSaleTable(s, decision(s).id);
    const t = top(opened);
    const extra: ClubTerms = { ...t.club, cashK: 0, laterK: 70 };
    const cashK = Math.floor(t.limitK - F.packageK(opened, spare, extra, t.temper));
    const agreed = F.sendTerms(opened, t.id, { ...extra, cashK });
    const shareK = F.saleImpact(agreed, spare.id, cashK + 70)!.sellOnK;
    expect([top(agreed).status, shareK]).toEqual(['ACORDO', Math.round((cashK + 70) * 0.2)]);
    const sold = F.closeSaleTable(agreed, t.id);
    const buyerIsOld = t.clubId === 'furia';
    expect([club(sold).balanceK - club(s).balanceK, club(sold, 'furia').balanceK - club(s, 'furia').balanceK]).toEqual([cashK - shareK, shareK - (buyerIsOld ? cashK : 0)]);
    expectHealthy(sold);
  });

  it('quem chegou sem custo só vai para a vitrine quando alguém pagaria por ele', () => {
    const s = mibr();
    const signed = sign(agree(s, s.freeAgents.find((p) => F.openTable(s, p.id) !== s)!.id));
    const mine = club(signed).players.find((p) => !club(s).players.some((x) => x.id === p.id))!;
    expect([F.saleValueK(signed, mine), F.listBlocker(signed, mine), F.canList(signed, mine), F.listPlayer(signed, mine.id) === signed]).toEqual([0, 'NO_VALUE', false, true]);
    const frozen = { ...signed, boardroom: { ...signed.boardroom, ultimatum: { startedAbsWeek: 1 } } } as FmCareerState;
    expect(club(frozen).players.map((p) => F.listBlocker(frozen, p))).toEqual(club(frozen).players.map(() => 'FROZEN'));
    const proven = patch({ ...signed, week: 20 }, { ties: { [mine.id]: { ...F.getDepth(signed).ties[mine.id], series: 12 } } });
    expect([F.saleValueK(proven, mine) > 0, F.listBlocker(proven, mine), F.canList(proven, mine)]).toEqual([true, null, true]);
  });

  it('desistir da venda age na hora, com a proposta de pé ou já retirada', () => {
    const s = ring(mibr(), club(mibr()).players.find((p) => !p.isStarter)!.id, 0.95);
    const opened = F.openSaleTable(s, decision(s).id);
    const t = top(opened);
    const agreed = F.sendTerms(opened, t.id, { ...t.club, cashK: t.limitK });
    const offer = (x: FmCareerState) => F.findDecision(x, t.decisionId!)!;
    const poor = (x: FmCareerState): FmCareerState => ({ ...x, clubs: x.clubs.map((c) => (c.id === t.clubId ? { ...c, balanceK: 0 } : c)) });
    for (const live of [opened, agreed]) {
      const left = F.leaveSaleTable(live, t.id);
      expect([F.findTable(left, t.id)!.status, offer(left).outcome]).toEqual(['SAIMOS', 'DECLINED']);
      // O comprador ficou sem caixa: a conversa acaba no mesmo clique, com o motivo.
      const gone = F.leaveSaleTable(poor(live), t.id);
      expect([F.findTable(gone, t.id)!.status, offer(gone).outcome, F.leaveSaleTable(gone, t.id) === gone]).toEqual(['ESFRIOU', 'BUYER_FUNDS', true]);
      // Save antigo: a proposta já tinha fechado e a mesa ficou aberta.
      const stuck = closeDecision(live, t.decisionId!, 'BUYER_FUNDS', 'VOID');
      expect(F.findTable(F.leaveSaleTable(stuck, t.id), t.id)!.status).toBe('ESFRIOU');
    }
  });

  it('proposta que cai leva a mesa junto, sem esperar o dia seguinte', () => {
    const s = ring(mibr(), club(mibr()).players.find((p) => !p.isStarter)!.id, 0.95);
    const opened = F.openSaleTable(s, decision(s).id);
    const { id, clubId } = top(opened);
    const poor = { ...opened, clubs: opened.clubs.map((c) => (c.id === clubId ? { ...c, balanceK: 0 } : c)) };
    expect([F.findTable(F.syncDecisions(poor), id)!.status, F.openTables(F.syncDecisions(poor)).length]).toEqual(['ESFRIOU', 0]);
  });

  it('comprador que levanta da mesa leva a proposta embora', () => {
    const s = ring(mibr(), club(mibr()).players[0].id, 0.9);
    let next = F.openSaleTable(s, decision(s).id);
    const { id, decisionId } = top(next);
    for (let i = 0; i < 2; i++) next = F.sendTerms(next, id, { ...(F.baseTerms(top(next)) as ClubTerms), cashK: top(next).limitK * 2 });
    expect(top(next).status).toBe('ROMPIDA');
    expect(F.findDecision(next, decisionId!)).toMatchObject({ status: 'VOID', outcome: 'BUYER_LEFT' });
    expect(club(next).players).toEqual(club(s).players);
    expect(F.getAdvanceStops(next).map((x) => x.kind)).not.toContain('SALE');
  });

  it('parcelas da venda entram mês a mês, e a parte guardada rende quando revendem', () => {
    const s = ring(mibr(), club(mibr()).players.find((p) => !p.isStarter)!.id, 0.95);
    const opened = F.openSaleTable(s, decision(s).id);
    const t = top(opened);
    const extra: ClubTerms = { ...t.club, cashK: 0, laterK: 60, sellOnPct: 20 };
    const terms = { ...extra, cashK: Math.floor(t.limitK - F.packageK(opened, F.getTableView(opened, t.id)!.player, extra, t.temper)) };
    const agreed = F.sendTerms(opened, t.id, terms);
    expect(top(agreed).status).toBe('ACORDO');
    const sold = F.closeSaleTable(agreed, t.id);
    const paid = [1, 2, 3].reduce((x) => F.settleDebts(x), sold);
    expect(club(paid).balanceK - club(sold).balanceK).toBe(60);
    const buyer = club(paid, t.clubId);
    const next = paid.clubs.find((c) => c.id !== 'mibr' && c.id !== buyer.id && c.balanceK > 1000)!;
    const move = { id: 'm1', playerId: t.playerId, playerNick: t.playerNick, fromClubId: buyer.id, fromName: buyer.name, toClubId: next.id, toName: next.name, priceK: 200, outId: next.players[0].id, outNick: next.players[0].nick,
      back: false, reason: 'REFORCO' as const, openedAbsWeek: 1, dueAbsWeek: 1, status: 'RUMOR' as const };
    const resold = F.closeMove(patch(paid, { moves: [move] }), move);
    expect([club(resold).balanceK - club(paid).balanceK, money(resold)]).toEqual([40, money(paid)]);
    expect(F.getDepth(resold).soldShares).toEqual({});
  });

  it('ídolo sai caro: entrosamento, torcida e quem anda com ele', () => {
    const s = mibr();
    const idol = starters(s).find((p) => F.saleImpact(s, p.id, 100)!.idol)!;
    const rung = ring(s, idol.id);
    const impact = F.saleImpact(rung, idol.id, decision(rung).ref.priceK)!;
    const sold = F.resolveDecision(rung, decision(rung).id, 'ACCEPT').state;
    expect([sold.chemistry - rung.chemistry, impact.chemistry]).toEqual([-6, -6]);
    expect(sold.hltv.fanSupport).toBe(Math.max(0, rung.hltv.fanSupport + impact.fans));
    for (const f of impact.friends) expect(club(sold).players.find((p) => p.id === f.id)!.morale).toBe(club(rung).players.find((p) => p.id === f.id)!.morale + f.morale);
    expect(sold.news.some((n) => n.title === `O vestiário sente a saída de ${idol.nick}`)).toBe(true);
  });

  it('recusar um clube bem maior quando ele quer ir custa moral, e a tela avisa antes', () => {
    const base = F.createFmCareer([...F.createFmCareer('mibr').clubs].sort((a, b) => b.vrsRank - a.vrsRank)[0].id);
    const s = setPlayers(rich(base), () => ({ morale: 60 }));
    const p = starters(s)[0];
    const buyer = s.clubs.find((c) => c.vrsRank === 3)!;
    expect(F.saleMood(s, p, buyer)).toMatchObject({ wish: 'QUER_IR', reason: 'RANKING', refusedMorale: -9 });
    const rung = F.openSaleOffer(quiet(s), { playerId: p.id, buyerId: buyer.id, priceK: 100 });
    const refused = F.resolveDecision(rung, decision(rung).id, 'DECLINE').state;
    expect(club(refused).players.find((x) => x.id === p.id)!.morale).toBe(51);
  });

  it('vitrine chama mais propostas, por menos, e custa moral na hora', () => {
    const s = setPlayers(mibr(), () => ({ morale: 70 }));
    const p = club(s).players.find((x) => !x.isStarter)!;
    const listed = F.listPlayer(s, p.id);
    expect(club(listed).players.find((x) => x.id === p.id)!.morale).toBe(66);
    expect(F.listPlayer(listed, p.id)).toBe(listed);
    const calls = [listed, s].map((x) => Array.from({ length: 30 }, (_, week) => [0, 1, 2, 3, 4].some((day) => {
      const at = { ...quiet(x), week: (week % 26) + 1, season: 1 + Math.floor(week / 26), nextOpponentId: null };
      const rung = F.rollListedSale({ ...at, diary: { ...at.diary!, day: day as 0 } });
      if (rung === at) return false;
      const sale = F.pendingSale(rung);
      if (sale) expect(sale.ref.priceK).toBeLessThanOrEqual(F.saleValueK(x, p));
      return !!sale;
    })).filter(Boolean).length);
    expect(calls[0]).toBeGreaterThan(18);
    expect(calls[1]).toBe(0);
  });

  it('nenhuma sequência de ofertas dá lucro: comprar e vender em seguida sempre perde', () => {
    let tried = 0;
    for (const id of ['mibr', 'imperial', 'furia', 'mouz']) {
      const s = rich(F.createFmCareer(id), 60000);
      const rng = makeRng(tried + 7);
      const targets = [...buyable(s), ...s.freeAgents.filter((p) => !F.tableBlocker(s, 'LIVRE', p.id))].filter((_, i) => i % 5 === 0);
      for (const target of targets) {
        // Compra do jeito mais barato possível: exatamente no limite, com parcelas, bônus e revenda sorteados.
        const free = target.clubId === 'free-agent';
        const agreed = agree(s, target.id, free ? { player: { months: 36 } } : {
          club: { laterK: Math.floor(rng() * 3) * 30, goalBonusK: Math.floor(rng() * 3) * 60, sellOnPct: Math.floor(rng() * 3) * 10 }, player: { months: [12, 24, 36][Math.floor(rng() * 3)] },
        });
        const signed = sign(agreed);
        const { paidK } = F.getDepth(signed).ties[target.id];
        // Vende do jeito mais caro possível: a maior oferta do sorteio, contraproposta no limite e o máximo em parcelas.
        const rung = ring(signed, target.id);
        const offer = F.pendingSale(rung);
        if (!offer) continue;
        tried++;
        const opened = F.openSaleTable(rung, offer.id);
        const t = top(opened);
        // Sempre sobra 1 mil à vista: em oferta miúda, o arredondamento passaria do limite.
        const laterK = Math.floor(Math.min(t.limitK * 0.95, t.limitK - 1) / F.SALE_WEIGHT.laterK);
        const deal = F.sendTerms(opened, t.id, { ...t.club, cashK: Math.max(1, Math.floor(t.limitK - laterK * F.SALE_WEIGHT.laterK)), laterK });
        expect(top(deal).status).toBe('ACORDO');
        const got = top(deal).club.cashK + top(deal).club.laterK;
        expect([target.nick, got < paidK]).toEqual([target.nick, true]);
        expect([target.nick, F.saleCapK(signed, club(signed).players.find((p) => p.id === target.id)!) < Math.max(1, paidK)]).toEqual([target.nick, true]);
      }
    }
    expect(tried).toBeGreaterThan(100);
  });

  it('quem fica no banco não valoriza; quem joga recupera o preço cheio aos poucos', () => {
    const s = mibr();
    const target = buyable(s, (p) => p.overall >= 76)[0];
    const signed = sign(agree(s, target.id));
    const at = (weeks: number, series: number) => {
      const { ties } = F.getDepth(signed);
      const x = patch(signed, { ties: { ...ties, [target.id]: { ...ties[target.id], absWeek: ties[target.id].absWeek - weeks, series } } });
      return F.saleValueK(x, club(x).players.find((p) => p.id === target.id)!);
    };
    expect(at(40, 0)).toBe(at(0, 0));
    expect(at(6, 12)).toBe(at(0, 0));
    expect(at(16, 12)).toBeGreaterThan(at(0, 0));
    expect(at(26, F.PROVEN_SERIES)).toBe(club(signed).players.find((p) => p.id === target.id)!.buyoutK);
  });

  it('salário irreal não passa: abaixo de 60% do que ele quer, nem com luvas de astro', () => {
    const s = mibr();
    for (const target of s.freeAgents.filter((p) => !F.tableBlocker(s, 'LIVRE', p.id) && p.overall >= 74).slice(0, 8)) {
      const opened = F.openTable(s, target.id);
      const t = top(opened);
      const next = F.sendTerms(opened, t.id, { ...t.player, salaryK: Math.max(0.5, Math.floor(t.limitK * 0.4)), signingK: marketSalaryK(target.overall) * 60 });
      expect([target.nick, top(next).status]).toEqual([target.nick, 'ABERTA']);
      const base = top(next).counter as PlayerTerms;
      expect(base.salaryK).toBeGreaterThanOrEqual(t.limitK * 0.6);
    }
  });
});
