import { makeRng, pick, weightedIndex } from '../../engine/rng.ts';
import type { Rng } from '../../engine/rng.ts';
import { ACTIVE_DUTY_MAPS } from '../data/maps.ts';
import { createVetoState, FAISCA_CARD } from '../data/initialState.ts';
import type {
  CardRarity, CareerState, ClubInfo, EconomyState, LedgerCategory, MapId, MarketPlayer, NewsItem,
  PlayerAttributes, PlayerCard, PlayerRole, TrainingFocus, VetoFormat, VetoState,
} from '../types.ts';

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);

/** Índices de PlayerCard.attributes. */
export const ATTR = {
  AIM: 0, REFLEXO: 1, POSICIONAMENTO: 2, UTILITARIO: 3, CLUTCH: 4,
  COMUNICACAO: 5, LIDERANCA: 6, CONSISTENCIA: 7, MENTAL: 8,
} as const;

export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Número dentro de frase, no formato de cá: 1.18 → "1,18". */
export const decimalText = (n: number, digits = 2) => n.toFixed(digits).replace('.', ',');

/** Valores em mil dólares, como as telas mostram: "US$ 4,35 mi", "US$ 45 mil", "US$ 9,5 mil". A tradução troca o formato. */
export const formatMoneyK = (k: number) => {
  const [value, unit] = Math.abs(k) >= 1000 ? [k / 1000, 'mi'] : [Math.abs(k) < 20 ? Math.round(k * 10) / 10 : Math.round(k), 'mil'];
  return `US$ ${value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ${unit}`;
};

// ─── Notícias e caixa ────────────────────────────────────────────────────────

export function pushNews(state: CareerState, item: Omit<NewsItem, 'id' | 'time'>): CareerState {
  // O número sequencial mantém o id único mesmo com a lista cortada.
  const last = Number(/^n-(\d+)$/.exec(state.news[0]?.id ?? '')?.[1] ?? 0);
  const news: NewsItem = { id: `n-${last + 1}`, time: `SEMANA ${String(state.week).padStart(2, '0')}`, ...item };
  return { ...state, news: [news, ...state.news].slice(0, 40) };
}

export function postLedger(
  state: CareerState, label: string, amountK: number, category: LedgerCategory,
): EconomyState {
  const { economy, week } = state;
  const last = Number(/^l-(\d+)$/.exec(economy.ledger[0]?.id ?? '')?.[1] ?? 0);
  return {
    ...economy,
    balanceK: economy.balanceK + amountK,
    ledger: [{ id: `l-${last + 1}`, week, label, amountK, category }, ...economy.ledger].slice(0, 60),
  };
}

function withPayroll(state: CareerState): CareerState {
  const monthlyPayrollK = [...state.roster, ...state.collection].reduce((s, p) => s + p.salaryK, 0);
  return { ...state, economy: { ...state.economy, monthlyPayrollK } };
}

// ─── Química e força ─────────────────────────────────────────────────────────

export interface ChemistryLink {
  from: PlayerRole;
  to: PlayerRole;
  /** null quando ninguém no elenco cumpre a função. */
  fromId: string | null;
  toId: string | null;
  score: number;
}

export interface ChemistryReport {
  links: ChemistryLink[];
  overall: number;
}

const LINKS: [PlayerRole, PlayerRole, synergy: number][] = [
  ['IGL', 'AWP', 8],
  ['ENTRY', 'LURKER', 6],
  ['ANCHOR', 'IGL', 1],
];
/** Vínculo com função vaga no elenco. */
const MISSING_LINK_SCORE = 30;

