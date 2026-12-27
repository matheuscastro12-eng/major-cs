import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState, LineDeal, PlayerTerms } from '../fmCareer.ts';
import { advance, atDesk, career, expectHealthy, pass, patch, playWeek, quiet, ranked, rich, starters } from './testKit.ts';

const clubOf = (s: FmCareerState, id: string) => s.clubs.find((c) => c.id === id)!;
const patron = (s: FmCareerState): FmCareerState => ({ ...rich(s), board: { ...s.board, confidence: 80 }, clubs: rich(s).clubs.map((c) => (c.id === s.userClubId ? { ...c, monthlySponsorK: 900 } : c)) });
const base = atDesk(quiet(patron(career(ranked(12)))));
/** O primeiro clube fora do topo que senta hoje, com ou sem uma dupla fechada. */
function seat(s: FmCareerState, duo?: boolean): FmCareerState {
  for (const c of [...s.clubs].sort((a, b) => a.vrsRank - b.vrsRank).filter((x) => x.vrsRank > 14)) {
    if (F.lineBlocker(s, c.id)) continue;
    const next = F.openLine(s, c.id);
    const deal = F.openLineDeal(next)!;
    if (duo === undefined || !!deal.duo && !deal.duo.includes(deal.captainId!) === duo) return next;
  }
  throw new Error('ninguém senta');
}
const live = (s: FmCareerState): LineDeal => F.openLineDeal(s)!;
const pay = (s: FmCareerState, extra = {}) => F.sendLineTerms(s, live(s).id, { ...F.NO_LINE_TERMS, cashK: live(s).askK + 200, ...extra });
const generous = (s: FmCareerState, id: string): PlayerTerms => ({ salaryK: F.seatRange(s, live(s), F.findPlayer(s, id)!.player)[1] * 2, signingK: 0, months: 24, releaseClauseK: 0, promise: null });
/** Fala com quem falta, com salário de sobra. */
function talk(s: FmCareerState, only?: readonly string[]): FmCareerState {
  let next = s;
  for (const x of live(s).seats.filter((y) => !only || only.includes(y.playerId))) if (F.openLineDeal(next)?.seats.find((y) => y.playerId === x.playerId)?.status === 'FALTA') next = F.sendSeatTerms(next, live(next).id, x.playerId, generous(next, x.playerId));
  return next;
}
const paid = pay(seat(base));
const world = (s: FmCareerState) => s.clubs.reduce((sum, c) => sum + c.balanceK, 0);

