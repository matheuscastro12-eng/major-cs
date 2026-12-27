// Mercado entre dois técnicos: lances fechados, multa e troca. O que se mede é dinheiro e jogador nunca em dois lugares.
import { describe, expect, test } from 'vitest';
import { getUserClub } from './testKit.ts';
import { talkLock } from '../depth/window.ts';
import { transferAskK, transferBlocker } from '../market.ts';
import { completeLineup } from '../market.ts';
import { acceptTrade, freeAskK, freeCashK, offerBlocker, raidPriceK, resolveMarket } from './offers.ts';
import type { OfferDraft, RoomOffer } from './offers.ts';
import { advanceRoomWeek, createRoom } from './turn.ts';
import { keepView, viewOf } from './state.ts';
import type { Room } from './state.ts';

/** Sala com caixa folgado e uma vaga no elenco dos dois. */
function richRoom(seed = 'mercado'): Room {
  let room = createRoom(seed, ['furia', 'mouz']);
  for (const seat of [0, 1]) {
    const v = viewOf(room, seat);
    room = keepView(room, seat, { ...v, clubs: v.clubs.map((c) => (c.id === v.userClubId ? { ...c, balanceK: 9000, players: c.players.slice(0, 6) } : c)), finances: { ...v.finances, balanceK: 9000 } });
  }
  return room;
}
const offer = (seat: number, draft: OfferDraft, id = `o${seat}`): RoomOffer => ({ ...draft, id, seat, week: 0, status: 'ABERTA' });
const cash = (room: Room, seat: number) => getUserClub(viewOf(room, seat)).balanceK;
const where = (room: Room, id: string) => [...room.world.clubs.filter((c) => c.players.some((p) => p.id === id)).map((c) => c.id), ...room.world.freeAgents.filter((p) => p.id === id).map(() => 'livre')];
const bidOn = (room: Room, seat: number, extraK = 0): OfferDraft => {
  for (const club of room.world.clubs) for (const player of club.players) {
    if (room.world.humanClubIds!.includes(club.id) || player.loan) continue;
    const askK = transferAskK(club, player);
    const free = [0, 1].every((s) => { const v = viewOf(room, s); return !transferBlocker(v, club, player, false) && !talkLock(v, 'COMPRA', club.id); });
    const draft: OfferDraft = { kind: 'LANCE', playerId: player.id, terms: { cashK: askK + extraK, salaryK: player.salaryK, months: 24 } };
    if (free && askK > 0 && askK < 2000 && !offerBlocker(room, [], seat, draft)) return draft;
  }
  throw new Error('nenhum alvo');
};

describe('lances fechados', () => {
  test('os dois querem o mesmo: leva a melhor proposta, e quem perdeu fica com o dinheiro', () => {
    const room = richRoom(), low = bidOn(room, 0), high = bidOn(room, 1, 200);
    expect(low.playerId).toBe(high.playerId);
    const { room: after, offers } = resolveMarket(room, [offer(0, low), offer(1, high)]);
    expect(offers.map((o) => o.status)).toEqual(['PERDEU', 'VENCEU']);
    expect(where(after, low.playerId!)).toEqual(['mouz']);
    expect(cash(after, 0)).toBe(9000);
    expect(cash(after, 1)).toBe(9000 - high.terms.cashK);
  });

  test('empate sai pela semente, não pela ordem em que chegaram', () => {
    const winners = new Set<number>();
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const room = richRoom(seed), bid = bidOn(room, 0), pair = [offer(0, bid), offer(1, bid)];
      const [one, two] = [pair, [...pair].reverse()].map((list) => resolveMarket(room, list).offers.find((o) => o.status === 'VENCEU')!.seat);
      expect(one).toBe(two);
      winners.add(one);
    }
    expect(winners.size).toBe(2);
  });

  test('o caixa reservado não paga dois lances', () => {
    const room = richRoom(), bid = bidOn(room, 0), all = { ...bid, terms: { ...bid.terms, cashK: 8900 } };
    expect(freeCashK(room, [offer(0, all)], 0)).toBe(100);
    const free = room.world.clubs.find((c) => c.id === 'mouz')!.players[0];
    expect(offerBlocker(room, [offer(0, all)], 0, { kind: 'MULTA', playerId: free.id, terms: { cashK: 5000, salaryK: free.salaryK, months: 24 } })).toBe('CAIXA');
  });

  test('agente livre: assina com quem pagou mais, uma vez só', () => {
    const room = richRoom(), views = [viewOf(room, 0), viewOf(room, 1)];
    const target = room.world.freeAgents[0];
    const ask = Math.max(...views.map((v) => freeAskK(v, target)));
    const draft = (salaryK: number): OfferDraft => ({ kind: 'LIVRE', playerId: target.id, terms: { cashK: 0, salaryK, months: 12 } });
    expect(offerBlocker(room, [], 0, draft(0))).toBe('SALARIO');
    const { room: after, offers } = resolveMarket(room, [offer(0, draft(ask + 5)), offer(1, draft(ask))]);
    expect(offers.map((o) => o.status)).toEqual(['VENCEU', 'PERDEU']);
    expect(where(after, target.id)).toEqual(['furia']);
  });
});

