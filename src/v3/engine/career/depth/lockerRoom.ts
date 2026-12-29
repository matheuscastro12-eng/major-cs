import { worthK } from '../../../data/realTeams.ts';
// Vestiário: hierarquia, panelinhas, duplas, idioma e promessas.
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import type { PlayerRole, TeamworkBonus } from '../../../types.ts';
import { ATTR, clamp, formatMoneyK } from '../../career.ts';
import { absWeek, brokenPromises, getUserClub, mean, pushInbox, pushNews, shiftChemistry, startersOf, updateUserPlayers } from '../shared.ts';
import { tellBrokenWord } from '../news.ts';
import { wereMates } from '../rebuild/will.ts';
import { frictionOf, shiftBonds } from '../story/people.ts';
import type { FmCareerState, InboxLink } from '../types.ts';
import { getDiary } from '../diary.ts';
import { getPersonalityTraits } from './scouting.ts';
import { getDepth, hash01, majorKey, pct, round1, withDepth } from './state.ts';
import type {
  LanguageCode, LockerRoomMember, LockerRoomSnapshot, PairChemistry, PlayerPromise, PlayerPromiseKind, SocialGroup, SquadRank,
} from './types.ts';
import { isShutWeek } from './window.ts';

// ─── Idioma ──────────────────────────────────────────────────────────────────

const LANGUAGE_OF: Record<string, LanguageCode> = {
  BR: 'pt', PT: 'pt', AR: 'es', UY: 'es', CL: 'es', ES: 'es', GT: 'es', MX: 'es', PE: 'es', CO: 'es',
  US: 'en', CA: 'en', GB: 'en', IE: 'en', AU: 'en', NZ: 'en', ZA: 'en', PK: 'en', EU: 'en',
  RU: 'ru', UA: 'ru', BY: 'ru', KZ: 'ru', UZ: 'ru', AM: 'ru', AZ: 'ru', KG: 'ru', FR: 'fr', BE: 'fr', LU: 'fr', DE: 'de', AT: 'de', CH: 'de',
  DK: 'da', SE: 'sv', NO: 'sv', FI: 'fi', PL: 'pl', CZ: 'cs', SK: 'cs', HU: 'hu', RO: 'ro', BG: 'bg', TR: 'tr',
  RS: 'sr', BA: 'sr', HR: 'sr', ME: 'sr', MK: 'sr', XK: 'sq', AL: 'sq', CN: 'zh', MY: 'zh', MN: 'mn', SA: 'ar', JO: 'ar', LB: 'ar', IQ: 'ar', PS: 'ar',
};
export const LANGUAGE_LABEL: Record<LanguageCode, string> = {
  pt: 'Português', es: 'Espanhol', en: 'Inglês', ru: 'Russo', fr: 'Francês', de: 'Alemão', da: 'Dinamarquês', sv: 'Sueco', fi: 'Finlandês',
  pl: 'Polonês', cs: 'Tcheco', hu: 'Húngaro', ro: 'Romeno', bg: 'Búlgaro', sr: 'Sérvio', sq: 'Albanês', tr: 'Turco', zh: 'Chinês', mn: 'Mongol', ar: 'Árabe', outra: 'Outro idioma',
};
export const nativeLanguageOf = (nationality: string): LanguageCode => LANGUAGE_OF[nationality] ?? 'outra';

const calls = new WeakMap<RealClub, LanguageCode>();
/** Idioma das calls: o de três titulares ou mais; sem maioria, inglês. */
export function getTeamLanguage(state: FmCareerState): LanguageCode {
  const user = getUserClub(state);
  let language = calls.get(user);
  if (!language) calls.set(user, (language = languageOf(user)));
  return language;
}
function languageOf(club: RealClub): LanguageCode {
  const count = new Map<LanguageCode, number>();
  for (const p of startersOf(club)) {
    const lang = nativeLanguageOf(p.nationality);
    count.set(lang, (count.get(lang) ?? 0) + 1);
  }
  const [top] = [...count].filter(([lang]) => lang !== 'outra').sort((a, b) => b[1] - a[1]);
  return top && top[1] >= 3 ? top[0] : 'en';
}

const RELATED: [LanguageCode, LanguageCode][] = [['pt', 'es'], ['da', 'sv'], ['en', 'de']];
/** Ponto de partida de quem acabou de chegar. */
function arrivalLanguage(player: RealPlayer, team: LanguageCode): number {
  const native = nativeLanguageOf(player.nationality);
  const related = RELATED.some((pair) => pair.includes(native) && pair.includes(team));
  // Inglês todo profissional arranha; espanhol e português se entendem.
  return Math.round((team === 'en' ? 45 : related ? 50 : 18) + hash01(`${player.id}-chegada`) * 15);
}

/** 0..100. 100 para quem é nativo no idioma do time. */
export function getLanguageAdaptation(state: FmCareerState, player: RealPlayer): number {
  const team = getTeamLanguage(state);
  return nativeLanguageOf(player.nationality) === team ? 100 : getDepth(state).languageAdaptation[player.id] ?? arrivalLanguage(player, team);
}

