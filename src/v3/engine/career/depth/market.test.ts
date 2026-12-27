import { describe, expect, it } from 'vitest';
import { getCalendarWeek, VENUE_THEMES } from '../../../data/tournaments.ts';
import type { SaveStorage } from '../../storage.ts';
import * as F from '../fmCareer.ts';
import { advance, atDesk, career, expectHealthy, interviewed, patch, playWeek, rich, setPlayers, starters } from './testKit.ts';

const bench = (s: F.FmCareerState) => F.getUserClub(s).players.find((p) => !p.isStarter)!;

describe('teste de duas semanas', () => {
  it('revela tudo, só assina no fim e leva a adaptação junto', () => {
    const s = career();
    const target = [...s.freeAgents].sort((a, b) => a.overall - b.overall)[0];
    const trial = F.startPlayerTrial(s, target.id);
    const { id } = F.getDepth(trial).trials[0];
    expect(F.startPlayerTrial(trial, target.id)).toBe(trial);
    const deal = { action: 'ASSINAR', salaryK: target.salaryK * 3, months: 12, clauses: { prizeSharePct: 5 } } as const;
    expect(F.resolvePlayerTrial(trial, id, deal)).toBe(trial);
    const done = advance(trial, 2);
    expect(F.getPlayerKnowledge(done, target)).toBe(100);
    expect(done.inbox.some((m) => m.subject === `Fim do teste: ${target.nick}`)).toBe(true);
    const signed = F.resolvePlayerTrial(atDesk(done), id, deal);
    expect(F.getUserClub(signed).players.map((p) => p.id)).toContain(target.id);
    expect(F.getPlayerClauses(signed, target.id).prizeSharePct).toBe(5);
    expect(F.getDepth(signed).trials).toHaveLength(0);
    expectHealthy(signed);
    expect(F.getDepth(F.resolvePlayerTrial(done, id, { action: 'DISPENSAR' })).trials).toHaveLength(0);
  });

  it('jogador de clube só vem se for reserva ou estiver no fim do contrato', () => {
    const s = career('vitality');
    const rivals = s.clubs.filter((c) => c.id !== s.userClubId);
    const settled = rivals.flatMap((c) => c.players).find((p) => p.isStarter && p.contractMonths > 6)!;
    const reserve = rivals.flatMap((c) => c.players).find((p) => !p.isStarter && p.overall < 78)!;
    expect(F.canTrial(s, settled.id)).toBe(false);
    const tried = advance(F.startPlayerTrial(s, reserve.id), 2);
    const [trial] = F.getDepth(tried).trials;
    expect(trial.status).toBe('CONCLUIDO');
    const sign = (x: typeof s) => F.resolvePlayerTrial(x, trial.id, { action: 'ASSINAR', salaryK: 60, months: 24 });
    // É a semana dos playoffs, e nós seguimos vivos: o contrato espera, o resultado do teste não se perde.
    expect([F.deskLock(tried) !== null, sign(tried)]).toEqual([true, tried]);
    const signed = sign(advance(tried));
    expect(F.getUserClub(signed).players.map((p) => p.id)).toContain(reserve.id);
    expectHealthy(signed);
  });
});

describe('empréstimo da base', () => {
  it('só para Tier 2 ou 3; evolui, trava a promoção e volta', () => {
    const s = career();
    const prospect = s.academy[0];
    const top = s.clubs.find((c) => c.tier === 1 && c.id !== s.userClubId)!;
    const [club] = F.loanDestinations(s, prospect.id);
    expect(F.loanAcademyProspect(s, prospect.id, top.id, 12)).toBe(s);
    expect(F.loanAcademyProspect(s, prospect.id, club.id, 2)).toBe(s);
    const away = F.loanAcademyProspect(s, prospect.id, club.id, 24);
    expect(F.promoteAcademyProspect(away, prospect.id)).toBe(away);
    expect(F.recallAcademyProspect(away, prospect.id).depth!.academyLoans).toHaveLength(0);
    const back = advance(away, 24);
    const now = back.academy.find((p) => p.id === prospect.id)!;
    expect(now.overall).toBeGreaterThan(prospect.overall);
    expect(now.overall).toBeLessThanOrEqual(now.potential);
    expect(back.academy.filter((p) => p.id === prospect.id)).toHaveLength(1);
    // O academy chamou gente para não jogar com quatro enquanto ele esteve fora.
    expect(back.academy.length).toBeGreaterThanOrEqual(s.academy.length);
    expect(F.getDepth(back).academyLoans).toHaveLength(0);
    expect(F.getUserClub(F.promoteAcademyProspect(back, prospect.id)).players.map((p) => p.id)).toContain(prospect.id);
    expectHealthy(back);
  });
});