export function computeChemistry(roster: PlayerCard[]): ChemistryReport {
  const links = LINKS.map(([from, to, synergy]): ChemistryLink => {
    const a = roster.find((p) => p.role === from);
    const b = roster.find((p) => p.role === to);
    let score = MISSING_LINK_SCORE;
    if (a && b) {
      const avg = (attr: number) => (a.attributes[attr] + b.attributes[attr]) / 2;
      const leadership = Math.max(a.attributes[ATTR.LIDERANCA], b.attributes[ATTR.LIDERANCA]);
      score = avg(ATTR.COMUNICACAO) * 0.35 + leadership * 0.25 + avg(ATTR.MENTAL) * 0.4 + synergy
        + ((a.morale + b.morale) / 2 - 86) * 0.15
        - ((a.fatigue + b.fatigue) / 2 - 28) * 0.12;
    }
    return { from, to, fromId: a?.id ?? null, toId: b?.id ?? null, score: Math.round(clamp(score, 0, 100)) };
  });
  const communication = mean(roster.map((p) => p.attributes[ATTR.COMUNICACAO]));
  const overall = Math.round(clamp(mean(links.map((l) => l.score)) * 0.75 + communication * 0.25, 0, 100));
  return { links, overall };
}

/** Força do elenco, 0..100: overall médio ajustado por química, moral e fadiga. */
export function computeTeamRating(roster: PlayerCard[]): number {
  if (!roster.length) return 0;
  const rating = mean(roster.map((p) => p.overall))
    + (computeChemistry(roster).overall - 75) * 0.08
    + (mean(roster.map((p) => p.morale)) - 70) * 0.04
    - Math.max(0, mean(roster.map((p) => p.fatigue)) - 30) * 0.06;
  return Math.round(clamp(rating, 0, 100) * 10) / 10;
}

/** Força de um clube da IA, na mesma escala de computeTeamRating. */
export function computeClubStrength(club: ClubInfo): number {
  return clamp(68.5 + club.vrsPoints / 95, 60, 95);
}

export interface MapAdvantage {
  mapId: MapId;
  userWinrate: number;
  opponentWinrate: number;
  /** Positivo favorece o usuário. */
  delta: number;
  /** 5..95. */
  winProbability: number;
}

export function computeMapAdvantage(userClub: ClubInfo, opponent: ClubInfo, mapId: MapId): MapAdvantage {
  const userWinrate = userClub.mapWinrates[mapId];
  const opponentWinrate = opponent.mapWinrates[mapId];
  const delta = userWinrate - opponentWinrate;
  const vrsEdge = (userClub.vrsPoints - opponent.vrsPoints) / 50;
  return {
    mapId, userWinrate, opponentWinrate, delta,
    winProbability: Math.round(clamp(50 + delta * 0.3 + vrsEdge, 5, 95)),
  };
}

export function getNextOpponent(state: CareerState): ClubInfo {
  return state.rivalClubs.find((c) => c.id === state.nextOpponentId) ?? state.rivalClubs[0];
}

// ─── Veto ────────────────────────────────────────────────────────────────────

const SERIES_ACTIONS = {
  BO3: ['BAN', 'BAN', 'PICK', 'PICK', 'BAN', 'BAN'],
  BO5: ['BAN', 'BAN', 'PICK', 'PICK', 'PICK', 'PICK'],
} as const;

/** Ação do próximo passo, para o rótulo do botão na UI. */
export function currentVetoAction(veto: VetoState): 'BAN' | 'PICK' | null {
  if (veto.completed) return null;
  return veto.format === 'BO1' ? 'BAN' : SERIES_ACTIONS[veto.format][veto.steps.length];
}

export function applyVeto(veto: VetoState, mapId: MapId): VetoState {
  const action = currentVetoAction(veto);
  if (!action) return veto;
  const user = veto.nextTurn === 'USER';
  const next: VetoState = {
    ...veto,
    steps: [...veto.steps, { mapId, action, by: user ? 'TR' : 'CT' }],
    available: veto.available.filter((id) => id !== mapId),
    pickedMaps: action === 'PICK' ? [...veto.pickedMaps, mapId] : veto.pickedMaps,
    nextTurn: user ? 'AI' : 'USER',
  };
  if (next.available.length > 1) return next;
  const [decider] = next.available;
  return {
    ...next,
    steps: [...next.steps, { mapId: decider, action: 'DECIDER', by: 'SYS' }],
    available: [],
    pickedMaps: [...next.pickedMaps, decider],
    completed: true,
  };
}

