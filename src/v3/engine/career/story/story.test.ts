import { describe, expect, it } from 'vitest';
import type { SaveStorage } from '../../storage.ts';
import { makeRng } from '../../../../engine/rng.ts';
import { applyLiveQuickCall } from '../../liveMatch.ts';
import { advance, career, pass, patch, setPlayers, stage, starters } from '../depth/testKit.ts';
import * as F from '../fmCareer.ts';
import type { FmCareerState } from '../fmCareer.ts';
import { PP_STRENGTH, prepStrength } from '../prepCards.ts';
import type { FmDay, InboxMessage } from '../types.ts';
import { ARCS } from './scenes.ts';
import { closeStoryWeek, openStoryWeek, settleStories } from './story.ts';
import type { ArcKind, Deed, MoodCode, SceneChoice, StoryArc, StoryEffect } from './types.ts';

const letters = (s: FmCareerState) => s.inbox.filter((m) => m.story);
const open = (s: FmCareerState, kind: ArcKind) => letters(s).find((m) => m.story!.kind === kind && !m.answered && m.choices.length)!;
const fallen = (s: FmCareerState) => F.getUserClub(s).players.find((p) => p.nick === 'FalleN')!;

/** Joga dias respondendo pela política, e guarda cada carta de história que passou. */
function live(from: FmCareerState, weeks: number, pick: (n: number) => number) {
  let s = from;
  const seen = new Map<string, InboxMessage>();
  const until = F.absWeek(s) + weeks;
  while (F.absWeek(s) < until) {
    for (const m of letters(s)) seen.set(m.id, m);
    for (const m of s.inbox) if (!m.answered && m.choices.length) s = F.answerInboxMessage(s, m.id, m.choices[pick(m.choices.length)].id);
    const step = F.stepCareerDay(s);
    s = step.state;
    if (step.moved) continue;
    const stop = step.stop!;
    if (stop.kind === 'FIXTURE') s = F.delegateCurrentFixture(s, F.getDayContext(s).fixture!.key);
    else if (stop.kind === 'LINEUP') s = F.completeLineup(s);
    else {
      const choices = F.getDecisionChoices(s, stop.id);
      const done = F.resolveDecision(s, stop.id, stop.kind === 'SALE' ? 'DECLINE' : choices[0]);
      s = done.state === s ? F.resolveDecision(s, stop.id, choices.at(-1)!).state : done.state;
    }
  }
  return { s, letters: [...seen.values()] };
}