describe('cláusulas', () => {
  it('bônus convence por salário menor; desconto no banco pede mais', () => {
    const s = career();
    const player = starters(s)[0];
    const askK = F.renewalAskK(player, 24);
    const clauses = { majorBonusK: 100, prizeSharePct: 10 };
    const offerK = askK - F.clauseValueK(player, askK - 1, { ...F.NO_CLAUSES, ...clauses });
    expect(offerK).toBeLessThan(askK);
    expect(F.negotiateContractRenewal(s, player.id, offerK, 24).negotiations[0].status).not.toBe('ACEITA');
    const signed = F.submitContractOffer(s, player.id, { salaryK: offerK + 1, months: 24, clauses });
    expect(signed.negotiations[0]).toMatchObject({ kind: 'RENOVACAO', status: 'ACEITA' });
    expect(F.getPlayerClauses(signed, player.id)).toMatchObject(clauses);
    expect(F.submitContractOffer(s, player.id, { salaryK: askK, months: 24, clauses: { benchSalaryCutPct: 50 } }).negotiations[0].status).not.toBe('ACEITA');
    expect(F.submitContractOffer(s, player.id, { salaryK: askK, months: 24, clauses: { prizeSharePct: 80 } })).toBe(s);
    // Sem cláusula na conversa, as que existem continuam.
    expect(F.getPlayerClauses(F.submitContractOffer(signed, player.id, { salaryK: askK * 2, months: 30 }), player.id)).toMatchObject(clauses);
  });

  const withClauses = (s: F.FmCareerState, id: string, c: Partial<F.ContractClauses>) => patch(s, { clauses: { [id]: { ...F.NO_CLAUSES, ...c } } });
  const booked = (s: F.FmCareerState, label: string) => s.finances.ledger.filter((l) => l.label.startsWith(label)).map((l) => l.amountK);

  it('premiação, Major e banco passam pelo caixa', () => {
    const s = career();
    const played = playWeek(withClauses(s, starters(s)[0].id, { prizeSharePct: 20 }), true);
    expect(booked(played, 'Premiação dividida')).toEqual([-Math.round(played.matchHistory[0].prizeK * 0.2)]);

    const major = F.payMajorBonuses({ ...withClauses(s, starters(s)[0].id, { majorBonusK: 80 }), majorRun: { cycle: 'austin', stage: 'CHALLENGERS', eliminated: false } });
    expect(booked(major, 'Bônus de contrato')).toEqual([-80]);
    expect(F.payMajorBonuses(major)).toBe(major);

    const cut = F.settleBenchCuts(setPlayers(withClauses(s, bench(s).id, { benchSalaryCutPct: 50 }), (p) => (p.isStarter ? {} : { salaryK: 10 })));
    expect(booked(cut, 'Desconto de contrato')).toEqual([5]);
    expectHealthy(played);
  });

  it('multa baixa pode ser paga por um rival, e o jogador vai embora', () => {
    let s = career();
    const player = starters(s)[4];
    s = withClauses({ ...s, clubs: s.clubs.map((c) => ({ ...c, balanceK: 50000 })) }, player.id, { releaseClauseK: 10 });
    let gone: F.FmCareerState | null = null;
    for (let week = 1; week <= 26 && !gone; week++) for (let season = 1; season <= 4 && !gone; season++) {
      const next = F.checkReleaseClauses({ ...s, season, week });
      if (!F.getUserClub(next).players.some((p) => p.id === player.id)) gone = next;
    }
    expect(gone).not.toBeNull();
    expect(F.getUserClub(gone!).balanceK).toBe(50010);
    expect(gone!.inbox[0].subject).toContain('pagou a multa');
    expectHealthy(gone!);
  });
});

