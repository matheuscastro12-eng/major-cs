// Jogar: o que cada modo anuncia é o que a partida entrega, e o modo da vez é o mesmo que a Casa manda jogar.
import { describe, expect, it } from 'vitest';
import * as H from './home.ts';
import { modeOfNow, utModes } from './modes.ts';
import type { UtModeId } from './modes.ts';
import * as U from './utEngine.ts';
import type { UtState } from './utEngine.ts';

const DAY = 86_400_000;
/** Sexta, com o Weekend Major aberto, e a quarta antes dela, com ele fechado. */
const FRIDAY = Date.UTC(2026, 11, 25, 16), WEDNESDAY = FRIDAY - 2 * DAY;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

type Match = NonNullable<UtState['liveMatch']>;
const club = (seed = 5): UtState => ({ ...U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed }), unopenedPacks: {} });
const rivalsWeek = (s: UtState, wins: number, claimed: number[] = []): UtState => ({ ...s, rivalsWeek: { ...U.getRivalsWeek(s, WEDNESDAY), wins, claimed } });
/** Fecha a partida aberta do clube em 13 a 7. */
const close = (s: UtState, won: boolean, now: number) =>
  U.finishUtMatch(s, { ...s.liveMatch!, finished: true, userSide: 'TR', winner: won ? 'USER' : 'OPPONENT', scoreTR: won ? 13 : 7, scoreCT: won ? 7 : 13 }, now).state;

/** O clube sentado na próxima partida do modo, aberta como a tela abre. */
function seat(s: UtState, mode: UtModeId, now: number): UtState {
  const { BATTLES, WEEKEND, ARENA } = utModes(s, now);
  const at = (state: UtState, liveMatch: Match | null) => ({ ...state, liveMatch });
  if (mode === 'RIVALS') return at(s, U.createRivalsMatch(s, now));
  if (mode === 'BATTLES') return at(BATTLES.state, U.createFeaturedMatch(BATTLES.state, BATTLES.squad.id, BATTLES.difficulty.id, 'de_mirage', now));
  if (mode === 'WEEKEND') return at(WEEKEND.state, U.createWeekendMajorMatch(WEEKEND.state, now));
  if (mode === 'DRAFT') return at(s, U.createDraftMatch(s, now));
  const bans: U.UtMatchRecord['mapId'][] = [];
  while (!U.arenaVeto(s, bans).mapId) bans.push(U.arenaVeto(s, bans).available[0]);
  return U.openArenaTable(s, ARENA.table.id, bans, now).state;
}
const play = (s: UtState, mode: UtModeId, won = true, now = FRIDAY) => close(seat(s, mode, now), won, now);

/** Um Draft com as sete escolhas feitas. */
function drafted(s: UtState): UtState {
  const { draft } = U.startUtDraft(s, WEDNESDAY).state;
  const picks = [...Object.entries(draft!.offers).map(([role, cards]) => [role, cards[0].id]), ['COACH', draft!.coachOffers[0]], ['MAPA', draft!.mapOffers[0]]];
  return picks.reduce<UtState>((at, [slot, id]) => U.pickDraftSlot(at, slot as U.DraftSlot, id).state, { ...s, draft });
}

