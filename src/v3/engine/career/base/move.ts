// A mudança de sede: quando dá, a assinatura, a chegada, as semanas de adaptação e o que se escreve sobre ela.
import { entryBar, likelyEvent } from '../balance.ts';
import { SEASON_CALENDAR, SEASON_WEEKS, homeRegion, seriesOf, VENUE_THEMES } from '../../../data/tournaments.ts';
import type { Tournament } from '../../../data/tournaments.ts';
import type { RealPlayer, RegionId } from '../../../data/realTeams.ts';
import { formatMoneyK } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { postFan, shiftPhone } from '../../immersion/backstagePhone.ts';
import { buildFinanceReport, isMarketFrozen } from '../board.ts';
import { hash01, pct, REGION_UTC, getDepth, withDepth } from '../depth/state.ts';
import { VENUE_UTC } from '../depth/staff.ts';
import { deskLock, isShutWeek } from '../depth/window.ts';
import type { DeskLock } from '../depth/window.ts';
import { growthOdds } from '../growth.ts';
import { tellBase } from '../news.ts';
import { absWeek, book, getUserClub, pushInbox, rngFor, shiftChemistry, syncFinances, updateUserPlayers } from '../shared.ts';
import { bondOf } from '../story/people.ts';
import { openMoveStories } from '../story/story.ts';
import type { FmCareerState, FmMatchRecord } from '../types.ts';
import { adaptation, CITIES, cityOffer, gatePct, HOMESICK, isAway, moveCostK, rentK, RETURN, SPONSOR_GAP, sponsorK } from './rules.ts';
import type { AdaptReason, BasePlace, ClubBase } from './rules.ts';

/** Semanas de casa nova até dar para se mudar de novo: meia temporada. */
export const MOVE_WAIT = SEASON_WEEKS / 2;
/** A região como o save a guarda: quem nunca se mudou mora onde nasceu, desde sempre. */
export const baseOf = (state: FmCareerState): ClubBase => state.base ?? { city: 'HOME', region: homeRegion(state), since: -SEASON_WEEKS * 4 };
const originOf = (state: FmCareerState): RegionId => getUserClub(state).region;
export const regionOfPlace = (state: FmCareerState, place: BasePlace): RegionId => cityOffer(place)?.region ?? originOf(state);
/** Nome em português da cidade, como as cartas e o extrato a escrevem. */
export const cityName = (place: BasePlace): string => { const city = cityOffer(place); return city ? VENUE_THEMES[city.venue].city : 'casa'; };
export const moveWeeks = (place: BasePlace): number => (cityOffer(place) ?? RETURN).weeks;

/** Para onde dá para ir: as cidades fora da região de origem, e a volta para casa de quem mora fora. */
export const placesFor = (state: FmCareerState): BasePlace[] => {
  const { city } = baseOf(state), origin = originOf(state);
  return [...(city === 'HOME' ? [] : ['HOME' as const]), ...CITIES.filter((c) => c.region !== origin && c.id !== city).map((c) => c.id)];
};

export type MoveBlock =
  | { why: 'VIAGEM'; arrives: number }
  | { why: 'ULTIMATO' }
  /** Semana absoluta em que dá para se mudar de novo. */
  | { why: 'ESPERA'; from: number }
  | { why: 'MESA'; lock: DeskLock }
  | { why: 'PARTIDA' }
  | { why: 'CAIXA'; missingK: number };
/** Por que a mudança não pode ser assinada hoje. null = pode. */
export function moveBlock(state: FmCareerState, place: BasePlace): MoveBlock | null {
  const { move, since } = baseOf(state);
  if (move) return { why: 'VIAGEM', arrives: move.arrives };
  if (absWeek(state) - since < MOVE_WAIT) return { why: 'ESPERA', from: since + MOVE_WAIT };
  if (state.liveMatch) return { why: 'PARTIDA' };
  const lock = deskLock(state);
  if (lock) return { why: 'MESA', lock };
  // Voltar para casa é o que salva a conta: o ultimato não o proíbe.
  if (place !== 'HOME' && isMarketFrozen(state)) return { why: 'ULTIMATO' };
  const missingK = moveCostK(state, place) - getUserClub(state).balanceK;
  return missingK > 0 ? { why: 'CAIXA', missingK } : null;
}

