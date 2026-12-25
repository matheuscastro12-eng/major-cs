// A Casa do clube: em que ordem ela manda fazer as coisas, o que entrega na mão da pessoa e o que conta como novidade.
import { beforeAll, describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { createUtCard, getUtTemplate, UT_CARD_CATALOG } from './cards.ts';
import * as H from './home.ts';
import type { UtStep } from './home.ts';
import { auctionNet } from './market.ts';
import { TEAM_WORTH } from './power.ts';
import { rollPack } from './store.ts';
import * as U from './utEngine.ts';
import type { UtCard, UtState } from './utEngine.ts';

const DAY = 86_400_000;
/** Sexta, com o Weekend Major aberto, e a quarta antes dela, com ele fechado. */
const FRIDAY = Date.UTC(2026, 11, 25, 16), WEDNESDAY = FRIDAY - 2 * DAY;

let copies = 0;
const copy = (template: U.UtCardTemplate): UtCard => createUtCard(template, 1, `h${++copies}`);
const club = (seed = 5): UtState => ({ ...U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed }), unopenedPacks: {} });
const give = (s: UtState, ...added: UtCard[]): UtState => ({ ...s, clubCards: [...s.clubCards, ...added] });
const starter = (s: UtState, role: UtCard['role']) => s.clubCards.find((c) => c.id === s.activeSquad[role])!;
/** A primeira carta comum da função dentro da faixa, de um jogador que o clube não tem. */
const find = (s: UtState, role: UtCard['role'], min: number, max: number) =>
  copy(UT_CARD_CATALOG.find((t) => t.rarity === 'BASE' && t.role === role && t.overall >= min && t.overall <= max && !s.clubCards.some((c) => c.playerId === t.playerId))!);
const played = (s: UtState): UtState => ({
  ...s, history: [{ id: 'm1', mode: 'RIVALS', result: 'D', opponentName: 'Sem Kit', scoreUser: 9, scoreOpponent: 13, mapId: 'de_mirage', eloDelta: -8, points: -6, coins: 500, forfeit: false }],
});
/** Clube que já jogou, sem moeda para pôr ninguém numa trilha. */
const veteran = (seed = 5): UtState => ({ ...played(club(seed)), utCoins: 0 });
const rivalsWeek = (s: UtState, wins: number, now: number, claimed: number[] = []): UtState => ({ ...s, rivalsWeek: { ...U.getRivalsWeek(s, now), wins, claimed } });
const campaign = (s: UtState, wins: number, losses: number): UtState => {
  const at = U.enterWeekend(s, FRIDAY);
  const results = Array.from({ length: wins + losses }, (_, i) => ({ matchId: `c${i}`, opponentName: 'Sem Kit', mapId: 'de_mirage' as const, won: i < wins, scoreUser: 13, scoreOpponent: 7 }));
  return { ...at, weekendMajor: { ...at.weekendMajor!, wins, losses, results } };
};
const kinds = (steps: UtStep[]) => steps.map((x) => x.kind);

