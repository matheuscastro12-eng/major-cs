// Profundidade da Fase 1: escada e sequência do Rivals, trilha Premium e marcos, faixas de overall, mercado, DMEs, EVO, Major e mesas.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createUtCard, getUtTemplate, UT_CARD_CATALOG } from './cards.ts';
import { finishRivalsMatch } from './rivalsMatch.ts';
import { rollPack } from './store.ts';
import * as U from './utEngine.ts';
import type { SwissRun, UtCard, UtMatchRecord, UtState } from './utEngine.ts';

const metaFiles = import.meta.glob<MapMeta>('/public/maps3d/*_meta.json', { eager: true, import: 'default' });
const metaOf = (mapId: string) => metaFiles[`/public/maps3d/${mapId}_meta.json`];

const FRIDAY = Date.UTC(2026, 11, 25, 15);
const DAY = 86_400_000;
const WEEK = 7 * DAY;
const EARLY = FRIDAY - 3 * WEEK;

/** Clube que já passou das primeiras semanas (prêmio na hora, chances cheias) e tem caixa. O clube novo está em pacing.test.ts. */
const club = (seed = 5): UtState => ({ ...U.createUtState({ clubName: 'Brasa', clubTag: 'brs', seed, now: FRIDAY - 90 * 86_400_000 }), utCoins: 85_000 });
const card = (id: string, copy = 'x1'): UtCard => createUtCard(getUtTemplate(id)!, 1, copy);
const give = (s: UtState, ...cards: UtCard[]): UtState => ({ ...s, clubCards: [...s.clubCards, ...cards] });
const ended = (match: LiveMatchState | null, won: boolean): LiveMatchState =>
  ({ ...match!, finished: true, winner: won ? 'USER' : 'OPPONENT', scoreTR: won ? 13 : 7, scoreCT: won ? 7 : 13, userSide: 'TR' });
const stored = (value: unknown) => U.loadUtState({ getItem: () => JSON.stringify(value), setItem: () => {} });
const past = (results: string, mode: UtMatchRecord['mode'] = 'RIVALS'): UtMatchRecord[] => [...results].map((r, i) => ({
  id: `h${mode}${i}`, mode, opponentName: 'X', mapId: 'de_nuke', scoreUser: 1, scoreOpponent: 0, result: r as 'V' | 'D', coins: r === 'V' ? 100 : -40, points: 0, eloDelta: 0, forfeit: false,
}));