describe('a promessa volta', () => {
  const said = () => {
    const s = career();
    return F.answerInboxMessage(s, open(s, 'CHAMADA').id, 'LIVRE');
  };

  it('"o servidor é seu" vira limite de chamadas: passar dele quebra na hora, com a frase citada', () => {
    const s = said();
    expect(F.storyPp(s)).toBeGreaterThan(0);
    expect(F.activePromises(s, fallen(s).id)).toMatchObject([{ kind: 'CHAMADA_LIVRE', target: 2 }]);
    const within = settleStories(F.creditBenchCalls(s, 2));
    expect(F.activePromises(within, fallen(s).id)).toHaveLength(1);
    const over = settleStories(F.creditBenchCalls(s, 3), { calls: 3, map: 'de_nuke' });
    const [letter] = letters(over);
    expect(letter.story).toMatchObject({ scene: 'QUEBROU', end: 'RUIM', params: { calls: 3, map: 'de_nuke' }, recall: { choice: 'LIVRE', outcome: 'QUEBROU', absWeek: 1 } });
    expect(letter.story!.deeds).toContainEqual({ do: 'BOND', who: 'SELF', by: -24 });
    expect(F.bondOf(over, fallen(s).id)).toBe(F.bondOf(s, fallen(s).id) - 24);
    expect(F.storyPp(over)).toBeLessThan(F.storyPp(s));
    expect(F.renewalAskFor(over, fallen(over), 24)).toBeGreaterThan(F.renewalAskFor(s, fallen(s), 24));
  });

  it('jogada ensaiada que o time puxa sozinho não conta contra o técnico', () => {
    const live = F.startFmCareerMatch(said()).liveMatch!;
    const [mine, theirs] = [applyLiveQuickCall(live, live.userSide, 'ROTACIONAR').calls![0], { rehearsed: true }];
    expect(F.benchCalls({ calls: [mine, { ...mine, ...theirs }, { ...mine, ...theirs }] })).toBe(1);
    expect(F.benchCalls(live)).toBe(0);
  });

  it('promessa cumprida também volta, e barateia a renovação', () => {
    let s = said();
    const before = F.renewalAskFor(s, fallen(s), 24);
    for (let i = 0; i < 6; i++) { s = F.evaluatePromisesWeekly(s); s = { ...s, week: s.week + 1 }; }
    const kept = settleStories(s);
    expect(letters(kept)[0].story).toMatchObject({ scene: 'CUMPRIU', end: 'BOM', recall: { choice: 'LIVRE', outcome: 'CUMPRIU' } });
    expect(F.renewalAskFor(kept, fallen(kept), 24)).toBeLessThan(before);
  });

  it('quem ouviu que ia ser titular cobra antes do prazo e, no fim, chama de engano', () => {
    const s = career();
    const kid = F.getUserClub(s).players.find((p) => !p.isStarter)!;
    let t = F.answerInboxMessage(...answerTo(stage(s, 'VAGA', 'ABRE', kid.id, starters(s)[4].id), 'CHANCE'));
    const seen: string[] = [];
    for (let i = 0; i < 9 && !seen.includes('ENGANADO'); i++) {
      t = F.evaluatePromisesWeekly(t);
      t = openStoryWeek({ ...t, week: t.week + 1 });
      seen.push(...letters(t).filter((m) => m.story!.arcId === 'arco').map((m) => m.story!.scene).filter((x) => !seen.includes(x)));
    }
    expect(seen).toEqual(['ABRE', 'COBRA', 'ENGANADO']);
    expect(letters(t)[0].story!.recall).toMatchObject({ choice: 'CHANCE', outcome: 'QUEBROU' });
    expect(F.marketPull(t, kid.id)).toBe(4);
  });

  it('a meta assumida diante do conselho entra na conta da diretoria', () => {
    const s = career();
    const taken = F.answerInboxMessage(s, open(s, 'META').id, 'TITULO');
    const goal = taken.boardroom.goals.find((g) => g.kind === 'TITULOS')!;
    expect(goal).toMatchObject({ target: 1, status: 'ATIVA', confidencePenalty: 12 });
    const failed = settleStories({ ...taken, boardroom: { ...taken.boardroom, goals: taken.boardroom.goals.map((g) => (g.id === goal.id ? { ...g, status: 'FALHOU' as const } : g)) } });
    expect(letters(failed)[0].story).toMatchObject({ kind: 'META', scene: 'FALHOU', recall: { choice: 'TITULO', outcome: 'QUEBROU' }, deeds: [{ do: 'BOARD', by: -12 }] });
  });
});
const answerTo = (s: FmCareerState, choice: string): [FmCareerState, string, string] => [s, letters(s).find((m) => !m.answered && m.choices.length)!.id, choice];