describe('o que fazer agora', () => {
  it('clube novo abre o pack que ganhou e já tem um jogo esperando', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const steps = H.utSteps(U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed }), WEDNESDAY);
      expect(kinds(steps), `clube ${seed}`).toEqual(['PACK', 'RIVALS']);
    }
  });

  it('o primeiro jogo é o que a entrada marcou, mesmo com o Weekend Major aberto; do segundo em diante, vale a pressa', () => {
    expect(kinds(H.utSteps(club(), FRIDAY))).toEqual(['RIVALS', 'WEEKEND']);
    expect(kinds(H.utSteps(veteran(), FRIDAY))).toEqual(['WEEKEND', 'RIVALS']);
  });

  it('prêmio, pack e escalação vêm antes de jogar, e o que tem hora para acabar vem antes do que espera', () => {
    const s = played(rivalsWeek(club(), 6, FRIDAY));
    const everything: UtState = {
      ...give(s, find(s, 'AWP', 86, 95)), unopenedPacks: { BRONZE: 2, MAJOR_FOIL: 1 }, unopenedCapsules: { MAJOR: 1 },
    };
    const dme: H.ReadyDme = { challengeId: 'x', ids: [], reward: { coins: 9_000 }, gets: 9_000, gives: 100 };
    const steps = H.utSteps(everything, FRIDAY, { dme });
    expect(kinds(steps)).toEqual(['DUE', 'PACK', 'CAPSULE', 'BENCH', 'WEEKEND', 'EVO', 'GOAL', 'DME']);
    // O pack mais caro primeiro, com a conta de todos.
    expect(steps[1]).toMatchObject({ packId: 'MAJOR_FOIL', total: 3 });
  });

  it('partida aberta é a única coisa a fazer', () => {
    const s = { ...club(), unopenedPacks: { BRONZE: 1 } };
    expect(H.utSteps({ ...s, liveMatch: U.createRivalsMatch(s, WEDNESDAY) }, FRIDAY)).toEqual([{ kind: 'LIVE' }]);
  });

  it('com vaga aberta não manda jogar, e diz se o clube tem com quem completar', () => {
    const s = club();
    const open: UtState = { ...s, activeSquad: { ...s.activeSquad, AWP: null } };
    expect(H.utSteps(open, FRIDAY)).toEqual([{ kind: 'SQUAD', missing: ['AWP'], fill: true }]);
    expect(H.utSteps({ ...open, clubCards: s.clubCards.filter((c) => c.role !== 'AWP') }, FRIDAY)).toEqual([{ kind: 'SQUAD', missing: ['AWP'], fill: false }]);
  });

  it('a uma vitória da meta, a meta toma o lugar do Rivals comum', () => {
    for (const [wins, claimed, milestone] of [[2, [], 3], [6, [3], 7], [11, [3, 7], 12]] as const) {
      const steps = H.utSteps(rivalsWeek(veteran(), wins, WEDNESDAY, [...claimed]), WEDNESDAY);
      expect(steps).toMatchObject([{ kind: 'GOAL', milestone }]);
    }
    // Com as três pagas, os elencos do dia pagam mais do que o Rivals.
    expect(kinds(H.utSteps(rivalsWeek(veteran(), 12, WEDNESDAY, [3, 7, 12]), WEDNESDAY))).toEqual(['BATTLES']);
  });

  it('o Weekend Major só aparece com a janela aberta e partida por jogar', () => {
    const s = veteran();
    expect(H.utSteps(s, FRIDAY)[0]).toMatchObject({ kind: 'WEEKEND', left: U.WEEKEND_MAJOR_MATCHES, wins: 0, started: false });
    expect(H.utSteps(campaign(s, 4, 2), FRIDAY)[0]).toMatchObject({ kind: 'WEEKEND', left: U.WEEKEND_MAJOR_MATCHES - 6, wins: 4, started: true });
    expect(kinds(H.utSteps(s, WEDNESDAY))).not.toContain('WEEKEND');
    expect(kinds(H.utSteps(campaign(s, 10, 5), FRIDAY))).toEqual(['DUE', 'RIVALS']);
    // Prêmio do fim de semana passado por pegar: ele vem primeiro, e a campanha nova só abre depois.
    const late = campaign(s, 3, 1), next = FRIDAY + 7 * DAY;
    expect(kinds(H.utSteps(late, next))).toEqual(['DUE', 'RIVALS']);
    expect(kinds(H.utSteps(H.claimDue(late, H.dueRewards(late, next)[0], next).state, next))).toContain('WEEKEND');
  });

  it('evoluir entra depois da primeira partida e deixa de ser urgente com uma carta já subindo', () => {
    const s = club();
    expect(kinds(H.utSteps(s, WEDNESDAY))).toEqual(['RIVALS']);
    const [first, last] = H.utSteps(played(s), WEDNESDAY);
    expect(first.kind).toBe('EVO');
    expect(last.kind).toBe('RIVALS');
    const { evo } = first as Extract<UtStep, { kind: 'EVO' }>;
    expect(evo.points).toBeGreaterThan(0);
    expect(evo.after.overall).toBeGreaterThan(evo.card.overall);
    const climbing = U.startCardEvolution(played(s), evo.card.id, evo.trackId);
    expect(climbing.ok).toBe(true);
    expect(kinds(H.utSteps(climbing.state, WEDNESDAY))[0]).toBe('RIVALS');
    expect(H.bestEvo({ ...played(s), utCoins: 0, evoTickets: 0 })).toBeNull();
  });
});