describe('escada do Rivals', () => {
  const rivals = (s: UtState, won = true) => finishRivalsMatch(s, ended(U.createRivalsMatch(s, EARLY), won), EARLY);

  it('mostra posição, progresso, checkpoints e o prêmio da próxima divisão', () => {
    const ladder = U.rivalsLadder({ ...club(), division: 'DIV_8', rivalsPoints: 240 }, EARLY);
    expect(ladder).toMatchObject({ position: 2, floor: 180, ceiling: 300, toNext: 60, progress: 0.5, next: 'DIV_7' });
    expect(ladder.steps.filter((s) => s.checkpoint).map((s) => [s.division, s.checkpoint!.status])).toEqual([
      ['DIV_8', 'LIBERADO'], ['DIV_5', 'BLOQUEADO'], ['DIV_3', 'BLOQUEADO'], ['DIV_1', 'BLOQUEADO'],
    ]);
    expect(ladder.steps.map((s) => s.status).filter((s) => s === 'ATUAL')).toHaveLength(1);
    for (const w of ladder.weekly) expect(w.next!.coins).toBeGreaterThan(w.current.coins!);
    const top = U.rivalsLadder({ ...club(), division: 'ELITE', rivalsPoints: 2000 }, EARLY);
    expect(top).toMatchObject({ next: null, ceiling: null, toNext: 0, progress: 1 });
    expect(top.weekly.every((w) => w.next === null)).toBe(true);
  });

  it('a semana vira na segunda-feira, 00:00 UTC', () => {
    for (let h = 0; h < 24 * 8; h += 5) {
      const now = FRIDAY + h * 3_600_000;
      const reset = U.nextWeekReset(now);
      expect(new Date(reset).getUTCDay()).toBe(1);
      expect(reset % DAY).toBe(0);
      expect(reset - now).toBeGreaterThan(0);
      expect(U.weekOf(reset - 1)).toBe(U.weekOf(now));
      expect(U.weekOf(reset)).not.toBe(U.weekOf(now));
    }
  });

  it('a sequência só olha o Rivals e dobra os pontos da terceira vitória, nunca as moedas', () => {
    expect(U.rivalsStreak({ history: [...past('V'), ...past('D', 'ARENA'), ...past('VVDVVVV')] })).toEqual({ current: 3, best: 4, bonusActive: true, toBonus: 0 });
    let s = club();
    const gains: number[] = [];
    for (const won of [true, true, true, false, true]) {
      const next = rivals(s, won);
      gains.push(next.record!.points);
      expect(next.record!.coins).toBe(won ? 1_800 : 500);
      s = next.state;
    }
    expect(gains).toEqual([18, 18, 36, -6, 18]);
  });

  it('checkpoint paga uma vez, e só para quem chegou', () => {
    const s = { ...club(), division: 'DIV_7' as const, rivalsPoints: 320 };
    expect(U.claimRivalsCheckpoint(s, 'DIV_5', EARLY)).toMatchObject({ ok: false, state: s });
    const paid = U.claimRivalsCheckpoint(s, 'DIV_8', EARLY).state;
    expect(paid).toMatchObject({ utCoins: s.utCoins + 4_000, evoTickets: 1, rivalsCheckpoints: ['DIV_8'] });
    expect(U.claimRivalsCheckpoint(paid, 'DIV_8', EARLY).ok).toBe(false);
    expect(stored(paid)).toEqual(paid);
  });
});

describe('Squad Battles', () => {
  it('troca a dificuldade de um ou de todos, com elenco e prêmio da nova', () => {
    const s = club();
    const [first, second] = s.squadBattles;
    const hard = U.setSquadBattleDifficulty(s, first.id, 'ULTIMATE').state;
    expect(hard.squadBattles[0]).toMatchObject({ id: first.id, clubName: first.clubName, difficulty: 'ULTIMATE', rewardCoins: 2_050 });
    expect(hard.squadBattles[0].avgOverall).toBeGreaterThan(first.avgOverall);
    expect(hard.squadBattles[1]).toBe(second);
    expect(U.setSquadBattleDifficulty(s, null, 'PRO').state.squadBattles.every((b) => b.difficulty === 'PRO')).toBe(true);
    const live = { ...s, liveMatch: U.createSquadBattleMatch(s, first.id) };
    expect(U.setSquadBattleDifficulty(live, first.id, 'ULTIMATE').ok).toBe(false);
  });

  it('a vitória soma na liga, e a faixa sobe até Elite 1', () => {
    const s = club();
    const match = ended(U.createSquadBattleMatch(s, s.squadBattles[1].id, 'de_nuke', EARLY), true);
    const done = U.finishSquadBattle(s, match, EARLY).state;
    expect(done.featuredBattles!.points).toBe(U.squadBattleLeaguePoints('PRO'));
    expect(U.squadBattlesStanding(s, EARLY).tier.label).toBe('Bronze 3');
    let at = done;
    for (let i = 0; i < 12; i++) {
      const standing = U.squadBattlesStanding(at, EARLY);
      if (!standing.next) break;
      at = { ...at, featuredBattles: { ...at.featuredBattles!, points: at.featuredBattles!.points + standing.toNext } };
      // Exatamente o que faltava já basta para a faixa seguinte.
      expect(U.squadBattlesStanding(at, EARLY).tier.label).toBe(standing.next.label);
    }
    expect(U.squadBattlesStanding(at, EARLY)).toMatchObject({ position: 1, next: null, tier: { label: 'Elite 1' } });
  });
});