/** Aplica o ban/pick do usuário e a resposta da IA. Ignora mapa indisponível ou veto encerrado. */
export function stepVeto(state: CareerState, mapId: MapId): CareerState {
  if (state.veto.completed || !state.veto.available.includes(mapId)) return state;
  let veto = applyVeto(state.veto, mapId);
  if (!veto.completed && veto.nextTurn === 'AI') {
    const opponent = getNextOpponent(state);
    // A IA tira o melhor mapa do usuário e escolhe o melhor dela.
    const sorted = [...veto.available].sort(
      (a, b) => computeMapAdvantage(state.userClub, opponent, b).delta
        - computeMapAdvantage(state.userClub, opponent, a).delta,
    );
    veto = applyVeto(veto, currentVetoAction(veto) === 'BAN' ? sorted[0] : sorted[sorted.length - 1]);
  }
  return { ...state, veto, selectedMapId: veto.completed ? veto.pickedMaps[0] : state.selectedMapId };
}

/** Recomeça o veto no formato pedido. */
export function switchVetoFormat(state: CareerState, format: VetoFormat): CareerState {
  return { ...state, veto: createVetoState(format) };
}

// ─── Treino ──────────────────────────────────────────────────────────────────

interface TrainingEffect {
  attributes: number[];
  fatigue: number;
  morale: number;
  title: string;
  body: string;
}

const TRAINING: Record<TrainingFocus, TrainingEffect> = {
  AIM: { attributes: [ATTR.AIM, ATTR.REFLEXO], fatigue: 12, morale: -1, title: 'Semana de mira no servidor', body: 'Aim e reflexo subiram. O elenco sentiu a carga.' },
  TATICA: { attributes: [ATTR.POSICIONAMENTO, ATTR.COMUNICACAO, ATTR.LIDERANCA], fatigue: 8, morale: 2, title: 'Prancheta cheia no bootcamp', body: 'Posicionamento, comunicação e liderança evoluíram com o IGL à frente.' },
  UTILITARIO: { attributes: [ATTR.UTILITARIO, ATTR.CONSISTENCIA], fatigue: 9, morale: 0, title: 'Granadas ensaiadas até o fim', body: 'Smokes e flashes mais consistentes nos sete mapas.' },
  DESCANSO: { attributes: [ATTR.MENTAL], fatigue: -25, morale: 6, title: 'Folga para o elenco', body: 'Fadiga em queda e vestiário mais leve.' },
};
/** A partir daqui o jogador não evolui treinando. */
const EXHAUSTED = 85;

const ROLE_WEIGHTS: Record<PlayerRole, PlayerAttributes> = {
  IGL: [1, 1, 2, 2, 1, 3, 4, 1, 2],
  AWP: [4, 4, 2, 1, 2, 1, 0, 2, 1],
  ENTRY: [4, 4, 1, 1, 1, 1, 0, 2, 1],
  LURKER: [2, 2, 4, 1, 3, 1, 0, 2, 2],
  ANCHOR: [2, 2, 4, 2, 2, 1, 1, 3, 1],
};

export function roleScore(role: PlayerRole, attributes: PlayerAttributes): number {
  const weights = ROLE_WEIGHTS[role];
  return Math.round(attributes.reduce((s, v, i) => s + v * weights[i], 0) / weights.reduce((s, w) => s + w, 0));
}

export function canTrainThisWeek(state: CareerState): boolean {
  return state.lastTrainingWeek !== state.week;
}

