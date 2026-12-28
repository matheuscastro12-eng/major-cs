// UT Draft: um quinteto montado na hora, um mapa, um coach e um mata-mata de quatro rodadas.
import { makeRng, pick, shuffle } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, MapMeta, PlayerRole } from '../../types.ts';
import { hashSeed } from '../career.ts';
import { BOT_CLUBS, buildBotSquad } from './bots.ts';
import { createUtCard, getUtTemplate, UT_CARD_CATALOG, UT_ICON_CATALOG, UT_MAJOR_MVP_CATALOG } from './cards.ts';
import { UT_COACHES } from './chemistry.ts';
import { buildUtMatch, playUtMatch, refuseMatch, settleUtMatch, utChance } from './matchFlow.ts';
import type { UtMatchResult, UtRival } from './matchFlow.ts';
import { describeReward, grantReward } from './rewards.ts';
import type { UtReward } from './rewards.ts';
import { teamOfTheWeek, weekOf } from './totw.ts';
import type { UtCard, UtCardTemplate, UtResult, UtState } from './types.ts';

export const DRAFT_ENTRY_COINS = 8_000;
export const DRAFT_ROUNDS = ['Oitavas', 'Quartas', 'Semifinal', 'Final'] as const;
export const DRAFT_CHOICES = 4;
const RIVAL_LEVEL = [83, 86, 89, 92];
/** Chance de a vaga trazer um ícone, um Major MVP ou alguém da Seleção da Semana. */
const SPECIAL_CHANCE = 0.6;

/** Por número de vitórias, de 0 a 4. */
export const DRAFT_REWARDS: UtReward[] = [
  { coins: 2_000 }, { coins: 5_000, packs: { BRONZE: 1 } }, { coins: 8_000, packs: { OURO_RMR: 1 } },
  { coins: 10_000, packs: { OURO_RMR: 2 } }, { coins: 15_000, packs: { MAJOR_FOIL: 1 }, draw: 'TOTW' },
];

export type DraftSlot = PlayerRole | 'COACH' | 'MAPA';
export type DraftStatus = 'MONTANDO' | 'JOGANDO' | 'ENCERRADO';

export interface UtDraft {
  /** 1 no primeiro Draft do clube. */
  number: number;
  status: DraftStatus;
  /** Quatro cartas por função. Elas não entram no clube. */
  offers: Record<PlayerRole, UtCard[]>;
  coachOffers: string[];
  mapOffers: MapId[];
  picks: Record<PlayerRole, string | null>;
  coachId: string | null;
  mapId: MapId | null;
  wins: number;
  results: { matchId: string; round: string; opponentName: string; won: boolean; scoreUser: number; scoreOpponent: number }[];
  claimed: boolean;
}

function offersFor(role: PlayerRole, used: Set<string>, week: string, rng: Rng): UtCardTemplate[] {
  const free = (t: UtCardTemplate) => t.role === role && !used.has(t.nick.toLowerCase());
  const special = [...UT_ICON_CATALOG, ...UT_MAJOR_MVP_CATALOG, ...teamOfTheWeek(week).map((p) => getUtTemplate(`totw-${p.playerId}`)!)];
  const offers: UtCardTemplate[] = [];
  const take = (pool: UtCardTemplate[]) => {
    const options = pool.filter(free);
    if (!options.length) return;
    const chosen = pick(rng, options);
    offers.push(chosen);
    // Um nome por Draft, em qualquer edição: as cinco escolhas nunca brigam entre si.
    used.add(chosen.nick.toLowerCase());
  };
  if (rng() < SPECIAL_CHANCE) take(special);
  const best = [...UT_CARD_CATALOG].filter((t) => t.role === role).sort((a, b) => b.overall - a.overall).slice(0, 24);
  while (offers.length < DRAFT_CHOICES) {
    const before = offers.length;
    take(best);
    if (offers.length === before) take(UT_CARD_CATALOG);
  }
  return shuffle(rng, offers);
}

/** Paga a inscrição e abre as escolhas. */
export function startUtDraft(state: UtState, now = Date.now()): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  const old = state.draft;
  if (state.liveMatch) return refuse('Termine a partida em andamento antes.');
  if (old && !old.claimed) return refuse(old.status === 'ENCERRADO' ? 'Resgate o prêmio do último Draft primeiro.' : 'Você já tem um Draft aberto.');
  if (state.utCoins < DRAFT_ENTRY_COINS) return refuse(`Faltam ${(DRAFT_ENTRY_COINS - state.utCoins).toLocaleString('pt-BR')} moedas para a inscrição.`);
  const number = (old?.number ?? 0) + 1;
  const rng = makeRng(hashSeed(`${state.seed}-draft-${number}`));
  const used = new Set<string>();
  const offers = Object.fromEntries(PLAYER_ROLES.map((role) => [
    role, offersFor(role, used, weekOf(now), rng).map((t, i) => createUtCard(t, 1 + i, `d${number}${role}${i}`, true)),
  ])) as UtDraft['offers'];
  const draft: UtDraft = {
    number, status: 'MONTANDO', offers, coachOffers: shuffle(rng, UT_COACHES).slice(0, DRAFT_CHOICES).map((c) => c.id), mapOffers: shuffle(rng, MAP_IDS).slice(0, DRAFT_CHOICES),
    picks: { IGL: null, AWP: null, ENTRY: null, LURKER: null, ANCHOR: null }, coachId: null, mapId: null, wins: 0, results: [], claimed: false,
  };
  return { state: { ...state, utCoins: state.utCoins - DRAFT_ENTRY_COINS, draft }, ok: true, message: 'Draft aberto: escolha cinco cartas, um coach e um mapa.' };
}

