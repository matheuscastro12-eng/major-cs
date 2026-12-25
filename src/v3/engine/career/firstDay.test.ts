// A análise do elenco: a leitura, o que cada escolha muda, a palavra que volta e a primeira coletiva.
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { advance, career, expectHealthy, pass, patch, playWeek, quiet, setPlayers, starters } from './depth/testKit.ts';
import { rivalChance } from './chance.ts';
import * as F from './fmCareer.ts';
import type { FmCareerState, SquadCalls } from './fmCareer.ts';
import { mean, rungOf } from './shared.ts';

/** O clube desta posição no ranking de abertura: os dados do mundo mudam, e o teste quer a faixa. */
const ranked = (place: number) => [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank)[place - 1].id;
const [TOP, MIDDLE] = [ranked(1), ranked(15)];
const opening = (id = MIDDLE) => F.openFirstDay(quiet(career(id)));
const custom = (region: 'BR/SA' | 'EU', careerMode?: 'BRASIL_MAJOR') => F.openFirstDay(F.createFmCareer('custom', {
  matchSalt: '1', customClub: { name: 'Vale Verde', tag: 'VVE', region, primaryColor: '#1a7f37', secondaryColor: '#ffffff' }, careerMode,
}));
const day = (s: FmCareerState) => F.getDiary(s).day;
const squad = (s: FmCareerState) => F.getUserClub(s).players;
const morale = (s: FmCareerState) => Object.fromEntries(squad(s).map((p) => [p.id, p.morale]));
const stay = (s: FmCareerState): SquadCalls => Object.fromEntries(squad(s).map((p) => [p.id, 'FICA']));
const but = (s: FmCareerState, id: string, call: F.SquadCall): SquadCalls => ({ ...stay(s), [id]: call });
const until = (s: FmCareerState, done: (x: FmCareerState) => boolean): FmCareerState => {
  let next = s;
  for (let i = 0; i < 80 && !done(next); i++) next = pass(next);
  expect(done(next)).toBe(true);
  return next;
};
/** Vende agora, sem passar pelo sorteio da vitrine. */
function sell(s: FmCareerState, id: string): FmCareerState {
  const player = squad(s).find((p) => p.id === id)!;
  const buyer = F.interestedClubs(s, s.userClubId, player, 100, 1)[0];
  const offered = F.openSaleOffer(s, { playerId: id, buyerId: buyer.id, priceK: 100 });
  const sale = F.pendingSale(offered)!;
  const sold = F.sellPlayer(offered, sale.id);
  expect(squad(sold).some((p) => p.id === id)).toBe(false);
  return sold;
}
/** Alguém da mesma função, livre no mercado, já com tudo combinado. */
function agreed(s: FmCareerState, role: string): { state: FmCareerState; table: string; nick: string } {
  const [free] = F.marketTargets(s).filter((x) => x.player.role === role && !x.blocker);
  const open = F.openTable(s, free.player.id);
  const [table] = F.getDepth(open).tables;
  return { state: patch(open, { tables: F.getDepth(open).tables.map((t) => (t.id === table.id ? { ...t, status: 'ACORDO' as const, stage: 'JOGADOR' as const } : t)) }), table: table.id, nick: free.player.nick };
}

describe('a escolha', () => {
  it('a dificuldade que a lista mostra é a da carreira que começa, e quanto maior, menos séries o time ganha de quem está na altura da meta', () => {
    const offers = F.clubOffers();
    const chances = F.DIFFICULTIES.map((step) => {
      const list = offers.filter((x) => x.difficulty === step);
      return mean([list[0], list[list.length >> 1], list.at(-1)!].map(({ club, goal, room }) => {
        const s = career(club.id), { level } = F.squadReport(s);
        expect([F.goalRank(s), F.difficultyOf(level)], club.name).toEqual([goal, step]);
        expect(level.ours - level.asked, club.name).toBeCloseTo(room, 6);
        return mean(s.clubs.filter((c) => c.id !== club.id && Math.abs(rungOf(c.vrsRank) - rungOf(goal)) <= 1).slice(0, 5).map((c) => rivalChance(s, c)));
      }));
    });
    expect(chances).toEqual([...chances].sort((a, b) => b - a));
    // Do primeiro ao último degrau a diferença se sente: mais de 15 pontos.
    expect(chances[0] - chances[3]).toBeGreaterThan(0.15);
  });
});

