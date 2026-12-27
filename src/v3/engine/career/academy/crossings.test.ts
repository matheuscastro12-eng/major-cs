// Os sistemas da semana se cruzando: academy, treinos combinados, atividades e o entra e sai do elenco.
import { describe, expect, it } from 'vitest';
import { atDesk, career, patch, quiet, ranked, starters } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';
import type { TrainingBlock } from '../depth/types.ts';
import type { FmCareerState } from '../types.ts';

const s0 = quiet(atDesk(career(ranked(1))));
const bench = (s: FmCareerState) => F.getUserClub(s).players.filter((p) => !p.isStarter);
/** Sobe os dois melhores do academy: sobra banco para alguém sair. */
const deep = F.atAcademy(s0).slice(0, 2).reduce((s, p) => F.promoteAcademyProspect(s, p.id), s0);
/** O garoto mais em conta de outro academy, comprado com parte da revenda prometida. */
function bought(): { s: FmCareerState; id: string } {
  for (const { kid, askK } of F.academyTargets(s0)) {
    const { state, reply } = F.bidForKid(s0, kid.id, Math.round(askK * 1.3), 'PCT');
    if (reply === 'SIM') return { s: state, id: kid.id };
  }
  throw new Error('ninguém vendeu');
}

describe('a parte da revenda prometida pelo garoto comprado', () => {
  it('continua valendo depois da virada da semana e de ele subir', () => {
    const { s, id } = bought(), owed = F.getDepth(s).ties[id];
    expect(owed.sellOn!.pct).toBe(20);
    const later = F.pruneTies(s);
    expect(F.getDepth(later).ties[id]).toEqual(owed);
    const up = F.promoteAcademyProspect(later, id);
    expect(F.getDepth(up).ties[id]).toEqual(owed);
    const owner = up.clubs.find((c) => c.id === owed.sellOn!.clubId)!, sold = F.paySellOn(up, id, 'x', 100);
    expect(sold.finances.balanceK).toBe(up.finances.balanceK - 20);
    expect(sold.clubs.find((c) => c.id === owner.id)!.balanceK).toBe(owner.balanceK + 20);
  });
});

describe('subir e descer o mesmo garoto', () => {
  it('não melhora a moral nem repete a estreia', () => {
    const [p] = F.atAcademy(s0);
    let s = F.promoteAcademyProspect({ ...s0, academy: s0.academy.map((x) => ({ ...x, morale: 60 })) }, p.id);
    const mine = () => F.getUserClub(s).players.find((x) => x.id === p.id)!;
    expect(mine().morale).toBe(90);
    s = { ...s, clubs: s.clubs.map((c) => (c.id !== s.userClubId ? c : { ...c, players: c.players.map((x) => (x.id === p.id ? { ...x, morale: 40 } : x)) })), academies: { ...s.academies!, desk: { ...F.academyDesk(s), grads: { [p.id]: { nick: p.nick, abs: 1, debut: 1 } } } } };
    for (let i = 0; i < 3; i++) s = F.promoteAcademyProspect(F.sendToAcademy(s, p.id), p.id);
    expect(mine().morale).toBe(40);
    expect(F.academyDesk(s).grads[p.id].debut).toBe(1);
  });
});

describe('emprestar garoto do academy', () => {
  it('chama alguém no mesmo dia: sobram cinco para jogar', () => {
    const [p] = F.atAcademy(s0), [club] = F.loanDestinations(s0, p.id);
    const s = F.loanAcademyProspect(s0, p.id, club.id, 8);
    expect(F.getAcademyLoan(s, p.id)).toBeDefined();
    expect(F.atAcademy(s).length).toBeGreaterThanOrEqual(5);
  });
});

/** Um treino combinado na quarta, com quem quer que seja. */
function booked(s: FmCareerState, setup: object): FmCareerState {
  const { schedule } = F.getDepth(s), foe = s.clubs.find((c) => c.id !== s.userClubId && F.canScrimAgainst(s, c.id).ok)!;
  return patch(s, { schedule: { ...schedule, active: true, blocks: schedule.blocks.map((b, i) => (i === 2 ? { kind: 'SCRIM', mapId: 'de_mirage', opponentId: foe.id, scrim: { open: true, hour: 20, ...setup } } : b)) as typeof schedule.blocks } });
}

describe('quem sai no meio da semana', () => {
  const [out] = starters(deep), [sub] = bench(deep);
  it.each([
    ['a dupla', { aim: 'PAIR', pair: [out.id, starters(deep)[1].id] }],
    ['o reserva', { aim: 'BENCH', bench: { inId: sub.id, outId: out.id } }],
  ])('larga o treino marcado para %s, que segue pelo livro do mapa', (_, setup) => {
    const s = F.releasePlayer(booked(deep, setup), out.id);
    expect(F.getUserClub(s).players.some((p) => p.id === out.id)).toBe(false);
    expect(F.getDepth(s).schedule.blocks[2].scrim).toEqual({ aim: 'BOOK', open: true, hour: 20 });
  });

  it('sai da lista da atividade e da vitrine', () => {
    const ids = starters(deep).map((p) => p.id);
    const s = F.releasePlayer(F.listPlayer(F.planOuting(deep, 'churrasco', ids, 2), out.id), out.id);
    expect(F.weekOutings(s).plans[0].ids).toEqual(ids.slice(1));
    expect(F.isListed(s, out.id)).toBe(false);
  });
});