describe('a escolha', () => {
  /** Tudo que a tela mostra de uma resposta, com o que é bom para o técnico sempre para cima. */
  function worth({ self = 0, other = 0, likes = [], hates = [], deeds, next }: SceneChoice, kind: ArcKind, winsPenalty: number): number[] {
    const sum = (f: (d: Deed) => number) => deeds.reduce((n, d) => n + f(d), 0);
    const leaves = (end: string) => Number(ARCS[kind].endings[end]?.({} as never)?.deeds?.some((d) => d.do === 'RETIRE') ?? false);
    return [
      self, other, likes.length - hates.length, sum((d) => (d.do === 'FIELD' ? d.pp * d.weeks : 0)), sum((d) => (d.do === 'GROWTH' ? d.factor : 0)),
      sum((d) => (d.do === 'MARKET' ? 1 - d.factor : 0)), sum((d) => (d.do === 'ASK' ? -d.pct : 0)), sum((d) => (d.do === 'BOOK' || d.do === 'PAIR' ? d.by : 0)),
      sum((d) => (d.do === 'BOARD' || d.do === 'FANS' ? d.by : 0)), sum((d) => (d.do === 'MONEY' ? d.k : d.do === 'OFFER' ? d.priceK : 0)), sum((d) => (d.do === 'BODY' ? -d.burnout - d.fatigue : 0)),
      // O que fica devendo ou em risco.
      -sum((d) => Number(['PLEDGE', 'GOAL', 'BREAK', 'FORM', 'RISK'].includes(d.do) || (d.do === 'STRETCH' && d.money > 1))),
      -sum((d) => (d.do === 'GOAL' ? d.penalty : d.do === 'STRETCH' ? winsPenalty * (d.money > 1 ? 1.8 : 0.6) : 0)), -sum((d) => (d.do === 'REST' ? d.days : d.do === 'RENEW' ? d.salaryK : 0)),
      -sum((d) => Number(d.do === 'SWAP' && d.up === 'BENCH')), -('later' in next ? leaves(next.later) : 'roll' in next ? leaves(next.roll[1]) / 2 : 0),
    ];
  }

  it('nenhuma resposta é melhor que outra em tudo, em nenhuma cena', () => {
    const s = setPlayers(career(), () => ({ contractMonths: 3 }));
    const [self, other] = starters(s);
    const { confidencePenalty } = s.boardroom.goals.find((g) => g.kind === 'VITORIAS' || g.kind === 'VITORIAS_LAN')!;
    const checked: string[] = [];
    for (const [kind, spec] of Object.entries(ARCS) as [ArcKind, (typeof ARCS)[ArcKind]][]) for (const scene of Object.keys(spec.scenes)) {
      const arc: StoryArc = { id: 'x', kind, playerId: self.id, otherId: other.id, openedAbsWeek: 1, scene, dueAbsWeek: 1, path: [], status: 'ATIVA', facts: { clubId: 'g2', priceK: 100, rating: 1.3 } };
      const options = Object.entries(spec.scenes[scene].choices({ state: s, arc, self, other }));
      expect(options.length, `${kind}.${scene}`).toBeGreaterThanOrEqual(2);
      for (const [a, x] of options) for (const [b, y] of options) if (a !== b) {
        const [u, v] = [worth(x, kind, confidencePenalty), worth(y, kind, confidencePenalty)];
        expect(u.every((n, i) => n >= v[i]) && u.some((n, i) => n > v[i]), `${kind}.${scene}: ${a} ganha de ${b} em tudo`).toBe(false);
      }
      checked.push(`${kind}.${scene}`);
    }
    expect(checked.length).toBe(16);
  });

  it('a tela mostra antes o que o motor faz depois', () => {
    const s = career();
    const mail = open(s, 'CHAMADA');
    const shown = F.storyOptions(s, mail).find((o) => o.id === 'PROTOCOLO')!;
    const after = F.answerInboxMessage(s, mail.id, 'PROTOCOLO');
    expect(after.inbox.find((m) => m.id === mail.id)!.story!.reply).toEqual({ choice: 'PROTOCOLO', reactions: shown.reactions, deeds: shown.choice.deeds });
    for (const r of shown.reactions) expect(F.bondOf(after, r.playerId) - F.bondOf(s, r.playerId)).toBe(r.delta);
    expect(F.answerInboxMessage(after, mail.id, 'LIVRE')).toBe(after);
  });

  it('deixar sem resposta também é resposta, e esfria a relação', () => {
    const s = career();
    const quiet = closeStoryWeek(s);
    const mail = quiet.inbox.find((m) => m.id === open(s, 'CHAMADA').id)!;
    expect(mail).toMatchObject({ answered: true, story: { reply: { choice: 'PROTOCOLO', silent: true } } });
    expect(F.getDepth(quiet).said.map((l) => l.choice)).toContain('SILENCIO');
    expect(F.bondOf(quiet, fallen(s).id)).toBe(F.bondOf(s, fallen(s).id) - 8 - 6);
    expect(quiet.board.confidence).toBe(s.board.confidence - 4 - 3);
  });

  it('o vestiário pesa no jogo até o teto, e igual para quem joga e para quem delega', () => {
    const s = career();
    const rival = F.getNextFmOpponent(s)!;
    const boosted = F.answerInboxMessage(s, open(s, 'CHAMADA').id, 'LIVRE');
    const pp = F.storyPp(boosted);
    const total = (x: FmCareerState) => F.storyCards(x).reduce((sum, c) => sum + c.pp, 0);
    expect(F.careerPrep(boosted, rival, 'de_nuke').find((c) => c.source === 'PEOPLE')).toMatchObject({ source: 'PEOPLE', when: 'ALWAYS', label: 'Chamada com FalleN' });
    expect(total(boosted)).toBeCloseTo(pp, 1);
    // Quem delega leva a mesma soma, em pontos de força.
    const silent = patch(boosted, { effects: [] });
    const gap = (x: FmCareerState) => prepStrength(x, rival, 'de_nuke', false);
    expect(gap(boosted) - gap(silent)).toBeCloseTo((pp - F.storyPp(silent)) * PP_STRENGTH, 1);

    const field = (code: MoodCode, i: number): StoryEffect => ({ id: `e${i}`, kind: 'CAMPO', code, value: 3, from: 1, until: 9 });
    const loud = patch(boosted, { effects: (['UNIDO', 'DUPLA', 'CHAMADA'] as const).map(field) });
    expect(F.storyPp(loud)).toBe(F.STORY_CAP_PP);
    expect(total(loud)).toBeCloseTo(F.STORY_CAP_PP, 1);
  });
});