describe('a porta', () => {
  it('só a carreira nova espera; pular não muda nada, e save antigo não vê a tela à força', () => {
    const old = career(MIDDLE);
    expect(F.firstDayWaits(old)).toBe(false);
    const s = F.openFirstDay(old);
    expect(F.firstDayWaits(s)).toBe(true);
    const skipped = F.skipFirstDay(s);
    expect(F.firstDayWaits(skipped)).toBe(false);
    expect({ ...skipped, depth: { ...skipped.depth, firstDay: undefined } }).toEqual({ ...old, depth: { ...old.depth, firstDay: undefined } });
    // Dá para voltar a ela depois, com ou sem ter pulado, e em save que nunca a viu.
    for (const x of [skipped, old]) expect(F.getDepth(F.decideSquad(x, stay(x))).firstDay).toMatchObject({ day: 0, closed: true });
    expect(F.firstDayWaits(F.decideSquad(s, stay(s)))).toBe(false);
    // Avançou os dias sem abrir: no dia do jogo a Visão Geral volta a ser a primeira tela.
    const on = (day: F.FmDay) => ({ ...s, diary: { ...F.getDiary(s), day } });
    expect([F.firstDayWaits(on(4)), F.firstDayWaits(on(F.MATCH_DAY))]).toEqual([true, false]);
  });

  it('do primeiro ao último clube, na organização própria e na Jornada Brasil: há leitura, primeiro campeonato e cinco dias de mercado aberto', () => {
    const places = Array.from({ length: REAL_CLUBS.length }, (_, i) => i + 1).filter((place) => place === 1 || place % 8 === 0 || place === REAL_CLUBS.length);
    for (const s of [...places.map((place) => F.openFirstDay(F.createFmCareer(ranked(place)))), custom('EU'), custom('BR/SA', 'BRASIL_MAJOR')]) {
      const r = F.squadReport(s), odds = F.eventOdds(s)!;
      expect(r.starters).toHaveLength(5);
      expect(r.level.asked).toBeGreaterThan(50);
      for (const x of [...r.starters, ...r.bench]) expect([x.asked > 50, x.gap, x.growth >= 0, x.best.pp >= 0]).toEqual([true, x.player.overall - x.asked, true, true]);
      expect([odds.days, F.deskWeek(s).slice(0, 5).every((d) => d === 'ABERTA'), F.lastOpenDay(s)]).toEqual([5, true, 4]);
      expect(odds.rivals.filter((x) => x.next)).toHaveLength(1);
      const next = F.decideSquad(s, F.currentCalls(s));
      expectHealthy(next);
      expect(F.previewCalls(s, stay(s)).chance![1]).toBeGreaterThan(F.previewCalls(s, stay(s)).chance![0]);
    }
  });
});