describe('entre amigos', () => {
  const raid = (room: Room) => {
    const star = room.world.clubs.find((c) => c.id === 'mouz')!.players[0];
    return { star, draft: { kind: 'MULTA', playerId: star.id, terms: { cashK: raidPriceK(viewOf(room, 1), star), salaryK: star.salaryK, months: 24 } } satisfies OfferDraft };
  };

  test('a multa passa o jogador e o dinheiro de um para o outro, e avisa quem perdeu', () => {
    const room = richRoom(), { star, draft } = raid(room), total = cash(room, 0) + cash(room, 1);
    if (draft.terms.cashK > 9000) throw new Error('multa cara demais para o teste');
    expect(offerBlocker(room, [], 0, draft)).toBeNull();
    const { room: after, offers } = resolveMarket(room, [offer(0, draft)]);
    expect(offers[0].status).toBe('VENCEU');
    expect(where(after, star.id)).toEqual(['furia']);
    expect(cash(after, 0) + cash(after, 1)).toBe(total);
    expect(viewOf(after, 1).inbox[0].subject).toContain(star.nick);
    // Uma multa por vez, e quem chegou agora não sai na semana seguinte.
    expect(offerBlocker(after, offers, 0, { ...draft, playerId: after.world.clubs.find((c) => c.id === 'mouz')!.players[0].id })).not.toBeNull();
  });

  test('renovar a tempo segura o jogador', () => {
    const room = richRoom(), { star, draft } = raid(room), v = viewOf(room, 1);
    const held = keepView(room, 1, { ...v, clubs: v.clubs.map((c) => (c.id === 'mouz' ? { ...c, players: c.players.map((p) => (p.id === star.id ? { ...p, buyoutK: p.buyoutK * 2 } : p)) } : c)) });
    const { room: after, offers } = resolveMarket(held, [offer(0, draft)]);
    expect(offers[0]).toMatchObject({ status: 'CAIU', note: 'SEGUROU' });
    expect(where(after, star.id)).toEqual(['mouz']);
    expect(cash(after, 0)).toBe(9000);
  });

  test('troca aceita: os dois lados mudam juntos e a semana segue', () => {
    const room = richRoom(), [ours, theirs] = ['furia', 'mouz'].map((id) => room.world.clubs.find((c) => c.id === id)!.players[1]);
    const deal = offer(0, { kind: 'TROCA', playerId: null, terms: { cashK: 300, salaryK: 0, months: 0, giveIds: [ours.id], wantIds: [theirs.id] } });
    const done = acceptTrade(room, [deal], deal);
    if ('refusal' in done) throw new Error(done.refusal);
    expect([where(done.room, ours.id), where(done.room, theirs.id)]).toEqual([['mouz'], ['furia']]);
    expect([cash(done.room, 0), cash(done.room, 1)]).toEqual([8700, 9300]);
    for (const seat of [0, 1]) expect(getUserClub(completeLineup(viewOf(done.room, seat))).players.filter((p) => p.isStarter)).toHaveLength(5);
    expect(advanceRoomWeek(done.room).room.world.week).toBe(2);
  });

  test('troca de quem não está no elenco, ou sem caixa, não anda', () => {
    const room = richRoom(), theirs = room.world.clubs.find((c) => c.id === 'mouz')!.players[1];
    const base = { salaryK: 0, months: 0, giveIds: ['ninguem'], wantIds: [theirs.id] };
    expect(offerBlocker(room, [], 0, { kind: 'TROCA', playerId: null, terms: { ...base, cashK: 0 } })).toBe('JOGADOR');
    expect(offerBlocker(room, [], 0, { kind: 'TROCA', playerId: null, terms: { ...base, giveIds: [], cashK: 99999 } })).toBe('CAIXA');
  });
});