describe('prêmio pronto', () => {
  const s = club();
  const drafting = U.startUtDraft(s, WEDNESDAY).state;
  const DUE: [string, UtState, number][] = [
    ['RIVALS', rivalsWeek(s, 7, WEDNESDAY), WEDNESDAY],
    ['CHECKPOINT', { ...s, division: 'DIV_8' }, WEDNESDAY],
    ['WEEKEND', campaign(s, 9, 6), FRIDAY],
    ['DRAFT', { ...drafting, draft: { ...drafting.draft!, status: 'ENCERRADO', wins: 2 } }, WEDNESDAY],
    ['TABLE', { ...s, arenaTables: { ...U.getArenaTables(s, WEDNESDAY), wins: 6 } }, WEDNESDAY],
    ['PASS', { ...s, seasonPass: { ...U.getSeasonPass(s, WEDNESDAY), xp: 3 * U.XP_PER_LEVEL, premiumUnlocked: true } }, WEDNESDAY],
  ];

  it.each(DUE)('%s: a Casa mostra, entrega o que prometeu e não oferece de novo', (id, state, now) => {
    const due = H.dueRewards(state, now).find((d) => d.id === id)!;
    expect(due.rewards.length).toBeGreaterThan(0);
    expect(H.utSteps(state, now)[0].kind).toBe('DUE');
    const paid = H.claimDue(state, due, now);
    expect(paid.ok).toBe(true);
    const { coins, packs = {} } = H.sumRewards(due.rewards);
    expect(paid.state.utCoins - state.utCoins).toBe(coins);
    for (const [pack, n] of Object.entries(packs)) expect(paid.state.unopenedPacks[pack as U.UtPackId], pack).toBe(n);
    expect(H.dueRewards(paid.state, now).filter((d) => d.id === id)).toEqual([]);
  });

  it('soma o que se conta e deixa o resto de fora', () => {
    expect(H.sumRewards([{ coins: 1_000, packs: { BRONZE: 1 } }, { coins: 500, packs: { BRONZE: 2, OURO_RMR: 1 }, draw: 'TOTW' }, { evoTickets: 1 }]))
      .toEqual({ coins: 1_500, packs: { BRONZE: 3, OURO_RMR: 1 }, capsules: undefined, evoTickets: 1 });
  });
});

describe('banco melhor que o quinteto', () => {
  const s = club();

  it('aponta quem entra, no lugar de quem, e o quinteto novo vale o que ela disse', () => {
    const star = find(s, 'AWP', 86, 95);
    const pick = H.benchPick(give(s, star), WEDNESDAY)!;
    expect(pick.swaps).toContainEqual({ card: star, out: starter(s, 'AWP') });
    // Cada nome sugerido se sente na partida: com o titular antigo de volta, a chance cai pelo menos um ponto.
    for (const { card, out } of pick.swaps) {
      const kept = { ...pick.state, activeSquad: { ...pick.state.activeSquad, [card.role]: out!.id } };
      expect(U.evenPoints(U.clubPower(pick.state, WEDNESDAY) - U.clubPower(kept, WEDNESDAY)), card.nick).toBeGreaterThanOrEqual(1);
    }
    expect(pick.points).toBeCloseTo(U.evenPoints(U.clubPower(pick.state, WEDNESDAY) - U.clubPower(s, WEDNESDAY)), 6);
    expect(pick.points).toBeGreaterThan(2);
    // Escalar não mexe em mais nada, e quem já jogou a carta não ouve de novo.
    expect({ ...pick.state, activeSquad: s.activeSquad }).toEqual(give(s, star));
    expect(H.benchPick(pick.state, WEDNESDAY)).toBeNull();
  });

  it('não insiste em troca que não se sente na partida', () => {
    for (let seed = 1; seed <= 20; seed++) expect(H.benchPick(club(seed), WEDNESDAY), `clube ${seed}`).toBeNull();
    const barely = find(s, 'AWP', starter(s, 'AWP').overall + 1, starter(s, 'AWP').overall + 1);
    expect(H.benchPick(give(s, barely), WEDNESDAY)).toBeNull();
  });

  it('titular subindo numa trilha fica no time', () => {
    const rich = { ...give(s, find(s, 'AWP', 86, 95)), utCoins: 99_999 };
    const track = U.EVO_TRACKS.find((t) => U.startCardEvolution(rich, starter(s, 'AWP').id, t.id).ok)!;
    const climbing = U.startCardEvolution(rich, starter(s, 'AWP').id, track.id).state;
    expect(H.benchPick(rich, WEDNESDAY)).not.toBeNull();
    expect(H.benchPick(climbing, WEDNESDAY)).toBeNull();
  });
});

