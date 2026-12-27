// A semana do academy: joga, evolui, premia e conta o que aconteceu. Tudo anda sem ninguém tocar em nada.
import { academyInfo } from '../../../data/academies.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { MAP_IDS } from '../../../data/maps.ts';
import { SEASON_WEEKS } from '../../../data/tournaments.ts';
import type { MapId } from '../../../types.ts';
import { clamp } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { dm } from '../../immersion/backstagePhone.ts';
import { CLOSING_DAY } from '../diary.ts';
import { getAcademyLoan } from '../depth/deals.ts';
import { hash01 } from '../depth/state.ts';
import { absWeek, book, clubById, getUserClub, pushInbox, pushNews, shiftBoard, updateUserPlayers, winProbability } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { academyDesk, academyFive, academySize, academyWorld, coverAcademy, fillAcademy, fivePower, growKids, kidLog, mapEdge, openAcademies, patchKid, setKid, trainMap, withDesk } from './desk.ts';
import { askForChance, expireOffers, releaseKid, rivalsPromote, rollKidOffer } from './trade.ts';
import type { AcademyStar, AcademyTitle } from './types.ts';
import { groupOf, pairingOf, playAcademyWeek, rivalKid, strengths, turnKids, weekRng } from './world.ts';
import type { AcademyPhase } from './world.ts';

const GAMES_KEPT = 14;
export const TITLE_PRIZE_K = { league: 10, world: 40 } as const;

/** O mapa do jogo da semana: o que treinamos quando a escolha é nossa, ou o que o rival tirar. */
export function academyMap(state: FmCareerState, foe: string, home: boolean): MapId {
  const { map } = academyDesk(state);
  return home && map ? map : MAP_IDS[Math.floor(hash01(`${absWeek(state)}-${foe}-mapa`) * 0.9999 * MAP_IDS.length)];
}

export interface AcademyNext { foe: string; home: boolean; phase: AcademyPhase; map: MapId; /** Chance de vencer um mapa. */ chance: number; level: [us: number, them: number] }
/** O jogo desta semana, com a mesma conta que decide o placar. */
export function academyNext(state: FmCareerState): AcademyNext | null {
  const world = academyWorld(state), pairing = pairingOf(world, state.userClubId, state.week);
  if (!pairing) return null;
  const power = fivePower(academyFive(state)), them = strengths(state, world, absWeek(state), power)(pairing.foe), map = academyMap(state, pairing.foe, pairing.home);
  return { ...pairing, map, chance: winProbability(power - them + mapEdge(state, map)), level: [power, them] };
}

/** A nossa partida e a rodada de todo mundo, com nota para quem jogou. */
function playOurs(state: FmCareerState): FmCareerState {
  const abs = absWeek(state), world = academyWorld(state), club = getUserClub(state), pairing = pairingOf(world, club.id, state.week);
  const five = academyFive(state), power = fivePower(five), strength = strengths(state, world, abs, power);
  const map = pairing ? academyMap(state, pairing.foe, pairing.home) : null;
  const played = playAcademyWeek(state, world, abs, strength, mapEdge(state, map ?? undefined));
  let next: FmCareerState = { ...state, academies: { ...played.world, desk: world.desk } };
  if (pairing && played.ours && map) {
    const { a, sa, sb } = played.ours, [us, them] = a === club.id ? [sa, sb] : [sb, sa], won = us > them, level = (power + strength(pairing.foe)) / 2;
    const stage = pairing.phase.kind === 'FERIAS' ? 'LIGA' : pairing.phase.kind;
    next = withDesk(next, { games: [{ abs, foe: pairing.foe, map, us, them, stage }, ...academyDesk(next).games].slice(0, GAMES_KEPT) });
    for (const p of five) {
      const rating = clamp(1 + (p.overall - level) * 0.025 + (won ? 0.06 : -0.06) + (weekRng(state, `nota-${p.id}`)() - 0.5) * 0.44, 0.4, 1.9), log = kidLog(next, p);
      next = setKid(next, p, { maps: log.maps + 1, sum: log.sum + Math.round(rating * 100) });
    }
    const on = new Set(five.map((p) => p.id));
    next = { ...next, academy: next.academy.map((p) => ({ ...p, morale: clamp(p.morale + Math.round((70 - p.morale) * 0.1) + (on.has(p.id) ? (won ? 2 : -1) : -1), 0, 100) })) };
  }
  return played.titles.reduce(tellTitle, next);
}