/** Quanto da call basta entender para jogar o que vale. */
const FLUENT = 70;
/** Abaixo disto, o titular ainda cobra entrosamento toda semana. */
const LOST_IN_CALL = 45;
/** Pontos de força perdidos por não entender a call. Zero a partir de 70. */
export const languagePenalty = (adaptation: number) => Math.max(0, FLUENT - adaptation) * 0.04;
/** Pontos de idioma por semana. Compatriota no elenco traduz a call, mas atrasa a aula. */
const languagePace = (squad: RealPlayer[], p: RealPlayer) =>
  2 + getPersonalityTraits(p.id).workEthic / 50 + (p.age <= 22 ? 1 : 0) - (squad.some((o) => o.id !== p.id && nativeLanguageOf(o.nationality) === nativeLanguageOf(p.nationality)) ? 0.5 : 0);
/** O que o idioma tira hoje de quem joga (ou jogaria) aqui, e por quantas semanas. null para quem já entende a call. */
export function languageToll(state: FmCareerState, player: RealPlayer): { skill: number; weeks: number; chemistry: boolean } | null {
  const adaptation = getLanguageAdaptation(state, player);
  const skill = round1(languagePenalty(adaptation));
  return skill ? { skill, weeks: Math.ceil((FLUENT - adaptation) / languagePace(getUserClub(state).players, player)), chemistry: adaptation < LOST_IN_CALL } : null;
}

// ─── Hierarquia ──────────────────────────────────────────────────────────────

export const tenureWeeks = (state: FmCareerState, playerId: string) =>
  Math.max(0, absWeek(state) - (getDepth(state).joinedAbsWeek[playerId] ?? absWeek(state)));

const LEADER_INFLUENCE = 58;

/** Idade, tempo de casa, nível e liderança; a call pesa. 0..100. */
export function getInfluence(state: FmCareerState, player: RealPlayer): number {
  return Math.round(pct(
    clamp(player.age - 18, 0, 14) * 2.2 + Math.min(104, tenureWeeks(state, player.id)) * 0.16 + clamp(player.overall - 68, 0, 26) * 0.8
    + (player.attributes[ATTR.LIDERANCA] - 60) * 0.3 + (player.role === 'IGL' ? 18 : 0) + (player.isStarter ? 6 : -6),
  ));
}

/** Posição de cada jogador na hierarquia. Sempre há pelo menos um líder; no máximo dois. */
export function getSquadHierarchy(state: FmCareerState): Record<string, { rank: SquadRank; influence: number }> {
  const players = getUserClub(state).players.map((p) => ({ p, influence: getInfluence(state, p) })).sort((a, b) => b.influence - a.influence);
  return Object.fromEntries(players.map(({ p, influence }, i) => {
    const tenure = tenureWeeks(state, p.id);
    const rank: SquadRank = i === 0 || (i === 1 && influence >= LEADER_INFLUENCE) ? 'LIDER'
      : p.age >= 27 || (tenure >= 78 && p.age >= 23) ? 'VETERANO'
        : p.isStarter && (p.age > 20 || tenure >= 26) ? 'TITULAR' : 'NOVATO';
    return [p.id, { rank, influence }];
  }));
}

// ─── Duplas ──────────────────────────────────────────────────────────────────

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Função que joga junto: quem abre com quem dá a flash, quem chama com quem segura o mapa. */
const SYNERGY: { roles: [PlayerRole, PlayerRole]; value: number; label: string }[] = [
  { roles: ['ENTRY', 'ANCHOR'], value: 1.4, label: 'Entry e suporte' },
  { roles: ['IGL', 'AWP'], value: 1.3, label: 'IGL e AWP' },
  { roles: ['ENTRY', 'IGL'], value: 1.15, label: 'IGL e entry' },
  { roles: ['AWP', 'ANCHOR'], value: 1.1, label: 'AWP e âncora' },
  { roles: ['LURKER', 'IGL'], value: 1.05, label: 'IGL e lurker' },
];
const synergyOf = (a: PlayerRole, b: PlayerRole) =>
  SYNERGY.find(({ roles: [x, y] }) => (x === a && y === b) || (x === b && y === a)) ?? { value: a === b ? 0.6 : 0.9, label: 'Dupla de rotação' };

/** Afinidade antes de jogarem juntos: perto do neutro, com ajuda do idioma e da idade. */
const startingAffinity = (a: RealPlayer, b: RealPlayer) => Math.round(
  40 + hash01(pairKey(a.id, b.id)) * 14 + (nativeLanguageOf(a.nationality) === nativeLanguageOf(b.nationality) ? 4 : -2) + (Math.abs(a.age - b.age) <= 3 ? 2 : -1),
);

/** Quem nunca jogou junto. Já ter dividido um time no começo da carreira vale muito; jeitos que batem de frente, contra. */
const strangerAffinity = (a: RealPlayer, b: RealPlayer) => Math.round(
  28 + hash01(pairKey(a.id, b.id)) * 10 + (nativeLanguageOf(a.nationality) === nativeLanguageOf(b.nationality) ? 5 : -3) + (Math.abs(a.age - b.age) <= 3 ? 2 : -1)
  + (wereMates(a.id, b.id) ? 26 : 0) - Math.max(0, frictionOf(a, b) - 0.5) * 12,
);
/** A dupla que ainda não tem conta própria. Save de antes do extrato fica com a conta de antes até a primeira virada. */
const firstAffinity = (state: FmCareerState, a: RealPlayer, b: RealPlayer) => (getDepth(state).chem ? strangerAffinity : startingAffinity)(a, b);
export const affinityOf = (state: FmCareerState, a: RealPlayer, b: RealPlayer): number => getDepth(state).pairAffinity[pairKey(a.id, b.id)] ?? firstAffinity(state, a, b);