describe('DME que já fecha', () => {
  /** Um clube com banco: dez packs abertos. */
  const deep = Array.from({ length: 10 }).reduce<UtState>((s, _, i) => U.openStorePack({ ...s, utCoins: 99_999 }, 'OURO_RMR', WEDNESDAY, 40 + i).state, club());
  const ready = H.openDmes(deep, WEDNESDAY).flatMap((id) => H.readyDme(deep, id, WEDNESDAY) ?? []);

  it('só oferece o que fecha com quem não faz falta', () => {
    expect(ready.length).toBeGreaterThan(0);
    const best = Object.values(U.autoBuildSquad(deep, 'FORCA', WEDNESDAY).state.activeSquad), five = Object.values(deep.activeSquad);
    for (const dme of ready) {
      expect(dme.ids, dme.challengeId).toHaveLength(5);
      expect(dme.ids.filter((id) => best.includes(id) || five.includes(id)), dme.challengeId).toEqual([]);
    }
  });

  /** Vendidas uma a uma pelo preço de referência, com a taxa já fora. */
  const sold = (cards: (U.UtCardTemplate & { untradeable?: boolean })[]) => cards.reduce((sum, c) => sum + (c.untradeable ? 0 : U.utMarketValue(c)), 0) * (1 - U.AUCTION_TAX);
  /** Cada pack e cada cápsula abertos e vendidos de verdade, em média. */
  const packs = {} as Record<U.UtPackId, number>, capsules = {} as Record<U.UtCapsuleId, number>;
  beforeAll(() => {
    const rng = makeRng(7), mean = (n: number, open: (i: number) => number) => Array.from({ length: n }, (_, i) => open(i)).reduce((sum, coins) => sum + coins, 0) / n;
    for (const p of U.UT_PACK_CATALOG) packs[p.id] = mean(1_500, () => sold(rollPack(p, rng)));
    // Todo item da tira sai das mesmas chances do prêmio. A que não está à venda dá carta presa ao clube.
    for (const c of U.UT_CAPSULE_CATALOG) capsules[c.id] = c.price === null ? 0 : mean(100, (i) => sold(U.spinCapsule(c.id, i)!.reel.map((d) => getUtTemplate(d.templateId)!)) / U.REEL_LENGTH);
  }, 60_000);

  it('a média que a tela mostra é a de abrir e vender de verdade', () => {
    for (const [id, coins] of Object.entries(packs)) expect(Math.abs(H.rewardResale({ packs: { [id]: 1 } }) - coins), id).toBeLessThan(coins * 0.08);
    for (const [id, coins] of Object.entries(capsules)) expect(Math.abs(H.rewardResale({ capsules: { [id]: 1 } }) - coins), id).toBeLessThanOrEqual(coins * 0.08);
    // O que não se vende não vira moeda na conta.
    expect(H.rewardResale({ coins: 3_000, coachId: 'guerri', draw: 'MAJOR_MVP', cosmeticIds: ['banner-veterano'], evoTickets: 1 })).toBe(3_000);
  });

  it('em 160 clubes, nenhuma sugestão deixa a pessoa com menos do que vendendo as cinco', () => {
    const kinds = [['OURO_RMR', 4], ['OURO_RMR', 10], ['BRONZE', 12], ['MAJOR_FOIL', 5]] as const;
    let offers = 0;
    for (let n = 0; n < 160; n++) {
      const [pack, count] = kinds[n % 4];
      let s = club(n + 1);
      for (let i = 0; i < count; i++) s = U.openStorePack({ ...s, utCoins: 999_999 }, pack, FRIDAY, n * 100 + i).state;
      // Quem joga já pôs os melhores em campo.
      s = U.autoBuildSquad(s, 'FORCA', FRIDAY).state;
      const open = H.openDmes(s, FRIDAY);
      // Os três que já deram prejuízo, em todo clube, e os outros em rodízio.
      for (const id of new Set(['reciclagem-destaque', 'quinteto-br-80', 'veteranos-de-major', open[n % open.length]])) {
        const dme = H.readyDme(s, id, FRIDAY);
        if (!dme) continue;
        offers++;
        const paid = <K extends string>(won: Partial<Record<K, number>> = {}, each: Record<K, number>) => (Object.entries(won) as [K, number][]).reduce((sum, [k, count]) => sum + each[k] * count, 0);
        const gets = (dme.reward.coins ?? 0) + paid(dme.reward.packs, packs) + paid(dme.reward.capsules, capsules);
        expect(gets, `clube ${n}, ${id}`).toBeGreaterThan(sold(s.clubCards.filter((c) => dme.ids.includes(c.id))));
      }
    }
    expect(offers).toBeGreaterThan(0);
  }, 60_000);

  it('entregar gasta as cinco, paga o prêmio e tira o desafio da lista', () => {
    for (const dme of ready) {
      const done = H.deliverDme(deep, dme, WEDNESDAY);
      expect(done.ok, dme.challengeId).toBe(true);
      expect(done.state.clubCards.some((c) => dme.ids.includes(c.id))).toBe(false);
      expect(done.state.activeSquad).toEqual(deep.activeSquad);
      expect(done.state.utCoins - deep.utCoins).toBe(dme.reward.coins ?? 0);
    }
  });
});