describe('uma temporada de conversas', () => {
  const rng = makeRng(7);
  const run = live(career('pain'), 34, (n) => Math.floor(rng() * n));
  const arcs = F.getDepth(run.s).arcs;
  const squad = arcs.filter((a) => a.playerId).sort((a, b) => a.openedAbsWeek - b.openedAbsWeek);

  it('toda história termina, e a maioria com uma carta que cita o que foi dito', () => {
    const now = F.absWeek(run.s);
    for (const a of arcs) if (now - a.openedAbsWeek > 26) expect([a.id, a.kind, a.status]).toEqual([a.id, a.kind, 'FIM']);
    const ends = run.letters.filter((m) => m.story!.end);
    expect(ends.length).toBeGreaterThan(3);
    expect(ends.filter((m) => m.story!.recall).length / ends.length).toBeGreaterThan(0.6);
  });

  it('o assunto não se repete em seguida nem antes do intervalo, e cabe uma conversa nova por semana', () => {
    expect(squad.length).toBeGreaterThan(5);
    squad.forEach((a, i) => {
      const before = squad.slice(0, i);
      const same = before.filter((b) => b.kind === a.kind).at(-1);
      if (same) expect([a.kind, a.openedAbsWeek - same.openedAbsWeek >= ARCS[a.kind].gap]).toEqual([a.kind, true]);
      expect(before.filter((b) => b.openedAbsWeek === a.openedAbsWeek)).toEqual([]);
      expect(before.filter((b) => b.status === 'ATIVA' || b.endedAbsWeek! > a.openedAbsWeek).length).toBeLessThanOrEqual(4);
    });
  });
}, 60000);

