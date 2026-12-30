// Jogadores de mentira na economia de verdade: cada moeda daqui entra e sai pelas funções que o jogo e o servidor usam. Só o
// placar é sorteado, pela chance que a tela mostra. Quem roda em escala é scripts/ut-economy-sim.ts; os números e as decisões
// estão em docs/ECONOMIA-ULTIMATE.md.
import { makeRng } from '../src/engine/rng.ts';
import type { Rng } from '../src/engine/rng.ts';
import { openCapsule } from '../src/v3/engine/ut/capsules.ts';
import { startCardEvolution } from '../src/v3/engine/ut/cardEvo.ts';
import { averageOverall, utMarketValue } from '../src/v3/engine/ut/cards.ts';
import { chemistryContext, getActiveSquad, recordMatch } from '../src/v3/engine/ut/club.ts';
import { completeEndgameSbc, ENDGAME_SBC, getEndgameSbc, suggestEndgameCards } from '../src/v3/engine/ut/endgameSbc.ts';
import { packsToday, releasePacks } from '../src/v3/engine/ut/pacing.ts';
import { ownsCosmetic, unlockUtCosmetic, UT_COSMETICS } from '../src/v3/engine/ut/cosmetics.ts';
import { DRAFT_ENTRY_COINS, DRAFT_REWARDS } from '../src/v3/engine/ut/draft.ts';
import { claimSquadBattlesReward, enterBattles, FEATURED_DIFFICULTIES, featuredRival, getFeaturedSquads, getSquadBattlesWeek } from '../src/v3/engine/ut/featuredBattles.ts';
import { benchPick, bestEvo, claimDue, deliverDme, dueRewards, openDmes, readyDme, starDme, waitingCapsules, waitingPacks } from '../src/v3/engine/ut/home.ts';
import { auctionPriceRange, buyNowAuction, HOUSE_PAYS, listCardOnAuction, MAX_USER_LISTINGS, minNextBid, placeAuctionBid, resolveExpiredAuctions } from '../src/v3/engine/ut/market.ts';
import { utChance } from '../src/v3/engine/ut/matchFlow.ts';
import type { UtRival } from '../src/v3/engine/ut/matchFlow.ts';
import { claimAllObjectives, claimDebutStep, getDebutTrail } from '../src/v3/engine/ut/objectives.ts';
import { dailyPackDeal, openDailyDeal, openStorePack, openTotwPack } from '../src/v3/engine/ut/packs.ts';
import { onlineCoins } from '../src/v3/engine/ut/pvp.ts';
import { grantReward } from '../src/v3/engine/ut/rewards.ts';
import { RIVALS_STREAK_FROM, RIVALS_STREAK_MULTIPLIER } from '../src/v3/engine/ut/rivals.ts';
import { PREMIUM_PASS_PRICE, unlockPremiumPass } from '../src/v3/engine/ut/seasonPass.ts';
import { getUtPack } from '../src/v3/engine/ut/store.ts';
import { swissWindow } from '../src/v3/engine/ut/swiss.ts';
import type { UtCard, UtDifficulty, UtPackId, UtState } from '../src/v3/engine/ut/types.ts';
import { battleRival, createUtState, quickSellCards, setSquadBattleDifficulty, SQUAD_BATTLE_LEVELS, squadBattleCoins } from '../src/v3/engine/ut/utEngine.ts';
import { isWeekendQualified, WEEKEND_MAJOR_MATCHES, weekendMajorTier } from '../src/v3/engine/ut/weekendMajor.ts';
import { pay, SB_DAILY_CAP } from './ut-battles.ts';

export type Profile = 'casual' | 'medio' | 'hardcore' | 'negociante';