// ─── Quem vai ────────────────────────────────────────────────────────────────

export interface Mover { id: string; nick: string; starter: boolean; weeks: number; why: AdaptReason[]; /** Vai pedir para conversar antes de ir. */ refuses: boolean }
const REFUSES = 8;
const MAX_REFUSALS = 2;
/** O elenco na mudança: quanto cada um leva para se adaptar e quem não quer ir. Do que mais sofre ao que menos sofre. */
export function moversTo(state: FmCareerState, place: BasePlace): Mover[] {
  const region = regionOfPlace(state, place);
  const eased = state.base?.eased ?? {};
  const list = getUserClub(state).players.map((p: RealPlayer) => {
    const { weeks, why } = adaptation(state, p, region);
    const bond = bondOf(state, p.id);
    const doubt = weeks < 5 || p.loan ? 0 : weeks + (bond < 42 ? 2 : bond >= 60 ? -2 : 0) + hash01(`${p.id}-${region}-mudanca`) * 2;
    return { id: p.id, nick: p.nick, starter: p.isStarter, weeks: Math.max(0, weeks - (eased[p.id] ?? 0)), why, doubt };
  }).sort((a, b) => b.doubt - a.doubt);
  return list.map(({ doubt, ...m }, i) => ({ ...m, refuses: place !== 'HOME' && i < MAX_REFUSALS && doubt >= REFUSES }))
    .sort((a, b) => Number(b.refuses) - Number(a.refuses) || b.weeks - a.weeks || Number(b.starter) - Number(a.starter));
}

// ─── A chegada ───────────────────────────────────────────────────────────────

/** O que a torcida sente quando o clube vai morar longe. */
export const FANS_LEFT = { fans: -6, hype: -6 } as const;
const MAX_CHEMISTRY = 5;
/** Tempo com o clube numa região até ela virar casa. */
const LIVED_WEEKS = SEASON_WEEKS;

function livedSoFar(state: FmCareerState): NonNullable<ClubBase['lived']> {
  const { region, since, lived = {} } = baseOf(state), { joinedAbsWeek } = getDepth(state), now = absWeek(state);
  return Object.fromEntries(getUserClub(state).players.flatMap((p) => {
    const here = now - Math.max(since, joinedAbsWeek[p.id] ?? now) >= LIVED_WEEKS;
    const all = [...new Set([...(lived[p.id] ?? []), ...(here ? [region] : [])])];
    return all.length ? [[p.id, all]] : [];
  }));
}

/** Entrosamento que a chegada custa: um ponto por titular que ainda precisa se adaptar. */
export const chemistryToll = (movers: Mover[]): number => Math.max(-MAX_CHEMISTRY, movers.filter((m) => m.starter && m.weeks).length * HOMESICK.chemistry);
/** Inscrições já feitas que a nova região não aceita. */
const lostPlans = (state: FmCareerState) => (state.plans ?? []).filter((x) => {
  const event = x.tournamentId && x.season === state.season && x.week >= state.week && SEASON_CALENDAR.flatMap((w) => w.tournaments).find((t) => t.id === x.tournamentId);
  return event && entryBar(state, event)?.why === 'REGION';
});

/** Só a conta, sem carta nem notícia: a tela mostra este mesmo estado antes da assinatura. */
export function settleIn(state: FmCareerState, place: BasePlace): FmCareerState {
  const movers = moversTo(state, place), region = regionOfPlace(state, place);
  const adapting = Object.fromEntries(movers.filter((m) => m.weeks).map((m) => [m.id, m.weeks]));
  const lived = livedSoFar(state);
  const leaves = !isAway(state) && region !== originOf(state);
  let next: FmCareerState = shiftChemistry({ ...state, base: { city: place, region, since: absWeek(state), lived, adapting } }, chemistryToll(movers), 'SEDE');
  if (leaves) next = { ...next, hltv: shiftFans(next.hltv, FANS_LEFT.fans), immersion: { ...next.immersion, phone: shiftPhone(next.immersion.phone, 0, FANS_LEFT.hype) } };
  const lost = new Set(lostPlans(next));
  if (lost.size) next = { ...next, plans: next.plans!.filter((x) => !lost.has(x)) };
  return syncFinances(next);
}