describe('a folga combinada', () => {
  const at = (kind: ArcKind, day: number) => {
    const s0 = career();
    const s = stage(s0, kind, 'ABRE', starters(s0)[0].id, starters(s0)[1].id);
    return { ...s, diary: { ...F.getDiary(s), day: day as FmDay } };
  };
  const ask = (s: FmCareerState) => letters(s).find((m) => m.story!.arcId === 'arco')!;
  const rested = (s: FmCareerState) => (F.getDiary(s).weekTraining?.applied ?? []).filter((b) => b.kind === 'DESCANSO').length;

  it.each([[1, 2], [3, 2], [4, 1], [5, 0], [6, 0]])('no dia %i a resposta anuncia %i dias sem treino, e são esses', (day, days) => {
    for (const [kind, choice] of [['CRISE', 'FOLGA'], ['CORPO', 'DOSA']] as const) {
      const s = at(kind, day);
      const { deeds } = F.storyOptions(s, ask(s)).find((o) => o.id === choice)!.choice;
      expect(deeds.filter((d) => d.do === 'REST')).toEqual([{ do: 'REST', days }]);
      expect(rested(F.answerInboxMessage(s, ask(s).id, choice))).toBe(days);
    }
  });

  it('dois dias por semana contam da semana seguinte, por três semanas inteiras', () => {
    const s = at('CORPO', 5);
    const said = F.answerInboxMessage(s, ask(s).id, 'DOSA');
    const [promise] = F.getDepth(said).promises;
    const now = F.absWeek(s);
    expect(promise).toMatchObject({ kind: 'FOLGA', madeAbsWeek: now, deadlineAbsWeek: now + 3 });
    /** Fecha a semana com este número de folgas feitas. */
    const close = (x: FmCareerState, week: number, days: number) => F.evaluatePromisesWeekly({
      ...x, week, diary: { ...F.getDiary(x), weekTraining: { weekAbs: week, doneMask: 31, applied: Array.from({ length: 5 }, (_, i) => ({ kind: i < days ? 'DESCANSO' as const : 'RETAKE' as const })) } },
    });
    const status = (x: FmCareerState) => F.getDepth(x).promises.find((p) => p.id === promise.id)!.status;
    const first = close(said, now, 0);
    expect([status(first), status(close(first, now + 1, 1))]).toEqual(['ATIVA', 'QUEBRADA']);
    const [a, b] = [close(first, now + 1, 2), close(close(first, now + 1, 2), now + 2, 3)];
    expect([status(a), status(b), status(close(b, now + 3, 2)), status(close(b, now + 3, 1))]).toEqual(['ATIVA', 'ATIVA', 'CUMPRIDA', 'QUEBRADA']);
  });
});