describe('o que a tela promete', () => {
  it.each(['RIVALS', 'BATTLES', 'WEEKEND', 'ARENA'] as const)('%s: joga quem foi anunciado, e a vitória paga o que estava escrito', (id) => {
    for (const seed of SEEDS) {
      const s = club(seed), { game, win } = utModes(s, FRIDAY)[id], at = seat(s, id, FRIDAY);
      expect(at.liveMatch!.opponent.name, `clube ${seed}`).toBe(game!.rival.name);
      const after = close(at, true, FRIDAY);
      expect(after.utCoins - s.utCoins, `clube ${seed}`).toBe(win.coins);
      expect(id === 'BATTLES' ? U.getSquadBattlesWeek(after, FRIDAY).points : after.rivalsPoints - s.rivalsPoints, `clube ${seed}`).toBe(win.points);
    }
  });

  it('a sequência aberta dobra os pontos do Rivals, e as moedas não', () => {
    const s = play(play(club(), 'RIVALS'), 'RIVALS'), { RIVALS } = utModes(s, FRIDAY);
    expect(RIVALS).toMatchObject({ double: true, win: { coins: U.RIVALS_HOUSE_COINS, points: 2 * U.RIVALS_HOUSE_POINTS } });
    const after = play(s, 'RIVALS');
    expect([after.utCoins - s.utCoins, after.rivalsPoints - s.rivalsPoints]).toEqual([RIVALS.win.coins, RIVALS.win.points]);
  });

  it.each([['RIVALS', 'RIVALS'], ['ARENA', 'TABLE']] as const)('%s: o prêmio fica pronto na vitória que falta, nem antes', (id, due) => {
    let s = club();
    const goal = utModes(s, FRIDAY)[id].goal!;
    for (let left = goal.target - goal.at; left > 0; left--) {
      expect(H.dueRewards(s, FRIDAY).filter((d) => d.id === due), `faltando ${left}`).toEqual([]);
      s = play(s, id);
    }
    expect(H.dueRewards(s, FRIDAY).filter((d) => d.id === due)).toMatchObject([{ wins: goal.target, rewards: [goal.reward] }]);
    // O próximo prêmio é outro, mais adiante.
    expect(utModes(s, FRIDAY)[id].goal!.target).toBeGreaterThan(goal.target);
  });

  it('pagas as três metas da semana, o Rivals aponta o checkpoint da divisão', () => {
    const s = rivalsWeek(club(), 12, [3, 7, 12]), { goal } = utModes(s, WEDNESDAY).RIVALS;
    expect(goal).toMatchObject({ at: s.rivalsPoints, unit: 'POINTS', reward: U.RIVALS_CHECKPOINTS[0].reward });
    expect(U.divisionForPoints(goal!.target)).toBe(U.RIVALS_CHECKPOINTS[0].division);
    expect(U.divisionForPoints(goal!.target - 1)).not.toBe(U.RIVALS_CHECKPOINTS[0].division);
  });

  it('na liga dos elencos, a faixa anunciada é a que a vitória alcança ou, se ela não basta, a próxima', () => {
    const s = club(), week = (n: number): UtState => ({ ...s, featuredBattles: { ...U.getSquadBattlesWeek(s, WEDNESDAY), points: n } });
    const tierAt = (n: number) => U.squadBattlesStanding(week(n), WEDNESDAY).tier;
    let reached = 0;
    for (const points of [0, 900, 9_000, 20_000, 30_000]) {
      const { goal, win } = utModes(week(points), WEDNESDAY).BATTLES, today = U.SQUAD_BATTLES_REWARDS.indexOf(tierAt(points));
      expect(tierAt(goal!.target), `${points} pontos`).toMatchObject({ label: goal!.label, reward: goal!.reward });
      expect(tierAt(goal!.target - 1).label, `${points} pontos`).not.toBe(goal!.label);
      const after = tierAt(points + win.points), enough = goal!.target <= points + win.points;
      expect(goal!.label, `${points} pontos`).toBe(enough ? after.label : U.SQUAD_BATTLES_REWARDS[today - 1].label);
      reached += Number(enough);
    }
    // Os dois casos aparecem nas cinco pontuações.
    expect([reached > 0, reached < 5]).toEqual([true, true]);
  });

  it('no Weekend Major, vencer até a faixa e perder o resto paga o prêmio dela', () => {
    let s = club();
    const goal = utModes(s, FRIDAY).WEEKEND.goal!;
    for (let game = 0; game < U.WEEKEND_MAJOR_MATCHES; game++) s = play(s, 'WEEKEND', game < goal.target);
    expect(H.dueRewards(s, FRIDAY).filter((d) => d.id === 'WEEKEND')).toMatchObject([{ wins: goal.target, rewards: [goal.reward] }]);
  });

  it('faixa que as partidas restantes não alcançam não é meta', () => {
    let s = club();
    for (let game = 0; game < 12; game++) s = play(s, 'WEEKEND', game < 5);
    expect(utModes(s, FRIDAY).WEEKEND).toMatchObject({ played: 12, goal: null });
  });
});

describe('Draft', () => {
  it('o próximo já sai com a chave que a inscrição abre, mesmo para quem não pode pagar', () => {
    for (const seed of SEEDS) {
      const s = club(seed), next = utModes(s, WEDNESDAY).DRAFT, paid = utModes(U.startUtDraft(s, WEDNESDAY).state, WEDNESDAY).DRAFT;
      expect([next.status, next.picks, paid.status, paid.picks]).toEqual(['FORA', 0, 'MONTANDO', 0]);
      expect(paid.game).toEqual(next.game);
      expect(utModes({ ...s, utCoins: 0 }, WEDNESDAY).DRAFT).toEqual(next);
    }
  });

  it('cada vitória sobe o prêmio para o anunciado, e a derrota paga o que já estava garantido', () => {
    let s = drafted(club());
    for (let round = 0; round < 2; round++) {
      const { DRAFT } = utModes(s, WEDNESDAY);
      expect(DRAFT).toMatchObject({ status: 'JOGANDO', round, picks: U.DRAFT_PICKS, goal: { at: round, target: round + 1, reward: U.DRAFT_REWARDS[round + 1] } });
      expect(DRAFT.game).toMatchObject({ mapId: s.draft!.mapId, rival: { name: seat(s, 'DRAFT', WEDNESDAY).liveMatch!.opponent.name } });
      s = play(s, 'DRAFT', true, WEDNESDAY);
    }
    s = play(s, 'DRAFT', false, WEDNESDAY);
    expect(utModes(s, WEDNESDAY).DRAFT).toMatchObject({ status: 'ENCERRADO', game: null, goal: null });
    expect(H.dueRewards(s, WEDNESDAY)[0]).toMatchObject({ id: 'DRAFT', wins: 2, rewards: [U.DRAFT_REWARDS[2]] });
  });
});