/** Uma sessão por semana. Chamar de novo na mesma semana devolve o mesmo estado. */
export function runWeeklyTraining(state: CareerState, focus: TrainingFocus): CareerState {
  if (!canTrainThisWeek(state)) return state;
  const effect = TRAINING[focus];
  const roster = state.roster.map((p): PlayerCard => {
    const improves = focus === 'DESCANSO' || p.fatigue < EXHAUSTED;
    const attributes = p.attributes.map((v, i) =>
      improves && effect.attributes.includes(i) ? Math.min(99, v + 1) : v) as PlayerAttributes;
    return {
      ...p,
      attributes,
      // Só a variação entra, porque o overall de origem não é a média ponderada exata.
      overall: clamp(p.overall + roleScore(p.role, attributes) - roleScore(p.role, p.attributes), 1, 99),
      fatigue: clamp(p.fatigue + effect.fatigue, 0, 100),
      morale: clamp(p.morale + effect.morale, 0, 100),
    };
  });
  return pushNews(
    { ...state, roster, trainingFocus: focus, lastTrainingWeek: state.week },
    { category: 'Equipe', title: effect.title, body: effect.body },
  );
}

// ─── Cartas ──────────────────────────────────────────────────────────────────

/** Desvio de cada atributo em relação ao overall, por função. */
const ROLE_PROFILE: Record<PlayerRole, PlayerAttributes> = {
  IGL: [-5, -4, 2, 4, 0, 7, 9, -2, 3],
  AWP: [6, 5, 1, -6, 3, -7, -14, 0, -1],
  ENTRY: [6, 8, -5, -7, -2, 0, -9, -3, -2],
  LURKER: [1, -2, 9, -4, 7, -3, -11, 0, 3],
  ANCHOR: [0, -2, 6, 4, 2, 3, -4, 5, 2],
};

function rollAttributes(rng: Rng, role: PlayerRole, overall: number): PlayerAttributes {
  return ROLE_PROFILE[role].map((d) => clamp(Math.round(overall + d + (rng() * 4 - 2)), 40, 99)) as PlayerAttributes;
}

function rollStats(rng: Rng, overall: number, rating = 0.85 + (overall - 70) * 0.02 + rng() * 0.08) {
  return {
    rating: Math.round(rating * 100) / 100,
    adr: Math.round((62 + (rating - 0.9) * 62) * 10) / 10,
    kast: Math.round(clamp(64 + (rating - 0.9) * 32, 50, 85)),
    impact: Math.round((rating + (rng() * 0.2 - 0.08)) * 100) / 100,
  };
}

const PACK_NICKS = [
  'zumbi7', 'jatobá', 'kaique', 'tarta', 'raio', 'mocó', 'lampz', 'sertão', 'ybira', 'cadu',
  'pixote', 'tupã', 'vento', 'grilo', 'arisco', 'oxente',
];
const PACK_RARITIES: { rarity: CardRarity; weight: number; min: number; max: number }[] = [
  { rarity: 'MAJOR FOIL', weight: 5, min: 91, max: 95 },
  { rarity: 'MVP EVENTO', weight: 15, min: 87, max: 91 },
  { rarity: 'DESTAQUE', weight: 35, min: 82, max: 87 },
  { rarity: 'BASE', weight: 45, min: 75, max: 82 },
];
const ROLES: PlayerRole[] = ['IGL', 'AWP', 'ENTRY', 'LURKER', 'ANCHOR'];

/**
 * Abre um pack. O primeiro revela a faísca #001; os seguintes sorteiam pela seed.
 * Sem pack disponível, devolve revealedCard = null e o mesmo estado.
 */