interface Habits {
  /** Chance de abrir o jogo num dia. */
  plays: number;
  battles: [min: number, max: number];
  rivals: [min: number, max: number];
  weekend: number;
  draftsPerWeek: number;
  /** O que chamadas, perguntas e minigames somam à chance, em logit. Quem acerta tudo mede perto de 1,2 (docs/ANTICHEAT-SQUAD-BATTLES.md). */
  skill: number;
  /** Vitórias no PvP, com a fila casando por ELO. */
  pvp: number;
  /** Visitas ao mercado num dia de jogo. */
  market: number;
  /** Horas por dia comprando barato para revender. */
  flips: number;
  premium: boolean;
  /** Faz DME e EVO. */
  builds: boolean;
}

export const HABITS: Record<Profile, Habits> = {
  casual: { plays: 0.43, battles: [1, 2], rivals: [0, 2], weekend: 0, draftsPerWeek: 0.25, skill: 0, pvp: 0.45, market: 0.5, flips: 0, premium: false, builds: false },
  medio: { plays: 0.75, battles: [2, 4], rivals: [1, 3], weekend: 8, draftsPerWeek: 1, skill: 0.4, pvp: 0.5, market: 1, flips: 0, premium: true, builds: true },
  hardcore: { plays: 1, battles: [SB_DAILY_CAP, SB_DAILY_CAP], rivals: [5, 10], weekend: WEEKEND_MAJOR_MATCHES, draftsPerWeek: 5, skill: 0.9, pvp: 0.56, market: 3, flips: 0, premium: true, builds: true },
  negociante: { plays: 1, battles: [2, 4], rivals: [1, 3], weekend: 8, draftsPerWeek: 1, skill: 0.4, pvp: 0.5, market: 1, flips: 4, premium: true, builds: true },
};

export interface PlayerWeek {
  coins: number;
  /** Moedas mais o preço de referência das cartas que dá para vender. */
  worth: number;
  squad: number;
  cards: number;
}

export interface PlayerRun {
  profile: Profile;
  weeks: PlayerWeek[];
  /** Moedas criadas e gastas, por origem. */
  earned: Record<string, number>;
  spent: Record<string, number>;
  /** Primeiro dia (1 = o da criação) em que a média do quinteto chegou a cada nota. */
  reached: Partial<Record<number, number>>;
  /** Dias jogados sem dinheiro para o pack mais barato e sem nada para abrir. */
  brokeDays: number;
  daysPlayed: number;
  /** Maior espera entre duas melhoras do quinteto, em dias corridos, antes de ele chegar a 90. */
  longestStall: number;
  matches: number;
  packs: number;
  /** O fim de cada dia corrido, jogado ou não. */
  days: { squad: number; coins: number }[];
  /** De onde veio cada titular novo: até o quinteto chegar a 90, e dali em diante. */
  sources: Record<string, number>;
  lateSources: Record<string, number>;
}

export const SQUAD_MARKS = [78, 82, 85, 88, 90, 92, 95];
const DAY = 86_400_000, HOUR = 3_600_000;
/** Uma segunda-feira, 00:00 UTC. */
const START = Date.UTC(2027, 0, 4);
const between = (rng: Rng, [a, b]: [number, number]) => a + Math.floor(rng() * (b - a + 1));
const logit = (p: number) => Math.log(p / (1 - p));
const seated = (chance: number, skill: number) => 1 / (1 + Math.exp(-(logit(Math.min(0.98, Math.max(0.02, chance))) + skill)));
const overall = (s: UtState) => averageOverall(getActiveSquad(s));