describe('disputa de propostas', () => {
  const base = career('vitality');
  const s: F.FmCareerState = { ...base, clubs: base.clubs.map((c) => ({ ...c, balanceK: 50000 })) };
  const seller = s.clubs.find((c) => c.vrsRank === 10)!;
  const target = seller.players.find((p) => p.isStarter && F.isValuedPlayer(p))!;
  const open = F.openBiddingWar(s, target.id, F.transferAskK(seller, target));
  const war = () => F.getDepth(open).biddingWars[0];

  it('abre com orgs reais e avisa; lance fraco não vale', () => {
    expect(war().status).toBe('ABERTA');
    for (const r of war().rivals) expect(s.clubs.map((c) => c.id)).toContain(r.clubId);
    expect(open.inbox[0].subject).toBe(`Disputa por ${target.nick}`);
    expect(F.openBiddingWar(open, target.id, 9999)).toBe(open);
    expect(F.respondBiddingWar(open, war().id, { action: 'COBRIR', bidK: 1 })).toBe(open);
    expect(F.respondBiddingWar(open, war().id, { action: 'MELHORAR_CLAUSULAS', clauses: {} })).toBe(open);
  });

  it('cobrir acima do teto deles fecha a compra', () => {
    const bidK = Math.round(war().askK * 1.7);
    const won = F.respondBiddingWar(open, war().id, { action: 'COBRIR', bidK });
    expect(F.getDepth(won).biddingWars[0].status).toBe('VENCIDA');
    expect(F.getUserClub(won).players.map((p) => p.id)).toContain(target.id);
    expect(F.getUserClub(won).balanceK).toBe(50000 - bidK);
    expectHealthy(won);
  });

  it('no prazo, quem está na frente leva', () => {
    // Rival abre com até 1,02 do pedido: 1,05 sai na frente qualquer que seja o elenco.
    const leading = F.openBiddingWar(s, target.id, Math.round(war().askK * 1.05));
    const [mine] = F.getDepth(leading).biddingWars;
    const ahead = F.advanceDeals({ ...leading, week: leading.week + 2 });
    expect(mine.userBidK).toBeGreaterThan(F.topRivalBidK(mine));
    expect(F.getDepth(ahead).biddingWars[0].status).toBe('VENCIDA');
    expectHealthy(ahead);
  });

  it('cláusulas pesam na escolha: o mínimo para cobrir cai e ficam no contrato', () => {
    const better = F.respondBiddingWar(open, war().id, { action: 'MELHORAR_CLAUSULAS', clauses: { majorBonusK: 300, prizeSharePct: 20 } });
    const updated = F.getDepth(better).biddingWars[0];
    expect(updated.round).toBe(2);
    expect(updated.clauses.majorBonusK).toBe(300);
    const won = updated.status === 'VENCIDA' ? better : F.respondBiddingWar(better, updated.id, { action: 'COBRIR', bidK: Math.round(war().askK * 1.7) });
    expect(F.getPlayerClauses(won, target.id).majorBonusK).toBe(300);
  });

  it('desistir ou perder o prazo entrega ao rival, sem bagunçar os elencos', () => {
    // Lance abaixo do pedido: no prazo, quem estiver na frente é o rival.
    const low = F.openBiddingWar(s, target.id, Math.round(war().askK * 0.7));
    for (const lost of [F.respondBiddingWar(open, war().id, { action: 'DESISTIR' }), F.advanceDeals({ ...low, week: low.week + 2 })]) {
      const [closed] = F.getDepth(lost).biddingWars;
      expect(['DESISTIU', 'PERDIDA']).toContain(closed.status);
      const owner = lost.clubs.find((c) => c.players.some((p) => p.id === target.id))!;
      expect(war().rivals.map((r) => r.clubId)).toContain(owner.id);
      expectHealthy(lost);
    }
  });
});