describe('DME que paga em quem joga', () => {
  const PACKS = [['BRONZE', 6], ['OURO_RMR', 6], ['OURO_RMR', 20], ['MAJOR_FOIL', 8], ['LENDAS_BR', 8]] as const;
  /** Clubes que já puseram os melhores em campo, com o que cada um alcança. */
  const clubs = Array.from({ length: 40 }, (_, n) => {
    const [pack, count] = PACKS[n % PACKS.length];
    let s = club(n + 1);
    for (let i = 0; i < count; i++) s = U.openStorePack({ ...s, utCoins: 999_999 }, pack, FRIDAY, n * 100 + i).state;
    s = U.autoBuildSquad(s, 'FORCA', FRIDAY).state;
    return { s, star: H.starDme(s, FRIDAY) };
  });
  const offers = clubs.flatMap(({ s, star }) => (star ? [{ s, star }] : []));
  const seats = (cards: UtCard[]) => Object.fromEntries(cards.map((c) => [c.role, c.id])) as U.UtSquad;
  const top = (fits: (t: U.UtCardTemplate) => boolean) =>
    PLAYER_ROLES.map((role) => copy([...UT_CARD_CATALOG].filter((t) => t.role === role && fits(t)).sort((a, b) => b.overall - a.overall)[0]));

  it('diz o que a carta põe na partida, e a média do sorteio é a dos que podem vir', () => {
    expect(new Set(offers.map(({ star }) => star.challengeId)).size).toBeGreaterThan(1);
    for (const { s, star } of offers) {
      const plays = star.cards.map(({ card }) => {
        const mine = copy(card), next = U.setSquadCard(give(s, mine), card.role, mine.id);
        return next.ok ? Math.max(0, U.evenPoints(U.clubPower(next.state, FRIDAY) - U.clubPower(s, FRIDAY))) : 0;
      });
      star.cards.forEach((c, i) => expect(c.points, `${star.challengeId} ${c.card.nick}`).toBeCloseTo(plays[i], 6));
      if (plays.length) expect(star.points).toBeCloseTo(plays.reduce((a, b) => a + b, 0) / plays.length, 6);
      expect(star.points).toBeGreaterThanOrEqual(2);
    }
  });

  it('gasta só quem não faz falta, por menos do que a carta custaria, e entrega o que mostrou', () => {
    for (const { s, star } of offers) {
      const best = Object.values(U.autoBuildSquad(s, 'FORCA', FRIDAY).state.activeSquad), five = s.clubCards.filter((c) => star.ids.includes(c.id));
      expect(five).toHaveLength(5);
      expect(star.ids.filter((id) => best.includes(id) || Object.values(s.activeSquad).includes(id))).toEqual([]);
      expect(star.gives).toBeCloseTo(five.reduce((sum, c) => sum + auctionNet(c), 0), 6);
      const price = star.cards.reduce((sum, c) => sum + U.utMarketValue(c.card), 0) / star.cards.length + (star.reward.coins ?? 0);
      if (star.cards.length) expect(star.gives, star.challengeId).toBeLessThanOrEqual(price);
      const done = H.deliverStar(s, star, FRIDAY);
      expect([done.ok, done.state.utCoins - s.utCoins]).toEqual([true, star.reward.coins ?? 0]);
      expect(done.state.clubCards.some((c) => star.ids.includes(c.id))).toBe(false);
      expect(done.rewardCards.map((c) => star.cards.some((x) => x.card.templateId === c.templateId))).toEqual(star.cards.length ? [true] : []);
      expect(H.starDme(done.state, FRIDAY)?.challengeId).not.toBe(star.challengeId);
    }
  });

  it('no sorteio, cada um vem tantas vezes quanto os outros', () => {
    const { s, star } = offers.find((o) => o.star.cards.length > 1)!, rolls = 300 * star.cards.length, came = new Map<string, number>();
    for (let seed = 0; seed < rolls; seed++) {
      const [card] = H.deliverStar({ ...s, seed }, star, FRIDAY).rewardCards;
      came.set(card.templateId, (came.get(card.templateId) ?? 0) + 1);
    }
    for (const { card } of star.cards) expect(Math.abs((came.get(card.templateId) ?? 0) - 300), card.nick).toBeLessThan(75);
  }, 30_000);

  it('cala quando a lenda não se sente na partida, ou quando as cinco valem mais do que ela', () => {
    const bench = clubs.flatMap(({ s }) => s.clubCards).slice(0, 120).map((c) => ({ ...c, id: `b${++copies}` }));
    const stars = top(() => true);
    expect(H.starDme({ ...club(), clubCards: [...stars, ...bench], activeSquad: seats(stars) }, FRIDAY)).toBeNull();
    // O mesmo desafio fechado duas vezes: com as cinco de antes, e com cinco que custam mais do que a carta que viria.
    const { s, star } = offers.find((o) => o.star.cards.length === 1)!, [{ card, out }] = star.cards;
    const five = U.getActiveSquad(s).map((c) => (c === out ? c : { ...c, overall: 99 }));
    const holds = (spare: UtCard[]) => {
      const at: UtState = { ...s, clubCards: [...five, ...spare], activeSquad: seats(five) };
      return [U.suggestSbcCards(at, star.challengeId, FRIDAY).valid, H.starDme(at, FRIDAY)?.challengeId];
    };
    const cheap = s.clubCards.filter((c) => star.ids.includes(c.id));
    const dear = cheap.map((c): UtCard => (c.role === card.role ? c : { ...c, overall: 90, rarity: 'LENDA', untradeable: false }));
    expect(holds(cheap)).toEqual([true, star.challengeId]);
    expect(holds(dear)).toEqual([true, undefined]);
  });

  it('o técnico conta contra o melhor que o clube já pode chamar, e já assume', () => {
    // Dois que só falam espanhol no meio de brasileiros: o guerri traduz, os livres não. No banco, um clube brasileiro inteiro.
    const base = UT_CARD_CATALOG.filter((t) => t.rarity === 'BASE' && t.nationality === 'BR');
    const homes = [...new Set(base.map((t) => t.realClubId))].map((id) => PLAYER_ROLES.flatMap((role) => base.find((t) => t.realClubId === id && t.role === role) ?? [])).filter((five) => five.length === 5);
    const [br, es] = [top((t) => t.rarity === 'BASE' && t.nationality === 'BR'), top((t) => t.rarity === 'BASE' && ['AR', 'CL', 'UY', 'MX', 'PE', 'CO'].includes(t.nationality))];
    const tries = homes.flatMap((home) => PLAYER_ROLES.flatMap((_, a) => PLAYER_ROLES.slice(a + 1).map((_, b) => {
      const five = br.map((c, i) => (i === a || i === a + 1 + b ? es[i] : c));
      return { ...club(), clubCards: [...five, ...home.map(copy)], activeSquad: seats(five) } satisfies UtState;
    })));
    const s = tries.find((x) => H.starDme(x, FRIDAY)?.coach)!, star = H.starDme(s, FRIDAY)!, { signs, best } = star.coach!;
    const even = (coach: U.UtCoach) => U.coachValue(coach, U.getActiveSquad(s), U.powerContext(s, FRIDAY)).even;
    expect(U.coachesOf(s)).not.toContain(signs);
    for (const free of U.coachesOf(s)) expect(even(free)).toBeLessThanOrEqual(even(best));
    expect(star.points).toBeCloseTo(even(signs) - even(best), 6);
    const done = H.deliverStar(s, star, FRIDAY);
    expect([done.ok, done.state.coachId]).toEqual([true, signs.id]);
  });

  it('vem depois da escalação e antes de jogar, e quem já passou por ela a encontra como a próxima', () => {
    const [{ star }] = offers, s = played(offers[0].s), ready = { ...s, unopenedPacks: { BRONZE: 1 } };
    expect(kinds(H.utSteps(ready, FRIDAY, { star })).slice(0, 3)).toEqual(['PACK', 'STAR', 'WEEKEND']);
    expect(kinds(H.utSteps(s, FRIDAY, { star, starSeen: true })).slice(0, 2)).toEqual(['WEEKEND', 'STAR']);
    // Com gente melhor no banco, escalar vem antes de gastar carta.
    const weak = Object.fromEntries(PLAYER_ROLES.map((role) => [role, [...s.clubCards].filter((c) => c.role === role).sort((a, b) => a.overall - b.overall)[0].id])) as U.UtSquad;
    const behind = kinds(H.utSteps({ ...s, activeSquad: weak }, FRIDAY, { star }));
    expect(behind).toContain('BENCH');
    expect(behind).not.toContain('STAR');
  });

  it('os títulos da tela dizem lenda e Major MVP: é o que os desafios pagam', () => {
    for (const { challenge: { id, reward } } of U.listSbcs(club(), FRIDAY)) {
      if (reward.templateId) expect(getUtTemplate(reward.templateId)!.rarity, id).toBe('LENDA');
      if (reward.draw) expect(reward.draw, id).toBe('MAJOR_MVP');
    }
  });
});

