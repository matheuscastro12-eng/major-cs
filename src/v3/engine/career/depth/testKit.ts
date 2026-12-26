// Apoio dos testes dos sistemas de profundidade.
import { expect } from 'vitest';
import { REAL_CLUBS } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek, SEASON_CALENDAR } from '../../../data/tournaments.ts';
import type { LiveMatchState } from '../../../types.ts';
import {
  absWeek, advanceCareerWeek, createFmCareer, delegateCurrentFixture, deskLock, finishFmCareerMatch, getDayContext, getDecisionChoices, getDepth, getDiary, getUserClub, hasPlayedThisWeek, likelyEvent, MATCH_DAY,
  resolveDecision, startFmCareerMatch, stepCareerDay, weekEntry,
} from '../fmCareer.ts';
import type { FmCareerState, FmDepthState } from '../fmCareer.ts';
import { tellStory } from '../story/story.ts';
import type { ArcKind, StoryArc } from '../story/types.ts';

export const rich = (s: FmCareerState, balanceK = 50000): FmCareerState =>
  ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, balanceK } : c)) });
export const career = (id = 'furia') => rich(createFmCareer(id));
export const patch = (s: FmCareerState, change: Partial<FmDepthState>): FmCareerState => ({ ...s, depth: { ...getDepth(s), ...change } });
export const advance = (s: FmCareerState, weeks = 1) => Array.from({ length: weeks }).reduce<FmCareerState>((n) => advanceCareerWeek(n), s);
/** Segunda-feira com o mercado aberto: esta ou, com o clube vivo num campeonato, a próxima. */
export function atDesk(s: FmCareerState): FmCareerState {
  let next = s;
  while (deskLock(next)) next = advance(next);
  return next;
}
export const starters = (s: FmCareerState) => getUserClub(s).players.filter((p) => p.isStarter);
export const setPlayers = (s: FmCareerState, change: (p: ReturnType<typeof starters>[number]) => object): FmCareerState =>
  ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.map((p) => ({ ...p, ...change(p) })) } : c)) });

/** Uma história já aberta na cena pedida, na quarta-feira, com a carta na caixa. */
export function stage(s: FmCareerState, kind: ArcKind, scene: string, playerId: string, otherId?: string, facts: StoryArc['facts'] = {}): FmCareerState {
  const nick = (id?: string) => getUserClub(s).players.find((p) => p.id === id)?.nick;
  const now = absWeek(s);
  const arc: StoryArc = {
    id: 'arco', kind, playerId, ...(otherId && { otherId }), openedAbsWeek: now - 6, scene, dueAbsWeek: now, path: [], status: 'ATIVA',
    facts: { nick: nick(playerId) ?? '', ...(otherId && { other: nick(otherId)! }), ...facts },
  };
  const alone = patch(s, { arcs: [arc] });
  return tellStory({ ...alone, diary: { ...getDiary(alone), day: 2, cooldownUntil: {}, events: [] } });
}

/** O confronto aberto até o fim, com o mesmo lado vencendo todos os mapas. */
export function playSeries(s: FmCareerState, won: boolean): FmCareerState {
  const played = s.matchHistory[0]?.id;
  let next = s;
  do {
    const live = startFmCareerMatch(next);
    expect(live.liveMatch).not.toBeNull();
    const m: LiveMatchState = live.liveMatch!;
    const tr = m.userSide === 'TR';
    next = finishFmCareerMatch(live, { ...m, scoreTR: won === tr ? 13 : 7, scoreCT: won === tr ? 7 : 13, finished: true, winner: won ? 'USER' : 'OPPONENT' });
  } while (next.matchHistory[0]?.id === played);
  return next;
}

/** Todos os jogos da semana: vencendo, até a taça ou a vaga nos playoffs; perdendo, até a queda. */
export function playWeek(s: FmCareerState, won: boolean): FmCareerState {
  let next = playSeries(s, won);
  while (!hasPlayedThisWeek(next)) next = playSeries(next, won);
  return next;
}

/** As invariantes de elenco e caixa que qualquer sistema novo precisa respeitar. */
export function expectHealthy(s: FmCareerState) {
  const ids = [...s.clubs.flatMap((c) => c.players), ...s.freeAgents, ...s.academy].map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const c of s.clubs) {
    expect([c.id, c.players.filter((p) => p.isStarter).length]).toEqual([c.id, 5]);
    for (const p of c.players) expect([p.id, p.clubId, p.overall <= p.potential]).toEqual([p.id, c.id, true]);
  }
  expect(s.finances.balanceK).toBe(getUserClub(s).balanceK);
  expect(s.finances.monthlyPayrollK).toBe(getUserClub(s).players.reduce((sum, p) => sum + p.salaryK, 0));
  expect(JSON.parse(JSON.stringify(s))).toEqual(s);
}