describe('passe: Premium e marcos', () => {
  it('Premium cobra uma vez, vale para trás e não mexe na trilha grátis', () => {
    const s = U.addSeasonPassXp(club(), U.XP_PER_LEVEL * 3, FRIDAY);
    expect(U.claimSeasonPassPremiumTier(s, 1, FRIDAY).ok).toBe(false);
    expect(U.claimablePassRewards(s, FRIDAY)).toBe(3);
    const open = U.unlockPremiumPass(s, FRIDAY).state;
    expect(open.utCoins).toBe(s.utCoins - U.PREMIUM_PASS_PRICE);
    expect(U.unlockPremiumPass(open, FRIDAY).ok).toBe(false);
    expect(U.unlockPremiumPass({ ...s, utCoins: 10 }, FRIDAY).ok).toBe(false);
    expect(U.claimablePassRewards(open, FRIDAY)).toBe(6);
    const all = U.claimAllSeasonPass(open, FRIDAY).state;
    expect(all.seasonPass).toMatchObject({ claimed: [1, 2, 3], premiumClaimed: [1, 2, 3] });
    expect(all.unlockedCosmetics).toEqual(['banner-arena', 'banner-ouro-negro']);
    expect(U.equipUtCosmetic(all, 'banner-ouro-negro').ok).toBe(true);
    expect(U.claimAllSeasonPass(all, FRIDAY)).toMatchObject({ ok: false, state: all });
    expect(stored(all)).toEqual(all);
  });

  it('todo nível tem prêmio Premium, e item exclusivo não está à venda', () => {
    for (const t of U.SEASON_PASS_TIERS) expect(U.describeReward(t.premiumReward)).not.toBe('');
    const given = U.SEASON_PASS_TIERS.flatMap((t) => t.premiumReward.cosmeticIds ?? []);
    expect(U.UT_PREMIUM_COSMETICS.map((c) => c.id).sort()).toEqual([...given].sort());
    for (const id of given) expect(U.unlockUtCosmetic({ ...club(), utCoins: 1e9 }, id).ok).toBe(false);
    expect(U.premiumPassStoreValue()).toBeGreaterThan(U.PREMIUM_PASS_PRICE);
  });

  it('XP de partida rende 20% a mais, e a temporada nova paga o esquecido e fecha a trilha', () => {
    const win = (s: UtState) => finishRivalsMatch(s, ended(U.createRivalsMatch(s, FRIDAY), true), FRIDAY).state.seasonPass!.xp;
    const open = U.unlockPremiumPass(club(), FRIDAY).state;
    expect(win(open) - win(club())).toBe(24);
    const s = U.addSeasonPassXp(open, U.XP_PER_LEVEL, FRIDAY);
    const january = U.addSeasonPassXp(s, 10, FRIDAY + 2 * WEEK);
    expect(january.unopenedPacks.OURO_RMR).toBe(1);
    expect(january.seasonPass!.premiumUnlocked).toBeUndefined();
  });

  it('marcos atravessam as semanas e pagam XP uma vez', () => {
    let s: UtState = { ...club(), utCoins: 10_000_000 };
    const at = (id: string, now: number) => U.getSeasonMilestones(s, now).find((m) => m.id === id)!;
    for (let i = 0; i < 9; i++) s = U.openStorePack({ ...s, packPace: undefined }, 'BRONZE', EARLY).state;
    expect(at('t-packs', EARLY + WEEK)).toMatchObject({ current: 9, done: false });
    const before = s.seasonPass!.xp;
    s = U.openStorePack(s, 'BRONZE', EARLY + WEEK).state;
    expect(at('t-packs', EARLY + WEEK).done).toBe(true);
    expect(s.seasonPass!.xp - before).toBe(300);
    s = U.openStorePack(s, 'BRONZE', EARLY + WEEK).state;
    expect(s.seasonPass!.xp - before).toBe(300);
    s = finishRivalsMatch({ ...s, division: 'DIV_5', rivalsPoints: 700 }, ended(U.createRivalsMatch(s, EARLY + WEEK), true), EARLY + WEEK).state;
    expect(at('t-divisao', EARLY + WEEK).done).toBe(true);
  });
});