const MAX_TRADE_PCT = 8;
const MAX_FLASH_PCT = 6;

export function getPairChemistry(state: FmCareerState, a: RealPlayer, b: RealPlayer): PairChemistry {
  const affinity = affinityOf(state, a, b);
  const { value, label } = synergyOf(a.role, b.role);
  // Sem entender a call, nem dupla antiga se encontra.
  const understood = Math.min(getLanguageAdaptation(state, a), getLanguageAdaptation(state, b));
  const bond = ((affinity - 50) / 50) * value - languagePenalty(understood) * 0.15;
  return {
    aId: a.id, bId: b.id, affinity: Math.round(affinity), synergy: value, label,
    tradeKillBonus: round1(bond * MAX_TRADE_PCT), flashAssistBonus: round1(bond * MAX_FLASH_PCT),
  };
}

export const pairsOf = (players: RealPlayer[]): [RealPlayer, RealPlayer][] => players.flatMap((a, i) => players.slice(i + 1).map((b): [RealPlayer, RealPlayer] => [a, b]));

export const getStarterPairs = (state: FmCareerState): PairChemistry[] =>
  pairsOf(startersOf(getUserClub(state))).map(([a, b]) => getPairChemistry(state, a, b)).sort((x, y) => y.affinity - x.affinity);

/** Bônus que as dez duplas titulares levam para a partida, em pontos percentuais por duelo de troca e de entrada. */
export function getTeamworkBonus(state: FmCareerState): Pick<TeamworkBonus, 'tradeKillBonus' | 'flashAssistBonus'> {
  const pairs = getStarterPairs(state);
  return { tradeKillBonus: round1(mean(pairs.map((p) => p.tradeKillBonus))), flashAssistBonus: round1(mean(pairs.map((p) => p.flashAssistBonus))) };
}

/** Soma afinidade às duplas do grupo. Quanto mais perto de 100, mais devagar. */
export function growPairs(state: FmCareerState, playerIds: string[], amount: number): FmCareerState {
  const players = getUserClub(state).players.filter((p) => playerIds.includes(p.id));
  const pairAffinity = { ...getDepth(state).pairAffinity };
  for (const [a, b] of pairsOf(players)) {
    const key = pairKey(a.id, b.id);
    const now = pairAffinity[key] ?? firstAffinity(state, a, b);
    pairAffinity[key] = round1(pct(now + (amount > 0 ? amount * (1 - now / 125) : amount)));
  }
  return withDepth(state, { pairAffinity });
}

// ─── Panelinhas ──────────────────────────────────────────────────────────────

/** Laço social: mesma língua, idade parecida e afinidade alta. Precisa de dois dos três. */
const isClose = (state: FmCareerState, a: RealPlayer, b: RealPlayer) =>
  Number(nativeLanguageOf(a.nationality) === nativeLanguageOf(b.nationality) && nativeLanguageOf(a.nationality) !== 'outra')
  + Number(Math.abs(a.age - b.age) <= 3) + Number(getPairChemistry(state, a, b).affinity >= 60) >= 2;

/** Grupos de dois ou mais em que todos se dão com todos. Cada jogador fica em um só. */
export function getSocialGroups(state: FmCareerState): SocialGroup[] {
  const { players } = getUserClub(state);
  const influence = new Map(players.map((p) => [p.id, getInfluence(state, p)]));
  let left = [...players].sort((a, b) => influence.get(b.id)! - influence.get(a.id)! || a.id.localeCompare(b.id));
  const groups: SocialGroup[] = [];
  while (left.length) {
    const [head, ...rest] = left;
    const group = [head];
    for (const p of rest) if (group.every((m) => isClose(state, m, p))) group.push(p);
    left = left.filter((p) => !group.includes(p));
    if (group.length < 2) continue;
    const langs = new Set(group.map((p) => nativeLanguageOf(p.nationality)));
    const young = group.every((p) => p.age <= 21);
    groups.push({
      id: `grupo-${head.id}`, memberIds: group.map((p) => p.id),
      label: young ? 'Os novatos' : langs.size === 1 ? `Grupo de ${head.nick} (${LANGUAGE_LABEL[[...langs][0]].toLowerCase()})` : `Grupo de ${head.nick}`,
      affinity: Math.round(mean(pairsOf(group).map(([a, b]) => getPairChemistry(state, a, b).affinity))),
    });
  }
  return groups;
}

// ─── Promessas ───────────────────────────────────────────────────────────────