/** Já deu a entrevista de campeão há pouco: a próxima taça volta à coletiva comum. */
export const interviewed = (s: FmCareerState): FmCareerState => patch(s, {
  arcs: [{ id: 'taca', kind: 'TITULO', playerId: '', openedAbsWeek: absWeek(s) - 1, scene: null, dueAbsWeek: 0, path: [], status: 'FIM', facts: {} }, ...getDepth(s).arcs],
});

/** Sem sorteios opcionais nem conversa esperando: sobra só o calendário. */
export const quiet = (s: FmCareerState): FmCareerState =>
  ({ ...patch(s, { arcs: [] }), inbox: s.inbox.filter((m) => !m.story), diary: { ...getDiary(s), cooldownUntil: { sale: 1e9, story: 1e9, phone: 1e9 } } });

/**
 * Segunda-feira da primeira semana (ou da pedida) em que o clube joga este evento, em qualquer edição dele. O clube sai do
 * ranking, do primeiro ao último: os dados do mundo mudam, e o teste quer quem passa por ali, não um nome.
 */
export function atEvent(name: string, week?: number): FmCareerState {
  const isIt = (event?: { name: string } | null) => !!event?.name.startsWith(name);
  for (const { id } of [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank)) {
    const start = quiet(career(id));
    const due = week ?? SEASON_CALENDAR.find((w) => isIt(likelyEvent(start, w.week)))?.week;
    if (!due || !isIt(likelyEvent(start, due))) continue;
    const there = quiet(advance(start, due - 1));
    if (isIt(getActiveTournamentForWeek(there))) return there;
  }
  throw new Error(`Nenhum clube joga ${name}${week ? ` na semana ${week}` : ''}.`);
}

/** Um dia, dispensando ou aceitando o que aparecer no caminho. */
export function pass(s: FmCareerState): FmCareerState {
  let next = s;
  for (let i = 0; i < 40; i++) {
    const step = stepCareerDay(next);
    expect(step.failed).toBeUndefined();
    next = step.state;
    if (step.moved) return next;
    const stop = step.stop!;
    expect(stop).toBeDefined();
    if (stop.kind === 'FIXTURE') next = delegateCurrentFixture(next, getDayContext(next).fixture!.key);
    else {
      const choices = getDecisionChoices(next, stop.id);
      expect([stop.kind, choices.length > 0]).toEqual([stop.kind, true]);
      const done = resolveDecision(next, stop.id, choices.at(-1)!);
      expect(done.state).not.toBe(next);
      next = done.state;
    }
  }
  throw new Error('dia sem saída');
}

/** O clube desta posição no ranking de abertura; negativa conta do fim. Os dados do mundo mudam: o teste quer a faixa, não um nome. */
export const ranked = (place: number): string => [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank).at(place < 0 ? place : place - 1)!.id;

/** Segunda-feira de um clube que tem, na semana que vem, um evento do Tier 2 e um da base abertos, sem playoffs no caminho. */
export function atChoice(): FmCareerState {
  for (let place = 20; place <= 36; place++) for (let s = quiet(career(ranked(place))), i = 0; i < 6; i++, s = quiet(advance(s))) {
    const entry = weekEntry(s, s.week + 1);
    const events = entry && !entry.pending ? entry.options.flatMap((o) => o.event ?? []) : [];
    if (events[0]?.tier === 2 && events[0].kind !== 'QUALIFICATORIO' && events.some((t) => t.tier === 3 && t.kind === 'LIGA')) return s;
  }
  throw new Error('Nenhum clube do meio da tabela tem os dois.');
}

/** Segunda-feira da primeira semana do último clube do ranking que tem reserva no elenco. */
export function lastWithBench(): FmCareerState {
  for (let place = 1; place <= REAL_CLUBS.length; place++) {
    const s = quiet(career(ranked(-place)));
    if (getUserClub(s).players.some((p) => !p.isStarter)) return s;
  }
  throw new Error('Nenhum clube tem reserva.');
}

/** Domingo de manhã, com o sábado jogado: vencido inteiro ou perdido na estreia. */
export function onSunday(s: FmCareerState, won = false): FmCareerState {
  let next = s;
  while (getDiary(next).day < MATCH_DAY) next = pass(next);
  return pass(playWeek(next, won));
}

/** Sem o que é do dia: o diário e a marca do mercado fechado. */
export function noDiary(s: FmCareerState): FmCareerState {
  const copy = { ...s, depth: { ...getDepth(s) } };
  delete copy.diary;
  delete copy.depth.desk;
  return copy;
}