describe('packs e cápsulas', () => {
  it('as faixas de overall somam 1 e batem com o sorteio', () => {
    for (const pack of U.UT_PACK_CATALOG) {
      const bands = U.packOverallBands(pack);
      expect(bands.reduce((sum, b) => sum + b.perCard, 0)).toBeCloseTo(1, 10);
      const rng = makeRng(77);
      const n = 3000;
      const seen: Record<string, number> = {};
      for (let i = 0; i < n; i++) {
        // Só a primeira carta: as outras não repetem as que já saíram.
        const { overall } = rollPack({ ...pack, cards: 1 }, rng)[0];
        const id = overall >= 88 ? '88+' : overall >= 84 ? '84-87' : overall >= 80 ? '80-83' : '<80';
        seen[id] = (seen[id] ?? 0) + 1;
      }
      for (const { id, perCard: p } of bands) expect(Math.abs((seen[id] ?? 0) / n - p), `${pack.id} ${id}`).toBeLessThanOrEqual(4 * Math.sqrt((p * (1 - p)) / n) + 1e-9);
      const best = U.packHighlights(pack);
      expect(new Set(best.map((t) => t.nick)).size).toBe(5);
      if (pack.nationality) expect(best.every((t) => t.nationality === pack.nationality)).toBe(true);
    }
    const promo = U.totwPackOdds(club());
    expect(promo.bands.reduce((sum, b) => sum + b.perCard, 0)).toBeCloseTo(1, 10);
  });

  it('oferta do dia: um pack com desconto, uma vez, sem mexer no estoque', () => {
    const s = { ...club(), utCoins: 200_000, unopenedPacks: { BRONZE: 1, OURO_RMR: 1, MAJOR_FOIL: 1, LENDAS_BR: 1 } };
    const deal = U.dailyPackDeal(s, FRIDAY);
    expect(deal.price).toBe(deal.pack.price * 0.8);
    const bought = U.openDailyDeal(s, FRIDAY);
    expect(bought.cards).toHaveLength(deal.pack.cards);
    expect(bought.state).toMatchObject({ utCoins: s.utCoins - deal.price, unopenedPacks: s.unopenedPacks });
    expect(U.openDailyDeal(bought.state, FRIDAY).ok).toBe(false);
    expect(U.dailyPackDeal(bought.state, FRIDAY + DAY).used).toBe(false);
  });

  it('pack da Seleção: chance publicada, carta intransferível e ids únicos', () => {
    let s: UtState = { ...club(), utCoins: 1e9 };
    let stars = 0;
    for (let i = 0; i < 300; i++) {
      const opened = U.openTotwPack({ ...s, packPace: undefined }, EARLY);
      s = opened.state;
      expect(opened.cards).toHaveLength(4);
      for (const c of opened.cards) if (c.edition === 'TOTW') {
        stars++;
        expect(c).toMatchObject({ untradeable: true, quickSellCoins: 0 });
      }
    }
    const p = U.TOTW_PACK.totwChance;
    expect(Math.abs(stars / 1200 - p)).toBeLessThan(4 * Math.sqrt((p * (1 - p)) / 1200));
    expect(new Set(s.clubCards.map((c) => c.id)).size).toBe(s.clubCards.length);
    expect(U.openTotwPack({ ...s, utCoins: 1 }, EARLY).ok).toBe(false);
  });

  it('destaques da cápsula só trazem o que ela pode dar', () => {
    for (const capsule of U.UT_CAPSULE_CATALOG) for (const d of U.capsuleHighlights(capsule.id)) {
      expect(capsule.odds[U.capsuleTierOf(d.rarity)]).toBeGreaterThan(0);
      expect(d.chance).toBeGreaterThan(0);
    }
  });
});