/** Abre a tela de montagem do Draft a partir das ofertas sorteadas pelo servidor (a taxa só é cobrada ao confirmar o elenco no servidor). */
export function startUtDraftFromServerOffers(
  state: UtState,
  serverOffers: Record<string, string[]>,
  now = Date.now(),
): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  const old = state.draft;
  if (state.liveMatch) return refuse('Termine a partida em andamento antes.');
  if (old && !old.claimed && old.status !== 'MONTANDO') {
    return refuse(old.status === 'ENCERRADO' ? 'Resgate o prêmio do último Draft primeiro.' : 'Você já tem um Draft aberto.');
  }
  const number = old?.status === 'MONTANDO' ? old.number : (old?.number ?? 0) + 1;
  const rng = makeRng(hashSeed(`${state.seed}-draft-${number}-${weekOf(now)}`));
  const offers = {} as UtDraft['offers'];
  for (const role of PLAYER_ROLES) {
    const ids = serverOffers[role];
    if (!Array.isArray(ids) || !ids.length) return refuse('Ofertas do servidor incompletas para o UT Draft.');
    const cards = ids
      .map((tplId, i) => {
        const tpl = getUtTemplate(tplId);
        return tpl ? createUtCard(tpl, 1 + i, `ds${number}${role}${i}`, true) : null;
      })
      .filter((c): c is UtCard => !!c);
    if (!cards.length) return refuse('Cartas do servidor inválidas para o UT Draft.');
    offers[role] = cards;
  }
  const draft: UtDraft = {
    number,
    status: 'MONTANDO',
    offers,
    coachOffers: shuffle(rng, UT_COACHES).slice(0, DRAFT_CHOICES).map((c) => c.id),
    mapOffers: shuffle(rng, MAP_IDS).slice(0, DRAFT_CHOICES),
    picks: { IGL: null, AWP: null, ENTRY: null, LURKER: null, ANCHOR: null },
    coachId: null,
    mapId: null,
    wins: 0,
    results: [],
    claimed: false,
  };
  return { state: { ...state, draft }, ok: true, message: 'Ofertas do servidor carregadas. Monte seu quinteto.' };
}

/** Escolhe uma das quatro opções da vaga. choiceId é o id da carta, do coach ou do mapa. Dá para trocar até a sétima escolha. */
export function pickDraftSlot(state: UtState, slot: DraftSlot, choiceId: string): UtResult {
  const refuse = (message: string): UtResult => ({ state, ok: false, message });
  const { draft } = state;
  if (draft?.status !== 'MONTANDO') return refuse('Não há Draft em montagem.');
  let next: UtDraft;
  if (slot === 'COACH') {
    if (!draft.coachOffers.includes(choiceId)) return refuse('Este coach não está entre as opções.');
    next = { ...draft, coachId: choiceId };
  } else if (slot === 'MAPA') {
    const mapId = draft.mapOffers.find((m) => m === choiceId);
    if (!mapId) return refuse('Este mapa não está entre as opções.');
    next = { ...draft, mapId };
  } else {
    if (!draft.offers[slot]?.some((c) => c.id === choiceId)) return refuse('Esta carta não está entre as opções.');
    next = { ...draft, picks: { ...draft.picks, [slot]: choiceId } };
  }
  const ready = next.coachId && next.mapId && getDraftSquad(next).length === 5;
  return { state: { ...state, draft: { ...next, status: ready ? 'JOGANDO' : 'MONTANDO' } }, ok: true, message: ready ? 'Quinteto fechado. Oitavas de final.' : 'Escolha feita.' };
}

export const getDraftSquad = (draft: UtDraft): UtCard[] =>
  PLAYER_ROLES.flatMap((role) => draft.offers[role].filter((c) => c.id === draft.picks[role]));

/** Cinco cartas, um coach e um mapa. */
export const DRAFT_PICKS = PLAYER_ROLES.length + 2;
export const draftPicksMade = (draft: UtDraft): number => getDraftSquad(draft).length + Number(!!draft.coachId) + Number(!!draft.mapId);

const draftMatchId = (state: UtState, draft: UtDraft, round = draft.results.length) => `draft-${state.seed}-${draft.number}-${round + 1}`;