interface PromiseSpec {
  label: string;
  weeks: number;
  /** Moral ganha na hora em que a promessa é feita. */
  hope: number;
}
export const PROMISE_CATALOG: Record<PlayerPromiseKind, PromiseSpec> = {
  TITULAR_AWP: { label: 'Ser o AWP titular', weeks: 8, hope: 8 },
  TITULAR_FIXO: { label: 'Ser titular fixo', weeks: 8, hope: 7 },
  VAGA_MAJOR: { label: 'Chegar ao Major', weeks: 16, hope: 6 },
  TREINO_INDIVIDUAL: { label: 'Treino individual', weeks: 4, hope: 4 },
  AUMENTO_SALARIAL: { label: 'Aumento de salário', weeks: 6, hope: 5 },
  SEM_BANCO: { label: 'Não ir para o banco', weeks: 6, hope: 6 },
  CHAMADA_LIVRE: { label: 'Chamada com o capitão', weeks: 6, hope: 0 },
  RENOVAR: { label: 'Renovar o contrato', weeks: 3, hope: 0 },
  LIBERAR: { label: 'Liberar se vier proposta boa', weeks: 12, hope: 0 },
  VOLTA: { label: 'Voltar ao time titular', weeks: 4, hope: 0 },
  FOLGA: { label: 'Dias de folga na agenda', weeks: 3, hope: 0 },
  FICAR: { label: 'Ficar no time', weeks: 1, hope: 0 },
};
/** As que o técnico faz por conta própria. As outras nascem numa conversa. */
export const OPEN_PROMISES = ['TITULAR_AWP', 'TITULAR_FIXO', 'VAGA_MAJOR', 'TREINO_INDIVIDUAL', 'AUMENTO_SALARIAL', 'SEM_BANCO'] as const satisfies readonly PlayerPromiseKind[];
const MAX_PROMISES_PER_PLAYER = 2;
/** Parte das semanas em que o titular prometido precisa jogar. */
const STARTER_SHARE = 0.7;
const RAISE = 1.1;
const INDIVIDUAL_SESSIONS = 3;

/** Vagas e campanhas de Major do save, únicas entre temporadas. */
const spotKeys = (state: FmCareerState) => [majorKey(state), state.majorSpot && `${state.season}-${state.majorSpot}`].filter((k): k is string => !!k);
const hasNewSpot = (state: FmCareerState, baseline: string | null) => spotKeys(state).some((k) => !(baseline ?? '').split('|').includes(k));
/** Vaga na mão, com a campanha ainda por começar. Depois da queda a vaga continua no save, mas já foi gasta. */
export const hasMajorSpot = (state: FmCareerState) => !!state.majorSpot && state.majorRun?.cycle !== state.majorSpot;
/** Vaga na mão ou campanha viva: prometer o Major agora não vale nada. */
export const isAtMajor = (state: FmCareerState) => hasMajorSpot(state) || state.majorRun?.eliminated === false;

export const activePromises = (state: FmCareerState, playerId?: string) =>
  getDepth(state).promises.filter((p) => p.status === 'ATIVA' && (!playerId || p.playerId === playerId));

/** Semanas de titular que o prazo pede. */
export const starterWeeks = (weeks: number) => Math.ceil(weeks * STARTER_SHARE);
const targetOf = (player: RealPlayer, kind: PlayerPromiseKind, weeks: number): number => ({
  TITULAR_AWP: starterWeeks(weeks), TITULAR_FIXO: starterWeeks(weeks), SEM_BANCO: weeks, VAGA_MAJOR: 1,
  TREINO_INDIVIDUAL: Math.min(weeks, INDIVIDUAL_SESSIONS), AUMENTO_SALARIAL: Math.max(player.salaryK + 1, Math.ceil(player.salaryK * RAISE)),
  CHAMADA_LIVRE: 2, RENOVAR: 1, LIBERAR: 1, VOLTA: 1, FOLGA: 2, FICAR: 1,
}[kind]);

function addPromise(state: FmCareerState, player: RealPlayer, kind: PlayerPromiseKind, weeks: number, target: number, arcId?: string): FmCareerState {
  const now = absWeek(state);
  const promise: PlayerPromise = {
    id: `promessa-${state.nextSerial}`, playerId: player.id, playerNick: player.nick, kind, madeAbsWeek: now, weeks, deadlineAbsWeek: now + weeks - (kind === 'FOLGA' ? 0 : 1), target,
    progress: kind === 'AUMENTO_SALARIAL' ? player.salaryK : 0, evaluatedWeeks: 0, baselineSpot: spotKeys(state).join('|') || null, status: 'ATIVA', closedAbsWeek: null,
    ...(arcId && { arcId }),
  };
  return withDepth({ ...state, nextSerial: state.nextSerial + 1 }, { promises: [promise, ...getDepth(state).promises].slice(0, 40) });
}

const cancel = (state: FmCareerState, gone: (p: PlayerPromise) => boolean): FmCareerState => withDepth(state, {
  promises: getDepth(state).promises.map((p) => (p.status === 'ATIVA' && gone(p) ? { ...p, status: 'CANCELADA' as const, closedAbsWeek: absWeek(state) } : p)),
});

/** Promessa dita numa conversa: fica no lugar da igual que já corria e não conta no limite de duas. O id é o da promessa em promises[0]. */
export function pledge(state: FmCareerState, playerId: string, kind: PlayerPromiseKind, weeks: number, arcId: string, target?: number): FmCareerState {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  if (!player) return state;
  const old = activePromises(state, playerId).find((p) => p.kind === kind);
  const next = addPromise(cancel(state, (p) => p.playerId === playerId && p.kind === kind), player, kind, weeks, target ?? targetOf(player, kind, weeks), arcId);
  const { riders, promises: [made] } = getDepth(next);
  const rider = riders[playerId];
  // Estava no contrato: o aumento por quebra passa a valer para a palavra nova.
  return old && rider?.promiseId === old.id ? withDepth(next, { riders: { ...riders, [playerId]: { ...rider, promiseId: made.id } } }) : next;
}