describe('comprar uma line', () => {
  it('fecha o clube, os jogadores e a assinatura, com todo mundo em um clube só', () => {
    const deal = live(paid);
    expect(deal.stage).toBe('JOGADORES');
    expect(F.signLineProblem(paid, deal)).toBe('FALTA_GENTE');
    const ready = talk(paid);
    const look = F.previewLine(ready, deal.id)!;
    expect(look.problem).toBeNull();
    const done = F.signLine(ready, deal.id);
    expectHealthy(done);
    const came = look.outcome.came.map((p) => p.id);
    expect(came.length).toBeGreaterThanOrEqual(4);
    expect(starters(done).filter((p) => came.includes(p.id))).toHaveLength(came.length);
    expect(clubOf(done, deal.clubId).players.some((p) => came.includes(p.id))).toBe(false);
    expect(F.getUserClub(done).players.length).toBeLessThanOrEqual(F.MAX_ROSTER);
    // A prévia da tela é a conta da assinatura.
    expect(F.getUserClub(done).balanceK).toBe(look.outcome.balanceK[1]);
    expect(done.chemistry).toBe(look.outcome.chemistry[1]);
    expect(F.findLineDeal(done, deal.id)!.status).toBe('ASSINADA');
    expect(F.lineBlocker(done, deal.clubId)).toBe('JA_COMPROU');
    expectHealthy(advance(done, 6));
    // Quem chegou joga a partida seguinte.
    const next = playWeek(quiet(done), true);
    expect(next.matchHistory.length).toBeGreaterThan(done.matchHistory.length);
    expect(starters(next).filter((p) => came.includes(p.id))).toHaveLength(came.length);
  });

  it('o dinheiro fecha: o que sai daqui é o que entra lá, e as parcelas somam o combinado', () => {
    const ready = talk(pay(seat(base), { laterK: 60 }));
    const deal = live(ready);
    const fates = Object.fromEntries(F.getUserClub(ready).players.map((p) => [p.id, 'RESCINDE' as const]));
    const set = Object.entries(fates).reduce((s, [id, fate]) => F.setFate(s, deal.id, id, fate), ready);
    const out = F.previewLine(set, deal.id)!.outcome;
    const done = F.signLine(set, deal.id);
    expect(F.signLineProblem(set, live(set))).toBeNull();
    const cut = out.exits.reduce((sum, x) => sum + x.amountK, 0);
    expect(cut).toBeLessThan(0);
    expect(world(done) - world(set)).toBeCloseTo(cut);
    expect(clubOf(done, deal.clubId).balanceK - clubOf(set, deal.clubId).balanceK).toBe(out.cashK);
    const debt = F.getDepth(done).debts.find((d) => d.id === `parcela-${deal.id}`)!;
    expect(debt.perMonthK * (debt.monthsLeft - 1) + (debt.lastK ?? debt.perMonthK)).toBe(out.laterK);
  });

  it('o clube vendido segue com cinco e joga o circuito', () => {
    const deal = live(paid);
    const done = F.signLine(talk(paid), deal.id);
    expect(clubOf(done, deal.clubId).players.filter((p) => p.isStarter)).toHaveLength(5);
    const later = advance(done, 10);
    expect(clubOf(later, deal.clubId).players.filter((p) => p.isStarter)).toHaveLength(5);
  });

  it('sair da mesa em cada etapa não mexe em elenco nem em caixa', () => {
    const start = seat(base);
    for (const [s, sour] of [[start, false], [F.sendLineTerms(start, live(start).id, { ...F.NO_LINE_TERMS, cashK: Math.round(live(start).limitK * 0.93) }), true], [paid, true], [talk(paid), true]] as const) {
      const id = live(s).id;
      expect(F.leaveCost(live(s)).sour).toBe(sour);
      const out = F.leaveLine(s, id);
      expect(F.openLineDeal(out)).toBeUndefined();
      expect(out.clubs).toEqual(s.clubs);
      expect(F.lineBlocker(out, live(s).clubId) === 'ESFRIOU').toBe(sour);
    }
  });

  it('proposta baixa gasta a paciência e o clube levanta', () => {
    let s = seat(base);
    const { id, clubId } = live(s);
    for (let i = 0; i < 3 && F.openLineDeal(s); i++) s = F.sendLineTerms(s, id, { ...F.NO_LINE_TERMS, cashK: 1 });
    expect(F.findLineDeal(s, id)!.status).toBe('ESFRIOU');
    expect(F.lineBlocker(s, clubId)).toBe('ESFRIOU');
  });

  it('fecha pelo que o clube pediu', () => {
    const start = seat(base);
    const s = F.sendLineTerms(start, live(start).id, { ...F.NO_LINE_TERMS, cashK: Math.round(live(start).limitK * 0.93) });
    expect(live(s).counter).not.toBeNull();
    const ok = F.acceptLineCounter(s, live(s).id);
    expect([live(ok).stage, live(ok).terms]).toEqual(['JOGADORES', live(s).counter]);
  });

  it('dois amigos só vão juntos, e quem fica abate a parte dele', () => {
    const s = pay(seat(base, true));
    const deal = live(s);
    const [a, b] = deal.duo!;
    expect(F.canDrop(deal, a)).toBe(false);
    const single = deal.playerIds.find((id) => !deal.duo!.includes(id))!;
    const out = F.dropSeat(s, deal.id, single);
    expect(live(out).seats.filter((x) => x.status === 'NAO').map((x) => x.playerId)).toEqual([single]);
    expect(F.lineBill(deal, deal.playerIds.filter((id) => id !== single)).cashK).toBeLessThan(deal.terms.cashK);
    expect(F.lineBill(deal, deal.playerIds)).toEqual({ cashK: deal.terms.cashK, laterK: 0 });
    const four = talk(out, live(out).seats.filter((x) => x.playerId !== b).map((x) => x.playerId));
    expect(F.signLineProblem(four, live(four))).not.toBeNull();
  });

  it('o capitão que topou puxa os outros', () => {
    const deal = live(paid);
    const other = deal.seats.find((x) => x.playerId !== deal.captainId)!.playerId;
    const player = F.findPlayer(paid, other)!.player;
    const before = F.lineWill(paid, deal, player).score;
    const led = talk(paid, [deal.captainId!]);
    expect(live(led).seats.find((x) => x.playerId === deal.captainId)!.status).toBe('TOPOU');
    expect(F.lineWill(led, live(led), player).score).toBeGreaterThan(before);
    expect(F.seatRange(led, live(led), player)[1]).toBeLessThanOrEqual(F.seatRange(paid, deal, player)[1]);
  });

  it('clube pequeno não leva a line do topo, com o caixa que tem nem com dinheiro de sobra', () => {
    for (const place of [60, 100, 150]) {
      const s = atDesk(quiet(rich(career(ranked(place)))));
      for (const top of [1, 2, 3, 5]) expect(F.lineBlocker(s, ranked(top))).not.toBeNull();
      const poor = atDesk(quiet(F.createFmCareer(ranked(place))));
      expect(F.quoteLine(poor, clubOf(poor, ranked(1)), F.lineOf(clubOf(poor, ranked(1))).map((p) => p.id)).limitK).toBeGreaterThan(F.getUserClub(poor).balanceK * 10);
    }
  });

  it('a diretoria veta o gasto que deixa a casa sem folha', () => {
    const s = talk(paid);
    const deal = live(s);
    const cut = F.getUserClub(s).players.reduce((n, p) => F.setFate(n, deal.id, p.id, 'RESCINDE'), s);
    const { cashK, exits } = F.previewLine(cut, deal.id)!.outcome;
    const tight = rich(cut, cashK - exits.reduce((sum, x) => sum + x.amountK, 0) + 5);
    expect(F.previewLine(tight, deal.id)!.problem).toBe('VETO_CAIXA');
    expect(F.signLine(tight, deal.id)).toBe(tight);
    expect(F.previewLine(rich(s, cashK - 5), deal.id)!.problem).toBe('CAIXA');
  });

  it('trocar jogadores leva os nossos para lá', () => {
    const start = seat(base);
    const mine = F.swappable(start)[0];
    const s = talk(pay(start, { swapIds: [mine.id] }));
    const deal = live(s);
    const done = F.signLine(s, deal.id);
    expect(F.signLineProblem(s, deal)).toBeNull();
    expect(clubOf(done, deal.clubId).players.some((p) => p.id === mine.id)).toBe(true);
    expectHealthy(done);
  });

  it('com campeonato no meio a conversa espera e o prazo volta inteiro', () => {
    let s = paid;
    let held = false;
    for (let i = 0; i < 60 && F.openLineDeal(s); i++) {
      const deal = live(s);
      if (deal.heldSince !== undefined) {
        held = true;
        expect(F.sendSeatTerms(s, deal.id, deal.seats[0].playerId, generous(s, deal.seats[0].playerId))).toBe(s);
        expect(F.signLineProblem(s, deal)).toMatch(/MESA_FECHADA|CLUBE_EM_CAMPO|TRAVA/);
      }
      s = pass(s);
    }
    expectHealthy(advance(s));
    expect(held).toBe(true);
    expect(F.findLineDeal(s, live(paid).id)!.status).not.toBe('ABERTA');
  });

  it('a mesma carreira faz a mesma compra, recarregando no meio', () => {
    const reload = (s: FmCareerState): FmCareerState => JSON.parse(JSON.stringify(s));
    const run = (hop: (s: FmCareerState) => FmCareerState) => { const s = hop(talk(hop(pay(hop(seat(hop(base))))))); return advance(F.signLine(s, live(s).id), 3); };
    expect(run(reload)).toEqual(run((s) => s));
  });

  it('save antigo, sem o campo novo, abre e negocia igual', () => {
    const old: FmCareerState = JSON.parse(JSON.stringify(base));
    delete old.depth!.lineDeals;
    expect(F.lineDeals(old)).toEqual([]);
    expect(live(seat(old))).toEqual(live(seat(base)));
    expect(F.advanceLines(old)).toBe(old);
  });

  it.each([0, 2, 4])('serve a quem ainda monta o time, com %i no elenco', (have) => {
    const few: FmCareerState = { ...base, clubs: base.clubs.map((c) => (c.id === base.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter).slice(0, have) } : c)) };
    const s = talk(pay(seat(few)));
    const deal = live(s);
    const look = F.previewLine(s, deal.id)!;
    expect(look.problem).toBeNull();
    expect(look.outcome.benched.length).toBeLessThanOrEqual(have);
    if (!have) expect(look.outcome.exits).toEqual([]);
    const done = F.signLine(s, deal.id);
    expect(starters(done)).toHaveLength(5);
    const came = look.outcome.came;
    expect(came.every((p) => F.lineOrigin(done, p.id) === deal.clubName)).toBe(true);
    expect(F.cameTogether(done, came[0].id, came[1].id)).toBe(true);
    // Sem elenco, quatro também assinam; o quinto entra depois.
    const four = F.dropSeat(s, deal.id, deal.playerIds.find((id) => F.canDrop(deal, id) && !deal.duo?.includes(id))!);
    expect(F.signLineProblem(four, live(four))).toBeNull();
    expectHealthy(done);
    expectHealthy(advance(done, 2));
  });

  it('a química vem com quem já jogava junto: cinco alta, três parcial, um por um baixa', () => {
    const five = F.lineOf(clubOf(base, live(paid).clubId)).map((p, i) => ({ ...p, nationality: `N${i}` }));
    const from = (n: number) => F.startingChemistry(five, (a, b) => five.indexOf(a) < n && five.indexOf(b) < n);
    expect([5, 4, 3, 2, 0].map(from)).toEqual([78, 66, 57, 51, 48]);
    // Cinco avulsos do mesmo país ainda começam atrás da line pronta.
    expect(F.startingChemistry(five.map((p) => ({ ...p, nationality: 'BR' })), () => false)).toBeLessThan(from(4));
  });

  it('os pares que chegam guardam a afinidade, e a tela mostra a química juntos, um por um e com um a menos', () => {
    const s = talk(paid);
    const deal = live(s);
    const { came, bond, chemistry } = F.previewLine(s, deal.id)!.outcome;
    expect(came).toHaveLength(5);
    expect(bond.whole).toBeGreaterThan(bond.short!);
    expect(bond.short!).toBeGreaterThan(bond.solo);
    expect(chemistry[1]).toBe(bond.whole);
    expect(F.lineBond(base, deal.clubId, deal.playerIds)).toEqual(bond);
    expect(F.lineBond(base, deal.clubId, deal.playerIds.slice(0, 3)).short).toBeNull();
    const done = F.signLine(s, deal.id);
    for (const a of came) for (const b of came) if (a.id !== b.id) expect(F.getPairChemistry(done, a, b).affinity).toBeGreaterThanOrEqual(62);
  });

  it('a line pronta custa mais que a soma dos nomes, em qualquer clube; só oferta deles sai por menos', () => {
    for (const c of base.clubs.filter((x) => x.id !== base.userClubId && F.lineOf(x).length === 5)) {
      const ids = F.lineOf(c).map((p) => p.id);
      for (const pack of [ids, ids.slice(0, 3)]) { const q = F.quoteLine(base, c, pack); expect(q.limitK).toBeGreaterThan(q.sumK); }
      const rush = F.quoteLine(base, c, ids, 'RELAMPAGO');
      expect(rush.limitK).toBeLessThanOrEqual(F.quoteLine(base, c, ids).limitK);
    }
  });

  it('o Mercado só lista line que a diretoria aprovaria pagar', () => {
    const s = rich(base, 1500);
    const list = F.linesInReach(s, 20);
    expect(list.length).toBeGreaterThan(0);
    for (const { club, quote } of list) expect(quote.range[1] + F.lineOf(club).reduce((n, p) => n + p.salaryK, 0)).toBeLessThan(1500);
  });

  it('outro clube na briga leva a line se a gente sair', () => {
    const s = seat(base);
    const deal = live(s);
    const buyer = s.clubs.find((c) => c.id !== deal.clubId && c.id !== s.userClubId && !c.players.some((p) => p.loan))!;
    const raced = patch(s, { lineDeals: [{ ...deal, round: 1, rival: { clubId: buyer.id, name: buyer.name, bidK: 50 } }] });
    const out = F.leaveLine(raced, deal.id);
    expect(F.findLineDeal(out, deal.id)!.status).toBe('RIVAL');
    expect(deal.playerIds.every((id) => clubOf(out, buyer.id).players.some((p) => p.id === id))).toBe(true);
    expect(world(out)).toBeCloseTo(world(raced));
    expectHealthy(out);
  });
});