export function openRmrPack(
  state: CareerState, seed?: number,
): { state: CareerState; revealedCard: PlayerCard | null } {
  if (state.unopenedPacks <= 0) return { state, revealedCard: null };
  const owned = [...state.roster, ...state.collection];
  let revealedCard: PlayerCard;
  if (!owned.some((p) => p.id === FAISCA_CARD.id)) {
    revealedCard = structuredClone(FAISCA_CARD);
  } else {
    const rng = makeRng(seed ?? hashSeed(`pack-${state.week}-${state.unopenedPacks}-${owned.map((p) => p.id).join()}`));
    const tier = PACK_RARITIES[weightedIndex(rng, PACK_RARITIES.map((r) => r.weight))];
    const overall = tier.min + Math.floor(rng() * (tier.max - tier.min + 1));
    const role = pick(rng, ROLES);
    const fresh = PACK_NICKS.filter((n) => !owned.some((p) => p.nick === n));
    const nick = pick(rng, fresh.length ? fresh : PACK_NICKS);
    let serialNumber = 2 + Math.floor(rng() * 249);
    const idOf = (n: number) => `card-${nick}-${String(n).padStart(3, '0')}`;
    while (owned.some((p) => p.id === idOf(serialNumber))) serialNumber = 2 + ((serialNumber - 1) % 249);
    revealedCard = {
      id: idOf(serialNumber), nick, role, overall, rarity: tier.rarity,
      serial: `#${String(serialNumber).padStart(3, '0')}/250`,
      attributes: rollAttributes(rng, role, overall),
      salaryK: 0, contractEnd: '—', buyoutK: 0,
      stats: rollStats(rng, overall),
      fatigue: 10, morale: 80, form: ['V', 'D', 'V', 'V', 'D'],
      clubName: state.userClub.name, nationality: 'BR', isStarter: false,
    };
  }
  const next = pushNews(
    {
      ...state,
      unopenedPacks: state.unopenedPacks - 1,
      collection: [...state.collection, revealedCard],
      economy: postLedger(state, `Pack RMR: ${revealedCard.nick} (${revealedCard.rarity})`, 0, 'PACK'),
    },
    {
      category: 'Circuito',
      title: `${revealedCard.nick} saiu no pack do RMR`,
      body: `Carta ${revealedCard.rarity} ${revealedCard.serial}, ${revealedCard.role} de overall ${revealedCard.overall}.`,
    },
  );
  return { state: next, revealedCard };
}

/** Troca um titular por uma carta da coleção, mantendo as posições nas duas listas. */
export function swapStarterWithCollection(
  state: CareerState, starterId: string, collectionId: string,
): CareerState {
  const starter = state.roster.find((p) => p.id === starterId);
  const incoming = state.collection.find((p) => p.id === collectionId);
  if (!starter || !incoming) return state;
  return pushNews(
    {
      ...state,
      roster: state.roster.map((p) => (p.id === starterId ? { ...incoming, isStarter: true } : p)),
      collection: state.collection.map((p) => (p.id === collectionId ? { ...starter, isStarter: false } : p)),
    },
    {
      category: 'Equipe',
      title: `${incoming.nick} assume a vaga de ${starter.nick}`,
      body: `${incoming.nick} entra como ${incoming.role}. ${starter.nick} vai para a reserva.`,
    },
  );
}

// ─── Mercado ─────────────────────────────────────────────────────────────────

/** Fração da multa que fecha a contratação na hora. */
export const INSTANT_SIGN_RATIO = 0.95;

function signedCard(p: MarketPlayer, state: CareerState): PlayerCard {
  const rng = makeRng(hashSeed(p.id));
  return {
    id: p.id, nick: p.nick, role: p.role, overall: p.overall, rarity: p.rarity,
    serial: `#${String(2 + Math.floor(rng() * 249)).padStart(3, '0')}/250`,
    attributes: rollAttributes(rng, p.role, p.overall),
    salaryK: p.salaryK, contractEnd: '12/28', buyoutK: p.buyoutK,
    stats: rollStats(rng, p.overall, p.rating),
    fatigue: 15, morale: 82, form: ['V', 'D', 'V', 'V', 'D'],
    clubName: state.userClub.name, nationality: 'BR', isStarter: false,
  };
}

/**
 * Com 95% da multa ou mais, contrata na hora. Abaixo disso, registra a proposta, que o clube
 * recusa na virada da semana. Proposta acima do caixa ou inválida não muda nada.
 */