/** O que o técnico garantiu e desfez na mesma conversa: conta como palavra quebrada, com tudo que ela custa. */
export function breakWord(state: FmCareerState, playerId: string, kind: PlayerPromiseKind, arcId: string): FmCareerState {
  const next = pledge(state, playerId, kind, 1, arcId);
  return next === state ? state : closeNow(next, getDepth(next).promises[0].id, 'QUEBRADA');
}

/** Fecha uma promessa antes do prazo. */
function closeNow(state: FmCareerState, id: string, status: 'CUMPRIDA' | 'QUEBRADA'): FmCareerState {
  const promise = getDepth(state).promises.find((p) => p.id === id);
  if (promise?.status !== 'ATIVA') return state;
  const closed: PlayerPromise = { ...promise, status, closedAbsWeek: absWeek(state) };
  return closePromise(withDepth(state, { promises: getDepth(state).promises.map((p) => (p.id === id ? closed : p)) }), closed, status);
}

export { benchCalls } from '../../calls.ts';
/** O combinado mais apertado de chamar pouco, com quem ele foi feito. */
export function callPledge(state: FmCareerState): { nick: string; limit: number } | undefined {
  const [tight] = activePromises(state).filter((p) => p.kind === 'CHAMADA_LIVRE').sort((a, b) => a.target - b.target);
  const nick = tight && getUserClub(state).players.find((p) => p.id === tight.playerId)?.nick;
  return nick ? { nick, limit: tight.target } : undefined;
}
/** Chamadas que saíram do banco num mapa. Passar do combinado quebra a promessa na hora. */
export function creditBenchCalls(state: FmCareerState, calls: number): FmCareerState {
  const watched = activePromises(state).filter((p) => p.kind === 'CHAMADA_LIVRE');
  if (!watched.length) return state;
  const ids = new Set(watched.map((p) => p.id));
  const next = withDepth(state, { promises: getDepth(state).promises.map((p) => (ids.has(p.id) ? { ...p, progress: Math.max(p.progress, calls) } : p)) });
  return watched.filter((p) => calls > p.target).reduce((s, p) => closeNow(s, p.id, 'QUEBRADA'), next);
}

/** Parte da multa a partir da qual a proposta conta como boa para quem ouviu "se vier, eu libero". */
const GOOD_OFFER = 0.95;
/** A promessa de liberar diante de uma proposta: a partir de quanto ela vale, e se recusar esta a quebra. null sem promessa. */
export function releasePledge(state: FmCareerState, playerId: string, priceK: number): { id: string; minK: number; breaks: boolean } | null {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  const open = activePromises(state, playerId).find((p) => p.kind === 'LIBERAR');
  return player && open ? { id: open.id, minK: Math.ceil(worthK(player) * GOOD_OFFER), breaks: priceK >= worthK(player) * GOOD_OFFER } : null;
}
/** Proposta boa recusada por quem tinha prometido liberar. */
export function refuseOffer(state: FmCareerState, playerId: string, priceK: number): FmCareerState {
  const pledge = releasePledge(state, playerId, priceK);
  return pledge?.breaks ? closeNow(state, pledge.id, 'QUEBRADA') : state;
}

/**
 * Promete algo a um jogador do elenco, com prazo em semanas (2..26). Uma do mesmo tipo por vez e duas por jogador.
 * Promessa impossível (AWP para quem não é AWP, SEM_BANCO para reserva, Major com vaga na mão) devolve o mesmo estado.
 */
/** Por que esta promessa não cabe agora: o limite, a mesma já dita, ou uma que não faz sentido para ele. */
export type PromiseBlocker = 'LIMIT' | 'SAME' | 'NOT_AWP' | 'BENCHED' | 'AT_MAJOR';
export function promiseBlocker(state: FmCareerState, playerId: string, kind: PlayerPromiseKind): PromiseBlocker | null {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  const open = activePromises(state, playerId);
  if (open.some((p) => p.kind === kind)) return 'SAME';
  if (open.filter((p) => !p.arcId).length >= MAX_PROMISES_PER_PLAYER) return 'LIMIT';
  if (kind === 'TITULAR_AWP' && player?.role !== 'AWP') return 'NOT_AWP';
  if (kind === 'SEM_BANCO' && !player?.isStarter) return 'BENCHED';
  return kind === 'VAGA_MAJOR' && isAtMajor(state) ? 'AT_MAJOR' : null;
}

export function makePlayerPromise(
  state: FmCareerState, playerId: string, kind: PlayerPromiseKind, weeks: number = PROMISE_CATALOG[kind]?.weeks, hope: number = PROMISE_CATALOG[kind]?.hope,
): FmCareerState {
  const player = getUserClub(state).players.find((p) => p.id === playerId);
  if (!player || !PROMISE_CATALOG[kind] || !Number.isInteger(weeks) || weeks < 2 || weeks > 26) return state;
  if (promiseBlocker(state, playerId, kind)) return state;
  const next = addPromise(state, player, kind, weeks, targetOf(player, kind, weeks));
  // Quem já foi enganado se anima pela metade a cada promessa quebrada.
  const trust = 2 ** -brokenPromises(state, playerId);
  return updateUserPlayers(next, (p) => (p.id === playerId ? { ...p, morale: pct(p.morale + Math.round(hope * trust)) } : p));
}