describe('mercado', () => {
  it('cada filtro corta e a ordem é a pedida', () => {
    const all = U.getMarketListings(club(3), FRIDAY);
    const [any] = all;
    const check = (f: U.MarketFilters, ok: (l: U.UtMarketListing) => boolean) => expect(U.filterMarketListings(all, f)).toHaveLength(all.filter(ok).length);
    check({}, () => true);
    check({ role: 'AWP' }, (l) => l.card.role === 'AWP');
    check({ rarity: 'BASE' }, (l) => l.card.rarity === 'BASE');
    check({ minOverall: 76, maxOverall: 82 }, (l) => l.card.overall >= 76 && l.card.overall <= 82);
    check({ maxPrice: any.buyNowPrice }, (l) => l.buyNowPrice <= any.buyNowPrice);
    expect(U.filterMarketListings(all, { query: ` ${any.card.nick.toUpperCase()} ` })).toContainEqual(any);
    expect(U.filterMarketListings(all, { query: any.card.realClubName.slice(0, 4) })).toContainEqual(any);
    const brazil = U.filterMarketListings(all, { region: 'BR' });
    expect(brazil).toHaveLength(all.filter((l) => U.lineupRegionOf(l.card) === 'BR').length);
    expect(brazil.some((l) => l.card.nationality === 'BR')).toBe(true);
    const prices = U.filterMarketListings(all, { sort: 'PRECO_MENOR' }).map((l) => l.buyNowPrice);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(all[0]).toBe(any);
  });

  it('tendência compara com a média', () => {
    const trend = U.priceTrend([{ label: 'a', price: 1000 }, { label: 'b', price: 2000 }]);
    expect(trend).toEqual({ average: 1500, low: 1000, high: 2000, changePct: 33 });
    expect([U.priceVerdict(1200, 1500), U.priceVerdict(1540, 1500), U.priceVerdict(1800, 1500)].map((v) => v.verdict)).toEqual(['ABAIXO', 'NA_MEDIA', 'ACIMA']);
    expect(U.priceTrend([]).average).toBe(0);
  });

  it('watchlist liga, desliga, tem limite e sobrevive ao save', () => {
    const s = club();
    const [l] = U.getMarketListings(s, FRIDAY);
    const on = U.toggleWatchlist(s, l.card.templateId).state;
    expect(on.watchlist).toEqual([l.card.templateId]);
    expect(U.watchlistRows(on, FRIDAY)[0].listings.map((x) => x.id)).toContain(l.id);
    expect(U.filterMarketListings(U.getMarketListings(on, FRIDAY), { watchlist: on.watchlist }).every((x) => x.card.templateId === l.card.templateId)).toBe(true);
    expect(stored(on)).toEqual(on);
    expect(U.toggleWatchlist(on, l.card.templateId).state.watchlist).toEqual([]);
    expect(U.toggleWatchlist(s, 'nao-existe').ok).toBe(false);
    const full = { ...s, watchlist: UT_CARD_CATALOG.slice(0, U.MAX_WATCHLIST).map((t) => t.templateId) };
    expect(U.toggleWatchlist(full, UT_CARD_CATALOG.at(-1)!.templateId).ok).toBe(false);
  });
});