/** Joga `weeks` semanas com um clube e devolve o extrato. A mesma semente dá sempre o mesmo extrato. */
export function playEconomy(profile: Profile, seed: number, weeks: number): PlayerRun {
  const habits = HABITS[profile], rng = makeRng(seed);
  const run: PlayerRun = { profile, weeks: [], earned: {}, spent: {}, reached: {}, brokeDays: 0, daysPlayed: 0, longestStall: 0, matches: 0, packs: 0, days: [], sources: {}, lateSources: {} };
  let s = createUtState({ clubName: 'Clube', clubTag: 'SIM', seed, now: START });
  let now = START, streak = 0, serial = 0, weekend = { week: '', wins: 0, played: 0, claimed: false };
  let best = overall(s), bestDay = 0, luxuryWeek = -1;

  /** Troca o clube e lança a diferença de moedas no extrato. */
  const book = (label: string, next: UtState) => {
    const delta = next.utCoins - s.utCoins;
    if (delta > 0) run.earned[label] = (run.earned[label] ?? 0) + delta;
    if (delta < 0) run.spent[label] = (run.spent[label] ?? 0) - delta;
    if (next.clubCards !== s.clubCards) for (const c of next.clubCards) if (!origin.has(c.id)) origin.set(c.id, label);
    s = next;
  };
  /** De onde veio cada carta: o lançamento em que ela entrou no clube. */
  const origin = new Map<string, string>();
  const act = (label: string, result: { ok: boolean; state: UtState }) => {
    if (result.ok) book(label, result.state);
    return result.ok;
  };
  /** Troca o quinteto quando chega alguém melhor do que o titular da função. Conferir antes poupa a conta da química. */
  let known = new Set(s.clubCards.map((c) => c.id));
  const strongest = () => {
    const five = getActiveSquad(s);
    const better = s.clubCards.some((c) => !known.has(c.id) && c.overall > (five.find((x) => x.role === c.role)?.overall ?? 0));
    known = new Set(s.clubCards.map((c) => c.id));
    if (!better) return;
    const old = new Set(Object.values(s.activeSquad)), before = overall(s);
    s = benchPick(s, now)?.state ?? s;
    const sources = before < 90 ? run.sources : run.lateSources;
    for (const id of Object.values(s.activeSquad)) if (id && !old.has(id)) sources[origin.get(id) ?? '?'] = (sources[origin.get(id) ?? '?'] ?? 0) + 1;
  };
  const linesFor = (squad: UtCard[], won: boolean) => squad.map((c) => ({
    cardId: c.id, kills: won ? 18 : 12, entryKills: won ? 3 : 1, clutches: won ? 1 : 0, flashAssists: 2, headshots: won ? 8 : 5, awpKills: 2,
  }));
  const loserScore = () => 3 + Math.floor(rng() * 9);

  function openAll() {
    let opened = false;
    for (let left = 200; left > 0; left--) {
      // No teto do dia, o pack espera a próxima visita.
      const pack = packsToday(s, now).left ? waitingPacks(s)[0] : undefined, capsule = pack ? undefined : waitingCapsules(s)[0];
      if (!pack && !capsule) break;
      if (pack) run.packs++;
      if (!act('packs', pack ? openStorePack(s, pack[0], now, Math.floor(rng() * 2 ** 32)) : openCapsule(s, capsule![0], Math.floor(rng() * 2 ** 32)))) break;
      opened = true;
    }
    if (opened) strongest();
  }

  function claimAll() {
    book('fila de prêmios', releasePacks(s, now));
    strongest();
    for (const step of getDebutTrail(s).steps) if (step.claimable) act('objetivos', claimDebutStep(s, step.id, now));
    act('objetivos', claimAllObjectives(s, now));
    // O Weekend Major e o Draft daqui são os online, com prêmio próprio abaixo.
    for (const due of dueRewards(s, now)) act(due.id === 'PASS' ? 'passe' : due.id === 'CHECKPOINT' ? 'rivals: divisões' : 'rivals: metas da semana', claimDue(s, due, now));
    openAll();
  }

  /** A melhor aposta entre as dificuldades, do jeito que quem joga escolhe: pelas moedas que espera ganhar. */
  function battle() {
    s = enterBattles(s, now);
    const squad = getActiveSquad(s), context = chemistryContext(s);
    const chanceOf = (rival: UtRival) => seated(utChance({ squad, context, rival, now }) ?? 0.5, habits.skill);
    const options: { id: string; featured: boolean; difficulty: string; chance: number; value: number; state: UtState }[] = [];
    const open = s.squadBattles.find((b) => !b.result);
    if (open) {
      for (const level of SQUAD_BATTLE_LEVELS) {
        const set = setSquadBattleDifficulty(s, open.id, level.difficulty as UtDifficulty).state;
        const chance = chanceOf(battleRival(set.squadBattles.find((b) => b.id === open.id)!));
        options.push({ id: open.id, featured: false, difficulty: level.difficulty, chance, value: chance * level.coins + (1 - chance) * squadBattleCoins(level.coins, false, 7), state: set });
      }
    }
    // Os elencos em destaque pagam menos moedas e mais liga: entram uma vez a cada três partidas.
    const star = getFeaturedSquads(s, now).find((f) => !f.played);
    if (star && (!open || rng() < 1 / 3)) {
      options.length = 0;
      for (const d of FEATURED_DIFFICULTIES) {
        const chance = chanceOf(featuredRival(star, d.level));
        options.push({ id: star.id, featured: true, difficulty: d.id, chance, value: chance * d.multiplier, state: s });
      }
    }
    const pick = options.sort((a, b) => b.value - a.value)[0];
    if (!pick) return;
    const won = rng() < pick.chance;
    const paid = pay(pick.state, {}, `sim${serial}`, { battleId: pick.id, isFeatured: pick.featured, isTotw: false, difficulty: pick.difficulty as UtDifficulty }, {
      id: `sim-sb-${serial++}`, mapId: 'de_mirage', scoreUser: won ? 13 : loserScore(), scoreOpponent: won ? loserScore() : 13, lines: linesFor(squad, won),
    }, now);
    if (paid.ok) { book('squad battles', paid.state); run.matches++; }
  }

  /** Uma partida online, paga pela mesma conta da sala. */
  function online(mode: 'rivals' | 'weekend' | 'draft', chance: number): boolean {
    const won = rng() < chance, scoreUser = won ? 13 : loserScore(), scoreOpponent = won ? loserScore() : 13;
    streak = mode !== 'rivals' ? streak : won ? streak + 1 : 0;
    const squad = getActiveSquad(s);
    const { state } = recordMatch(s, {
      id: `sim-on-${serial++}`, mode: mode === 'weekend' ? 'WEEKEND_MAJOR' : mode === 'draft' ? 'DRAFT' : 'PVP', opponentName: 'Rival', mapId: 'de_mirage',
      scoreUser, scoreOpponent, result: won ? 'V' : 'D', coins: onlineCoins(won, false, scoreUser, scoreOpponent), eloDelta: 0, forfeit: false,
      points: mode !== 'rivals' ? 0 : !won ? -12 : streak >= RIVALS_STREAK_FROM ? 30 * RIVALS_STREAK_MULTIPLIER : 30,
    }, { lines: mode === 'draft' ? [] : linesFor(squad, won), now });
    book(`${mode}: partidas`, state);
    run.matches++;
    return won;
  }

  function draft() {
    book('draft: inscrição', { ...s, utCoins: s.utCoins - DRAFT_ENTRY_COINS });
    let wins = 0;
    while (wins < 4 && online('draft', habits.pvp)) wins++;
    book('draft: prêmio', grantReward(s, DRAFT_REWARDS[wins], `draft-${serial}`, now).state);
    openAll();
  }

  /** Vende quem sobra: caro no leilão, o resto na venda rápida. Guarda um banco para DME. */
  function sellSpares() {
    const five = new Set(Object.values(s.activeSquad));
    const spare = s.clubCards.filter((c) => !five.has(c.id) && !c.untradeable && !(c.evo && !c.evo.completed)).sort((a, b) => utMarketValue(b) - utMarketValue(a));
    let free = MAX_USER_LISTINGS - s.market.listings.filter((l) => l.isUserListing).length;
    const kept = habits.builds ? 15 : 8;
    for (const card of spare) {
      if (free <= 0 || utMarketValue(card) < 2_500) break;
      // A faixa da tela conta os selos da carta: lance no mínimo dela, e preço fixo sempre acima do lance.
      const value = utMarketValue(card), { min, max } = auctionPriceRange(card), start = Math.max(min, round(value * HOUSE_PAYS * 0.85));
      if (listCard(card, start, Math.min(max, Math.max(start + 50, round(value * HOUSE_PAYS * 1.05))))) free--;
    }
    const cheap = spare.filter((c) => utMarketValue(c) < 2_500).slice(kept).map((c) => c.id);
    if (cheap.length) act('venda rápida', quickSellCards(s, cheap));
  }
  const round = (v: number) => Math.round(v / 50) * 50;
  const listCard = (card: UtCard, start: number, buyNow: number) => act('mercado', listCardOnAuction(s, card.id, Math.max(100, round(start)), Math.max(200, round(buyNow))));
  const passTime = (to: number) => { book('mercado: vendas', resolveExpiredAuctions(s, to).state); };

  /** Procura um titular melhor no mercado e compra na hora, se couber no bolso. */
  function shop(reserve: number) {
    for (let tries = 0; tries < 2; tries++) {
      const five = getActiveSquad(s);
      const offers = s.market.listings.filter((l) => !l.isUserListing && l.buyNowPrice <= s.utCoins - reserve && l.buyNowPrice <= utMarketValue(l.card) * 1.35).flatMap((l) => {
        const out = five.find((c) => c.role === l.card.role);
        const gain = l.card.overall - (out?.overall ?? 60);
        return gain >= 2 && !five.some((c) => c !== out && c.playerId === l.card.playerId) ? [{ l, gain }] : [];
      }).sort((a, b) => b.gain - a.gain);
      if (!offers.length || !act('mercado: compras', buyNowAuction(s, offers[0].l.id))) return;
      strongest();
    }
  }

  function spend() {
    if (habits.premium && !s.seasonPass?.premiumUnlocked && s.utCoins > PREMIUM_PASS_PRICE + 30_000) act('passe premium', unlockPremiumPass(s, now));
    if (habits.builds) {
      const evo = bestEvo(s, now);
      if (evo && evo.points >= 1 && s.utCoins > evo.cost + 2_000) act('evo', startCardEvolution(s, evo.card.id, evo.trackId));
    }
    const deal = dailyPackDeal(s, now);
    if (!deal.used && deal.price <= s.utCoins * 0.4 && act('packs', openDailyDeal(s, now, Math.floor(rng() * 2 ** 32)))) run.packs++;
    if (habits.market >= 3 && s.utCoins > 120_000 && rng() < 0.3 && act('packs', openTotwPack(s, now, Math.floor(rng() * 2 ** 32)))) run.packs++;
    // Quem junta dinheiro abre o pack mais caro que deixa metade do saldo de pé.
    const wanted = (['MAJOR_FOIL', 'OURO_RMR', 'BRONZE'] as UtPackId[]).find((id) => getUtPack(id)!.price <= s.utCoins * 0.5);
    if (wanted && rng() < 0.6 && act('packs', openStorePack(s, wanted, now, Math.floor(rng() * 2 ** 32)))) run.packs++;
    const look = UT_COSMETICS.find((c) => c.price !== null && !c.prestige && !ownsCosmetic(s, c.id));
    if (look && s.utCoins > 200_000) act('cosméticos', unlockUtCosmetic(s, look.id));
    // Quem já tem um quinteto de elite gasta a sobra na coleção de prestígio, um item por semana, sem ficar sem caixa.
    const luxury = UT_COSMETICS.find((c) => c.prestige && !ownsCosmetic(s, c.id)), week = Math.floor((now - START) / (7 * DAY));
    if (luxury && week > luxuryWeek && overall(s) >= 88 && s.utCoins > luxury.price! + 60_000 && act('cosméticos de prestígio', unlockUtCosmetic(s, luxury.id))) luxuryWeek = week;
    strongest();
    openAll();
  }

  function challenges() {
    const star = starDme(s, now);
    if (star && act('dme', deliverDme(s, star, now))) openAll();
    for (const id of openDmes(s, now)) {
      const dme = readyDme(s, id, now);
      if (dme && act('dme', deliverDme(s, dme, now))) openAll();
    }
  }

  /** O DME de fim de jogo, sempre que há reserva de elite e o caixa aguenta a taxa. */
  function endgame() {
    while (getEndgameSbc(s, now).open && s.utCoins >= ENDGAME_SBC.fee + 20_000) {
      const ids = suggestEndgameCards(s);
      if (ids.length < ENDGAME_SBC.cards || !act('dme fim de jogo', completeEndgameSbc(s, ids, now))) return;
      openAll();
    }
  }

  /** Uma hora de revenda: lance no último instante em carta barata, e anúncio logo acima do preço de referência. */
  function flip(from: number) {
    const closing = s.market.listings.filter((l) => !l.isUserListing).sort((a, b) => a.expiresAtSec - b.expiresAtSec).map((l) => l.id);
    for (const id of closing) {
      const l = s.market.listings.find((x) => x.id === id);
      if (!l) continue;
      const at = now + Math.max(0, (l.expiresAtSec - s.market.clockSec - 6) * 1000);
      if (at > from + HOUR) break;
      now = Math.max(now, at);
      passTime(now);
      const live = s.market.listings.find((x) => x.id === id);
      if (live && minNextBid(live) <= utMarketValue(live.card) * 0.82 && minNextBid(live) <= s.utCoins) act('mercado: compras', placeAuctionBid(s, id, minNextBid(live)));
    }
    now = Math.max(now, from + HOUR);
    passTime(now);
    sellSpares();
  }

  for (let day = 0; day < weeks * 7; day++) {
    now = START + day * DAY + 15 * HOUR;
    if (day === 0 || rng() < habits.plays) {
      run.daysPlayed++;
      passTime(now);
      claimAll();
      for (let n = between(rng, habits.battles); n > 0; n--) battle();
      for (let n = between(rng, habits.rivals); n > 0; n--) online('rivals', habits.pvp);
      const slot = swissWindow(now);
      if (slot.open && habits.weekend && (weekend.week === slot.week || isWeekendQualified(s, now))) {
        if (weekend.week !== slot.week) weekend = { week: slot.week, wins: 0, played: 0, claimed: false };
        for (let n = Math.ceil(habits.weekend / 3); n > 0 && weekend.played < habits.weekend; n--) {
          weekend.played++;
          weekend.wins += Number(online('weekend', habits.pvp));
        }
        if (weekend.played >= habits.weekend && !weekend.claimed) {
          weekend.claimed = true;
          book('weekend: prêmio', grantReward(s, weekendMajorTier(weekend.wins).reward, `weekend-${weekend.week}`, now).state);
        }
      }
      if (rng() < habits.draftsPerWeek / (7 * habits.plays) && s.utCoins > DRAFT_ENTRY_COINS * 1.5) draft();
      if (new Date(now).getUTCDay() === 0 && getSquadBattlesWeek(s, now).points) act('squad battles: liga', claimSquadBattlesReward(s, now));
      claimAll();
      if (habits.builds && day % 7 === 3) challenges();
      if (habits.builds) endgame();
      for (let visit = rng() < habits.market % 1 ? 1 : Math.floor(habits.market); visit > 0; visit--) {
        shop(3_000);
        sellSpares();
        if (visit > 1) passTime(now += 2 * HOUR);
      }
      if (s.utCoins < getUtPack('BRONZE')!.price && !waitingPacks(s).length) run.brokeDays++;
      spend();
      for (let hour = 0; hour < habits.flips; hour++) flip(now);
    }
    const level = overall(s);
    for (const mark of SQUAD_MARKS) if (level >= mark) run.reached[mark] ??= day + 1;
    run.days.push({ squad: level, coins: s.utCoins });
    if (level >= best + 0.2) [best, bestDay] = [level, day];
    else if (best < 90) run.longestStall = Math.max(run.longestStall, day - bestDay);
    if (day % 7 === 6) {
      const value = s.clubCards.filter((c) => !c.untradeable).reduce((sum, c) => sum + utMarketValue(c), 0);
      run.weeks.push({ coins: s.utCoins, worth: s.utCoins + value, squad: level, cards: s.clubCards.length });
    }
  }
  return run;
}