describe('o que chega sozinho', () => {
  /** Terças-feiras de vários clubes, até aparecer o que se procura. */
  function hunt(found: (s: FmCareerState) => FmCareerState | null): FmCareerState {
    for (const place of [12, 20, 28]) for (let i = 0, s = advance(quiet(patron(career(ranked(place)))), 5); i < 40; i++, s = quiet(patron(advance(s)))) {
      const hit = found({ ...s, diary: { ...F.getDiary(s), day: 1 } });
      if (hit) return hit;
    }
    throw new Error('não apareceu');
  }

  it.each(['CRISE', 'RELAMPAGO'] as const)('%s: o clube oferece, o preço já vem na mesa e dá para fechar ou ignorar', (origin) => {
    const s = hunt((x) => { const next = F.rollLines(x); return F.openLineDeal(next)?.origin === origin ? next : null; });
    const deal = live(s);
    expect(F.getDiary(s).events.some((e) => e.ref.kind === 'LINE' && e.ref.sourceId === deal.id)).toBe(true);
    expect(live(F.acceptLineCounter(s, deal.id)).stage).toBe('JOGADORES');
    expect(F.leaveCost(deal).sour).toBe(false);
    expect(F.leaveLine(s, deal.id).clubs).toEqual(s.clubs);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('proposta mandada pode vazar ou atrair outro clube, e o preço reage', () => {
    const seen = new Set<string>();
    for (const club of base.clubs.filter((c) => !F.lineBlocker(base, c.id))) {
      const start = F.openLine(base, club.id);
      const sent = F.sendLineTerms(start, live(start).id, { ...F.NO_LINE_TERMS, cashK: Math.round(live(start).limitK * 0.93) });
      const after = F.advanceLines({ ...sent, diary: { ...F.getDiary(sent), day: (F.getDiary(sent).day + 1) as ReturnType<typeof F.getDiary>['day'] } });
      const deal = F.openLineDeal(after);
      if (!deal || F.openLineDeal(sent)!.heldSince !== undefined) continue;
      if (deal.rival) { seen.add('RIVAL'); expect(deal.limitK).toBeGreaterThan(deal.rival.bidK); }
      if (deal.leaked) { seen.add('VAZA'); expect(deal.limitK).toBeGreaterThan(live(sent).limitK); }
      if (seen.size === 2) break;
    }
    expect([...seen].sort()).toEqual(['RIVAL', 'VAZA']);
  });

  it('com menos caixa que o pedido, a proposta abre com o resto em parcelas', () => {
    const start = seat(base);
    const s = F.sendLineTerms(start, live(start).id, { ...F.NO_LINE_TERMS, cashK: Math.round(live(start).limitK * 0.93) });
    const cash = live(s).counter!.cashK - 20;
    const draft = F.lineDraft(rich(s, cash), live(s));
    expect(draft.cashK).toBe(cash);
    expect(draft.laterK).toBeGreaterThan(0);
    expect(F.lineTermsProblem(rich(s, cash), live(s), draft)).toBeNull();
  });
});

describe('a nossa line na mira', () => {
  /** Quem tem um time melhor que o de um clube com caixa. */
  const wanted = (() => {
    for (let place = 2; place < 40; place++) {
      const s = atDesk(quiet(patron(career(ranked(place)))));
      const next = F.offerForOurs({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? c : { ...c, balanceK: c.balanceK + 20000 })) });
      if (F.openLineDeal(next)?.side === 'VENDA') return next;
    }
    throw new Error('ninguém procurou');
  })();
  const deal = live(wanted);

  it.each(['LINE', 'CORE'] as const)('vende (%s) e os dois lados seguem com cinco', (scope) => {
    const sale = F.previewLineSale(wanted, deal.id, scope)!;
    const done = F.sellOurLine(wanted, deal.id, scope);
    expectHealthy(done);
    expect(sale.out).toHaveLength(scope === 'LINE' ? 5 : 3);
    expect(F.getUserClub(done).balanceK - F.getUserClub(wanted).balanceK).toBe(sale.cashK);
    expect(world(done)).toBeCloseTo(world(wanted));
    expect(sale.out.every((p) => clubOf(done, deal.clubId).players.some((x) => x.id === p.id))).toBe(true);
    expectHealthy(advance(done, 4));
  });

  it('recusar mantém o time e o vestiário reage', () => {
    const no = F.refuseLineOffer(wanted, deal.id);
    expect(F.getUserClub(no).players.map((p) => p.id)).toEqual(F.getUserClub(wanted).players.map((p) => p.id));
    expect(starters(no).some((p, i) => p.morale !== starters(wanted)[i].morale)).toBe(true);
    expect(F.openLineDeal(no)).toBeUndefined();
  });

  it('pedir mais só vale uma vez', () => {
    const more = F.askMoreForOurs(wanted, deal.id);
    expect(more).not.toBe(wanted);
    expect(F.askMoreForOurs(more, deal.id)).toBe(more);
  });
});

