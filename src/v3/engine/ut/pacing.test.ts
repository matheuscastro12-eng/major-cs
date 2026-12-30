// O ritmo do clube novo: teto do dia, fila de prêmios, chances que a tela mostra, DME de fim de jogo e EVO tardia.
import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { createUtCard, getUtTemplate, UT_CARD_CATALOG } from './cards.ts';
import { hydrateUtStateFromServer } from './clubSync.ts';
import type { ServerClubSnapshot } from './clubSync.ts';
import { FIRST_CARD_DAY, grantPacks, holdCards, PACE_PHASES, packNow } from './pacing.ts';
import { grantReward } from './rewards.ts';
import { rollPack } from './store.ts';
import * as U from './utEngine.ts';
import type { UtCard, UtState } from './utEngine.ts';

const DAY = 86_400_000;
/** Segunda-feira ao meio-dia. */
const START = Date.UTC(2027, 0, 4, 12);
const on = (day: number) => START + (day - 1) * DAY;
const club = (over: Partial<UtState> = {}): UtState => ({ ...U.createUtState({ clubName: 'Ritmo', clubTag: 'RIT', seed: 11, now: START }), ...over });
/** Clube de antes da regra: não tem data de criação. */
const veteran = (over: Partial<UtState> = {}): UtState => ({ ...club(), packPace: undefined, ...over });
const total = (packs: UtState['unopenedPacks']) => Object.values(packs).reduce((a, b) => a + b, 0);

/** Quinteto de uma nota só, e o que mais se pedir. */
function elite(overall: number, spare: number[] = []): UtState {
  const base = club({ utCoins: 500_000 }), five = U.getActiveSquad(base);
  const taken = new Set<string>(), make = (role: string, note: number, serial: number): UtCard => {
    const t = UT_CARD_CATALOG.find((x) => x.role === role && !taken.has(x.playerId))!;
    taken.add(t.playerId);
    return { ...createUtCard(t, 1, `e${serial}`), overall: note };
  };
  const starters = five.map((c, i) => make(c.role, overall, i)), rest = spare.map((note, i) => make('AWP', note, 10 + i));
  return { ...base, clubCards: [...starters, ...rest], activeSquad: Object.fromEntries(starters.map((c) => [c.role, c.id])) as UtState['activeSquad'] };
}

describe('teto diário de packs', () => {
  it('conta ganho e comprado juntos, recusa sem cobrar e recomeça no dia seguinte', () => {
    let s = club({ utCoins: 1_000_000, unopenedPacks: { BRONZE: 5 } });
    const { max } = U.packsToday(s, on(1));
    expect(max).toBe(PACE_PHASES[0].packsPerDay);
    s = U.openStorePack(s, 'BRONZE', on(1), 1).state;
    for (let i = 1; i < max; i++) s = U.openStorePack(s, 'OURO_RMR', on(1), i).state;
    expect(U.packsToday(s, on(1))).toEqual({ opened: max, max, left: 0 });
    for (const refused of [U.openStorePack(s, 'BRONZE', on(1)), U.openStorePack(s, 'OURO_RMR', on(1)), U.openDailyDeal(s, on(1)), U.openTotwPack(s, on(1))]) {
      expect(refused).toMatchObject({ ok: false, message: U.packLimitMessage(s, on(1)), cards: [] });
      expect(refused.state).toBe(s);
    }
    expect(U.packsToday(s, U.nextPackDay(on(1))).left).toBe(max);
    expect(U.openStorePack(s, 'BRONZE', on(2)).ok).toBe(true);
  });

  it('oferta do dia e pack da Seleção também gastam a conta', () => {
    const s = club({ utCoins: 1_000_000 });
    const deal = U.openDailyDeal(s, on(1)).state, both = U.openTotwPack(deal, on(1)).state;
    expect([U.packsToday(deal, on(1)).opened, U.packsToday(both, on(1)).opened]).toEqual([1, 2]);
  });
});