describe('coletivas, rivalidade e pressão', () => {
  it('quatro tons depois do jogo; a carta e a função dão o mesmo resultado, uma vez', () => {
    const s = playWeek(interviewed(career()), true);
    const [press] = F.getOpenPress(s);
    expect(press.answers.map((a) => a.tone)).toEqual(['BLINDAR_ELENCO', 'COBRAR_DESEMPENHO', 'TRASH_TALK', 'HUMILDE_PROFISSIONAL']);
    const card = s.inbox.find((m) => m.pressId === press.id)!;
    const spoke = F.answerPressConference(s, press.id, 'TRASH_TALK');
    expect(F.answerInboxMessage(s, card.id, 'TRASH_TALK')).toEqual(spoke);
    expect(F.answerPressConference(spoke, press.id, 'BLINDAR_ELENCO')).toBe(spoke);
    expect(spoke.inbox.find((m) => m.id === card.id)!.answered).toBe(true);
    expect(spoke.board.confidence).toBeLessThan(s.board.confidence);
    expect(spoke.hltv.fanSupport).toBeGreaterThan(s.hltv.fanSupport);
    expect(spoke.hltv.articles[0].headline).toContain('provoca');
    expect(F.rivalryHeat(spoke, press.opponentId)).toBe(F.rivalryHeat(s, press.opponentId) + 16);
    const shield = F.answerPressConference(s, press.id, 'BLINDAR_ELENCO');
    expect(shield.chemistry).toBeGreaterThan(s.chemistry);
    expect(F.rivalryHeat(F.answerPressConference(s, press.id, 'HUMILDE_PROFISSIONAL'), press.opponentId)).toBeLessThan(F.rivalryHeat(s, press.opponentId));
  });

  it('rivalidade quente vira clássico, com coletiva antes do jogo', () => {
    const s = career();
    const rival = s.nextOpponentId!;
    const hot = F.shiftRivalry(s, rival, 60, 'Provocação.');
    expect(hot.inbox[0].subject).toContain('virou clássico');
    const opened = F.openDepthWeek(hot, false);
    expect(F.getOpenPress(opened)[0]).toMatchObject({ kind: 'PRE_CLASSICO', opponentId: rival });
    const panel = F.getExternalPressure(opened);
    expect(panel.hotRivalries[0]).toMatchObject({ clubId: rival, classic: true, isNext: true });
    expect(F.rivalryHeat(F.coolRivalries({ ...hot, week: hot.week + 1 }), rival)).toBe(59);
  });

  it('clássico que esfria e esquenta de novo não é novidade outra vez', () => {
    const s = patch(career(), { clubRivalries: {} });
    const rival = s.nextOpponentId!;
    const told = (x: F.FmCareerState) => x.inbox.filter((m) => m.subject.includes('virou clássico')).length;
    const hot = F.shiftRivalry(s, rival, F.CLASSIC_HEAT + 1, 'Primeiro jogo.');
    const cold = [1, 2, 3].reduce((x, w) => F.coolRivalries({ ...x, week: s.week + w }), hot);
    expect([told(hot), F.rivalryHeat(cold, rival)]).toEqual([1, F.CLASSIC_HEAT - 2]);
    const again = F.shiftRivalry(cold, rival, 10, 'Segundo jogo.');
    expect([told(again), F.rivalryHeat(again, rival)]).toEqual([1, F.CLASSIC_HEAT + 8]);
  });

  it('campeão responde pela taça, ainda que o clássico tenha ficado no caminho; LAN de estúdio não vira cidade', () => {
    const s = interviewed(patch(career(), { clubRivalries: {}, press: [] }));
    const weekOf = (x: F.FmCareerState) => x.matchHistory.filter((m) => m.season === s.season && m.week === s.week);
    const [final, ...before] = weekOf(playWeek(s, true));
    const early = before.find((m) => m.opponentId !== final.opponentId)!;
    const cup = playWeek(F.shiftRivalry(s, early.opponentId, 60, 'Jogo antigo.'), true);
    const [press] = F.getDepth(cup).press;
    expect(press.question).toContain(`Campeões do ${final.tournamentName}`);
    expect(press.opponentId).toBe(final.opponentId);
    const event = getCalendarWeek(s.week).tournaments.find((e) => e.id === final.tournamentId)!;
    const asked = (venue: typeof event.venue) => F.getDepth(F.sendPressConference(cup, cup.matchHistory[0], { ...event, lan: true, venue })).press[0].question;
    expect(asked('bootcamp')).toContain('no servidor.');
    expect(asked(event.venue)).toContain(`em ${VENUE_THEMES[event.venue].city}.`);
  });

  it('pergunta que ficou sem resposta vence com o jogo seguinte', () => {
    const s = playWeek(interviewed(career()), true);
    const [press] = F.getOpenPress(s);
    const kept = advance(s);
    expect(F.getOpenPress(kept).map((p) => p.id)).toContain(press.id);
    const later = playWeek(kept, false);
    expect(F.getOpenPress(later).map((p) => p.id)).not.toContain(press.id);
    expect(later.inbox.find((m) => m.pressId === press.id)).toMatchObject({ answered: true, answerSummary: 'O jogo passou, e a pergunta ficou sem resposta.' });
  });

  it('painel junta diretoria, torcida e patrocinador; a pressão sobe quando tudo vai mal', () => {
    const s = career();
    const calm = F.getExternalPressure(s);
    expect(calm.goals).toHaveLength(3);
    for (const g of calm.goals) {
      expect(g.progressPct).toBeGreaterThanOrEqual(0);
      expect(g.progressPct).toBeLessThanOrEqual(100);
      expect(g.weeksLeft).toBeGreaterThan(0);
    }
    const bad = F.getExternalPressure({ ...s, board: { ...s.board, confidence: 20 }, hltv: { ...s.hltv, fanSupport: 10 } });
    expect(bad.index).toBeGreaterThan(calm.index);
    expect(bad.board.risk).toBe('PRESSAO');
  });
});