describe('chance de o pack melhorar o time', () => {
  it('bate com o sorteio de verdade', () => {
    const s = club(), five = U.getActiveSquad(s);
    for (const pack of U.UT_PACK_CATALOG) {
      const rng = makeRng(7), rolls = 4_000;
      let hits = 0;
      // Quem já é titular em outra função não pode entrar uma segunda vez.
      const enters = (t: U.UtCardTemplate) => t.overall > starter(s, t.role).overall && !five.some((c) => c.role !== t.role && c.playerId === t.playerId);
      for (let i = 0; i < rolls; i++) hits += Number(rollPack(pack, rng).some(enters));
      expect(Math.abs(U.packUpgrade(s, pack) - hits / rolls), pack.id).toBeLessThan(0.03);
    }
  });

  it('cai quando o quinteto sobe, e zera com os melhores do jogo', () => {
    const [bronze] = U.UT_PACK_CATALOG, s = club();
    const top = PLAYER_ROLES.map((role) => copy([...UT_CARD_CATALOG].filter((t) => t.role === role).sort((a, b) => b.overall - a.overall)[0]));
    const best: UtState = { ...give(s, ...top), activeSquad: Object.fromEntries(top.map((c) => [c.role, c.id])) as U.UtSquad };
    expect(U.packUpgrade(best, bronze)).toBe(0);
    const mixed: UtState = { ...best, activeSquad: { ...best.activeSquad, AWP: s.activeSquad.AWP } };
    expect(U.packUpgrade(mixed, bronze)).toBeGreaterThan(0);
    expect(U.packUpgrade(mixed, bronze)).toBeLessThan(U.packUpgrade(s, bronze));
  });
});