function arrive(state: FmCareerState, place: BasePlace): FmCareerState {
  const next = settleIn(state, place), dropped = (state.plans?.length ?? 0) - (next.plans?.length ?? 0);
  const home = place === 'HOME';
  const told = pushInbox(next, {
    from: 'TORNEIO', senderName: 'Operações do clube', choices: [], link: 'CALENDARIO', subject: home ? 'Estamos de volta' : `Chegamos: ${cityName(place)}`,
    body: `${home ? 'O calendário volta a ser o da nossa região.' : 'O calendário agora é o da região em que moramos.'}${dropped ? ' A inscrição que a região não aceita caiu, e a semana volta ao evento de sempre.' : ''}`,
  });
  return tellBase(told, home ? 'SEDE_CASA' : 'SEDE_CHEGA', { city: cityName(place) });
}

/** Assina a mudança: paga agora, chega quando o visto sair. Até lá, tudo segue como está. */
export function requestMove(state: FmCareerState, place: BasePlace): FmCareerState {
  if (!placesFor(state).includes(place) || moveBlock(state, place)) return state;
  const movers = moversTo(state, place), now = absWeek(state), weeks = moveWeeks(place), home = place === 'HOME', city = cityName(place);
  const move = { city: place, region: regionOfPlace(state, place), asked: now, arrives: now + weeks };
  const at = ((move.arrives - 1) % SEASON_WEEKS) + 1;
  let next = book({ ...state, base: { ...baseOf(state), move } }, home ? 'Volta para casa' : `Mudança de sede: ${city}`, -moveCostK(state, place), 'SEDE');
  next = tellBase(next, home ? 'SEDE_RETORNO' : 'SEDE_ANUNCIA', { city, at });
  const { name } = getUserClub(next);
  next = { ...next, immersion: { ...next.immersion, phone: postFan(next.immersion.phone, next, home ? `${name} vai voltar. Já separei a camisa.` : `${name} vai morar longe. Vou ver jogo em outro horário, mas vou ver.`, rngFor(next, 'sede-torcida')) } };
  return openMoveStories(next, movers.filter((m) => m.refuses).map((m) => m.id), { city, weeks });
}

// ─── Semana ──────────────────────────────────────────────────────────────────

/** Uma semana longe de casa para quem ainda não se adaptou. */
function homesick(state: FmCareerState): FmCareerState {
  const { adapting = {} } = state.base!, squad = getUserClub(state).players;
  const left = squad.filter((p) => adapting[p.id]);
  if (!left.length) return state.base!.adapting ? { ...state, base: { ...state.base!, adapting: undefined } } : state;
  const ids = new Set(left.map((p) => p.id)), { condition } = getDepth(state);
  let next = updateUserPlayers(state, (p) => (ids.has(p.id) ? { ...p, morale: pct(p.morale + HOMESICK.morale) } : p));
  next = withDepth(next, { condition: { ...condition, ...Object.fromEntries(left.map(({ id }) => [id, { jetlag: condition[id]?.jetlag ?? 0, burnoutRisk: pct((condition[id]?.burnoutRisk ?? 0) + HOMESICK.burnout) }])) } });
  const rest = Object.fromEntries(left.flatMap(({ id }) => (adapting[id] > 1 ? [[id, adapting[id] - 1]] : [])));
  const base = { ...next.base! };
  if (Object.keys(rest).length) return { ...next, base: { ...base, adapting: rest } };
  delete base.adapting;
  const [last] = left;
  return pushInbox({ ...next, base }, {
    from: 'JOGADOR', senderName: last.nick, playerId: last.id, choices: [], link: 'ELENCO', subject: 'Já me sinto em casa',
    body: 'Demorou mais para mim do que para o resto, e passou. Daqui para a frente é só jogo.',
  });
}