/** Taça da nossa região ou do mundo. A nossa rende prêmio, torcida e diretoria. */
function tellTitle(state: FmCareerState, title: AcademyTitle): FmCareerState {
  const us = getUserClub(state), champion = clubById(state, title.clubId);
  if (!champion || (title.region && title.region !== us.region)) return state;
  const name = academyInfo(champion).name, world = title.split === 3;
  const told = pushNews(state, { category: 'Circuito', title: world ? `${name} é campeão mundial de academies` : `${name} vence a Liga Academy`, body: world ? 'Oito times jogaram a taça da temporada.' : `Fim do ${title.split}º turno na região: ${title.region}.` });
  if (champion.id !== us.id) return told;
  const prizeK = world ? TITLE_PRIZE_K.world : TITLE_PRIZE_K.league;
  const paid = shiftBoard(book(told, `Prêmio do academy: ${world ? 'Mundial de academies' : 'Liga'}`, prizeK, 'PREMIACAO'), world ? 4 : 2);
  return { ...paid, hltv: shiftFans(paid.hltv, world ? 4 : 2), academy: paid.academy.map((p) => ({ ...p, morale: clamp(p.morale + 6, 0, 100) })) };
}

/** A revelação do mês de cada região. A nota de um garoto nosso conta de verdade. */
function crownStar(state: FmCareerState): FmCareerState {
  const world = academyWorld(state), abs = absWeek(state), us = getUserClub(state), { region } = us;
  const form = (id: string) => { const row = groupOf(world, id)?.rows.find((r) => r[0] === id); return row ? (row[1] + 1) / (row[1] + row[2] + 2) : 0.5; };
  const luck = (id: string) => hash01(`${id}-${abs}-revelacao`) * 1.6;
  const list: { score: number; clubId: string; p: RealPlayer }[] = [];
  for (const club of state.clubs) {
    if (club.region !== region) continue;
    if (club.id === us.id) for (const p of academyFive(state)) { const { maps, sum } = kidLog(state, p); list.push({ score: p.overall / 6 + form(club.id) * 2 + luck(p.id) + (maps ? (sum / maps / 100 - 1) * 4 : 0), clubId: club.id, p }); }
    else for (let slot = 0; slot < 5; slot++) { const p = rivalKid(world, club, slot, abs); list.push({ score: p.overall / 6 + form(club.id) * 2 + luck(p.id), clubId: club.id, p }); }
  }
  // Quem levou há pouco dá a vez.
  const recent = new Set(world.stars.slice(0, 3).map((s) => s.id));
  const [best] = list.filter((x) => !recent.has(x.p.id)).sort((a, b) => b.score - a.score || (a.p.id < b.p.id ? -1 : 1));
  if (!best) return state;
  const star: AcademyStar = { abs, id: best.p.id, nick: best.p.nick, clubId: best.clubId, overall: best.p.overall, region };
  const club = clubById(state, best.clubId)!, ours = best.clubId === us.id;
  const next = pushNews({ ...state, academies: { ...world, stars: [star, ...world.stars].slice(0, 6) } }, {
    category: 'Circuito', title: `${best.p.nick} é a revelação do mês`, body: `${best.p.age} anos, ${academyInfo(club).name}, overall ${best.p.overall}.`,
  });
  if (!ours) return next;
  const lifted = patchKid(next, best.p.id, (p) => ({ ...p, potential: Math.min(97, p.potential + 1), morale: clamp(p.morale + 8, 0, 100) }));
  return pushInbox({ ...lifted, hltv: shiftFans(lifted.hltv, 1) }, {
    from: 'OLHEIRO', senderName: academyInfo(us).coach, subject: `${best.p.nick} é a revelação do mês`, link: 'ACADEMY', choices: [],
    body: `O prêmio é nosso. O teto sobe para ${Math.min(97, best.p.potential + 1)}, e a torcida já pergunta pela estreia no principal.`,
  });
}