describe('saves', () => {
  const memory = (state: object) => {
    const data = new Map([[F.FM_SAVE_KEY, JSON.stringify(state)]]);
    const storage: SaveStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
    return storage;
  };

  it('save sem os sistemas novos abre, joga e vira a semana', () => {
    const old = advance(career('mibr'), 3);
    delete old.depth;
    const s = F.loadFmCareer(memory(old))!;
    const { depth, ...rest } = s;
    expect(rest).toEqual(JSON.parse(JSON.stringify(old)));
    expect(depth).toBeDefined();
    // Quem já estava no elenco não vira recém-chegado.
    expect(F.getUserClub(s).players.every((p) => F.getLanguageAdaptation(s, p) >= 70)).toBe(true);
    expect(F.migrateFmCareer(s)).toBe(s);
    expectHealthy(advance(s, 3));
    // Tela que lê um estado sem hidratar também não quebra.
    const raw = old;
    expect(F.getLockerRoomSnapshot(raw).pairs).toHaveLength(10);
    expect(F.getExternalPressure(raw).goals.length).toBeGreaterThan(0);
  });

  it('campo faltando ou de tipo errado volta ao padrão sem perder o resto', () => {
    const s = F.assignScoutToPlayer(career(), career().clubs[20].players[0].id);
    const partial: Partial<F.FmDepthState> = { ...F.getDepth(s) };
    delete partial.condition;
    const fixed = F.loadFmCareer(memory({ ...s, depth: { ...partial, promises: 'x', schedule: { blocks: [] } } }))!;
    expect(F.getDepth(fixed)).toMatchObject({ condition: {}, promises: [], schedule: { active: true } });
    expect(F.getDepth(fixed).scouts).toEqual(F.getDepth(s).scouts);
    expectHealthy(advance(rich(fixed), 2));
  });

  it('com vaga de Major em curso o save continua íntegro', () => {
    const s: F.FmCareerState = { ...career(), majorRun: { cycle: 'austin', stage: 'LEGENDS', eliminated: false } };
    const loaded = F.loadFmCareer(memory(s))!;
    expect(F.migrateFmCareer(loaded)).toBe(loaded);
  });

  it('mesma carreira, mesmo resultado', () => {
    expect(advance(career('pain'), 8)).toEqual(advance(career('pain'), 8));
  });
});
