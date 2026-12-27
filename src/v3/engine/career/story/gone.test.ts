// Alguém da conversa sai do clube antes da resposta: a carta fecha dizendo quem, e a semana vira.
import { describe, expect, it } from 'vitest';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { career, expectHealthy, pass, patch, setPlayers, stage, starters } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import type { ArcKind } from '../types.ts';
import { ARCS } from './scenes.ts';

const letter = (s: FmCareerState) => s.inbox.find((m) => m.story?.arcId === 'arco')!;
const has = (s: FmCareerState, id: string) => F.getUserClub(s).players.some((p) => p.id === id);
const buyerFor = (s: FmCareerState, p: RealPlayer) => F.interestedClubs(s, s.userClubId, p, 100, 9).find((c) => c.id !== s.nextOpponentId)!;
const offered = (s: FmCareerState, p: RealPlayer) => F.openSaleOffer(s, { playerId: p.id, buyerId: buyerFor(s, p).id, priceK: 100 });
/** Dias até virar a semana, sem responder a ninguém. */
function closeWeek(s: FmCareerState): FmCareerState {
  const week = F.absWeek(s);
  let next = s;
  while (F.absWeek(next) === week) next = pass(next);
  expect(F.absWeek(next)).toBe(week + 1);
  return next;
}

/** Tudo que tira alguém do elenco. `now` = a carta fecha na hora; sem ele, ela fecha com a semana. */
const EXITS: { name: string; now?: true; before?: (s: FmCareerState, p: RealPlayer) => FmCareerState; go: (s: FmCareerState, p: RealPlayer) => FmCareerState }[] = [
  { name: 'proposta aceita', now: true, go: (s, p) => { const o = offered(s, p); return F.resolveDecision(o, F.pendingSale(o)!.id, 'ACCEPT').state; } },
  { name: 'venda fechada na mesa', now: true, go: (s, p) => {
    const o = offered(s, p);
    const talk = F.openSaleTable(o, F.pendingSale(o)!.id);
    const [{ id }] = F.getDepth(talk).tables;
    return F.closeSaleTable(F.acceptCounter(talk, id), id);
  } },
  { name: 'troca por outro jogador', now: true, go: (s, p) => {
    const seller = s.clubs.find((c) => c.id !== s.userClubId && F.openTable(s, c.players[0].id, 'COMPRA') !== s)!;
    const talk = F.openTable(s, seller.players[0].id, 'COMPRA');
    const [table, ...rest] = F.getDepth(talk).tables;
    const agreed = patch(talk, { tables: [{ ...table, stage: 'JOGADOR', status: 'ACORDO', club: { ...table.club, cashK: 1, swapId: p.id }, player: { ...table.player, salaryK: 5, months: 24 } }, ...rest] });
    return F.signTable(agreed, table.id);
  } },
  { name: 'fim do empréstimo', before: (s, p) => setPlayers(s, (x) => (x.id === p.id ? { loan: { ownerClubId: 'mouz', weeksLeft: 1 } } : {})), go: closeWeek },
  { name: 'rescisão, como em qualquer saída fora da mesa', go: (s, p) => ({
    ...s, freeAgents: [...s.freeAgents, { ...p, clubId: 'free-agent', isStarter: false }],
    clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((x) => x.id !== p.id).map((x, i, all) => ({ ...x, isStarter: x.isStarter || (p.isStarter && i === all.findIndex((y) => !y.isStarter)) })) } : c)),
  }) },
];

/** As cenas sobre duas pessoas, lidas do roteiro. */
const PAIRS = (Object.keys(ARCS) as ArcKind[]).flatMap((kind) => Object.entries(ARCS[kind].scenes).filter(([, x]) => x.pair).map(([scene]) => [kind, scene] as const));

