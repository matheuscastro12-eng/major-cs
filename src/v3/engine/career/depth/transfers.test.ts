import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState, MarketMove } from '../fmCareer.ts';
import { SEASON_CALENDAR } from '../../../data/tournaments.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { advance, career, expectHealthy, patch } from './testKit.ts';

const owner = (s: FmCareerState, id: string) => s.clubs.find((c) => c.players.some((p) => p.id === id))?.id ?? (s.freeAgents.some((p) => p.id === id) ? 'free-agent' : null);

describe('janela do circuito', () => {
  it('trava do corte ao fim do Major, com reta final antes', () => {
    for (const { week, cutFor, tournaments } of SEASON_CALENDAR) {
      const { phase, weeks } = F.getMarketWindow(week);
      if (cutFor) expect([week, phase, weeks]).toEqual([week, 'RETA_FINAL', 1]);
      if (tournaments.some((t) => t.kind === 'MAJOR')) expect([week, phase]).toEqual([week, 'TRAVADA']);
      expect(weeks).toBeGreaterThan(0);
    }
    expect(F.getMarketWindow(1)).toEqual({ phase: 'ABERTA', weeks: 6 });
  });
});

describe('mundo que se mexe', () => {
  // Uma temporada inteira, semana a semana, sem o usuário tocar no mercado.
  const start = career('mibr');
  const weeks: FmCareerState[] = [start];
  for (let i = 0; i < 30; i++) weeks.push(advance(weeks[i]));
  const last = weeks[30];
  const seen = new Map<string, MarketMove>();
  for (const s of weeks) for (const m of F.getDepth(s).moves) seen.set(m.id, m);
  const closed = [...seen.values()].filter((m) => m.status === 'FECHADO');

  it('todo mês tem clube contratando de clube, sem virar feira', () => {
    for (let month = 0; month < 7; month++) {
      expect([month, closed.some((m) => m.dueAbsWeek > 1 + month * 4 && m.dueAbsWeek <= 5 + month * 4)]).toEqual([month, true]);
    }
    expect(closed.length).toBeGreaterThan(15);
    expect(closed.length).toBeLessThan(70);
    expect(closed.some((m) => m.fromClubId !== 'free-agent' && m.back)).toBe(true);
    expect(closed.some((m) => m.fromClubId === 'free-agent')).toBe(true);
  });

  it('o rumor vem antes do fato, e o fato é verdade no elenco', () => {
    weeks.forEach((s, i) => {
      for (const m of F.getDepth(s).moves.filter((x) => x.status === 'FECHADO' && x.dueAbsWeek === F.absWeek(s))) {
        expect(m.openedAbsWeek).toBeLessThan(m.dueAbsWeek);
        expect(F.getDepth(weeks[i - 1]).moves.find((x) => x.id === m.id)?.status).toBe('RUMOR');
        expect([owner(weeks[i - 1], m.playerId), owner(s, m.playerId)]).toEqual([m.fromClubId, m.toClubId]);
        if (m.back) expect(owner(s, m.outId)).toBe(m.fromClubId);
      }
    });
    // A imprensa dá o preço que saiu do caixa, e a vaga que ela conta é a que existe no quinteto.
    const told = weeks.flatMap((s) => s.hltv.articles.flatMap((a) => (a.fact?.kind === 'NEGOCIO' && !a.fact.rumor && !a.date && a.week === s.week ? [{ s, a, fact: a.fact }] : [])));
    expect(told.length).toBeGreaterThan(5);
    for (const { s, a, fact } of told) {
      const move = closed.find((m) => m.playerId === fact.playerId && m.dueAbsWeek === F.absWeek(s))!;
      expect([fact.from ?? 'free-agent', fact.to, fact.priceK]).toEqual([move.fromClubId, move.toClubId, move.priceK]);
      const starts = s.clubs.find((c) => c.id === fact.to)!.players.find((p) => p.id === fact.playerId)!.isStarter;
      expect([move.playerNick, a.trust, a.tale!.w.out]).toEqual([move.playerNick, 'OFICIAL', starts ? move.outNick : undefined]);
    }
  });

  it('quem acabou de chegar tem tempo de casa: em oito semanas não é vendido nem vira moeda de troca', () => {
    const rushed = closed.flatMap((came) => [...seen.values()].filter((m) => m.openedAbsWeek >= came.dueAbsWeek && m.openedAbsWeek < came.dueAbsWeek + 8
      && (m.playerId === came.playerId || (m.outId === came.playerId && m.toClubId === came.toClubId))));
    expect(rushed.map((m) => `${m.playerNick}: ${m.fromName} → ${m.toName}, no lugar de ${m.outNick}`)).toEqual([]);
  });

  it('na trava ninguém vende titular, e ninguém mexe no elenco do usuário', () => {
    for (const m of seen.values()) {
      const week = ((m.openedAbsWeek - 1) % 26) + 1;
      if (F.getMarketWindow(week).phase === 'TRAVADA') expect(['SEM_ESPACO', 'LIVRE', 'APOSTA', 'FORA_DOS_PLANOS']).toContain(m.reason);
      expect([m.fromClubId, m.toClubId]).not.toContain(start.userClubId);
    }
  });

  it('elencos, caixa e nível do circuito continuam sãos', () => {
    expectHealthy(last);
    for (const c of last.clubs) {
      expect(c.players.length).toBeLessThanOrEqual(8);
      expect([c.id, c.balanceK >= 0]).toEqual([c.id, true]);
    }
    expect(last.freeAgents.length).toBeLessThanOrEqual(45);
    const level = (s: FmCareerState) => s.clubs.reduce((n, c) => n + c.players.filter((p) => p.isStarter).reduce((k, p) => k + p.overall, 0) / 5, 0) / s.clubs.length;
    expect(Math.abs(level(last) - level(start))).toBeLessThan(2.5);
  });

  it('a mesma carreira tem os mesmos rumores', () => {
    expect(F.getDepth(advance(career('mibr'), 6)).moves).toEqual(F.getDepth(weeks[6]).moves);
  });

  it('dinheiro só troca de mão, e o rival que perdeu a vaga assume o lugar do outro lado', () => {
    const move = weeks.flatMap((s) => F.activeRumors(s).map((m) => ({ s, m }))).find(({ m }) => m.back)!;
    const after = F.closeMove(move.s, move.m);
    const total = (s: FmCareerState) => s.clubs.reduce((n, c) => n + c.balanceK, 0);
    expect(total(after)).toBe(total(move.s));
    expect(after.clubs.find((c) => c.id === move.m.fromClubId)!.players.find((p) => p.id === move.m.outId)!.isStarter).toBe(true);
    expectHealthy(after);
  });

  it('jogador que já saiu derruba o rumor sem mexer em nada', () => {
    const s = weeks.find((x) => F.activeRumors(x).some((m) => m.fromClubId !== 'free-agent'))!;
    const move = F.activeRumors(s).find((m) => m.fromClubId !== 'free-agent')!;
    const player = s.clubs.find((c) => c.id === move.fromClubId)!.players.find((p) => p.id === move.playerId)!;
    const gone = { ...s, clubs: s.clubs.map((c) => (c.id === move.fromClubId ? { ...c, players: c.players.filter((p) => p.id !== player.id) } : c)) };
    const after = F.closeMove(gone, move);
    expect(F.getDepth(after).moves.find((m) => m.id === move.id)!.status).toBe('MELOU');
    expect(after.clubs).toBe(gone.clubs);
  });
});