describe('fila de prêmios', () => {
  it('packs ganhos chegam um a um, na ordem, e nenhum se perde', () => {
    let s = grantPacks(club({ unopenedPacks: {} }), { OURO_RMR: 2, MAJOR_FOIL: 4 }, on(1));
    expect(total(s.unopenedPacks)).toBe(1);
    const days = U.packsOnTheWay(s, on(1)).map((p) => p.day);
    expect(days).toEqual(['2027-01-06', '2027-01-08', '2027-01-10', '2027-01-12', '2027-01-14']);
    for (let day = 2; day <= 14; day++) {
      const before = total(s.unopenedPacks);
      s = U.releasePacks(s, on(day));
      expect(total(s.unopenedPacks) - before).toBe(Number(day % 2 === 1 && day <= 11));
    }
    expect(s.unopenedPacks).toEqual({ OURO_RMR: 2, MAJOR_FOIL: 4 });
    expect(U.releasePacks(s, on(20))).toBe(s);
  });

  it('carta de prêmio espera o dia dela e entra intransferível; depois das primeiras semanas chega na hora', () => {
    const icon = getUtTemplate('lenda-dev1ce')!, held = holdCards(club(), [icon, icon], on(1));
    expect(held.now).toEqual([]);
    expect(U.cardsOnTheWay(held.state, on(1)).map((c) => c.at)).toEqual([on(FIRST_CARD_DAY), on(FIRST_CARD_DAY + 7)].map((t) => t - 12 * 3_600_000));
    const early = U.releasePacks(held.state, on(FIRST_CARD_DAY - 1)), arrived = U.releasePacks(held.state, on(FIRST_CARD_DAY));
    expect(early.clubCards).toHaveLength(10);
    expect(arrived.clubCards.at(-1)).toMatchObject({ templateId: icon.templateId, untradeable: true });
    expect(new Set(U.releasePacks(held.state, on(40)).clubCards.map((c) => c.id)).size).toBe(12);
    expect(grantReward(club(), { templateId: icon.templateId }, 'k', on(60)).cards).toHaveLength(1);
  });

  it('clube de antes da regra não entra na fila, guarda o que tinha e só respeita o teto', () => {
    const s = veteran({ unopenedPacks: { MAJOR_FOIL: 12 } }), won = grantReward(s, { packs: { OURO_RMR: 3 }, draw: 'ICONE' }, 'k', on(1));
    expect(won.state.unopenedPacks).toEqual({ MAJOR_FOIL: 12, OURO_RMR: 3 });
    expect(won.cards).toHaveLength(1);
    expect(U.packsToday(s, on(1)).max).toBe(PACE_PHASES.at(-1)!.packsPerDay);
    expect(U.fullOddsAt(s, on(1))).toBeNull();
    expect(packNow(s, U.getUtPack('MAJOR_FOIL')!, on(1))).toBe(U.getUtPack('MAJOR_FOIL'));
  });

  it('o ritmo sobrevive ao save e à resposta do servidor, que manda até quando não tem nenhum', () => {
    const s = grantPacks(club(), { BRONZE: 3 }, on(1)), box: Record<string, string> = {};
    U.saveUtState(s, { getItem: (k) => box[k] ?? null, setItem: (k, v) => void (box[k] = v) });
    expect(U.loadUtState({ getItem: (k) => box[k] ?? null, setItem: () => {} })!.packPace).toEqual(s.packPace);
    const broken = { ...s, packPace: { founded: 'ontem' } };
    expect(U.loadUtState({ getItem: () => JSON.stringify(broken), setItem: () => {} })).not.toHaveProperty('packPace');
    const snap = { clubName: 'Ritmo', clubTag: 'RIT', coins: 10, ownedCards: [], activeSquad: [], economyState: {} } as unknown as ServerClubSnapshot;
    expect(hydrateUtStateFromServer(s, snap).packPace).toBeUndefined();
  });
});