describe('pack de boas-vindas', () => {
  const created = (seed: number, trio = 0): UtState => U.createUtState({ clubName: 'Brasa', clubTag: 'BRS', seed, core: U.starterCores(seed)[trio] });

  it('traz alguém para o quinteto em todo clube novo, com qualquer trio, e a Casa manda escalar em seguida', () => {
    for (let seed = 1; seed <= 90; seed++) {
      const s = created(seed, seed % 3), { state, cards } = U.openStorePack(s, 'BRONZE', WEDNESDAY);
      expect(cards.length).toBe(U.getUtPack('BRONZE')!.cards);
      expect(new Set(cards.map((c) => c.templateId)).size).toBe(cards.length);
      expect(Math.max(...cards.map((c) => U.cardPoints(s, c, WEDNESDAY)?.points ?? 0)), `clube ${seed}`).toBeGreaterThanOrEqual(TEAM_WORTH);
      expect(kinds(H.utSteps(state, WEDNESDAY))[0], `clube ${seed}`).toBe('BENCH');
      // A mesma semente no mesmo clube revela as mesmas cartas.
      expect(U.openStorePack(created(seed, seed % 3), 'BRONZE', WEDNESDAY).cards).toEqual(cards);
    }
  });

  it('mostra as chances dele: as dos packs que cumprem o que ele promete', () => {
    const s = created(5), pack = U.getUtPack('BRONZE')!, sure = U.promisedCards(s, 'BRONZE', WEDNESDAY), rolls = 4_000;
    const pulls = Array.from({ length: rolls }, (_, seed) => U.openStorePack(s, 'BRONZE', WEDNESDAY, seed).cards);
    const floor = { '88+': 88, '84-87': 84, '80-83': 80, '<80': 0 }, bands = Object.keys(floor) as U.OverallBandId[];
    const check = (odds: { id: string; perCard: number; perPack: number }[], of: (c: UtCard) => string) => {
      for (const { id, perCard, perPack } of odds) {
        expect(Math.abs(perPack - pulls.filter((cards) => cards.some((c) => of(c) === id)).length / rolls), id).toBeLessThan(0.03);
        expect(Math.abs(perCard - pulls.flat().filter((c) => of(c) === id).length / rolls / pack.cards), id).toBeLessThan(0.02);
      }
    };
    check(U.packOverallBands(pack, sure), (c) => bands.find((id) => c.overall >= floor[id])!);
    check(U.packRarities(pack, sure), (c) => c.rarity);
    // A loja continua com as do sorteio de sempre.
    for (const { id, perCard, perPack } of U.packRarities(pack)) {
      expect(perCard).toBeCloseTo(pack.odds[id], 9);
      expect(perPack).toBeCloseTo(1 - (1 - pack.odds[id]) ** pack.cards, 9);
    }
  });

  it('é um só: o Bronze seguinte, a oferta do dia e o clube de antes seguem o sorteio de sempre', () => {
    const s = created(5);
    const next = { ...U.openStorePack(s, 'BRONZE', WEDNESDAY).state, unopenedPacks: { BRONZE: 1 } };
    const { firstPack, ...old } = s;
    expect(firstPack).toBe(true);
    for (const plain of [next, old]) {
      expect(U.promisedCards(plain, 'BRONZE', WEDNESDAY)).toBeNull();
      expect(U.openStorePack(plain, 'BRONZE', WEDNESDAY).cards).toEqual(U.openUtPack(plain, 'BRONZE').cards);
    }
    for (const { id } of U.UT_PACK_CATALOG.slice(1)) expect(U.promisedCards({ ...s, unopenedPacks: { BRONZE: 1, [id]: 1 } }, id, WEDNESDAY)).toBeNull();
    // Comprar um Bronze na oferta do dia não gasta a promessa do que está guardado.
    const day = Array.from({ length: 60 }, (_, d) => WEDNESDAY + d * DAY).find((now) => U.dailyPackDeal(s, now).pack.id === 'BRONZE')!;
    const deal = U.openDailyDeal(s, day);
    expect(deal.ok).toBe(true);
    expect(deal.cards).toEqual(U.openUtPack(s, 'BRONZE').cards);
    expect(U.promisedCards(deal.state, 'BRONZE', WEDNESDAY)!.size).toBeGreaterThan(0);
  });

  it('com vaga aberta, quem vem fecha a vaga; com os melhores do jogo em campo, não promete ninguém', () => {
    const s = created(5), open: UtState = { ...s, activeSquad: { ...s.activeSquad, AWP: null } };
    expect(new Set([...U.promisedCards(open, 'BRONZE', WEDNESDAY)!].map((t) => t.role))).toEqual(new Set(['AWP']));
    for (let seed = 0; seed < 20; seed++) expect(U.openStorePack(open, 'BRONZE', WEDNESDAY, seed).cards.some((c) => c.role === 'AWP')).toBe(true);
    const top = PLAYER_ROLES.map((role) => copy([...UT_CARD_CATALOG].filter((t) => t.role === role).sort((a, b) => b.overall - a.overall)[0]));
    const best: UtState = { ...give(s, ...top), activeSquad: Object.fromEntries(top.map((c) => [c.role, c.id])) as U.UtSquad };
    expect(U.promisedCards(best, 'BRONZE', WEDNESDAY)).toBeNull();
    expect(U.openStorePack(best, 'BRONZE', WEDNESDAY)).toMatchObject({ ok: true, state: { unopenedPacks: { BRONZE: 0 } } });
  });
});

