// Os sistemas da semana se cruzando: academy, treinos combinados, atividades e o entra e sai do elenco.
import { describe, expect, it } from 'vitest';
import { advance, atDesk, career, patch, quiet, ranked, starters } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';
import { advanceScouting } from '../market.ts';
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

describe('o substituto do garoto emprestado', () => {
  const five = { ...s0, academy: s0.academy.slice(0, 5) }, [kid] = five.academy;
  const lend = (s: FmCareerState, id = kid.id, weeks = 8, feeK = 0) => F.loanAcademyProspect(s, id, F.loanDestinations(s, id)[0].id, weeks, feeK);
  const away = lend(five), cover = F.coverOf(away, kid.id)!;
  const ids = (s: FmCareerState) => s.academy.map((p) => p.id);

  it('não ocupa vaga e sai quando ele é chamado de volta, com aviso', () => {
    expect([away.academy.length, F.academySize(away)]).toEqual([6, 5]);
    const back = F.recallAcademyProspect(away, kid.id);
    expect(ids(back).sort()).toEqual(ids(five).sort());
    expect(back.news[0].title).toBe(`${kid.nick} volta ao academy`);
    expect(back.news[0].body).toContain(`${cover.nick} cobria a vaga e deixa o academy.`);
  });

  it('sai no fim do prazo, avisado na carta da volta', () => {
    const back = advance(lend(five, kid.id, 4), 5);
    expect(F.getAcademyLoan(back, kid.id)).toBeUndefined();
    expect(ids(back)).toContain(kid.id);
    expect(ids(back)).not.toContain(cover.id);
    expect(back.inbox.find((m) => m.subject === `${kid.nick} está de volta`)!.body).toContain(`${cover.nick} cobria a vaga`);
  });

  it('já promovido, emprestado ou vendido, não é tirado de onde está', () => {
    const up = F.recallAcademyProspect(F.promoteAcademyProspect(away, cover.id), kid.id);
    expect(F.getUserClub(up).players.some((p) => p.id === cover.id)).toBe(true);
    const lent = F.recallAcademyProspect(lend(away, cover.id), kid.id);
    expect(F.getAcademyLoan(lent, cover.id)).toBeDefined();
    expect(ids(lent)).toContain(cover.id);
    const offer = { id: 'venda', playerId: cover.id, nick: cover.nick, buyerId: F.loanDestinations(away, cover.id).find((c) => c.players.length < F.MAX_ROSTER)!.id, priceK: 1, dueAbsWeek: 99 };
    const sold = F.recallAcademyProspect(F.acceptKidOffer(F.withDesk(away, { offers: [offer] }), offer.id), kid.id);
    expect(sold.clubs.find((c) => c.id === offer.buyerId)!.players.some((p) => p.id === cover.id)).toBe(true);
  });

  it('emprestar em cadeia não passa das vagas', () => {
    let s = five;
    for (let i = 0; i < 25; i++) { const p = F.atAcademy(s).find((x) => F.loanDestinations(s, x.id).length); if (p) s = lend(s, p.id, 26); }
    expect(F.academySize(s)).toBeLessThanOrEqual(F.MAX_ACADEMY);
    for (const l of F.getDepth(s).academyLoans) s = F.recallAcademyProspect(s, l.prospectId);
    expect(s.academy.length).toBeLessThanOrEqual(F.MAX_ACADEMY);
  });

  it('save antigo acima do limite não perde ninguém', () => {
    const extra = Array.from({ length: 8 }, (_, i) => ({ ...kid, id: `velho-${i}`, nick: `velho${i}` })), full = { ...five, academy: [...five.academy, ...extra] };
    const back = F.recallAcademyProspect(lend(full), kid.id);
    expect(ids(back).sort()).toEqual(ids(full).sort());
  });
});

describe('a taxa do empréstimo', () => {
  it('volta na proporção das semanas que faltavam, do nosso caixa para o deles', () => {
    const [kid] = F.atAcademy(s0), club = F.loanDestinations(s0, kid.id)[0], away = F.loanAcademyProspect(s0, kid.id, club.id, 12, 60);
    const loans = F.getDepth(away).academyLoans.map((l) => ({ ...l, weeksLeft: 4 })), late = patch(away, { academyLoans: loans });
    const them = (s: FmCareerState) => s.clubs.find((c) => c.id === club.id)!.balanceK;
    const us = (s: FmCareerState) => F.getUserClub(s).balanceK;
    for (const [s, back] of [[away, 60], [late, 20]] as const) {
      const next = F.recallAcademyProspect(s, kid.id);
      expect([us(s) - us(next), them(next) - them(s)]).toEqual([back, back]);
    }
    // Empréstimo feito por nós, sem taxa: nada a devolver.
    const free = F.loanAcademyProspect(s0, kid.id, club.id, 12);
    expect(us(F.recallAcademyProspect(free, kid.id))).toBe(us(free));
  });
});

describe('olheiro e vagas do academy', () => {
  const [mold] = s0.academy;
  const filled = (s: FmCareerState, size: number): FmCareerState => ({ ...s, academy: [...s.academy, ...Array.from({ length: size - F.academySize(s) }, (_, i) => ({ ...mold, id: `cheio-${i}`, nick: `cheio${i}` }))] });
  const region = F.getUserClub(s0).region, sent = F.launchScoutingMission(s0, region), { weeks } = F.missionPlan(s0, region);
  const due = (s: FmCareerState): FmCareerState => ({ ...s, scoutingMissions: s.scoutingMissions.map((m) => ({ ...m, weeksLeft: 1 })) });

  it('sem vaga, a missão nem sai nem cobra', () => {
    expect(sent.scoutingMissions).toHaveLength(1);
    expect(weeks).toBeGreaterThan(0);
    const full = filled(s0, F.MAX_ACADEMY);
    expect(F.launchScoutingMission(full, region)).toBe(full);
  });

  it('traz só quem cabe', () => {
    expect(F.academySize(advanceScouting(due(filled(sent, F.MAX_ACADEMY - 1))))).toBe(F.MAX_ACADEMY);
  });

  it('encheu no caminho: espera a vaga e entrega quando ela abre', () => {
    const waiting = advanceScouting(due(filled(sent, F.MAX_ACADEMY)));
    expect(F.academySize(waiting)).toBe(F.MAX_ACADEMY);
    expect(waiting.scoutingMissions).toEqual([{ ...sent.scoutingMissions[0], weeksLeft: 1 }]);
    const open = { ...waiting, academy: waiting.academy.slice(0, -2) }, back = advanceScouting(open);
    expect(back.scoutingMissions).toHaveLength(0);
    expect(back.academy.length).toBeGreaterThan(open.academy.length);
    expect(F.academySize(back)).toBeLessThanOrEqual(F.MAX_ACADEMY);
  });
});
