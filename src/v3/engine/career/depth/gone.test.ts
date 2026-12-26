// Quem sai do clube sem ninguém vender não continua ocupando a preparação, e a mesa de quem mudou de clube fecha na hora.
import { describe, expect, it } from 'vitest';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { absWeek } from '../shared.ts';
import { advance, atDesk, career, expectHealthy, pass, patch, quiet, setPlayers, starters } from './testKit.ts';

const s0 = quiet(atDesk(career('mibr')));
const who = starters(s0)[0];
/** Dois dias de treino individual, o plano de evolução e uma promessa. */
function tied(s: FmCareerState): FmCareerState {
  const { schedule } = F.getDepth(s);
  const blocks = schedule.blocks.map((b, i) => (i === 1 || i === 3 ? { kind: 'AIM_DM' as const, playerId: who.id } : b)) as typeof schedule.blocks;
  return F.makePlayerPromise(patch(s, { schedule: { ...schedule, active: true, blocks }, growPlans: [{ playerId: who.id, topic: 'MIRA', weeks: 30, done: 0, startedAbsWeek: absWeek(s) }] }), who.id, 'SEM_BANCO');
}
/** O plano da revisão tomou dois dias e guardou a semana de antes. */
const planned = (s: FmCareerState): FmCareerState =>
  ({ ...s, workPlan: { topic: 'OPENING', answer: 'DRILL', schedule: { days: [1, 3], blocks: F.getDepth(s).schedule.blocks } } as unknown as FmCareerState['workPlan'] });
const named = (s: FmCareerState) => [
  ...F.getDepth(s).schedule.blocks.map((b) => b.playerId), ...(s.workPlan?.schedule?.blocks ?? []).map((b) => b.playerId),
  ...(F.getDepth(s).growPlans ?? []).map((p) => p.playerId), ...F.getDepth(s).promises.filter((p) => p.status === 'ATIVA').map((p) => p.playerId),
].filter((id) => id === who.id).length;

describe('quem saiu sem ninguém vender', () => {
  it.each([
    ['o empréstimo acabou', { loan: { ownerClubId: 'furia', weeksLeft: 1 } }],
    ['o contrato acabou', { contractMonths: 1 }],
  ])('%s: agenda, plano e promessa voltam a ser do time', (_, change) => {
    let s = tied(setPlayers(s0, (p) => (p.id === who.id ? change : {})));
    expect(named(s)).toBe(4);
    for (let i = 0; i < 9 && F.getUserClub(s).players.some((p) => p.id === who.id); i++) s = advance(s);
    expect(F.getUserClub(s).players.some((p) => p.id === who.id)).toBe(false);
    expect(named(s)).toBe(0);
    expect(named(advance(s, 2))).toBe(0);
    expectHealthy(s);
  });

  it('rescindir limpa também a semana que o plano da revisão devolve', () => {
    expect(named(F.releasePlayer(planned(tied(s0)), who.id))).toBe(0);
  });

  it('quem ficou não perde nada, e o save que já carregava um resto se conserta na virada', () => {
    const s = planned(tied(s0));
    expect(F.forgetGone(s)).toBe(s);
    const left = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.id !== who.id) } : c)) };
    expect([named(left) > 0, named(F.forgetGone(left))]).toEqual([true, 0]);
  });
});

describe('a mesa de quem mudou de clube', () => {
  it('fecha e avisa mesmo com o mercado parado por um campeonato', () => {
    let s = s0;
    const target = s.clubs.filter((c) => c.id !== s.userClubId).flatMap((c) => c.players).find((p) => F.openTable(s, p.id) !== s)!;
    s = F.openTable(s, target.id);
    const [table] = F.getDepth(s).tables, buyer = s.clubs.find((c) => c.id !== s.userClubId && c.id !== target.clubId)!;
    // Até o dia em que a nossa mesa fecha.
    for (let i = 0; i < 40 && !F.deskLock(s); i++) s = pass(s);
    expect(F.deskLock(s)).not.toBeNull();
    const move = { id: 'm', playerId: target.id, playerNick: target.nick, fromClubId: target.clubId, fromName: 'A', toClubId: buyer.id, toName: buyer.name, priceK: 100, outId: '', outNick: '', status: 'FECHADO', dueAbsWeek: absWeek(s) + 1, openedAbsWeek: absWeek(s) };
    const open = patch(s, { tables: [{ ...table, openedDay: F.absDay(s), dueDay: F.absDay(s) + 5 }], moves: [move as never] });
    expect(F.findTable(F.advanceTables(open), table.id)!.status).toBe('ABERTA');
    const gone = { ...open, clubs: open.clubs.map((c) => ({ ...c, players: [...c.players.filter((p) => p.id !== target.id), ...(c.id === buyer.id ? [{ ...target, clubId: c.id }] : [])] })) };
    const next = F.advanceTables(gone);
    expect(F.findTable(next, table.id)!.status).toBe('PERDIDA');
    expect(next.inbox.length).toBe(gone.inbox.length + 1);
  });
});