describe('DMEs', () => {
  it('lista clássicos e temáticos, e o semanal renova na segunda', () => {
    const s = club();
    const list = U.listSbcs(s, EARLY);
    expect(list).toHaveLength(1 + U.SBC_CHALLENGES.length + U.UT_SBC_CATALOG.length);
    expect(list[0]).toMatchObject({ expiresAt: U.nextWeekReset(EARLY), completed: false });
    for (const { challenge } of list) expect(U.evaluateSbcSubmission(s, challenge.id, [], EARLY)!.checks).toHaveLength(challenge.requirements.length);
    const { id } = U.weeklySbc(EARLY);
    expect(U.evaluateSbcSubmission(s, id, [], EARLY + WEEK)).toBeNull();
    expect(U.listSbcs({ ...s, completedSbcs: { [id]: 1 } }, EARLY).at(-1)).toMatchObject({ completed: true });
  });

  it('a sugestão fecha o desafio quando o clube tem cartas, e só usa reservas', () => {
    const bench = UT_CARD_CATALOG.filter((t) => t.rarity === 'BASE' || t.rarity === 'DESTAQUE').map((t, i) => createUtCard(t, 1, `b${i}`));
    const s = give(club(), ...bench);
    const starters = Object.values(s.activeSquad);
    for (const { challenge } of U.listSbcs(s, EARLY).filter((e) => e.challenge.id !== 'lenda-fallen-prime' && e.challenge.id !== 'lenda-do-major')) {
      const { ids, valid } = U.suggestSbcCards(s, challenge.id, EARLY);
      expect(valid, challenge.id).toBe(true);
      expect(ids.some((id) => starters.includes(id))).toBe(false);
      expect(U.completeSbc(s, challenge.id, ids, { now: EARLY }).ok, challenge.id).toBe(true);
    }
    expect(U.suggestSbcCards(club(), 'lenda-fallen-prime', EARLY).valid).toBe(false);
  });
});

describe('EVO', () => {
  it('a prévia é o que a trilha entrega, e a entrada custa moeda ou ticket', () => {
    const entry = card('base-pain-snow');
    const s = give(club(), entry);
    const track = U.getEvoTrack('abre-alas')!;
    const preview = U.previewCardEvolution(entry, track);
    const paid = U.startCardEvolution(s, entry.id, track.id).state;
    expect(paid.utCoins).toBe(s.utCoins - track.cost);
    expect(U.startCardEvolution({ ...s, evoTickets: 1 }, entry.id, track.id).state).toMatchObject({ utCoins: s.utCoins, evoTickets: 0 });
    expect(U.startCardEvolution({ ...s, utCoins: 0 }, entry.id, track.id).message).toMatch(/Ticket EVO/);
    let at = paid;
    for (let i = 0; i < 2; i++) at = U.recordEvoMatchProgress(at, { matchId: `m${i}`, mapId: 'de_mirage', won: true, lines: [{ cardId: entry.id, kills: 0, entryKills: 99, clutches: 0, flashAssists: 0, headshots: 0, awpKills: 0 }] }).state;
    const real = at.clubCards.find((c) => c.id === entry.id)!;
    expect([real.overall, real.attributes, real.playStyles]).toEqual([preview.after.overall, preview.after.attributes, preview.after.playStyles]);
    expect(preview).toMatchObject({ overallGain: 7, newStyles: ['ONE_TAPPER'] });
  });
});

describe('Seleção da Semana', () => {
  it('cinco titulares, cinco no banco, sem repetir, com um MVP', () => {
    const { starters, bench } = U.totwShowcase('2026-W52');
    expect(starters.map((p) => p.playerId)).toEqual(U.teamOfTheWeek('2026-W52').map((p) => p.playerId));
    expect(new Set([...starters, ...bench].map((p) => p.playerId)).size).toBe(10);
    expect(starters.filter((p) => p.badge === 'MVP da semana')).toHaveLength(1);
    expect(U.totwShowcase('2026-W52')).toEqual({ starters, bench });
  });
});