/** Quem espera em cada rodada. A chave sai junto com a inscrição: dá para montar o quinteto contra ela. */
export const draftRivals = (state: UtState): UtRival[] => (!state.draft ? [] : DRAFT_ROUNDS.map((_, round) => {
  const rng = makeRng(hashSeed(draftMatchId(state, state.draft!, round)));
  const [name, tag, color] = shuffle(rng, BOT_CLUBS)[0];
  return { id: `draft-${round}`, name, tag, color, squad: buildBotSquad(RIVAL_LEVEL[round], rng, `dr${round}x`) };
}));

export interface DraftForecast {
  /** Chance em cada rodada, 0..1. */
  chances: number[];
  /** Quantas vitórias esperar: a primeira derrota encerra. */
  wins: number;
}

/** O que esperar destas escolhas contra a chave. Vaga aberta conta com a carta de maior overall da oferta. */
export function draftForecast(draft: UtDraft, rivals: UtRival[], now = Date.now()): DraftForecast {
  const squad = PLAYER_ROLES.map((role) =>
    draft.offers[role].find((c) => c.id === draft.picks[role]) ?? draft.offers[role].reduce((a, b) => (b.overall > a.overall ? b : a)));
  const chances = rivals.map((rival) => utChance({ squad, context: { coachId: draft.coachId }, rival, now, ...(draft.mapId && { mapId: draft.mapId }) }) ?? 0);
  let alive = 1;
  return { chances, wins: chances.reduce((sum, chance) => sum + (alive *= chance), 0) };
}

export interface DraftFixture {
  matchId: string;
  round: (typeof DRAFT_ROUNDS)[number];
  mapId: MapId;
  rival: UtRival;
}

export function draftFixture(state: UtState): DraftFixture | null {
  const { draft } = state;
  if (draft?.status !== 'JOGANDO' || !draft.mapId) return null;
  const round = draft.results.length;
  return { matchId: draftMatchId(state, draft), round: DRAFT_ROUNDS[round], mapId: draft.mapId, rival: draftRivals(state)[round] };
}

/** Partida para assistir no 3D. Guarde em state.liveMatch e feche com finishUtMatch. */
export function createDraftMatch(state: UtState, now = Date.now()): LiveMatchState | null {
  const next = draftFixture(state);
  return next && buildUtMatch({
    id: next.matchId, mapId: next.mapId, stageLabel: `UT DRAFT • ${next.round.toUpperCase()}`, squad: getDraftSquad(state.draft!),
    context: { coachId: state.draft!.coachId }, rival: next.rival, elo: state.elo, now,
  });
}

/** Derrota encerra; a quarta vitória também. */
export function finishDraftMatch(state: UtState, match: LiveMatchState, now = Date.now()): UtMatchResult {
  const { draft } = state;
  if (draft?.status !== 'JOGANDO' || !match.finished || match.id !== draftMatchId(state, draft)) return refuseMatch(state, 'Esta partida não é do seu Draft.');
  const won = match.winner === 'USER';
  const round = DRAFT_ROUNDS[draft.results.length];
  // O prêmio sai no resgate, pelo número de vitórias.
  const settled = settleUtMatch(state, match, 'DRAFT', { coins: 0, points: 0 }, now);
  const { opponentName, scoreUser, scoreOpponent } = settled.record;
  const results = [...draft.results, { matchId: match.id, round, opponentName, won, scoreUser, scoreOpponent }];
  const over = !won || results.length === DRAFT_ROUNDS.length;
  return {
    ...settled, state: { ...settled.state, draft: { ...draft, wins: draft.wins + Number(won), results, status: over ? 'ENCERRADO' : 'JOGANDO' } },
    message: `${round}: ${won ? 'vitória' : 'derrota'} por ${scoreUser} a ${scoreOpponent}.${over ? ' Draft encerrado, resgate o prêmio.' : ''}`,
  };
}

/** meta é o do mapa escolhido no Draft. */
export const playDraftMatch = (state: UtState, meta: MapMeta, now = Date.now()): UtMatchResult =>
  playUtMatch(state, createDraftMatch(state, now), meta, (s, m) => finishDraftMatch(s, m, now));

export function claimDraftReward(state: UtState, now = Date.now()): UtResult<{ cards: UtCard[] }> {
  const { draft } = state;
  if (draft?.status !== 'ENCERRADO') return { state, ok: false, cards: [], message: 'O Draft ainda não terminou.' };
  if (draft.claimed) return { state, ok: false, cards: [], message: 'Prêmio já resgatado.' };
  const reward = DRAFT_REWARDS[draft.wins];
  const granted = grantReward({ ...state, draft: { ...draft, claimed: true } }, reward, `draft-${draft.number}`, now);
  return { ...granted, ok: true, message: `${draft.wins} ${draft.wins === 1 ? 'vitória' : 'vitórias'} no Draft: ${describeReward(reward)}.` };
}