describe('alguém da conversa vai embora', () => {
  const s0 = career();
  const bench = F.getUserClub(s0).players.find((p) => !p.isStarter)!;
  const rival = starters(s0).find((p) => p.role === bench.role) ?? starters(s0)[0];

  it('nenhuma cena quebra sem o outro lado', () => {
    expect(PAIRS).toEqual([['VAGA', 'ABRE'], ['VAGA', 'PROVA'], ['BRIGA', 'ABRE'], ['BRIGA', 'ULTIMATO'], ['TRETA', 'ABRE'], ['MESTRE', 'ABRE']]);
    for (const kind of Object.keys(ARCS) as ArcKind[]) for (const [scene, spec] of Object.entries(ARCS[kind].scenes)) {
      const s = stage(s0, kind, scene, kind === 'META' ? '' : rival.id);
      const arc = F.getDepth(s).arcs[0];
      expect([kind, scene, Object.keys(spec.choices({ state: s, arc: { ...arc, otherId: 'saiu' }, self: rival })).length > 0]).toEqual([kind, scene, true]);
    }
  });

  it.each(PAIRS.flatMap(([kind, scene]) => EXITS.flatMap((exit) => (['OTHER', 'SELF'] as const).map((who) => [kind, scene, who, exit.name, exit] as const))))('%s.%s, sai %s: %s', (kind, scene, who, _name, exit) => {
    const [self, other] = kind === 'VAGA' ? [bench, rival] : [rival, starters(s0).find((p) => p.id !== rival.id)!];
    const gone = who === 'SELF' ? self : other;
    const ready = exit.before ? exit.before(s0, gone) : s0;
    const s = stage(ready, kind, scene, self.id, other.id);
    expect(F.storyOptions(s, letter(s)).length).toBeGreaterThan(1);
    const left = exit.go(s, gone);
    expect(has(left, gone.id)).toBe(false);
    if (exit.now) expect(letter(left)).toMatchObject({ answered: true, story: { gone: who } });
    expect([F.storyOptions(left, letter(left)), F.storyGone(left, letter(left))]).toEqual([[], who]);
    expect(F.answerInboxMessage(left, letter(left).id, letter(left).choices[0].id)).toBe(left);
    const later = F.absWeek(left) > F.absWeek(s) ? left : closeWeek(left);
    expect(letter(later)).toMatchObject({ answered: true, story: { gone: who } });
    expect(letter(later).story!.reply).toBeUndefined();
    expect(F.getDepth(later).arcs.find((a) => a.id === 'arco')).toMatchObject({ status: 'FIM', scene: null });
    expectHealthy(closeWeek(later));
  });

  it.each([['VAGA', 'PROVA'], ['BRIGA', 'ULTIMATO']] as const)('%s.%s: a escalação resolveu antes da resposta', (kind, scene) => {
    const [self, other] = kind === 'VAGA' ? [bench, rival] : [rival, starters(s0).find((p) => p.id !== rival.id)!];
    const s = stage(s0, kind, scene, self.id, other.id);
    const [up, down] = kind === 'VAGA' ? [self, other] : [bench, other];
    const moved = setPlayers(s, (p) => (p.id === up.id ? { isStarter: true } : p.id === down.id ? { isStarter: false } : {}));
    expect([F.storyGone(moved, letter(moved)), F.storyOptions(moved, letter(moved))]).toEqual(['LINEUP', []]);
    // Voltou atrás no mesmo dia: a pergunta ainda vale.
    expect(F.storyOptions({ ...moved, clubs: s.clubs }, letter(moved)).length).toBeGreaterThan(1);
    const bonds = [self, other].map((p) => F.bondOf(s, p.id));
    const next = pass(moved);
    expect(letter(next)).toMatchObject({ answered: true, story: { gone: 'LINEUP' } });
    expect([letter(next).story!.reply, [self, other].map((p) => F.bondOf(next, p.id))]).toEqual([undefined, bonds]);
    expectHealthy(closeWeek(next));
  });

  it('carta de save antigo, de quem já saiu e sem história atrás, para de pedir resposta', () => {
    const s = stage(s0, 'VAGA', 'PROVA', bench.id, rival.id);
    const left = EXITS.at(-1)!.go(s, bench);
    const old = JSON.parse(JSON.stringify(patch({ ...left, inbox: s.inbox }, { arcs: F.getDepth(s).arcs.map((a) => ({ ...a, status: 'FIM' as const, scene: null, asked: undefined })) })));
    expect(letter(old)).toMatchObject({ choices: [{}, {}, {}] });
    expect(letter(pass(old))).toMatchObject({ answered: true, story: { gone: 'SELF' } });
  });

  it('proposta combinada para segunda de quem ficou sem contrato no domingo: a carta conta por quê', () => {
    const s = stage(s0, 'VAGA', 'PROVA', bench.id, rival.id);
    const waiting = patch(EXITS.at(-1)!.go(s, bench), { comingOffers: [{ playerId: bench.id, buyerId: buyerFor(s0, bench).id, priceK: 100 }] });
    const monday = F.openComingOffer({ ...waiting, diary: { ...F.getDiary(waiting), day: 0 } });
    expect(F.getDepth(monday).comingOffers).toEqual([]);
    expect(monday.inbox[0]).toMatchObject({ subject: `A proposta por ${bench.nick} caiu`, body: 'O contrato acabou.' });
  });

  it('save preso por esta carta volta a andar', () => {
    const s = stage(s0, 'VAGA', 'PROVA', bench.id, rival.id);
    // Como a versão anterior deixava: a venda feita, a carta aberta.
    const stuck = { ...EXITS.at(-1)!.go(s, rival), inbox: s.inbox };
    expect(letter(stuck).answered).toBeFalsy();
    expect(letter(closeWeek(JSON.parse(JSON.stringify(stuck)))).story!.gone).toBe('OTHER');
  });

  it('reconciliação com quem já saiu termina sem carta', () => {
    const [self, other] = starters(s0);
    const s = stage(s0, 'BRIGA', 'ABRE', self.id, other.id);
    const due = patch(s, { arcs: F.getDepth(s).arcs.map((a) => ({ ...a, asked: undefined, scene: null, ending: 'DUPLA', dueAbsWeek: F.absWeek(s) + 1 })) });
    const later = closeWeek(EXITS[0].go(due, other));
    expect(F.getDepth(later).arcs.find((a) => a.id === 'arco')!.status).toBe('FIM');
    expect(later.inbox.filter((m) => m.story?.end)).toEqual([]);
  });
});