describe('grupo do Major', () => {
  /** Toda sequência possível de resultados. */
  const campaigns = (prefix = ''): string[] => {
    const [w, l] = ['V', 'D'].map((r) => [...prefix].filter((x) => x === r).length);
    return w === 3 || l === 3 ? [prefix] : [prefix, ...campaigns(`${prefix}V`), ...campaigns(`${prefix}D`)];
  };
  const user = { name: 'Brasa', tag: 'BRS', elo: 1000 };
  const play = (results: string, foreign = false): SwissRun => {
    let run: SwissRun = { week: 'treino', wins: 0, losses: 0, status: 'ATIVO', rounds: [] };
    [...results].forEach((r, i) => {
      const next = U.buildSwissField({ seed: 9, user, run }).nextOpponent!;
      const [wins, losses] = [run.wins + Number(r === 'V'), run.losses + Number(r === 'D')];
      run = {
        ...run, wins, losses, status: wins === 3 ? 'CLASSIFICADO' : losses === 3 ? 'ELIMINADO' : 'ATIVO',
        rounds: [...run.rounds, { matchId: `m${i}`, record: '', opponentId: foreign ? `gente-${i}` : next.id, opponentName: foreign ? `Gente ${i}` : next.name, won: r === 'V', scoreYou: r === 'V' ? 13 : 5, scoreOpponent: r === 'V' ? 5 : 13 }],
      };
    });
    return run;
  };

  it('em toda campanha: vitórias e saldos fecham em zero, e oito se classificam', () => {
    for (const results of campaigns()) for (const foreign of [false, true]) {
      const run = play(results, foreign);
      const field = U.buildSwissField({ seed: 9, user, run });
      const sum = (key: 'wins' | 'losses' | 'diff') => field.teams.reduce((n, t) => n + t[key], 0);
      expect(field.teams).toHaveLength(16);
      expect(new Set(field.teams.map((t) => t.id)).size).toBe(16);
      expect(sum('wins')).toBe(sum('losses'));
      expect(sum('diff')).toBe(0);
      expect(field.teams.find((t) => t.isUser)).toMatchObject({ wins: run.wins, losses: run.losses });
      if (run.status === 'ATIVO') {
        expect(U.recordOf(field.nextOpponent!)).toBe(`${run.wins}-${run.losses}`);
        expect(U.buildMajorBracket(field, 9, null)).toBeNull();
      } else {
        expect(field.complete).toBe(true);
        expect(field.teams.filter((t) => t.wins === 3)).toHaveLength(8);
        expect(!!U.buildMajorBracket(field, 9, null)!.champion).toBe(run.status === 'ELIMINADO');
      }
    }
  });

  it('a rodada seguinte não reescreve as anteriores', () => {
    const results = 'VDVDV';
    const seen = [...results].map((_, i) => U.buildSwissField({ seed: 9, user, run: play(results.slice(0, i + 1)) }));
    seen.slice(1).forEach((field, i) => {
      for (const t of seen[i].teams) expect(field.teams.find((x) => x.id === t.id)!.results.slice(0, t.results.length)).toEqual(t.results);
    });
  });

  const classified = (): UtState => ({ ...club(), swiss: { ...play('VVV'), week: '2026-12-25' } });
  it('playoffs: a chave anda, a derrota elimina, o prêmio sai uma vez e entra no histórico', () => {
    let s = classified();
    const before = s.utCoins;
    let games = 0;
    while (U.getMajorView(s, 'ONLINE', '2026-12-25').bracket!.opponent) {
      const view = U.getMajorView(s, 'ONLINE', '2026-12-25');
      expect(U.playMajorPlayoff(s, 'ONLINE', metaOf(view.playoffMap === 'de_nuke' ? 'de_mirage' : 'de_nuke')).ok).toBe(false);
      const played = U.playMajorPlayoff(s, 'ONLINE', metaOf(view.playoffMap), FRIDAY);
      expect(played.ok).toBe(true);
      s = played.state;
      games++;
    }
    const { placement } = s.majorHistory![0];
    expect(['QUARTAS', 'SEMI', 'VICE', 'CAMPEAO'][games - 1 + Number(placement === 'CAMPEAO')]).toBe(placement);
    expect(s.majorHistory).toHaveLength(1);
    expect(s.utCoins - before).toBe(U.MAJOR_PRIZES.find((p) => p.placement === placement)!.reward?.coins ?? 0);
    expect(U.getMajorView(s, 'ONLINE', '2026-12-25').bracket!.champion).not.toBeNull();
    expect(U.playMajorPlayoff(s, 'ONLINE', metaOf('de_nuke'))).toMatchObject({ ok: false, state: s });
    expect(stored(s)).toEqual(s);
  });
});