describe('Squad Battles', () => {
  it('vem na dificuldade mais alta em que o clube ainda é o favorito', () => {
    for (const seed of SEEDS) {
      const s = club(seed), { squad, difficulty, game } = utModes(s, WEDNESDAY).BATTLES;
      const chances = U.FEATURED_DIFFICULTIES.map((d) => U.utChance(U.clubFixture(s, U.featuredRival(squad, d.level), undefined, WEDNESDAY))!);
      const at = U.FEATURED_DIFFICULTIES.indexOf(difficulty);
      expect(game!.chance).toBe(chances[at]);
      if (at) expect(chances[at]).toBeGreaterThanOrEqual(0.5);
      for (const harder of chances.slice(at + 1)) expect(harder).toBeLessThan(0.5);
    }
  });

  it('elenco jogado sai da frente, e depois dos quatro vêm outros quatro', () => {
    let s = club();
    const seen: string[] = [];
    for (let i = 0; i < 5; i++) {
      seen.push(utModes(s, WEDNESDAY).BATTLES.squad.id);
      s = play(s, 'BATTLES', i % 2 === 0, WEDNESDAY);
    }
    expect(new Set(seen.slice(0, 4)).size).toBe(4);
    expect(U.getSquadBattlesWeek(s, WEDNESDAY)).toMatchObject({ rotation: 2, wins: 3, losses: 2 });
  });
});

describe('Weekend Major', () => {
  const s = club();
  const weekend = (state: UtState, now: number) => utModes(state, now).WEEKEND;

  it('fechado diz quando abre e o que espera lá; aberto, quando fecha', () => {
    const top = { target: 13, reward: U.WEEKEND_MAJOR_TIERS.at(-1)!.reward };
    const [before, during] = [U.swissWindow(WEDNESDAY), U.swissWindow(FRIDAY)];
    expect(weekend(s, WEDNESDAY)).toMatchObject({ open: false, game: null, turnsAt: before.opensAt, goal: { at: 0, ...top } });
    expect(weekend(s, FRIDAY)).toMatchObject({ open: true, played: 0, turnsAt: during.closesAt, goal: { at: 0, target: 5 } });
    // Jogou as quinze: agora só na outra sexta.
    let over = s;
    for (let game = 0; game < U.WEEKEND_MAJOR_MATCHES; game++) over = play(over, 'WEEKEND', game < 6);
    expect(weekend(over, FRIDAY)).toMatchObject({ open: false, game: null, turnsAt: during.opensAt + 7 * DAY, goal: { at: 0, ...top } });
  });

  it('prêmio do fim de semana passado por pegar segura a campanha nova, com a janela aberta', () => {
    const late = play(s, 'WEEKEND'), next = FRIDAY + 7 * DAY;
    expect(weekend(late, next)).toMatchObject({ open: true, game: null });
    expect(weekend(H.claimDue(late, H.dueRewards(late, next)[0], next).state, next).game).not.toBeNull();
  });
});

describe('o modo da vez', () => {
  const s = play(club(), 'ARENA', false, WEDNESDAY), draft = drafted(s), building = U.startUtDraft(s, WEDNESDAY).state;
  const CASES: [string, UtState, number, UtModeId][] = [
    ['a primeira partida do clube', club(), FRIDAY, 'RIVALS'],
    ['o que tem hora para fechar', rivalsWeek(draft, 2), FRIDAY, 'WEEKEND'],
    ['a meta da semana a uma vitória', rivalsWeek(draft, 2), WEDNESDAY, 'RIVALS'],
    ['o Draft que já foi pago', rivalsWeek(draft, 1), WEDNESDAY, 'DRAFT'],
    ['o Draft com escolha por fazer', building, WEDNESDAY, 'DRAFT'],
    ['o Rivals enquanto a semana paga', rivalsWeek(s, 4, [3]), WEDNESDAY, 'RIVALS'],
    ['os elencos do dia com a semana do Rivals paga', rivalsWeek(s, 12, [3, 7, 12]), WEDNESDAY, 'BATTLES'],
  ];
  const PLAYS: Partial<Record<H.UtStep['kind'], UtModeId>> = { WEEKEND: 'WEEKEND', GOAL: 'RIVALS', DRAFT: 'DRAFT', RIVALS: 'RIVALS', BATTLES: 'BATTLES' };

  it.each(CASES)('%s, e a Casa manda jogar o mesmo', (_, state, now, mode) => {
    expect(modeOfNow(utModes(state, now))).toBe(mode);
    expect(H.utSteps(state, now).flatMap((step) => PLAYS[step.kind] ?? [])[0]).toBe(mode);
  });
});

it('com vaga aberta no quinteto nada quebra: sem chance no que joga o clube, com chance no Draft', () => {
  const s = club(), open: UtState = { ...s, activeSquad: { ...s.activeSquad, AWP: null } };
  for (const now of [WEDNESDAY, FRIDAY]) {
    const { RIVALS, BATTLES, WEEKEND, DRAFT, ARENA } = utModes(open, now);
    for (const { game } of [RIVALS, BATTLES, ARENA]) expect(game!.chance).toBeNull();
    expect(WEEKEND).toMatchObject({ open: now === FRIDAY, game: null });
    expect(DRAFT.game!.chance).toBeGreaterThan(0);
  }
});