/** 0..100, para a barra da tela. */
export function promiseProgressPct(promise: PlayerPromise): number {
  // No aumento, o progresso é o salário atual contra o prometido.
  const from = promise.kind === 'AUMENTO_SALARIAL' ? promise.target / RAISE : 0;
  return promise.status === 'CUMPRIDA' ? 100 : Math.round(pct((100 * (promise.progress - from)) / Math.max(0.1, promise.target - from)));
}

/** Conta uma sessão individual do jogador nas promessas de treino. */
export function creditIndividualTraining(state: FmCareerState, playerId: string): FmCareerState {
  if (!activePromises(state, playerId).some((p) => p.kind === 'TREINO_INDIVIDUAL')) return state;
  return withDepth(state, {
    promises: getDepth(state).promises.map((p) => (p.status === 'ATIVA' && p.playerId === playerId && p.kind === 'TREINO_INDIVIDUAL' ? { ...p, progress: p.progress + 1 } : p)),
  });
}

/** O que a promessa fechada faz com quem ouviu. Na relação com o técnico, quebrar pesa mais que o dobro de cumprir. */
export const PROMISE_TOLL = { CUMPRIDA: { bond: 10, morale: 8, chemistry: 2 }, QUEBRADA: { bond: -24, morale: -18 } } as const;
/** O que o resto do vestiário sente, por posição de quem foi enganado. */
export const RIPPLE: Record<SquadRank, { morale: number; chemistry: number }> = {
  LIDER: { morale: -7, chemistry: -8 }, VETERANO: { morale: -5, chemistry: -6 }, TITULAR: { morale: -3, chemistry: -4 }, NOVATO: { morale: -2, chemistry: -2 },
};
/** Quem é da panelinha dele sente a mais. */
const FRIEND_TOLL = { bond: -4, morale: -3 };
const friendsOf = (state: FmCareerState, playerId: string) =>
  getSocialGroups(state).find((g) => g.memberIds.includes(playerId))?.memberIds.filter((id) => id !== playerId) ?? [];

/** O que prometer isto põe em jogo hoje: o ânimo na hora, a conta que fica e o que o resto do time sente se ela quebrar. null quando não cabe. */
export function promiseStakes(state: FmCareerState, playerId: string, kind: PlayerPromiseKind) {
  const made = makePlayerPromise(state, playerId, kind);
  if (made === state) return null;
  const moraleIn = (s: FmCareerState) => getUserClub(s).players.find((p) => p.id === playerId)!.morale;
  const { morale, chemistry } = RIPPLE[getSquadHierarchy(state)[playerId].rank];
  return {
    promise: getDepth(made).promises[0], hope: moraleIn(made) - moraleIn(state),
    group: { chemistry, morale, worst: morale + (friendsOf(state, playerId).length ? FRIEND_TOLL.morale : 0) },
  };
}

/** Rotina de treino e folga não saem do vestiário. */
export const KEPT_INSIDE: ReadonlySet<string | undefined> = new Set<PlayerPromiseKind>(['TREINO_INDIVIDUAL', 'CHAMADA_LIVRE', 'FOLGA']);

function closePromise(state: FmCareerState, promise: PlayerPromise, status: 'CUMPRIDA' | 'QUEBRADA'): FmCareerState {
  const { label } = PROMISE_CATALOG[promise.kind];
  const toll = PROMISE_TOLL[status];
  if (status === 'CUMPRIDA') {
    const happy = shiftBonds(updateUserPlayers(state, (p) => (p.id === promise.playerId ? { ...p, morale: pct(p.morale + toll.morale) } : p)), { [promise.playerId]: toll.bond }, { code: 'CUMPRIU', about: promise.kind });
    return pushNews(shiftChemistry(happy, PROMISE_TOLL.CUMPRIDA.chemistry, 'PALAVRA', promise.playerNick), {
      category: 'Equipe', title: `Promessa cumprida: ${promise.playerNick}`, body: `${label}. O vestiário viu que a palavra vale.`,
    });
  }
  const { rank } = getSquadHierarchy(state)[promise.playerId];
  const friends = friendsOf(state, promise.playerId);
  const ripple = RIPPLE[rank];
  let next = updateUserPlayers(state, (p) => ({
    ...p, morale: pct(p.morale + (p.id === promise.playerId ? toll.morale : ripple.morale + (friends.includes(p.id) ? FRIEND_TOLL.morale : 0))),
  }));
  next = shiftBonds(shiftChemistry(next, ripple.chemistry, 'PALAVRA', promise.playerNick), { [promise.playerId]: toll.bond }, { code: 'QUEBROU', about: promise.kind });
  next = shiftBonds(next, Object.fromEntries(friends.map((id) => [id, FRIEND_TOLL.bond])), { code: 'AMIGO', about: promise.playerNick });
  const loud = rank === 'LIDER' || rank === 'VETERANO';
  if (!KEPT_INSIDE.has(promise.kind)) next = tellBrokenWord(next, promise, label, loud);
  // Promessa de conversa: a carta que cobra vem da história, com a frase que foi dita.
  if (promise.arcId) return next;
  return pushInbox(next, {
    from: 'JOGADOR', senderName: promise.playerNick, playerId: promise.playerId, subject: 'Você não cumpriu', link: 'ELENCO', choices: [],
    body: `${label}: foi isso que combinamos.${loud ? ' O grupo todo está comentando.' : ' Não esqueço.'}`,
  });
}