describe('a leitura', () => {
  it('compara cada um com quem joga na função dele nos clubes da faixa da meta', () => {
    const s = opening();
    const goal = F.goalRank(s);
    const band = s.clubs.filter((c) => c.id !== s.userClubId && Math.abs(rungOf(c.vrsRank) - rungOf(goal)) <= 2);
    const r = F.squadReport(s);
    for (const { player, asked } of r.starters) {
      const same = band.flatMap((c) => c.players.filter((p) => p.isStarter && p.role === player.role).map((p) => p.overall));
      expect(asked).toBe(Math.round(same.reduce((a, b) => a + b, 0) / same.length));
    }
    expect(r.goal).toBe(s.boardroom.expectedRank);
    const gaps = r.starters.map((x) => x.gap);
    if (r.strength.code === 'ACIMA') expect(r.strength.value).toBe(Math.max(...gaps));
    // Sem ninguém acima da meta nem mapa em que se ganhe mais do que se perde, a força é o melhor do time.
    if (r.strength.code === 'MAPA_BOM') expect(r.strength.value).toBeGreaterThan(50);
    if (r.strength.code === 'MELHOR') expect(r.strength.value).toBe(Math.max(...r.starters.map((x) => x.player.overall)));
    if (r.weak.code === 'ABAIXO') expect(r.weak.value).toBe(-Math.min(...gaps));
  });

  it('o risco é a função vaga, depois o contrato no fim, depois a idade', () => {
    const s = opening();
    const [first, second] = starters(s);
    const roles = setPlayers(s, (p) => (p.id === first.id ? { role: second.role } : {}));
    expect(F.squadReport(roles).risk).toMatchObject({ code: 'VAGA', role: first.role, player: null });
    const calm = setPlayers(s, () => ({ contractMonths: 24, age: 24 }));
    const short = setPlayers(calm, (p) => (p.id === first.id ? { contractMonths: 5 } : p.id === second.id ? { age: 33 } : {}));
    expect(F.squadReport(short).risk).toMatchObject({ code: 'CONTRATO', value: 5, player: { id: first.id } });
    const old = setPlayers(calm, (p) => (p.id === second.id ? { age: 33 } : {}));
    expect(F.squadReport(old).risk).toMatchObject({ code: 'IDADE', value: 33, player: { id: second.id } });
  });

  it('a chance contra o próximo adversário é a mesma da Visão Geral', () => {
    for (const s of [opening(TOP), opening(), opening(ranked(40))]) {
      expect(F.eventOdds(s)!.rivals.find((x) => x.next)!.chance).toBeCloseTo(F.estimateFmSeriesProbability(s)!, 10);
      const { rivals } = F.eventOdds(s)!;
      expect(rivals.map((x) => x.chance)).toEqual(rivals.map((x) => x.chance).sort((a, b) => b - a));
    }
  });
});

describe('fechar com o time', () => {
  it('rende moral a cada um, entrosamento e conselho; entrosamento e conselho, uma vez por carreira', () => {
    const s = opening();
    const p = F.previewCalls(s, stay(s));
    const next = F.decideSquad(s, stay(s));
    expect(p.close).toEqual(F.CLOSE_TEAM);
    expect([next.chemistry - s.chemistry, next.board.confidence - s.board.confidence]).toEqual([F.CLOSE_TEAM.chemistry, F.CLOSE_TEAM.board]);
    for (const x of squad(s)) expect(morale(next)[x.id]).toBe(Math.min(100, x.morale + F.STAY.morale));
    expect(F.estimateFmSeriesProbability(next)).toBeCloseTo(p.chance![1], 10);
    // Na mesma janela, dizer de novo não vale nada.
    const again = F.decideSquad(next, stay(next));
    expect([again.chemistry, again.board, morale(again)]).toEqual([next.chemistry, next.board, morale(next)]);
    // Na janela seguinte a palavra é nova; o resto já foi dito.
    const later = quiet(advance(next, 7));
    const said = F.decideSquad(later, stay(later));
    expect([F.previewCalls(later, stay(later)).close, said.chemistry, said.board.confidence]).toEqual([null, later.chemistry, later.board.confidence]);
    expect(F.previewCalls(later, stay(later)).keep.ids).toHaveLength(squad(later).filter((x) => !x.loan).length);
  });

  it('a palavra cumprida volta como relação e entrosamento no corte do ranking', () => {
    const s = F.decideSquad(opening(), stay(opening()));
    const last = F.getDepth(s).firstDay!.until;
    expect(last).toBe(6);
    const before = quiet(advance(s, last - 1));
    const ids = F.getDepth(before).firstDay!.word;
    expect(ids.length).toBeGreaterThanOrEqual(5);
    const kept = advance(before);
    expect(F.getDepth(kept).firstDay!.word).toEqual([]);
    expect(F.getDiary(kept).log.find((n) => n.code === 'STAY_KEPT')).toMatchObject({ delta: ids.filter((id) => squad(before).some((p) => p.id === id)).length });
    for (const id of ids) expect(F.stayToll(kept, id)).toBeNull();
  });
});