describe('mesas da Arena', () => {
  const bans = (s: UtState): MapId[] => {
    const picked: MapId[] = [];
    for (let v = U.arenaVeto(s, picked); !v.mapId; v = U.arenaVeto(s, picked)) picked.push(v.available[0]);
    return picked;
  };

  it('o veto alterna até sobrar um mapa e ignora banimento repetido', () => {
    const s = club();
    const veto = U.arenaVeto(s, bans(s));
    expect(veto.available).toEqual([veto.mapId]);
    expect(veto.bans.map((b) => b.by)).toEqual(veto.bans.map((_, i) => (i % 2 ? 'CASA' : 'VOCE')));
    expect(U.arenaVeto(s, ['de_nuke', 'de_nuke']).bans).toHaveLength(2);
  });

  it('acerta a aposta, soma na temporada e o adversário não muda até jogar', () => {
    let s = club();
    const picked = bans(s);
    const { mapId } = U.arenaVeto(s, picked);
    expect(U.arenaTableRival(s, 'MESA', EARLY)).toEqual(U.arenaTableRival(s, 'MESA', EARLY));
    expect(U.playArenaTable({ ...s, utCoins: 2_000 }, 'MESA', picked, metaOf(mapId!), EARLY).ok).toBe(false);
    expect(U.playArenaTable(s, 'MESA', [], metaOf(mapId!), EARLY).ok).toBe(false);
    for (let i = 0; i < 2; i++) {
      const played = U.playArenaTable(s, 'MESA', picked, metaOf(mapId!), EARLY);
      const delta = played.record!.result === 'V' ? 2_000 : -2_500;
      expect(played.state.utCoins - s.utCoins).toBe(delta);
      expect(played.state.arenaTables!.net - (s.arenaTables?.net ?? 0)).toBe(delta);
      expect(played.state).toMatchObject({ rivalsPoints: s.rivalsPoints, elo: s.elo });
      s = played.state;
    }
    expect(s.arenaTables!.wins + s.arenaTables!.losses).toBe(2);
    expect(stored(s)).toEqual(s);
    // A casa sempre retém parte do pote.
    for (const t of U.ARENA_TABLES) expect(t.payout).toBeLessThan(t.stake * 2);
  });

  it('marco de vitórias paga uma vez', () => {
    const s: UtState = { ...club(), arenaTables: { ...U.getArenaTables(club(), EARLY), wins: 5 } };
    const paid = U.claimArenaTableReward(s, 5, EARLY).state;
    expect(paid.evoTickets).toBe(1);
    expect(U.claimArenaTableReward(paid, 5, EARLY).ok).toBe(false);
    expect(U.claimArenaTableReward(s, 15, EARLY).ok).toBe(false);
    expect(U.arenaRecord({ history: past('VVDVVV', 'ARENA') })).toEqual({ games: 6, wins: 5, losses: 1, winRate: 83, streak: 2, bestStreak: 3, net: 460 });
  });
});

it('save antigo abre igual, e cada campo novo quebrado some sozinho', () => {
  const old = club(8);
  for (const key of ['rivalsCheckpoints', 'evoTickets', 'watchlist', 'packDealDay', 'arenaTables', 'majorPlayoffs', 'majorHistory', 'practiceSwiss']) {
    expect(old).not.toHaveProperty(key);
    for (const bad of [-7, null, { a: 1 }, [3]]) expect(stored({ ...old, [key]: bad }), `${key} = ${JSON.stringify(bad)}`).toEqual(old);
  }
});