describe('quem sai por fim de contrato', () => {
  it('na virada, larga a multa, a âncora do mapa e o treino guardado para a segunda', () => {
    const [out] = starters(deep), depth = F.getDepth(deep), books = depth.playbooks;
    const map = Object.keys(books)[0] as keyof typeof books;
    const named = patch(deep, {
      clauses: { ...depth.clauses, [out.id]: { ...depth.clauses[out.id], releaseClauseK: 500 } },
      playbooks: { ...books, [map]: { ...books[map]!, ctAnchors: { A: out.id, B: null } } },
      schedule: { ...depth.schedule, back: [{ day: 1, block: { kind: 'AIM_DM', playerId: out.id } }] },
    });
    const gone = F.forgetGone({ ...named, clubs: named.clubs.map((c) => (c.id !== named.userClubId ? c : { ...c, players: c.players.filter((p) => p.id !== out.id) })) });
    const after = F.getDepth(gone);
    expect(after.clauses[out.id]).toBeUndefined();
    expect(after.playbooks[map]!.ctAnchors.A).toBeNull();
    expect(after.schedule.back).toEqual([{ day: 1, block: { kind: 'AIM_DM' } }]);
  });
});

describe('titular trocado depois de o treino ser marcado', () => {
  it('a tela e a agenda treinam o livro, não uma dupla que não joga junta', () => {
    const [out] = starters(deep), s = F.toggleStarterStatus(booked(deep, { aim: 'PAIR', pair: [out.id, starters(deep)[1].id] }), out.id);
    expect(F.scrimOf(s, 2)!.setup.aim).toBe('BOOK');
    expect(F.settleBlock(s, F.getDepth(s).schedule.blocks[2]).scrim!.aim).toBe('BOOK');
  });
});

describe('a resposta da parada de treino vale só para aquele dia', () => {
  const usual: TrainingBlock[] = [{ kind: 'SCRIM', mapId: 'de_nuke' }, { kind: 'RETAKE' }, { kind: 'AIM_DM' }, { kind: 'DEMO_REVIEW' }, { kind: 'DESCANSO' }];
  const plan = F.setWeeklySchedule(s0, usual);
  const kinds = (s: FmCareerState) => F.getWeeklySchedule(s).blocks.map((b) => b.kind);
  /** O primeiro treino combinado que aparecer no grupo. */
  const dated = (() => {
    for (const { tier } of F.scrimGroups(plan)) for (const m of F.openOffers(plan, tier)) {
      const { state, booked: ok } = F.takeOffer(plan, m.id, m.maps![0], { aim: 'BOOK', open: true });
      if (ok) return { s: state, day: m.on! };
    }
    throw new Error('ninguém ofereceu treino');
  })();
  /** Anda até a parada de treino. */
  const stopAt = (from: FmCareerState) => {
    let s = from;
    for (let i = 0; i < 40; i++) {
      const r = F.stepCareerDay(s);
      if (r.stop?.kind === 'TRAINING') return { s: r.state, id: r.stop.id };
      s = r.moved || !r.stop ? r.state : F.resolveDecision(r.state, r.stop.id, F.getDecisionChoices(r.state, r.stop.id)[0]).state;
    }
    throw new Error('sem parada');
  };

  it('folga no lugar do treino combinado devolve, na segunda, o treino que se repete', () => {
    const { s, id } = stopAt(dated.s), rested = F.resolveDecision(s, id, 'REST').state;
    expect(kinds(rested)[dated.day]).toBe('DESCANSO');
    expect(F.scrimDates(rested)).toEqual([]);
    expect(F.getWeeklySchedule(F.returnDays(rested)).blocks).toEqual(F.getWeeklySchedule(plan).blocks);
    expect(F.getWeeklySchedule(F.returnDays(rested)).back).toBeUndefined();
  });

  it('poupar o time cansado também volta, e quem mexe na agenda depois é obedecido', () => {
    const tired = { ...plan, clubs: plan.clubs.map((c) => (c.id !== plan.userClubId ? c : { ...c, players: c.players.map((p) => ({ ...p, fatigue: 80 })) })) };
    const { s, id } = stopAt(tired), rested = F.resolveDecision(s, id, 'REST').state;
    expect(kinds(rested)[0]).toBe('DESCANSO');
    expect(kinds(F.returnDays(rested))[0]).toBe('SCRIM');
    expect(kinds(F.returnDays(F.setTrainingBlock(rested, 0, { kind: 'RETAKE' })))[0]).toBe('RETAKE');
  });
});