export function sendTransferOffer(state: CareerState, marketPlayerId: string, bidK: number): CareerState {
  const target = state.market.find((p) => p.id === marketPlayerId);
  if (!target || !Number.isFinite(bidK) || bidK <= 0 || bidK > state.economy.balanceK) return state;
  if (bidK < target.buyoutK * INSTANT_SIGN_RATIO) {
    return pushNews(
      { ...state, market: state.market.map((p) => (p.id === target.id ? { ...p, offerSent: true, offeredAmountK: bidK } : p)) },
      {
        category: 'Mercado',
        title: `Proposta enviada por ${target.nick}`,
        body: `Oferecemos ${formatMoneyK(bidK)} à ${target.clubName}. A multa é de ${formatMoneyK(target.buyoutK)}.`,
      },
    );
  }
  return pushNews(
    withPayroll({
      ...state,
      market: state.market.filter((p) => p.id !== target.id),
      collection: [...state.collection, signedCard(target, state)],
      economy: postLedger(state, `Contratação de ${target.nick} (${target.clubName})`, -bidK, 'TRANSFERENCIA'),
    }),
    {
      category: 'Mercado',
      title: `${target.nick} é da ${state.userClub.name}`,
      body: `${target.clubName} liberou o ${target.role} por ${formatMoneyK(bidK)}. Salário de ${formatMoneyK(target.salaryK)} por mês.`,
    },
  );
}

function academyPlayer(state: CareerState, role: PlayerRole, leavingId: string): PlayerCard {
  const id = `academia-${leavingId}-${state.week}`;
  const rng = makeRng(hashSeed(id));
  return {
    id, nick: 'juca', role, overall: 72, rarity: 'BASE', serial: '#250/250',
    attributes: rollAttributes(rng, role, 72), salaryK: 4, contractEnd: '12/27', buyoutK: 40,
    stats: rollStats(rng, 72), fatigue: 10, morale: 85, form: ['V', 'D', 'D', 'V', 'D'],
    clubName: state.userClub.name, nationality: 'BR', isStarter: true,
  };
}

/** Vendendo um titular, a vaga vai para a coleção (mesma função primeiro) ou para a academia. */
export function respondIncomingOffer(state: CareerState, accept: boolean): CareerState {
  const offer = state.incomingOffer;
  if (!offer) return state;
  const answered: CareerState = { ...state, incomingOffer: null };
  const starter = state.roster.find((p) => p.id === offer.playerId);
  const player = starter ?? state.collection.find((p) => p.id === offer.playerId);
  if (!player) return answered;
  if (!accept) {
    const boost = (p: PlayerCard) => (p.id === player.id ? { ...p, morale: clamp(p.morale + 4, 0, 100) } : p);
    return pushNews(
      { ...answered, roster: state.roster.map(boost), collection: state.collection.map(boost) },
      { category: 'Mercado', title: `${player.nick} fica`, body: `Recusamos ${formatMoneyK(offer.amountK)} da ${offer.fromClub}.` },
    );
  }
  let { roster, collection } = state;
  let replacementNote = '';
  if (starter) {
    const [promoted] = [...collection].sort((a, b) =>
      Number(b.role === starter.role) - Number(a.role === starter.role) || b.overall - a.overall);
    const replacement = promoted ? { ...promoted, isStarter: true } : academyPlayer(state, starter.role, starter.id);
    roster = roster.map((p) => (p.id === starter.id ? replacement : p));
    collection = collection.filter((p) => p.id !== promoted?.id);
    replacementNote = ` ${replacement.nick} assume a vaga.`;
  } else {
    collection = collection.filter((p) => p.id !== player.id);
  }
  return pushNews(
    withPayroll({
      ...answered,
      roster,
      collection,
      economy: postLedger(state, `Venda de ${player.nick} para ${offer.fromClub}`, offer.amountK, 'TRANSFERENCIA'),
    }),
    {
      category: 'Mercado',
      title: `${player.nick} vendido para a ${offer.fromClub}`,
      body: `Entram ${formatMoneyK(offer.amountK)} no caixa.${replacementNote}`,
    },
  );
}

export const mapDisplayName = (mapId: MapId) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === mapId)?.displayName ?? mapId;