describe('a venda combinada na conversa', () => {
  const s0 = setPlayers(career(), () => ({ contractMonths: 4 }));
  const who = F.getUserClub(s0).players.find((p) => !p.isStarter)!;
  const called = stage(s0, 'CONTRATO', 'LIGARAM', who.id);
  const onDay = (s: FmCareerState, day: FmDay): FmCareerState => ({ ...s, diary: { ...F.getDiary(s), day } });
  const sell = (s: FmCareerState) => F.storyOptions(s, open(s, 'CONTRATO')).find((o) => o.id === 'VENDE')!;
  const say = (s: FmCareerState) => F.answerInboxMessage(s, open(s, 'CONTRATO').id, 'VENDE');
  const offer = (s: FmCareerState) => F.pendingSale(s)?.ref.playerId;
  const until = (s: FmCareerState, done: (x: FmCareerState) => boolean, days = 9) => {
    let next = s;
    for (let i = 0; i < days && !done(next); i++) next = pass(next);
    return next;
  };

  it('em dia útil a proposta chega na hora', () => {
    expect(sell(called)).toMatchObject({ blocker: null, choice: { deeds: [{ do: 'OFFER' }] } });
    expect(sell(called).choice.deeds[0]).not.toHaveProperty('when');
    expect(offer(say(called))).toBe(who.id);
  });

  it('no dia do jogo ela avisa que chega depois do campeonato; no domingo, que chega na segunda. E chega', () => {
    const saturday = onDay(called, 5);
    expect(sell(saturday)).toMatchObject({ blocker: null, choice: { deeds: [{ do: 'OFFER', when: 'ABERTURA' }] } });
    expect(sell(onDay(called, 6)).choice.deeds).toMatchObject([{ do: 'OFFER', when: 'SEGUNDA' }]);
    const said = say(saturday);
    expect([offer(said), F.getDepth(said).comingOffers.length]).toEqual([undefined, 1]);
    const monday = until(JSON.parse(JSON.stringify(said)), (s) => F.getDiary(s).day === 0);
    expect([offer(monday), F.absWeek(monday), F.getDepth(monday).comingOffers]).toEqual([who.id, F.absWeek(called) + 1, []]);
  });

  it('com outra venda na mesa ela vem depois', () => {
    const [first] = starters(called);
    const buyer = F.interestedClubs(called, called.userClubId, first, 100, 1)[0];
    const busy = F.openSaleOffer(called, { playerId: first.id, buyerId: buyer.id, priceK: 100 });
    expect(sell(busy).choice.deeds).toMatchObject([{ when: 'DEPOIS' }]);
    const said = say(busy);
    expect(offer(said)).toBe(first.id);
    const free = F.resolveDecision(said, F.pendingSale(said)!.id, 'DECLINE').state;
    expect(offer(until(free, (s) => !!offer(s)))).toBe(who.id);
  });

  it('sem reserva para cobrir a saída, a resposta aparece com o motivo e não pode ser dada', () => {
    const five = { ...called, clubs: called.clubs.map((c) => (c.id === called.userClubId ? { ...c, players: [...c.players.filter((p) => p.isStarter).slice(0, 4), { ...who, isStarter: true, contractMonths: 4 }] } : c)) };
    expect(sell(five).blocker).toBe('NO_REPLACEMENT');
    expect(say(five)).toBe(five);
    expect(F.storyOptions(five, open(five, 'CONTRATO')).filter((o) => !o.blocker).map((o) => o.id)).toEqual(['COBRE', 'CUMPRE']);
  });

  it('quem ligou ficou sem caixa até segunda: outro clube assume, ou a carta conta que caiu', () => {
    const said = say(onDay(called, 6));
    const broke = (ids: string[] | null) => ({ ...said, clubs: said.clubs.map((c) => (c.id !== said.userClubId && (!ids || ids.includes(c.id)) ? { ...c, balanceK: 0 } : c)) });
    const [{ buyerId }] = F.getDepth(said).comingOffers;
    const other = pass(broke([buyerId]));
    expect(offer(other)).toBe(who.id);
    expect(F.pendingSale(other)!.ref.buyerId).not.toBe(buyerId);
    const none = pass(broke(null));
    expect([offer(none), F.getDepth(none).comingOffers]).toEqual([undefined, []]);
    expect(none.inbox.find((m) => m.subject === `A proposta por ${who.nick} caiu`)).toMatchObject({ body: 'O comprador ficou sem caixa.' });
  });

  it('com multa no contrato, o clube que liga oferece menos do que ela', () => {
    const tied = stage(patch(s0, { clauses: { [who.id]: { ...F.NO_CLAUSES, releaseClauseK: 40 } } }), 'CONTRATO', 'LIGARAM', who.id);
    expect([open(tied, 'CONTRATO').story!.params.priceK, sell(tied).blocker]).toEqual([39, null]);
  });
});

describe('save', () => {
  it('carreira de antes das histórias abre, continua e ganha a primeira conversa', () => {
    const s = advance(career(), 2);
    const old = { ...s, depth: { ...s.depth!, bonds: undefined, effects: undefined, arcs: undefined, said: undefined, ratings: undefined }, inbox: s.inbox.filter((m) => !m.story) };
    const text = JSON.stringify(old);
    const storage: SaveStorage = { getItem: () => text, setItem: () => undefined };
    const t = F.loadFmCareer(storage)!;
    expect(F.activeArcs(t)).toEqual([]);
    expect(F.storyChips(t).filter((c) => c.until)).toEqual([]);
    const later = live(t, 10, () => 0);
    expect(later.letters.length).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(later.s))).toEqual(later.s);
  });
});