describe('a palavra quebrada', () => {
  it('vender quem ouviu "fica" custa o que a tela mostrou: vestiário, relação e a vontade de quem é de fora', () => {
    const s = F.decideSquad(opening(), stay(opening()));
    const [player] = starters(s);
    const toll = F.stayToll(s, player.id)!;
    const impact = F.saleImpact(s, player.id, 100)!;
    expect(impact.word).toEqual(toll);
    const sold = sell(s, player.id), silent = sell(patch(s, { firstDay: undefined }), player.id);
    expect(sold.chemistry - silent.chemistry).toBe(toll.chemistry);
    for (const x of squad(silent).filter((p) => p.id in morale(s))) expect(morale(sold)[x.id] - x.morale).toBeLessThanOrEqual(toll.morale);
    expect(impact.fieldPp).toBeLessThan(F.saleImpact(patch(s, { firstDay: undefined }), player.id, 100)!.fieldPp);
    const outsider = sold.clubs.find((c) => c.id !== sold.userClubId && c.id !== sold.nextOpponentId)!.players[0];
    expect(F.getPlayerWill(sold, outsider).reasons.find((r) => r.code === 'PALAVRA')?.delta).toBe(toll.will);
    expect(sold.inbox.find((m) => m.subject === 'Você disse que eu ficava')).toMatchObject({ playerId: player.id });
    expect(F.getDepth(sold).firstDay).toMatchObject({ broke: { nick: player.nick, sold: true } });
    expectHealthy(sold);
  });

  it('depois do prazo, ou sem ter ouvido, vender não quebra nada', () => {
    const s = F.decideSquad(opening(), stay(opening()));
    const late = quiet(advance(s, 7));
    const [one] = starters(late).filter((p) => p.id in F.getDepth(late).firstDay!.calls);
    expect([F.stayToll(late, one.id), F.saleImpact(late, one.id, 100)!.word]).toEqual([null, null]);
    const [other] = starters(opening());
    const listed = F.decideSquad(opening(), but(opening(), other.id, 'VENDA'));
    expect(F.stayToll(listed, other.id)).toBeNull();
    expect(sell(listed, other.id).inbox.some((m) => m.subject === 'Você disse que eu ficava')).toBe(false);
  });

  it('dar a vaga a quem chegou também quebra, e a conta aparece antes de assinar', () => {
    const s = F.decideSquad(opening(), stay(opening()));
    const lurker = starters(s).find((p) => p.role === 'LURKER')!;
    const { state, table, nick } = agreed(s, 'LURKER');
    const view = F.getTableView(state, table)!;
    const cost = F.arrivalImpact(state, view.player, view.table.player.salaryK, true, F.costNowK(view.table));
    expect(cost.words).toEqual([F.stayToll(state, lurker.id)]);
    expect(F.arrivalImpact(state, view.player, view.table.player.salaryK, false).words).toEqual([]);
    const signed = F.signTable(state, table, true);
    expect(starters(signed).map((p) => p.nick)).toContain(nick);
    expect(signed.inbox.find((m) => m.subject === 'Você disse que eu ficava')!.body).toContain(nick);
    expect(F.getDepth(signed).promises[0]).toMatchObject({ kind: 'FICAR', status: 'QUEBRADA', playerId: lurker.id });
    expectHealthy(signed);
  });

  it('quem chegou para o banco e ganhou a vaga no meio da semana: a cobrança vem no domingo', () => {
    const s = F.decideSquad(opening(), stay(opening()));
    const lurker = starters(s).find((p) => p.role === 'LURKER')!;
    const { state, table, nick } = agreed(s, 'LURKER');
    const bench = F.signTable(state, table, false);
    expect(F.stayUntil(bench, lurker.id)).toBe(6);
    const swapped = setPlayers(bench, (p) => (p.id === lurker.id ? { isStarter: false } : p.nick === nick ? { isStarter: true } : {}));
    const next = advance(swapped);
    expect(F.stayUntil(next, lurker.id)).toBeNull();
    expect(F.getDepth(next).firstDay!.broke).toEqual({ nick: lurker.nick, sold: false });
    // Trocar por quem já estava no elenco é escalação, e não quebra nada.
    const inside = setPlayers(s, (p) => (p.id === lurker.id ? { isStarter: false } : p.isStarter ? {} : { isStarter: true, role: 'LURKER' }));
    expect(F.getDepth(advance(inside)).firstDay!.broke).toBeUndefined();
  });
});