/** Cria da casa em campo pelo principal pela primeira vez. */
function tellDebuts(state: FmCareerState): FmCareerState {
  const abs = absWeek(state), club = getUserClub(state), { grads } = academyDesk(state);
  if (state.lastMatchAbsWeek !== abs) return state;
  let next = state;
  for (const [id, grad] of Object.entries(grads)) {
    const p = club.players.find((x) => x.id === id);
    if (grad.debut || !p?.isStarter) continue;
    next = withDesk(next, { grads: { ...academyDesk(next).grads, [id]: { ...grad, debut: abs } } });
    next = shiftBoard({ ...next, hltv: shiftFans(next.hltv, 2) }, 1);
    next = updateUserPlayers(next, (x) => (x.id === id ? { ...x, morale: clamp(x.morale + 5, 0, 100) } : x));
    next = pushNews(next, { category: 'Equipe', title: `${p.nick} estreia pelo ${club.name}`, body: 'Veio do academy e jogou a primeira partida oficial com o time principal.' });
    next = message(next, p.nick, 'Estreei! Valeu por confiar em quem veio do academy. Sábado que vem quero estar lá de novo.', p.id);
  }
  return next;
}
const message = (state: FmCareerState, senderName: string, body: string, playerId: string): FmCareerState =>
  ({ ...state, immersion: { ...state.immersion, phone: dm(state.immersion.phone, state, { from: 'AMIGO', senderName, body, replies: [], playerId }) } });

const LEAVE_AGE = 22, LEAVE_WEEKS = 20;
/** Quem passou da idade, pediu uma chance e não teve resposta em campo vai embora. */
function ageOut(state: FmCareerState): FmCareerState {
  const abs = absWeek(state);
  return state.academy.filter((p) => { const { asked } = kidLog(state, p); return p.age >= LEAVE_AGE && !!asked && abs - asked >= LEAVE_WEEKS && !getAcademyLoan(state, p.id); }).reduce((s, p) => pushInbox(releaseKid(s, p.id), {
    from: 'JOGADOR', senderName: p.nick, subject: `${p.nick} foi embora`, link: 'ACADEMY', choices: [], body: 'Esperei a minha vez e ela não veio. Vou procurar um time que me coloque para jogar.',
  }), state);
}

/** Fim do ano: chega a peneira, a conta da evolução zera, e os rivais trocam quem ficou velho. */
function turnYear(state: FmCareerState): FmCareerState {
  const abs = absWeek(state) + 1, log = Object.fromEntries(state.academy.map((p) => [p.id, { ...kidLog(state, p), from: p.overall, mine: 0, maps: 0, sum: 0 }]));
  const turned = withDesk(state, { kids: log });
  const world = turnKids(state, turned.academies!, abs), room = academySize(state) < 8 ? 2 : 0;
  const filled = fillAcademy({ ...turned, academies: world }, world, abs, room);
  // A virada soma um ano a todo mundo, e quem acabou de chegar ainda não fez aniversário.
  const came = new Set(filled.came.map((p) => p.id));
  const opened: FmCareerState = { ...filled.state, academies: filled.world, academy: filled.state.academy.map((p) => (came.has(p.id) ? { ...p, age: p.age - 1 } : p)) };
  const next = filled.came.reduce<FmCareerState>((s, p) => setKid(s, p, { since: abs, from: p.overall }), opened);
  return !filled.came.length ? next : pushInbox(next, {
    from: 'OLHEIRO', senderName: academyInfo(getUserClub(state)).coach, subject: 'A peneira do ano terminou', link: 'ACADEMY', choices: [],
    body: `Entraram no academy: ${filled.came.map((p) => `${p.nick} (${p.role}, ${p.age})`).join(', ')}.`,
  });
}

/** Fecha a semana dos academies, no calendário dela. */
export function closeAcademyWeek(input: FmCareerState): FmCareerState {
  const state = openAcademies(input), abs = absWeek(state);
  let next = tellDebuts(growKids(trainMap(playOurs(state))));
  next = expireOffers(next);
  if (abs % 4 === 0) next = crownStar(next);
  if (abs % 4 === 2) next = askForChance(ageOut(rivalsPromote(next, CLOSING_DAY)));
  next = coverAcademy(rollKidOffer(next, CLOSING_DAY));
  return next.week >= SEASON_WEEKS ? turnYear(next) : next;
}

/** Segunda-feira: quem vendemos do academy está do outro lado nesta semana. */
export function openAcademyWeek(state: FmCareerState): FmCareerState {
  const foe = state.nextOpponentId && clubById(state, state.nextOpponentId);
  if (!foe || !state.academies?.desk) return state;
  const { sold } = academyDesk(state);
  const met = foe.players.find((p) => sold[p.id] && sold[p.id].met !== state.season);
  if (!met) return state;
  const next = withDesk(state, { sold: { ...sold, [met.id]: { ...sold[met.id], clubId: foe.id, met: state.season } } });
  return message(next, met.nick, `Esta semana é contra vocês. Saí do academy, agora jogo pelo ${foe.name} e vou querer ganhar.`, met.id);
}