/** Na virada da semana, com ela já aberta: mais uma semana de adaptação e, com o visto na mão, a chegada. Quem está nos playoffs chega depois deles. */
export function advanceBase(state: FmCareerState): FmCareerState {
  if (!state.base) return state;
  const next = homesick(state), { move } = next.base!;
  return move && absWeek(next) >= move.arrives && !isShutWeek(next) ? arrive(next, move.city) : next;
}

const HINT_GAP = SEASON_WEEKS;
const HINT_FROM = 8;
const SHORT_RUNWAY = 5;
/** Uma carta da diretoria sobre a sede. Não gasta a numeração do save: quem nunca se muda joga o mesmo jogo de antes. */
const hint = (state: FmCareerState, subject: string, body: string): FmCareerState => {
  const { nextSerial } = state, id = `sede-${absWeek(state)}`;
  const told = pushInbox(state, { from: 'DIRETORIA', senderName: 'Conselho do clube', link: 'SEDE', choices: [], subject, body });
  return { ...told, nextSerial, baseHint: absWeek(state), inbox: told.inbox.map((m, i) => (i === 0 ? { ...m, id } : m)) };
};
/** Começo do mês: a diretoria sugere sair quando a região ficou pequena, e voltar quando a conta não fecha. */
export function hintBase(state: FmCareerState): FmCareerState {
  const now = absWeek(state), { move, since } = baseOf(state);
  if (move || now < HINT_FROM || now - (state.baseHint ?? -HINT_GAP) < (isAway(state) ? MOVE_WAIT : HINT_GAP) || isMarketFrozen(state)) return state;
  const club = getUserClub(state);
  if (isAway(state)) {
    const { runwayMonths } = buildFinanceReport(state);
    if (now - since < MOVE_WAIT || runwayMonths === null || runwayMonths > SHORT_RUNWAY) return state;
    return hint(state, 'A conta da sede', `Morar aqui custa ${formatMoneyK(rentK(state))} por mês, e no ritmo de hoje o caixa não chega a seis meses. Voltar para casa custa ${formatMoneyK(moveCostK(state, 'HOME'))}.`);
  }
  const best = club.region !== 'EU' && state.clubs.every((c) => c.region !== club.region || c.vrsRank >= club.vrsRank);
  return best && club.balanceK >= moveCostK(state, 'cologne') * 4
    ? hint(state, 'A região ficou pequena', `Somos #${club.vrsRank} no ranking, e ninguém da nossa região está acima. Temos caixa para pensar em morar na Europa.`) : state;
}

/** A primeira vitória e a primeira taça na sede nova. */
export function tellFirsts(state: FmCareerState, match: FmMatchRecord): FmCareerState {
  if (!isAway(state) || state.base!.born || match.result !== 'V' || absWeek(match) < state.base!.since) return state;
  const told = state.base!.told ?? [], what = match.place?.[1] === 1 ? 'TITULO' : 'VITORIA';
  if (told.includes(what) || (what === 'VITORIA' && told.length)) return state;
  const next = { ...state, base: { ...state.base!, told: [...told, what] as ClubBase['told'] } };
  return tellBase(next, what === 'TITULO' ? 'SEDE_TITULO' : 'SEDE_VITORIA', { city: cityName(state.base!.city), rival: match.opponentName, event: match.tournamentName });
}

// ─── Hoje e lá ───────────────────────────────────────────────────────────────