describe('procurar outro e pôr à venda', () => {
  it('a função procurada sobe para o alto do Mercado, com o olheiro já trabalhando nos três melhores nomes, uma vez', () => {
    const s = opening();
    const lurker = starters(s).find((p) => p.role === 'LURKER')!;
    const calls = but(s, lurker.id, 'OUTRO');
    const p = F.previewCalls(s, calls);
    expect(p.close).toBeNull();
    expect(p.hunts).toHaveLength(1);
    const next = F.decideSquad(s, calls);
    expect(F.huntsOf(next)).toEqual([{ role: 'LURKER', id: lurker.id, nick: lurker.nick }]);
    expect(F.squadNeeds(next)[0]).toMatchObject({ code: 'PROCURA', role: 'LURKER', player: { nick: lurker.nick } });
    const best = p.hunts[0].best!.player;
    expect(F.getPlayerKnowledge(next, best)).toBeGreaterThan(F.getPlayerKnowledge(s, best));
    expect(F.getPlayerKnowledge(F.decideSquad(next, calls), best)).toBe(F.getPlayerKnowledge(next, best));
    expect(F.currentCalls(next)).toEqual(calls);
    // Chegou alguém para a função: a busca acaba.
    const { state, table } = agreed(next, 'LURKER');
    expect(F.huntsOf(F.signTable(state, table, true))).toEqual([]);
    expect(F.huntsOf(quiet(advance(next, 7)))).toEqual([]);
  });

  it('à venda vai para a vitrine e sente; com o mercado fechado, ele fica', () => {
    const s = opening();
    const [player] = starters(s);
    const next = F.decideSquad(s, but(s, player.id, 'VENDA'));
    expect([F.isListed(next, player.id), morale(next)[player.id] - player.morale]).toEqual([true, F.previewCalls(s, but(s, player.id, 'VENDA')).sales[0].morale]);
    expect(F.isListed(F.decideSquad(next, stay(next)), player.id)).toBe(false);
    const saturday = until(s, (x) => day(x) === F.MATCH_DAY);
    expect(F.deskLock(saturday)).not.toBeNull();
    expect(F.canCallSale(saturday, player)).toBe(false);
    const shut = F.decideSquad(saturday, but(saturday, player.id, 'VENDA'));
    expect([F.isListed(shut, player.id), F.getDepth(shut).firstDay!.calls[player.id]]).toEqual([false, 'FICA']);
  });
});

describe('o que volta', () => {
  const asked = (s: FmCareerState) => F.getDepth(s).press.filter((x) => x.question && F.getDepth(s).firstDay?.asked);
  const friday = (s: FmCareerState) => until(s, (x) => day(x) === 4);

  it('a decisão entra no registro e na primeira coletiva, na véspera da estreia, uma vez', () => {
    const s = opening();
    const closed = F.decideSquad(s, stay(s));
    expect(F.getDiary(closed).log[0]).toMatchObject({ code: 'SQUAD_CALLS', refId: 'FECHOU' });
    const eve = friday(closed);
    expect(asked(eve)).toHaveLength(1);
    expect(asked(eve)[0].question).toContain('fechou com os cinco');
    expect(F.getAdvanceStops(eve).some((x) => x.ref?.kind === 'MAIL' && x.ref.sourceId === eve.inbox[0].id)).toBe(true);
    const later = friday(until(playWeek(until(eve, (x) => day(x) === F.MATCH_DAY), true), (x) => x.week === 2));
    expect(F.getDepth(later).press.filter((x) => x.question === asked(eve)[0].question)).toHaveLength(1);
  });

  it('a pergunta é sobre o que aconteceu de verdade', () => {
    const s = opening();
    const [player] = starters(s);
    const ask = (x: FmCareerState) => asked(friday(quiet(x)))[0].question;
    expect(ask(sell(F.decideSquad(s, stay(s)), player.id))).toContain(`${player.nick} ficava e vendeu`);
    expect(ask(F.decideSquad(s, but(s, player.id, 'OUTRO')))).toContain(`para o lugar de ${player.nick}`);
    expect(F.getDepth(friday(F.skipFirstDay(s))).press).toEqual([]);
  });
});