describe('org sem time compra uma line inteira', () => {
  const back = (org: string) => F.createFmCareer('', { dormantOrg: org, matchSalt: 'a' });
  /** Fecha pelo que o clube e os jogadores pedem, sem dinheiro de fora. */
  function buy(s: FmCareerState, clubId: string): { ready: FmCareerState; done: FmCareerState } {
    let next = F.openLine(s, clubId);
    const { id } = live(next);
    for (let i = 0; i < 3 && live(next).stage === 'CLUBE'; i++) next = live(next).counter && i ? F.acceptLineCounter(next, id) : F.sendLineTerms(next, id, F.lineDraft(next, live(next)));
    for (let i = 0; i < 4; i++) for (const x of F.openLineDeal(next)?.seats ?? []) {
      if (x.status !== 'FALTA') continue;
      next = x.counter ? F.acceptSeatCounter(next, id, x.playerId) : F.sendSeatTerms(next, id, x.playerId, F.draftSeat(next, live(next), F.findPlayer(next, x.playerId)!.player));
    }
    return { ready: next, done: F.signLine(next, id) };
  }

  it('a SK traz a Astralis com os donos pagando parte, e a meta sobe', () => {
    const s = back('skgaming');
    const astralis = s.clubs.find((c) => c.name === 'Astralis')!;
    const { ready, done } = buy(s, astralis.id);
    const { outcome, problem } = F.previewLine(ready, live(ready).id)!;
    expect(problem).toBeNull();
    expect(outcome.ownersK).toBeGreaterThan(0);
    expect(outcome.ownersK).toBeLessThanOrEqual(1300);
    expect(F.getUserClub(done).players.length).toBeGreaterThanOrEqual(4);
    // Fechar os cinco também paga a meta do conselho.
    const [goal] = ready.boardroom.goals;
    expect(F.getUserClub(done).balanceK).toBe(outcome.balanceK[1] + goal.rewardK);
    expect(done.chemistry).toBeGreaterThanOrEqual(64);
    expect(F.chemOf(done).log.some((n) => n.why === 'CHEGADA' && n.by > 0)).toBe(true);
    // O pacote é uma notícia só, sem "primeiro dos cinco" para quem chegou junto.
    expect(done.rebuild!.signed).toHaveLength(F.getUserClub(done).players.length);
    expect(done.hltv.articles.length - ready.hltv.articles.length).toBeLessThanOrEqual(3);
    expect(F.askedRank(done.rebuild!)).toBeLessThan(F.askedRank(s.rebuild!));
    expectHealthy(advance(done, 4));
  });

  it('toda org alcança alguma line, e o topo do ranking não desce', () => {
    for (const s of [...['skgaming', 'gambit', 'ence', 'avangar'].map(back)]) {
      expect(F.linesInReach(s).length).toBeGreaterThan(0);
      expect(F.lineBlocker(s, s.clubs.find((c) => c.vrsRank === 1)!.id)).toBe('LONGE');
    }
  });

  it('time que já existe não recebe aporte, nem quem leva só o núcleo', () => {
    expect(F.lineBackingK(base, { playerIds: ['a', 'b', 'c', 'd', 'e'] })).toBe(0);
    expect(F.lineBackingK(back('skgaming'), { playerIds: ['a', 'b', 'c'] })).toBe(0);
  });
});