describe('desde a última vez', () => {
  const s = club();
  const news = (state: UtState, seen: H.UtSeen, now: number) => H.newsSince(state, seen, now).map((n) => n.kind);

  it('quem acabou de olhar não tem novidade', () => {
    for (const now of [WEDNESDAY, FRIDAY]) expect(H.newsSince(s, H.lookAround(s, now), now)).toEqual([]);
  });

  it('conta os leilões que fecharam desde então, do mais novo ao mais antigo', () => {
    const event = (kind: U.UtAuctionEventKind, listingId: string): U.UtAuctionEvent => ({ kind, listingId, nick: listingId, coins: 0 });
    const old = { ...s, market: { ...s.market, log: [event('VENDIDA', 'a')] } };
    const seen = H.lookAround(old, WEDNESDAY);
    const later = { ...s, market: { ...s.market, log: [event('ARREMATADA', 'c'), event('LANCE_SUPERADO', 'b'), event('VENDIDA', 'a')] } };
    expect(H.newsSince(later, seen, WEDNESDAY)).toEqual([{ kind: 'AUCTION', event: event('ARREMATADA', 'c') }, { kind: 'AUCTION', event: event('LANCE_SUPERADO', 'b') }]);
  });

  it('na semana nova diz quem entrou e quem saiu da Seleção', () => {
    const before = U.teamOfTheWeek(U.weekOf(WEDNESDAY)), after = U.teamOfTheWeek(U.weekOf(WEDNESDAY + 7 * DAY));
    const out = before.find((p) => !after.some((a) => a.playerId === p.playerId))!, into = after.find((p) => !before.some((b) => b.playerId === p.playerId))!;
    const base = (playerId: string) => copy(UT_CARD_CATALOG.find((t) => t.playerId === playerId && t.rarity === 'BASE')!);
    const mine = give(s, base(out.playerId), base(into.playerId));
    const list = H.newsSince(mine, H.lookAround(mine, WEDNESDAY), WEDNESDAY + 7 * DAY);
    expect(list).toContainEqual(expect.objectContaining({ kind: 'FIRE_IN', card: expect.objectContaining({ playerId: into.playerId }) }));
    expect(list).toContainEqual(expect.objectContaining({ kind: 'FIRE_OUT', card: expect.objectContaining({ playerId: out.playerId }) }));
    expect(list.map((n) => n.kind)).toContain('WEEK');
  });

  it('o Weekend Major que abriu e a oferta do dia novo aparecem uma vez', () => {
    const seen = H.lookAround(s, WEDNESDAY);
    expect(news(s, seen, FRIDAY)).toEqual(['WEEKEND', 'DEAL']);
    expect(news(s, H.lookAround(s, FRIDAY), FRIDAY + 3_600_000)).toEqual([]);
    expect(news({ ...s, packDealDay: '2026-12-25' }, seen, FRIDAY)).toEqual(['WEEKEND']);
  });
});

describe('save', () => {
  it('pack que saiu do catálogo não vira passo nem derruba a tela', () => {
    const s = { ...club(), unopenedPacks: { ANTIGO: 3 } as UtState['unopenedPacks'], unopenedCapsules: { SUMIU: 1 } as UtState['unopenedCapsules'] };
    expect(kinds(H.utSteps(s, WEDNESDAY))).toEqual(['RIVALS']);
  });

  it('toda edição de carta da casa tem modelo', () => {
    for (const c of club().clubCards) expect(getUtTemplate(c.templateId)).toBeTruthy();
  });
});