/** Estas se cumprem não fazendo: não há o que lembrar. */
const NEVER_LATE = new Set<PlayerPromiseKind>(['SEM_BANCO', 'CHAMADA_LIVRE', 'LIBERAR', 'FOLGA', 'FICAR']);
/** Treinos individuais com um jogador na agenda ligada, que se repete toda semana. */
export const weeklySessions = (state: FmCareerState, playerId: string): number => {
  const { active, blocks } = getDepth(state).schedule;
  return active ? blocks.filter((b) => b.playerId === playerId).length : 0;
};
/** Prazo no fim e nada feito? Quem prometeu presença só ouve quando já não pode faltar mais nenhuma semana. */
function isRunningOut(state: FmCareerState, promise: PlayerPromise, left: number): boolean {
  if (promise.reminded || NEVER_LATE.has(promise.kind)) return false;
  // O que falta já está marcado: não há o que cobrar.
  if (promise.kind === 'TREINO_INDIVIDUAL' && promise.progress + weeklySessions(state, promise.playerId) * left >= promise.target) return false;
  return promise.kind === 'TITULAR_AWP' || promise.kind === 'TITULAR_FIXO' ? promise.progress + left === promise.target : left <= 2 && promise.progress < promise.target;
}
const REMIND_LINK: Record<PlayerPromiseKind, InboxLink> = {
  TITULAR_AWP: 'ELENCO', TITULAR_FIXO: 'ELENCO', SEM_BANCO: 'ELENCO', AUMENTO_SALARIAL: 'ELENCO', TREINO_INDIVIDUAL: 'AGENDA', VAGA_MAJOR: 'CALENDARIO',
  CHAMADA_LIVRE: 'TATICA', RENOVAR: 'ELENCO', LIBERAR: 'MERCADO', VOLTA: 'ELENCO', FOLGA: 'AGENDA', FICAR: 'ELENCO',
};
const remind = (state: FmCareerState, promise: PlayerPromise): FmCareerState => pushInbox(state, {
  from: 'JOGADOR', senderName: promise.playerNick, playerId: promise.playerId, subject: 'Lembra do que combinamos?', link: REMIND_LINK[promise.kind], choices: [],
  body: `${describePromise(promise)}. O prazo está acabando, e eu continuo esperando.`,
});

const renewedSince = (state: FmCareerState, playerId: string, week: number) =>
  state.negotiations.some((n) => n.kind === 'RENOVACAO' && n.status === 'ACEITA' && n.playerId === playerId && absWeek(n) >= week);

/** O que só se cumpre com a mesa aberta. */
const NEEDS_DESK = new Set<PlayerPromiseKind>(['RENOVAR', 'AUMENTO_SALARIAL']);

/** Fecha a conta da semana: soma progresso, cobra, cumpre ou quebra. Uma vez por semana, antes de virar. */
export function evaluatePromisesWeekly(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  const shut = isShutWeek(state);
  const { players } = getUserClub(state);
  const closed: [PlayerPromise, 'CUMPRIDA' | 'QUEBRADA'][] = [];
  const late: PlayerPromise[] = [];
  const promises = getDepth(state).promises.map((seen): PlayerPromise => {
    if (seen.status !== 'ATIVA') return seen;
    // A semana que o campeonato tomou inteira não conta no prazo de quem precisava dela para negociar.
    const promise = shut && NEEDS_DESK.has(seen.kind) ? { ...seen, deadlineAbsWeek: seen.deadlineAbsWeek + 1 } : seen;
    const player = players.find((p) => p.id === promise.playerId);
    if (!player) return { ...promise, status: 'CANCELADA', closedAbsWeek: now };
    const evaluatedWeeks = promise.evaluatedWeeks + 1;
    const left = Math.max(0, promise.deadlineAbsWeek - now);
    const last = left === 0;
    let { progress } = promise;
    let done: boolean;
    let broken: boolean;
    if (promise.kind === 'TITULAR_AWP' || promise.kind === 'TITULAR_FIXO') {
      progress += Number(player.isStarter);
      done = progress >= promise.target;
      broken = progress + left < promise.target;
    } else if (promise.kind === 'SEM_BANCO') {
      progress += Number(player.isStarter);
      broken = !player.isStarter;
      done = !broken && last;
    } else if (promise.kind === 'CHAMADA_LIVRE' || promise.kind === 'LIBERAR') {
      // Quebram na hora, em creditBenchCalls e refuseOffer. Aqui só o prazo.
      broken = false;
      done = last;
    } else if (promise.kind === 'FOLGA') {
      // Vale da semana seguinte em diante: na da conversa, os treinos já podem ter passado.
      const week = getDiary(state).weekTraining;
      progress = week?.weekAbs === now ? week.applied.filter((b) => b.kind === 'DESCANSO').length : promise.target;
      broken = now > promise.madeAbsWeek && progress < promise.target;
      done = !broken && last;
    } else if (promise.kind === 'VOLTA') {
      // Na primeira semana ele precisa ter parado de verdade.
      progress = Number(player.isStarter);
      broken = evaluatedWeeks === 1 ? player.isStarter : last && !player.isStarter;
      done = evaluatedWeeks > 1 && player.isStarter;
    } else {
      if (promise.kind === 'AUMENTO_SALARIAL') progress = player.salaryK;
      if (promise.kind === 'VAGA_MAJOR') progress = Number(hasNewSpot(state, promise.baselineSpot));
      if (promise.kind === 'RENOVAR') progress = Number(renewedSince(state, player.id, promise.madeAbsWeek));
      done = progress >= promise.target;
      broken = !done && last;
    }
    const status = done ? 'CUMPRIDA' : broken ? 'QUEBRADA' : 'ATIVA';
    const updated: PlayerPromise = { ...promise, progress, evaluatedWeeks, status, closedAbsWeek: status === 'ATIVA' ? null : now };
    if (status !== 'ATIVA') closed.push([updated, status]);
    else if (isRunningOut(state, updated, left)) {
      late.push(updated);
      return { ...updated, reminded: true };
    }
    return updated;
  });
  // Quem prometeu numa conversa é cobrado pela história dela, com a frase dita.
  return closed.reduce((s, [promise, status]) => closePromise(s, promise, status), late.filter((p) => !p.arcId).reduce(remind, withDepth(state, { promises })));
}