describe('quem conversa com a gente', () => {
  const FULL = 40;
  const weight = (p: RealPlayer) => p.overall + p.potential - p.age;
  const base = career('mibr');
  // Lista de livres no limite: o próximo que chegar tira o mais fraco dela.
  const full: FmCareerState = { ...base, freeAgents: Array.from({ length: FULL }, (_, i) => ({ ...base.freeAgents[i % base.freeAgents.length], id: `livre-${i}`, nick: `livre${i}` })) };
  const [weakest] = [...full.freeAgents].sort((a, b) => weight(a) - weight(b));
  const rivals = full.clubs.filter((c) => c.id !== full.userClubId);
  const buyer = rivals.find((c) => c.players.length >= 6)!;
  const seller = rivals.find((c) => c.id !== buyer.id && c.players.length >= 6)!;
  const target = seller.players.find((p) => p.isStarter)!;
  const out = buyer.players.find((p) => p.isStarter)!;
  const move: MarketMove = {
    id: 'mov-x', playerId: target.id, playerNick: target.nick, fromClubId: seller.id, fromName: seller.name, toClubId: buyer.id, toName: buyer.name, priceK: 0, outId: out.id, outNick: out.nick,
    back: false, reason: 'REFORCO', openedAbsWeek: 1, dueAbsWeek: 1, status: 'RUMOR',
  };
  /** O comprador fica com gente demais e solta alguém. */
  const close = (s: FmCareerState) => F.closeMove(patch(s, { moves: [move] }), move);
  const free = (s: FmCareerState, id: string) => s.freeAgents.some((p) => p.id === id);

  it('o circuito cheio esquece o livre mais fraco, menos quem está à mesa ou em teste', () => {
    expect(F.tableBlocker(full, 'LIVRE', weakest.id)).toBeNull();
    expect([close(full).freeAgents.length, free(close(full), weakest.id)]).toEqual([FULL, false]);
    const talking = F.openTable(full, weakest.id);
    const [table] = F.openTables(talking);
    const later = close(talking);
    expect([later.freeAgents.length, free(later, weakest.id), !!F.getTableView(later, table.id)]).toEqual([FULL, true, true]);
    const testing = close(F.startPlayerTrial(full, weakest.id));
    expect([testing.freeAgents.length, free(testing, weakest.id), F.getDepth(testing).trials.length]).toEqual([FULL, true, 1]);
    // Conversa encerrada: ele volta a valer como os outros.
    expect(free(close(F.leaveTable(talking, table.id)), weakest.id)).toBe(F.findTable(F.leaveTable(talking, table.id), table.id)!.status === 'LIGAM');
  });

  it('rival não solta o reserva por quem estamos negociando', () => {
    const released = buyer.players.find((p) => !close(full).clubs.find((c) => c.id === buyer.id)!.players.some((x) => x.id === p.id))!;
    expect(free(close(full), released.id)).toBe(true);
    const talking = F.openTable(full, released.id, 'COMPRA');
    expect(F.openTables(talking)).toHaveLength(1);
    expect(owner(close(talking), released.id)).toBe(buyer.id);
  });

  it('save antigo com a mesa de quem já sumiu: a conversa acaba no dia seguinte', () => {
    const talking = F.openTable(full, weakest.id);
    const [{ id }] = F.openTables(talking);
    const old = { ...talking, freeAgents: talking.freeAgents.filter((p) => p.id !== weakest.id) };
    expect(F.openTables(old)).toHaveLength(1);
    const next = F.advanceTables(old);
    expect([F.findTable(next, id)!.status, F.openTables(next).length]).toEqual(['PERDIDA', 0]);
  });
});