export interface BaseLife {
  rentK: number;
  /** Patrocínio por mês: enquanto o mercado novo não chega e depois. */
  sponsorK: [first: number, later: number];
  fansK: number;
  /** O que sobra ou falta por mês, no começo e depois. */
  netK: [first: number, later: number];
  /** Pontos de nível que o elenco inteiro ganha numa temporada, em média, sem contar o treino marcado. */
  growth: number;
  /** Horas de fuso que o calendário de uma temporada cobra. */
  hours: number;
  /** Soma da premiação dos eventos que o ranking de hoje abre na temporada. */
  prizePoolK: number;
}
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));
/** Um ano da vida nesta sede, com o ranking e o elenco de hoje, pelas mesmas contas que o motor usa. */
function lifeOf(state: FmCareerState): BaseLife {
  const settled: FmCareerState = state.base ? syncFinances({ ...state, base: { ...state.base, since: Math.min(state.base.since, absWeek(state) - SPONSOR_GAP.weeks) } }) : state;
  const month = buildFinanceReport(syncFinances(state)).monthly, sponsors: [number, number] = [sponsorK(state), sponsorK(settled)];
  const home = REGION_UTC[homeRegion(state)];
  let at = home, hours = 0, prizePoolK = 0;
  for (const { week } of SEASON_CALENDAR) {
    const event = likelyEvent({ ...state, plans: [], spots: [] }, week);
    const to = event?.lan && event.venue !== 'bootcamp' ? VENUE_UTC[event.venue] : home;
    hours += apart(at, to); at = to;
    if (event && !event.opensAt) prizePoolK += event.prizePoolK;
  }
  return {
    rentK: rentK(state), sponsorK: sponsors, fansK: month.fansK, netK: [month.netK, month.netK + sponsors[1] - sponsors[0]], hours, prizePoolK,
    growth: Math.round(getUserClub(state).players.reduce((s, p) => s + growthOdds(state, p, []).idle, 0) * SEASON_WEEKS * 10) / 10,
  };
}

export interface CircuitChange { name: string; weeks: number; /** O ranking de hoje já deixa entrar. */ open: boolean }
/** Eventos regionais que `there` abre e `here` não, um por série, com quantas semanas cada um tem no ano. */
function circuitGain(here: RegionId, there: FmCareerState): CircuitChange[] {
  const region = homeRegion(there);
  const list = SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((t: Tournament) => t.regions.length && t.regions.includes(region) && !t.regions.includes(here));
  const series = [...new Set(list.map((t) => seriesOf(t.id)))].map((id) => list.filter((t) => seriesOf(t.id) === id));
  const free = { ...there, spots: [], majorInvites: null };
  return [...new Map(series.map((s) => {
    const name = s[0].name.replace(/ (?:Etapa|Series|Cup|Stage)? ?#?\d+$/, '');
    return [name, { name, weeks: s.length, open: entryBar(free, s[0]) === null }] as const;
  })).values()].sort((a, b) => Number(b.open) - Number(a.open) || b.weeks - a.weeks);
}

export interface MovePlan {
  place: BasePlace;
  region: RegionId;
  weeks: number;
  costK: number;
  now: BaseLife;
  there: BaseLife;
  gains: CircuitChange[];
  losses: CircuitChange[];
  movers: Mover[];
  chemistry: number;
  fans: number;
  /** Parte da loja e da bilheteria que fica no primeiro mês, em %. */
  gate: number;
  /** Inscrições já marcadas que caem. */
  dropped: number;
  /** O bootcamp na Europa some para quem vai morar lá. */
  bootcamp: boolean;
  block: MoveBlock | null;
}
/** Tudo que a tela mostra antes do clique, tirado do estado em que a chegada deixaria o save hoje. */
export function movePlan(state: FmCareerState, place: BasePlace): MovePlan {
  const there = settleIn(state, place), movers = moversTo(state, place), region = homeRegion(there);
  return {
    place, region, weeks: moveWeeks(place), costK: moveCostK(state, place), now: lifeOf(state), there: lifeOf(there),
    gains: circuitGain(homeRegion(state), there), losses: circuitGain(region, state),
    movers, chemistry: there.chemistry - state.chemistry, fans: there.hltv.fanSupport - state.hltv.fanSupport, gate: gatePct(there),
    dropped: (state.plans?.length ?? 0) - (there.plans?.length ?? 0), bootcamp: region === 'EU' && homeRegion(state) !== 'EU', block: moveBlock(state, place),
  };
}