describe('chances das primeiras semanas', () => {
  it('a chance da tela é a do sorteio, em cada fase e em cada pack', () => {
    for (const { until } of PACE_PHASES.slice(0, 3)) {
      const s = club(), at = on(until);
      for (const base of U.UT_PACK_CATALOG) {
        const pack = packNow(s, base, at), n = 4_000, rng = makeRng(until), bands = U.packOverallBands(pack), seen: Record<string, number> = {};
        expect(Object.values(pack.odds).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
        for (let i = 0; i < n; i++) {
          const { overall } = rollPack({ ...pack, cards: 1 }, rng)[0], id = overall >= 88 ? '88+' : overall >= 84 ? '84-87' : overall >= 80 ? '80-83' : '<80';
          seen[id] = (seen[id] ?? 0) + 1;
        }
        for (const { id, perCard: p } of bands) expect(Math.abs((seen[id] ?? 0) / n - p), `${base.id} ${id} dia ${until}`).toBeLessThanOrEqual(4 * Math.sqrt((p * (1 - p)) / n) + 1e-9);
      }
    }
  });

  it('abrir na loja sorteia o pack da fase, não o de tabela', () => {
    const s = club({ utCoins: 1e9 }), pack = packNow(s, U.getUtPack('MAJOR_FOIL')!, on(1)), n = 1_500;
    let high = 0;
    for (let i = 0; i < n; i++) high += U.openStorePack(s, 'MAJOR_FOIL', on(1), i).cards.filter((c) => c.overall >= 88).length;
    const p = U.packOverallBands(pack)[0].perCard, table = U.packOverallBands(U.getUtPack('MAJOR_FOIL')!)[0].perCard, seen = high / (n * pack.cards);
    expect(Math.abs(seen - p)).toBeLessThan(5 * Math.sqrt((p * (1 - p)) / (n * pack.cards)));
    expect(p).toBeLessThan(table * 0.8);
  });

  it('pack da Seleção: a chance publicada na primeira semana é a que sai', () => {
    const s = club({ utCoins: 1e9 }), n = 3_000, { totw } = U.totwPackOdds(s, on(1));
    let stars = 0;
    for (let i = 0; i < n; i++) stars += U.openTotwPack(s, on(1), i).cards.filter((c) => c.templateId.startsWith('totw-')).length;
    const draws = n * U.TOTW_PACK.cards;
    expect(Math.abs(stars / draws - totw)).toBeLessThan(5 * Math.sqrt((totw * (1 - totw)) / draws));
    expect(totw).toBeLessThan(U.totwPackOdds(s, on(60)).totw);
  });

  it('a chance de carta alta só sobe com a idade, e no fim é a de tabela', () => {
    for (const base of U.UT_PACK_CATALOG) {
      const top = PACE_PHASES.map(({ until }) => U.packOverallBands(packNow(club(), base, on(Math.min(until, 90))))[0].perCard);
      expect([...top].sort((a, b) => a - b)).toEqual(top);
      expect(packNow(club(), base, on(22))).toBe(base);
    }
    expect(U.fullOddsAt(club(), on(1))).toBe(Date.UTC(2027, 0, 25));
    expect(U.fullOddsAt(club(), on(22))).toBeNull();
  });
});

describe('DME de fim de jogo', () => {
  const { fee, perWeek } = U.ENDGAME_SBC;

  it('troca duas reservas de elite e a taxa pelo prêmio, sete vezes por semana', () => {
    expect(perWeek).toBe(7);
    let s = elite(90, Array.from({ length: 2 * perWeek + 2 }, (_, i) => 86 + (i % 5)));
    for (let i = 1; i <= perWeek; i++) {
      const ids = U.suggestEndgameCards(s), done = U.completeEndgameSbc(s, ids, on(60));
      expect(done.ok).toBe(true);
      expect(done.state.utCoins).toBe(s.utCoins - fee);
      expect(done.state.clubCards.some((c) => ids.includes(c.id))).toBe(false);
      expect(done.state.unopenedPacks.MAJOR_FOIL).toBe(i);
      s = done.state;
    }
    const again = U.completeEndgameSbc(s, U.suggestEndgameCards(s), on(60));
    expect(again).toMatchObject({ ok: false, state: s });
    expect(U.getEndgameSbc(s, on(60) + 7 * DAY).left).toBe(perWeek);
  });

  it('recusa quinteto baixo, titular, carta melhor que o titular, carta baixa, repetida, sem moedas e com partida aberta', () => {
    const s = elite(88, [86, 87, 85, 89]), [a, b, low, better] = s.clubCards.slice(5).map((c) => c.id), starter = s.clubCards[0].id;
    expect(U.completeEndgameSbc(s, [a, b], on(60)).ok).toBe(true);
    for (const ids of [[a], [a, a], [a, starter], [a, better], [a, low], [a, b, low], [a, 'nada~1']]) expect(U.completeEndgameSbc(s, ids, on(60)), ids.join()).toMatchObject({ ok: false, state: s });
    expect(U.completeEndgameSbc({ ...s, utCoins: fee - 1 }, [a, b], on(60)).ok).toBe(false);
    const weak = elite(86, [86, 86]);
    expect(U.completeEndgameSbc(weak, weak.clubCards.slice(5).map((c) => c.id), on(60)).ok).toBe(false);
    expect(U.completeEndgameSbc({ ...s, liveMatch: {} as UtState['liveMatch'] }, [a, b], on(60)).ok).toBe(false);
  });
});

describe('EVO tardia', () => {
  const track = U.getEvoTrack('segundo-auge')!;

  it('custa 20 mil moedas, não gasta ticket e pega cartas de 85 a 91', () => {
    const s = { ...elite(90, [84, 85, 91, 92]), evoTickets: 3 }, [low, first, last, high] = s.clubCards.slice(5);
    expect(U.evoEntry(s, track)).toEqual({ ticket: false, coins: 20_000 });
    for (const c of [low, high]) expect(U.startCardEvolution(s, c.id, track.id).ok).toBe(false);
    for (const c of [first, last]) {
      const started = U.startCardEvolution(s, c.id, track.id);
      expect(started.ok).toBe(true);
      expect(started.state).toMatchObject({ utCoins: s.utCoins - 20_000, evoTickets: 3 });
      expect(U.previewCardEvolution(c, track).after.overall).toBe(c.overall + 2);
    }
    expect(U.startCardEvolution({ ...s, utCoins: 19_999 }, first.id, track.id)).toMatchObject({ ok: false, message: 'Faltam 1 moedas.' });
  });

  it('nas outras trilhas o ticket continua valendo', () => {
    const common = U.EVO_TRACKS.find((t) => !t.coinsOnly)!;
    expect(U.evoEntry({ evoTickets: 1 }, common)).toEqual({ ticket: true, coins: 0 });
    expect(U.evoEntry({}, common)).toEqual({ ticket: false, coins: common.cost });
  });
});

describe('cosméticos de prestígio', () => {
  it('custam de 80 a 150 mil moedas do jogo e só mudam o visual', () => {
    const shelf = U.UT_COSMETICS.filter((c) => c.prestige);
    expect(shelf).toHaveLength(12);
    expect(new Set(U.UT_COSMETICS.map((c) => c.id)).size).toBe(U.UT_COSMETICS.length);
    for (const c of shelf) {
      expect(c.price).toBeGreaterThanOrEqual(80_000);
      expect(c.price).toBeLessThanOrEqual(150_000);
      const s = club({ utCoins: 150_000 }), bought = U.unlockUtCosmetic(s, c.id);
      expect(bought.state).toEqual({ ...s, utCoins: s.utCoins - c.price!, unlockedCosmetics: bought.state.unlockedCosmetics });
      expect(U.ownsCosmetic(bought.state, c.id)).toBe(true);
    }
  });
});