/** Frase do que falta, para a tela. */
export function describePromise(promise: PlayerPromise): string {
  const { label } = PROMISE_CATALOG[promise.kind];
  switch (promise.kind) {
    case 'AUMENTO_SALARIAL': return `${label}: de ${formatMoneyK(promise.progress)} para ${formatMoneyK(promise.target)} por mês`;
    case 'VAGA_MAJOR': case 'RENOVAR': case 'LIBERAR': case 'VOLTA': case 'CHAMADA_LIVRE': case 'FOLGA': case 'FICAR': return label;
    case 'TREINO_INDIVIDUAL': return `${label}: ${promise.progress} de ${promise.target} sessões`;
    default: return `${label}: ${promise.progress} de ${promise.target} semanas`;
  }
}

// ─── Semana ──────────────────────────────────────────────────────────────────

/** Registra quem chegou, esquece quem saiu e faz o idioma evoluir. */
export function advanceLockerRoom(state: FmCareerState): FmCareerState {
  const depth = getDepth(state);
  const { players } = getUserClub(state);
  const ids = new Set(players.map((p) => p.id));
  const now = absWeek(state);
  const team = getTeamLanguage(state);
  const joinedAbsWeek = Object.fromEntries(players.map((p) => [p.id, depth.joinedAbsWeek[p.id] ?? now]));
  const languageAdaptation = Object.fromEntries(players.map((p) => {
    const native = nativeLanguageOf(p.nationality);
    const value = depth.languageAdaptation[p.id] ?? arrivalLanguage(p, team);
    return [p.id, native === team ? value : round1(pct(value + languagePace(players, p)))];
  }));
  const pairAffinity = Object.fromEntries(Object.entries(depth.pairAffinity).filter(([key]) => key.split('|').every((id) => ids.has(id))));
  const next = withDepth(state, { joinedAbsWeek, languageAdaptation, pairAffinity });
  // Titular que não entende a call segura o entrosamento do time.
  const lost = startersOf(getUserClub(next)).filter((p) => getLanguageAdaptation(next, p) < LOST_IN_CALL).length;
  return lost ? shiftChemistry(next, -Math.min(2, lost), 'IDIOMA') : next;
}

// ─── Retrato ─────────────────────────────────────────────────────────────────

/** Tudo que a tela do vestiário precisa, já calculado. */
export function getLockerRoomSnapshot(state: FmCareerState): LockerRoomSnapshot {
  const { players } = getUserClub(state);
  const starters = players.filter((p) => p.isStarter);
  const hierarchy = getSquadHierarchy(state);
  const groups = getSocialGroups(state);
  const pairs = getStarterPairs(state);
  const members = players.map((p): LockerRoomMember => ({
    playerId: p.id, nick: p.nick, ...hierarchy[p.id], tenureWeeks: tenureWeeks(state, p.id), nativeLanguage: nativeLanguageOf(p.nationality),
    languageAdaptation: Math.round(getLanguageAdaptation(state, p)), morale: p.morale, groupId: groups.find((g) => g.memberIds.includes(p.id))?.id ?? null,
  })).sort((a, b) => b.influence - a.influence);
  const communication = Math.round(mean(starters.map((p) => p.attributes[ATTR.COMUNICACAO] * (0.6 + 0.004 * getLanguageAdaptation(state, p)))));
  const cohesion = Math.round(pct(state.chemistry * 0.4 + mean(pairs.map((p) => p.affinity)) * 0.25 + mean(players.map((p) => p.morale)) * 0.25 + communication * 0.1));
  return {
    teamLanguage: getTeamLanguage(state), members, leaders: members.filter((m) => m.rank === 'LIDER').map((m) => m.playerId), groups, pairs,
    ...getTeamworkBonus(state), communication, cohesion,
    mood: cohesion >= 70 ? 'UNIDO' : cohesion >= 55 ? 'ESTAVEL' : cohesion >= 40 ? 'DIVIDIDO' : 'EM_CRISE',
    promises: getDepth(state).promises,
  };
}
