// Comissão com atributos, agenda da semana, scrims, burnout e jetlag.
import { MAP_IDS } from '../../../data/maps.ts';
import type { RealClub, RealPlayer } from '../../../data/realTeams.ts';
import { getActiveTournamentForWeek, homeRegion, isHomeWeek } from '../../../data/tournaments.ts';
import type { VenueThemeId } from '../../../data/tournaments.ts';
import type { MapId, PlayerAttributes } from '../../../types.ts';
import { ATTR, mapDisplayName } from '../../career.ts';
import { shiftFans } from '../../hltv/hltvEngine.ts';
import { CALL_LESSON, isDrillKey, learnCall, learnCalls } from '../callDrill.ts';
import { rereadDemo } from '../demo.ts';
import { STAFF_CATALOG } from '../market.ts';
import {
  absWeek, book, drawKey, getUserClub, isBuilding, hiredStaffLevel, lowerFirst, mean, pushInbox, pushNews, rngFor, rungOf, shiftChemistry, staffLevel, startersOf, syncFinances,
  updateClub, updateUserPlayers,
} from '../shared.ts';
import { addNote, freeDays, getDiary, MATCH_DAY, trainedDays, withDiary } from '../diary.ts';
import type { FmCareerState, FmDiary, FmTrainingFocus, FmWorkday, StaffRole } from '../types.ts';
import { sharedTier } from '../scrim/groups.ts';
import { CALL_FATIGUE, playAgainst } from '../scrim/play.ts';
import { dropBroken, scrimDates, soundSetup, validSetup } from '../scrim/room.ts';
import { blockGains } from './blockGains.ts';
import type { BlockGain } from './blockGains.ts';
import { activePromises, creditIndividualTraining, growPairs, weeklySessions } from './lockerRoom.ts';
import { livePlay } from './ownPlays.ts';
import { learnBook, learnPlay, weakestPlay } from './playbook.ts';
import { getPersonalityTraits, raiseKnowledge } from './scouting.ts';
import { attributesForLevel, rollStaffCandidates, STAFF_ROLES } from './staffPool.ts';
import { getDepth, isMapId, pct, REGION_UTC, round1, withDepth } from './state.ts';
import type { PlayerCondition, PlayerPromise, StaffAttributes, StoredCondition, TrainingBlock, TrainingBlockKind, WeekBlocks } from './types.ts';

// ─── Comissão ────────────────────────────────────────────────────────────────

const NO_STAFF: StaffAttributes = { tatica: 0, analise: 0, psicologia: 0, scouting: 0 };

/** O melhor de cada área na comissão, com a ajuda dos ex-jogadores. Tudo zero sem ninguém contratado. */
export function getStaffAttributes(state: FmCareerState): StaffAttributes {
  const sheets = STAFF_ROLES.flatMap((role) => {
    const member = state.staff.find((m) => m.role === role);
    // Ex-jogador na mesma área puxa o nível para cima.
    const boosted = staffLevel(state, role);
    return [...(member?.attributes ? [member.attributes] : []), ...(boosted && (!member?.attributes || boosted > member.level) ? [attributesForLevel(role, boosted)] : [])];
  });
  return sheets.reduce((best, a) => ({
    tatica: Math.max(best.tatica, a.tatica), analise: Math.max(best.analise, a.analise), psicologia: Math.max(best.psicologia, a.psicologia),
    scouting: Math.max(best.scouting, a.scouting),
  }), NO_STAFF);
}

export const STAFF_MARKET_WEEKS = 4;
export const getStaffMarket = (state: FmCareerState) => getDepth(state).staffMarket;

/** Assina com um candidato. A vaga precisa estar livre e o caixa cobrir as luvas. */
export function hireStaffCandidate(state: FmCareerState, candidateId: string): FmCareerState {
  const { staffMarket } = getDepth(state);
  const candidate = staffMarket.candidates.find((c) => c.id === candidateId);
  if (!candidate || hiredStaffLevel(state, candidate.role) > 0 || getUserClub(state).balanceK < candidate.signingFeeK) return state;
  const { role, name, level, salaryK, attributes, signingFeeK } = candidate;
  const next = withDepth({ ...state, staff: [...state.staff, { role, name, level, salaryK, attributes }] }, {
    staffMarket: { ...staffMarket, candidates: staffMarket.candidates.filter((c) => c.id !== candidateId) },
  });
  return pushNews(book(rereadDemo(next), `${STAFF_CATALOG[role].label}: ${name}`, -signingFeeK, 'COMISSAO'), {
    category: 'Equipe', title: `${name} entra na comissão`, body: `${STAFF_CATALOG[role].label} de nível ${level}. ${STAFF_CATALOG[role].effect}`,
  });
}

export const staffSeveranceK = (state: FmCareerState, role: StaffRole) => (state.staff.find((m) => m.role === role)?.salaryK ?? 0) * 2;

/** Demite e paga dois salários de rescisão. Demissão é possível mesmo sem caixa: a dívida fica, e a tela mostra antes. */
export function fireStaffMember(state: FmCareerState, role: StaffRole): FmCareerState {
  const member = state.staff.find((m) => m.role === role);
  if (!member) return state;
  const next = book({ ...state, staff: state.staff.filter((m) => m !== member) }, `Rescisão: ${member.name}`, -staffSeveranceK(state, role), 'COMISSAO');
  return pushNews(syncFinances(next), { category: 'Equipe', title: `${member.name} deixa a comissão`, body: `A vaga de ${lowerFirst(STAFF_CATALOG[role].label)} está aberta.` });
}

/** Nomes novos a cada quatro semanas. */
export function refreshStaffMarket(state: FmCareerState): FmCareerState {
  const now = absWeek(state);
  return now - getStaffMarket(state).refreshedAbsWeek < STAFF_MARKET_WEEKS ? state
    : withDepth(state, { staffMarket: { refreshedAbsWeek: now, candidates: rollStaffCandidates(drawKey(state), now) } });
}

// ─── Condição física e mental ────────────────────────────────────────────────

const RESTED: StoredCondition = { burnoutRisk: 12, jetlag: 0 };
const BURNOUT_ALERT = 70;

/** Burnout tira mira e consistência; jetlag tira reflexo. */
export function getPlayerCondition(state: FmCareerState, player: RealPlayer): PlayerCondition {
  const { burnoutRisk, jetlag } = getDepth(state).condition[player.id] ?? RESTED;
  const worn = Math.max(0, burnoutRisk - 45);
  return {
    playerId: player.id, fatigue: player.fatigue, burnoutRisk, jetlag,
    status: burnoutRisk >= BURNOUT_ALERT ? 'BURNOUT' : burnoutRisk >= 45 || jetlag >= 40 ? 'ATENCAO' : 'OK',
    aimPenalty: Math.round(worn * 0.16), consistencyPenalty: Math.round(worn * 0.2), reflexPenalty: Math.round(jetlag * 0.09),
  };
}

/** Atributos como o jogador está hoje, já com burnout e jetlag. */
export function getEffectiveAttributes(state: FmCareerState, player: RealPlayer): PlayerAttributes {
  const c = getPlayerCondition(state, player);
  const loss: Partial<Record<number, number>> = { [ATTR.AIM]: c.aimPenalty, [ATTR.CONSISTENCIA]: c.consistencyPenalty, [ATTR.REFLEXO]: c.reflexPenalty };
  return player.attributes.map((v, i) => Math.max(1, v - (loss[i] ?? 0))) as PlayerAttributes;
}

/** O mesmo em pontos de força na partida: mira pesa mais. Sempre zero ou negativo. */
export function conditionSkillDelta(state: FmCareerState, player: RealPlayer): number {
  const c = getPlayerCondition(state, player);
  return round1(-(c.aimPenalty * 0.3 + c.consistencyPenalty * 0.15 + c.reflexPenalty * 0.25)) || 0;
}

function changeCondition(state: FmCareerState, change: (c: StoredCondition, p: RealPlayer) => StoredCondition): FmCareerState {
  const { condition } = getDepth(state);
  return withDepth(state, {
    condition: Object.fromEntries(getUserClub(state).players.map((p) => {
      const { burnoutRisk, jetlag } = change(condition[p.id] ?? RESTED, p);
      return [p.id, { burnoutRisk: round1(pct(burnoutRisk)), jetlag: round1(pct(jetlag)) }];
    })),
  });
}

/** Fuso de cada sede, em horas de UTC. O estúdio online é em casa. */
export const VENUE_UTC: Record<Exclude<VenueThemeId, 'bootcamp'>, number> = {
  rio: -3, katowice: 1, cologne: 1, copenhagen: 1, malta: 1, austin: -6, shanghai: 8, budapest: 1, riyadh: 3,
  cluj: 2, astana: 5, belgrade: 1, gaia: 0, buenosAires: -3,
};
const JETLAG_PER_HOUR = 8;
const hoursApart = (a: number, b: number) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));

/** Fuso em que o time precisa estar nesta semana: LAN na cidade, bootcamp na Europa, ou casa. */
export function timezoneOfWeek(state: FmCareerState): number {
  const tournament = getActiveTournamentForWeek(state);
  if (tournament?.lan && tournament.venue !== 'bootcamp') return VENUE_UTC[tournament.venue];
  return state.europeBootcamp.activeWeeks > 0 ? REGION_UTC.EU : REGION_UTC[homeRegion(state)];
}

/** Viagem no começo da semana. Voltar para casa pesa metade. */
export function applyTravel(state: FmCareerState): FmCareerState {
  const { timezone } = getDepth(state);
  const to = timezoneOfWeek(state);
  const hours = hoursApart(timezone, to);
  if (!hours) return state;
  const weight = to === REGION_UTC[homeRegion(state)] ? 0.5 : 1;
  return withDepth(changeCondition(state, (c) => ({ ...c, jetlag: c.jetlag + hours * JETLAG_PER_HOUR * weight })), { timezone: to });
}

/** Burnout que o psicólogo tira de cada um por semana. */
export const weeklyCare = (state: FmCareerState): number => staffLevel(state, 'PSICOLOGO') * 0.8 + getStaffAttributes(state).psicologia / 50;

/** Fim da semana: carga e fadiga viram risco, descanso e psicólogo aliviam. Quem passa do limite vira alerta na caixa. */
export function advanceCondition(state: FmCareerState): FmCareerState {
  const played = state.lastMatchAbsWeek === absWeek(state);
  const care = weeklyCare(state);
  const before = getDepth(state).condition;
  const next = changeCondition(state, (c, p) => {
    const load = Math.max(0, p.fatigue - 45) * 0.16 + (played && p.isStarter ? 1.5 : 0) + Math.max(0, 50 - p.morale) * 0.08 + c.jetlag * 0.02;
    // Profissional se cuida; indisciplinado vira a noite no servidor.
    const relief = 3 + care + (getPersonalityTraits(p.id).workEthic - 50) * 0.02;
    return { burnoutRisk: c.burnoutRisk + load - relief, jetlag: c.jetlag - 22 - care * 3 };
  });
  const alarmed = getUserClub(next).players.filter((p) =>
    getDepth(next).condition[p.id].burnoutRisk >= BURNOUT_ALERT && (before[p.id] ?? RESTED).burnoutRisk < BURNOUT_ALERT);
  if (!alarmed.length) return next;
  const doctor = state.staff.find((m) => m.role === 'PSICOLOGO');
  return pushInbox(next, {
    from: 'TECNICO', senderName: doctor?.name ?? 'Comissão técnica', subject: `Risco de burnout: ${alarmed.map((p) => p.nick).join(', ')}`,
    body: 'A mira e a consistência já caem na partida. Precisamos de folga na agenda antes do próximo compromisso.', link: 'TATICA', choices: [],
  });
}

// ─── Agenda da semana ────────────────────────────────────────────────────────

export const TRAINING_BLOCKS: Record<TrainingBlockKind, { label: string; effect: string; fatigue: number; burnout: number }> = {
  SCRIM: { label: 'Scrim', effect: 'O livro inteiro do mapa e o entrosamento das duplas.', fatigue: 4, burnout: 1.5 },
  UTILITARIO: { label: 'Jogada', effect: 'Uma jogada do mapa até sair no tempo, com as granadas dela.', fatigue: 2, burnout: 0.5 },
  DEMO_REVIEW: { label: 'Análise de demo', effect: 'Conhecimento do próximo adversário e disciplina contra eco.', fatigue: 0, burnout: 0.5 },
  AIM_DM: { label: 'Aim e deathmatch', effect: 'Mira e reflexo. Pode focar em um jogador.', fatigue: 3, burnout: 1 },
  BOOTCAMP: { label: 'Dia de bootcamp', effect: 'Todos os fundamentos e o entrosamento, com carga alta.', fatigue: 6, burnout: 3 },
  RETAKE: { label: 'Retomada e pós-plant', effect: 'Posição, tempo e clutch com a bomba plantada, dos dois lados.', fatigue: 3, burnout: 1 },
  DESCANSO: { label: 'Descanso', effect: 'Tira fadiga, burnout e jetlag. Moral sobe.', fatigue: -8, burnout: -5 },
  MEDIA_DAY: { label: 'Dia de mídia', effect: 'Torcida e verba de patrocínio. O elenco cansa das câmeras.', fatigue: 1, burnout: 1.5 },
};
/** Um dia de câmeras: torcida, moral e uma fatia do patrocínio do mês. */
export const MEDIA_DAY = { fans: 2, morale: -1, share: 0.04 } as const;
export const mediaDayK = (state: FmCareerState): number => Math.max(1, Math.round(getUserClub(state).monthlySponsorK * MEDIA_DAY.share));
/** Em degraus de ranking. */
const SCRIM_RANK_GAP = 18;
/** Carga de um bloco. Scrim interna rende metade da scrim contra outro time, e cansa metade. */
const INTERNAL_LOAD = { fatigue: 2, burnout: 0.7 };
const blockLoad = (block: TrainingBlock): { fatigue: number; burnout: number } => (block.kind === 'SCRIM' && !block.opponentId ? INTERNAL_LOAD
  : { ...TRAINING_BLOCKS[block.kind], fatigue: TRAINING_BLOCKS[block.kind].fatigue + (block.scrim?.calls?.length ?? 0) * CALL_FATIGUE });
/** Do terceiro dia do mesmo treino em diante o elenco enjoa: cansa mais, aprende metade e a moral cai. */
export const SAME_AGAIN = { from: 3, load: 1.5, morale: -1, learn: 0.5 } as const;

export const getWeeklySchedule = (state: FmCareerState) => getDepth(state).schedule;

/** Time real aceita treinar? O adversário da semana não abre o jogo, e o topo não treina com quem está longe no ranking. */
export function canScrimAgainst(state: FmCareerState, opponentId: string): { ok: boolean; reason: string } {
  const opponent = state.clubs.find((c) => c.id === opponentId);
  if (!opponent || opponentId === state.userClubId) return { ok: false, reason: 'Clube fora do circuito.' };
  if (opponentId === state.nextOpponentId) return { ok: false, reason: `${opponent.name} é o adversário da semana e não abre o jogo.` };
  if (rungOf(getUserClub(state).vrsRank) - rungOf(opponent.vrsRank) > SCRIM_RANK_GAP && !sharedTier(state, opponentId)) return { ok: false, reason: `${opponent.name} só treina com times mais perto do topo.` };
  return { ok: true, reason: '' };
}

function validBlock(state: FmCareerState, block: TrainingBlock): boolean {
  return !!TRAINING_BLOCKS[block.kind] && (block.mapId === undefined || isMapId(block.mapId))
    && (!block.opponentId || (block.kind === 'SCRIM' && canScrimAgainst(state, block.opponentId).ok))
    && (!block.scrim || (block.kind === 'SCRIM' && !!block.opponentId && !!block.mapId && validSetup(state, block.mapId, block.scrim)))
    && (!block.playId || (block.kind === 'UTILITARIO' && !!livePlay(state, block.playId) && (!block.mapId || livePlay(state, block.playId)!.mapId === block.mapId)))
    && (!block.callId || (block.kind === 'UTILITARIO' && !block.playId && isDrillKey(block.callId)))
    && (!block.playerId || ((block.kind === 'AIM_DM' || block.kind === 'UTILITARIO') && getUserClub(state).players.some((p) => p.id === block.playerId)));
}

/** Grava os cinco blocos, de segunda a sexta, e liga a agenda. Bloco inválido devolve o mesmo estado. */
export function setWeeklySchedule(state: FmCareerState, blocks: TrainingBlock[]): FmCareerState {
  if (blocks.length !== 5 || !blocks.every((b) => validBlock(state, b))) return state;
  const now = getWeeklySchedule(state);
  // Dia que o treinador trocou à mão não volta ao que era.
  const back = now.back?.filter(({ day }) => JSON.stringify(blocks[day]) === JSON.stringify(now.blocks[day]));
  return dropBroken(withDepth(state, { schedule: { ...now, ...(back && { back }), blocks: blocks.map((b) => ({ ...b })) as WeekBlocks, active: true } }));
}

/** Troca um dia (0 = segunda). */
export const setTrainingBlock = (state: FmCareerState, day: number, block: TrainingBlock): FmCareerState =>
  (Number.isInteger(day) && day >= 0 && day < 5 && validBlock(state, block)
    ? dropBroken(withDepth(state, { schedule: { ...withoutBack(state, day), blocks: getWeeklySchedule(state).blocks.map((b, i) => (i === day ? { ...block } : b)) as WeekBlocks, active: true } }))
    : state);

const withoutBack = (state: FmCareerState, day: number) => {
  const now = getWeeklySchedule(state);
  return now.back ? { ...now, back: now.back.filter((b) => b.day !== day) } : now;
};

/** O treino que se repete naquele dia, por baixo do que vale só nesta semana. */
function usualBlock(state: FmCareerState, day: number): TrainingBlock {
  const { back, blocks } = getWeeklySchedule(state), lent = state.workPlan?.schedule;
  return back?.find((b) => b.day === day)?.block ?? scrimDates(state).find((d) => d.day === day)?.before
    ?? (lent?.days.includes(day) ? lent.blocks[day] : blocks[day]);
}

/** A resposta da parada de treino vale para hoje. Na segunda, a agenda que se repete volta. */
export function swapToday(state: FmCareerState, day: number, block: TrainingBlock): FmCareerState {
  const usual = usualBlock(state, day), next = setTrainingBlock(state, day, block);
  if (next === state) return state;
  const now = getWeeklySchedule(next);
  return withDepth(next, { schedule: { ...now, back: [...(now.back ?? []), { day, block: usual }] } });
}

/** A folga combinada numa conversa, contra a agenda que a cumpre. */
export interface RestDuty {
  promise: PlayerPromise;
  /** Folgas na semana que conta: as feitas e as marcadas. */
  have: number;
  /** Só começa a contar na semana que vem. */
  next: boolean;
  /** Treinos que ainda podem virar folga para fechar a conta. Vazio quando já fecha, ou quando não cabe mais. */
  swap: number[];
}

/** null = ninguém espera folga. */
export function restDuty(state: FmCareerState): RestDuty | null {
  const [promise] = activePromises(state).filter((p) => p.kind === 'FOLGA').sort((a, b) => b.target - a.target);
  const { blocks, active, lastRunAbsWeek } = getWeeklySchedule(state);
  const now = absWeek(state);
  const next = promise?.madeAbsWeek === now || lastRunAbsWeek === now;
  if (!promise || !active || (next && now >= promise.deadlineAbsWeek)) return null;
  const open = next ? [0, 1, 2, 3, 4] : freeDays(state);
  const done = !next && trainedDays(state) ? getDiary(state).weekTraining!.applied.filter((b) => b.kind === 'DESCANSO').length : 0;
  const work = open.filter((d) => blocks[d].kind !== 'DESCANSO');
  const have = done + open.length - work.length;
  const short = Math.max(0, promise.target - have);
  const drilled = drilledDays(state);
  // Os dias mais perto do jogo saem primeiro. O treino que corrige um erro fica por último.
  const swap = work.length < short ? [] : work.sort((a, b) => Number(!!blocks[a].scrim) - Number(!!blocks[b].scrim) || Number(drilled.includes(a)) - Number(drilled.includes(b)) || b - a).slice(0, short).sort();
  return { promise, have, next, swap };
}

/** Treino individual prometido: o que a agenda ainda dá até o prazo, contando esta semana. */
export function sessionDuties(state: FmCareerState): { promise: PlayerPromise; booked: number }[] {
  const { blocks, active, lastRunAbsWeek } = getWeeklySchedule(state);
  const now = absWeek(state);
  const open = active && lastRunAbsWeek !== now ? freeDays(state) : [];
  return activePromises(state).filter((p) => p.kind === 'TREINO_INDIVIDUAL').map((promise) => ({
    promise, booked: open.filter((d) => blocks[d].playerId === promise.playerId).length + weeklySessions(state, promise.playerId) * Math.max(0, promise.deadlineAbsWeek - now),
  }));
}

/** Dá a folga que falta e guarda os treinos que saíram. */
export function grantRest(state: FmCareerState): FmCareerState {
  const duty = restDuty(state);
  if (!duty?.swap.length) return state;
  const swapped = [...duty.swap.map((day) => ({ day, block: usualBlock(state, day) })), ...(duty.promise.swapped ?? [])];
  const next = withDepth(state, { promises: getDepth(state).promises.map((p) => (p.id === duty.promise.id ? { ...p, swapped } : p)) });
  return duty.swap.reduce((s, day) => setTrainingBlock(s, day, { kind: 'DESCANSO' }), next);
}

/** Devolve o bloco como estava. Rival que virou o próximo adversário não impede: a parada de treino pergunta na hora. */
const putBack = (state: FmCareerState, day: number, block: TrainingBlock): FmCareerState =>
  withDepth(state, { schedule: { ...getWeeklySchedule(state), blocks: getWeeklySchedule(state).blocks.map((b, i) => (i === day ? { ...block } : b)) as WeekBlocks } });

/** Ninguém mais espera folga: os treinos que tinham saído voltam, onde a agenda não mudou depois. */
export function endRest(state: FmCareerState): FmCareerState {
  const over = getDepth(state).promises.filter((p) => p.swapped);
  if (!over.length || activePromises(state).some((p) => p.kind === 'FOLGA')) return state;
  const next = withDepth(state, {
    promises: getDepth(state).promises.map((p) => {
      const done = { ...p };
      delete done.swapped;
      return done;
    }),
  });
  return over.reduce((s, p) => addNote(p.swapped!.reduce((x, { day, block }) => (getWeeklySchedule(x).blocks[day].kind === 'DESCANSO' ? putBack(x, day, block) : x), s), { code: 'REST_OVER', refId: p.playerId }), next);
}

/** Marca uma scrim contra um clube real. */
export const scheduleScrim = (state: FmCareerState, day: number, opponentId: string, mapId: MapId): FmCareerState =>
  setTrainingBlock(state, day, { kind: 'SCRIM', opponentId, mapId });

/** Semana pronta para cada foco. A sexta alivia a perna antes do jogo. */
const FOCUS_WEEK: Record<FmTrainingFocus, TrainingBlockKind[]> = {
  MAPA: ['SCRIM', 'UTILITARIO', 'SCRIM', 'DEMO_REVIEW', 'DESCANSO'],
  UTILITARIO: ['UTILITARIO', 'SCRIM', 'UTILITARIO', 'AIM_DM', 'DESCANSO'],
  RETAKE: ['RETAKE', 'SCRIM', 'RETAKE', 'UTILITARIO', 'DESCANSO'],
  MIRA: ['AIM_DM', 'SCRIM', 'AIM_DM', 'UTILITARIO', 'DESCANSO'],
  ANTI_ECO: ['DEMO_REVIEW', 'AIM_DM', 'DEMO_REVIEW', 'SCRIM', 'DESCANSO'],
  DESCANSO: ['DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO', 'DESCANSO'],
};
const usesMap = (kind: TrainingBlockKind) => kind === 'SCRIM' || kind === 'UTILITARIO' || kind === 'BOOTCAMP';

/** Um treino marcado: com o mapa, quando ele se faz num mapa. */
export const blockOf = (kind: TrainingBlockKind, mapId: MapId): TrainingBlock => ({ kind, ...(usesMap(kind) && { mapId }) });
/** Os cinco dias da semana pronta de um foco. */
const focusWeek = (focus: FmTrainingFocus, mapId: MapId): TrainingBlock[] => FOCUS_WEEK[focus].map((kind) => blockOf(kind, mapId));

/** Dias que o trabalho da semana ocupa na agenda: o foco passa por volta deles. */
const drilledDays = (state: FmCareerState) => state.workPlan?.schedule?.days ?? [];

/** Preenche a agenda com o foco pedido. Dia já treinado, sessão individual e dia do trabalho em teste ficam como estão. */
export function fillWeek(state: FmCareerState, focus: FmTrainingFocus, mapId: MapId): FmCareerState {
  const schedule = getWeeklySchedule(state);
  const week = focusWeek(focus, mapId);
  const fill = (blocks: WeekBlocks, kept: (day: number) => boolean) => blocks.map((b, i) => (kept(i) || b.playerId || b.scrim ? b : week[i])) as WeekBlocks;
  const done = trainedDays(state);
  const plan = state.workPlan;
  const next = plan?.schedule ? { ...state, workPlan: { ...plan, schedule: { ...plan.schedule, blocks: fill(plan.schedule.blocks, () => false) } } } : state;
  return withDepth(next, { schedule: { ...schedule, active: true, blocks: fill(schedule.blocks, (i) => !!(done & (1 << i)) || drilledDays(state).includes(i)) } });
}

/** O foco que a agenda segue, ou null quando ela foi montada dia a dia. Os dias em `aside` não contam na comparação. */
export function focusOf(state: FmCareerState, aside: readonly number[] = []): FmTrainingFocus | null {
  const { blocks } = getWeeklySchedule(state);
  const fixed = [...drilledDays(state), ...aside];
  return (Object.keys(FOCUS_WEEK) as FmTrainingFocus[]).find((f) => blocks.every((b, i) => b.playerId || b.scrim || fixed.includes(i) || b.kind === FOCUS_WEEK[f][i])) ?? null;
}

/** Chance de cada atributo treinado subir num dia, antes da dedicação de cada um. */
export const trainingOdds = (state: FmCareerState): number => 0.05 + staffLevel(state, 'ASSISTENTE_TATICO') * 0.012;
/** Na sessão individual o foco aprende o triplo, e os outros, a metade. */
export const FOCUS_SHARE = { focus: 3, others: 0.5 } as const;
function trainAttributes(state: FmCareerState, topic: string, attributes: number[], chance: number, focusId?: string): FmCareerState {
  const rng = rngFor(state, topic);
  return updateUserPlayers(state, (p) => {
    const share = !focusId ? 1 : p.id === focusId ? FOCUS_SHARE.focus : FOCUS_SHARE.others;
    const odds = p.fatigue >= 80 ? 0 : chance * share * (0.6 + getPersonalityTraits(p.id).workEthic / 125);
    return { ...p, attributes: p.attributes.map((v, i) => (attributes.includes(i) && rng() < odds ? Math.min(99, v + 1) : v)) as PlayerAttributes };
  });
}

function shiftProficiency(state: FmCareerState, change: Partial<Record<'utility' | 'retake' | 'antiEco', number>>): FmCareerState {
  const { proficiency: p } = state.weeklyPlan;
  return { ...state, weeklyPlan: { ...state.weeklyPlan, proficiency: {
    utility: pct(p.utility + (change.utility ?? 0)), retake: pct(p.retake + (change.retake ?? 0)), antiEco: pct(p.antiEco + (change.antiEco ?? 0)),
  } } };
}

/** Domínio que um dia ensina: o de jogada, a uma só; a scrim e o bootcamp, ao livro inteiro do mapa, que divide. */
export const PLAY_LESSON = 26;
const INTERNAL_LESSON = 17;
const CAMP_LESSON = 24;

/** Scrim contra outro time, ou entre os próprios jogadores quando ninguém foi marcado. */
const playScrim = (state: FmCareerState, day: number, mapId: MapId, opponent: RealClub | undefined, block: TrainingBlock): FmCareerState =>
  (opponent ? playAgainst(state, day, mapId, opponent, block)
    : growPairs(learnBook(state, mapId, INTERNAL_LESSON), startersOf(getUserClub(state)).map((p) => p.id), 1.5));

const isWork = (kind: TrainingBlockKind): boolean => kind !== 'DESCANSO' && kind !== 'MEDIA_DAY';

/** Este dia repete um treino que a semana já teve vezes demais? Conta os dias feitos e os que ainda vêm antes dele. */
export function isSameAgain(state: FmCareerState, day: number, kind: TrainingBlockKind = getWeeklySchedule(state).blocks[day].kind): boolean {
  if (!isWork(kind)) return false;
  const { blocks } = getWeeklySchedule(state);
  const done = trainedDays(state) ? getDiary(state).weekTraining!.applied.filter((b) => b.kind === kind).length : 0;
  return done + freeDays(state).filter((d) => d < day && blocks[d].kind === kind).length + 1 >= SAME_AGAIN.from;
}

function runBlock(state: FmCareerState, block: TrainingBlock, day: number): FmCareerState {
  const again = isSameAgain(state, day, block.kind);
  const base = blockLoad(settleBlock(state, block));
  const load = again ? { fatigue: Math.round(base.fatigue * SAME_AGAIN.load), burnout: base.burnout * SAME_AGAIN.load } : base;
  const mapId = block.mapId ?? state.selectedMapId;
  const coach = trainingOdds(state);
  let next = state;
  switch (block.kind) {
    case 'SCRIM': {
      // A agenda se repete: o adversário marcado pode ter virado o da semana. Aí a scrim é interna.
      const opponent = block.opponentId && canScrimAgainst(state, block.opponentId).ok ? state.clubs.find((c) => c.id === block.opponentId) : undefined;
      next = playScrim(next, day, mapId, opponent, block);
      break;
    }
    case 'UTILITARIO':
      if (block.callId) {
        // Chamada se ensaia falando: afia a comunicação, e o domínio dela no lugar do de uma jogada.
        next = trainAttributes(learnCall(next, block.callId, CALL_LESSON * (again ? SAME_AGAIN.learn : 1) * (block.playerId ? 0.5 : 1)), `util-${day}`, [ATTR.COMUNICACAO], coach, block.playerId);
        break;
      }
      next = trainAttributes(shiftProficiency(learnPlay(next, block.playId ?? weakestPlay(next, mapId), PLAY_LESSON * (again ? SAME_AGAIN.learn : 1) * (block.playerId ? 0.5 : 1)), { utility: 2 }), `util-${day}`, [ATTR.UTILITARIO], coach, block.playerId);
      break;
    case 'DEMO_REVIEW': {
      const rival = next.clubs.find((c) => c.id === next.nextOpponentId);
      next = shiftProficiency(next, { antiEco: 1.5 });
      if (rival) next = raiseKnowledge(next, Object.fromEntries(startersOf(rival).map((p) => [p.id, 5 + staffLevel(state, 'ANALISTA_DEMO') * 2])));
      break;
    }
    case 'AIM_DM':
      next = trainAttributes(next, `aim-${day}`, [ATTR.AIM, ATTR.REFLEXO], coach, block.playerId);
      break;
    case 'BOOTCAMP':
      next = growPairs(shiftChemistry(shiftProficiency(learnCalls(learnBook(next, mapId, CAMP_LESSON)), { utility: 1, retake: 2, antiEco: 1 }), 1, 'BOOTCAMP'), getUserClub(next).players.map((p) => p.id), 2);
      break;
    case 'RETAKE':
      next = trainAttributes(shiftProficiency(next, { retake: 3 }), `retake-${day}`, [ATTR.POSICIONAMENTO, ATTR.CLUTCH], coach);
      break;
    case 'MEDIA_DAY':
      next = book({ ...next, hltv: shiftFans(next.hltv, MEDIA_DAY.fans) }, 'Dia de mídia', mediaDayK(next), 'PATROCINIO');
      break;
    case 'DESCANSO':
  }
  if (block.playerId) next = creditIndividualTraining(next, block.playerId);
  const morale = block.kind === 'DESCANSO' ? 1 : block.kind === 'MEDIA_DAY' ? MEDIA_DAY.morale : again ? SAME_AGAIN.morale : 0;
  next = updateUserPlayers(next, (p) => ({ ...p, fatigue: pct(p.fatigue + load.fatigue), morale: pct(p.morale + morale) }));
  return changeCondition(next, (c) => ({ burnoutRisk: c.burnoutRisk + load.burnout, jetlag: c.jetlag - (block.kind === 'DESCANSO' ? 12 : 0) }));
}

export const canRunSchedule = (state: FmCareerState) => {
  const { active, lastRunAbsWeek } = getWeeklySchedule(state);
  const now = absWeek(state);
  return active && lastRunAbsWeek !== now && state.weeklyPlan.lastTrainedAbsWeek !== now;
};

/** O bloco como vai rodar: mapa e jogada fixados e, sem adversário válido, scrim interna. */
export function settleBlock(state: FmCareerState, block: TrainingBlock): TrainingBlock {
  if (block.callId) return { ...block };
  // A jogada marcada pode ter sido apagada: o dia volta à mais crua do livro.
  const { playId, ...open } = block, play = livePlay(state, playId);
  const fixed: TrainingBlock = { ...(play || !playId ? block : open), ...(usesMap(block.kind) ? { mapId: play?.mapId ?? block.mapId ?? state.selectedMapId } : {}) };
  if (fixed.kind === 'UTILITARIO') fixed.playId ??= weakestPlay(state, fixed.mapId!);
  if (fixed.opponentId && !canScrimAgainst(state, fixed.opponentId).ok) {
    delete fixed.opponentId;
    delete fixed.scrim;
  }
  if (fixed.scrim) fixed.scrim = soundSetup(state, fixed.mapId!, fixed.scrim);
  return fixed;
}

/** Bloco do dia ainda por fazer, ou null com a agenda desligada, dia sem treino ou sessão já consumida. */
export function pendingBlock(state: FmCareerState, day: number = getDiary(state).day): TrainingBlock | null {
  return day >= 0 && day < MATCH_DAY && !isBuilding(state) && canRunSchedule(state) && !(trainedDays(state) & (1 << day)) ? getWeeklySchedule(state).blocks[day] : null;
}

/** Faz o bloco de um dia, uma vez. Sem bloco devido, devolve o mesmo estado. */
export function runScheduleDay(state: FmCareerState, day: FmWorkday): FmCareerState {
  const block = pendingBlock(state, day);
  if (!block) return state;
  const applied = settleBlock(state, block);
  const before: Pick<NonNullable<FmDiary['weekTraining']>, 'applied' | 'gains' | 'worth'> = trainedDays(state) ? getDiary(state).weekTraining! : { applied: [] };
  const after = runBlock(state, applied, day);
  return withDiary(after, {
    weekTraining: {
      weekAbs: absWeek(state), doneMask: trainedDays(state) | (1 << day), applied: [...before.applied, applied],
      gains: { ...before.gains, [day]: blockGains(state, after) }, ...(before.worth && { worth: before.worth }),
    },
  });
}

/** O que cada dia feito nesta semana mudou. */
export const trainingGains = (state: FmCareerState): Partial<Record<FmWorkday, BlockGain[]>> => (trainedDays(state) ? getDiary(state).weekTraining!.gains ?? {} : {});

/** O que o bloco marcado para um dia mudaria se rodasse agora. Ponto de atributo é sorteio: fica fora da conta. */
export function previewGains(state: FmCareerState, day: FmWorkday): BlockGain[] {
  const block = settleBlock(state, getWeeklySchedule(state).blocks[day]);
  return blockGains(state, runBlock(state, block, day)).filter((g) => g.of !== 'SKILL');
}

/** Mapas das scrims já feitas nesta semana. */
export const scrimmedMaps = (state: FmCareerState): MapId[] =>
  [...new Set((getDiary(state).weekTraining?.weekAbs === absWeek(state) ? getDiary(state).weekTraining!.applied : []).filter((b) => b.kind === 'SCRIM').map((b) => b.mapId ?? state.selectedMapId))];

/** O que a scrim deixa no aproveitamento do mapa quando a semana de treino fecha. */
export const scrimLesson = (winrate: number): number => Math.max(0, Math.min(1, 85 - winrate));

/** Fecha a semana de treino pelos blocos feitos: foco, mapas, notícia e os dois carimbos. Uma vez por semana. */
export function finishScheduleWeek(state: FmCareerState): FmCareerState {
  const mask = trainedDays(state);
  if (!mask || getWeeklySchedule(state).lastRunAbsWeek === absWeek(state)) return state;
  const blocks = getDiary(state).weekTraining!.applied;
  const worked = blocks.filter((b) => isWork(b.kind));
  const maps = scrimmedMaps(state);
  const focus: FmTrainingFocus = !worked.length ? 'DESCANSO' : maps.length ? 'MAPA' : 'UTILITARIO';
  const next: FmCareerState = withDepth({
    ...state, weeklyPlan: { ...state.weeklyPlan, focus, targetMapId: focus === 'MAPA' ? maps[0] : null, lastTrainedAbsWeek: absWeek(state) },
  }, { schedule: { ...getWeeklySchedule(state), lastRunAbsWeek: absWeek(state) } });
  const winrates = updateClub(next, next.userClubId, (c) => ({
    ...c, mapWinrates: { ...c.mapWinrates, ...Object.fromEntries(maps.map((id) => [id, c.mapWinrates[id] + scrimLesson(c.mapWinrates[id])])) },
  }));
  const scrims = getDepth(next).scrims.filter((r) => r.absWeek === absWeek(state));
  return pushNews(winrates, {
    category: 'Equipe', title: 'Agenda da semana cumprida',
    body: scrims.length ? scrims.map((r) => `${r.roundsUser}–${r.roundsOpponent} contra ${r.opponentName} na ${mapDisplayName(r.mapId)}`).join('. ') + '.'
      : blocks.map((b) => TRAINING_BLOCKS[b.kind].label).join(', '),
  });
}

/**
 * Roda de uma vez os dias que faltam. Substitui a sessão única da semana: quem já treinou não roda a agenda, e
 * vice-versa. É a virada em lote; na gestão diária cada dia roda o seu bloco.
 */
export function runWeeklySchedule(state: FmCareerState): FmCareerState {
  if (!canRunSchedule(state)) return state;
  return finishScheduleWeek(([0, 1, 2, 3, 4] as FmWorkday[]).reduce(runScheduleDay, state));
}

// ─── Sábado em casa ──────────────────────────────────────────────────────────

/** Cansaço médio dos titulares em que uma folga passa a fazer falta. */
export const WORN = 45;
/** O sábado de quem escolheu não viajar: mais um dia de bootcamp, ou folga com o time gasto. */
export const homeBlock = (state: FmCareerState): TrainingBlock =>
  (mean(startersOf(getUserClub(state)).map((p) => p.fatigue)) >= WORN ? { kind: 'DESCANSO' } : { kind: 'BOOTCAMP', mapId: state.selectedMapId });

/** Faz o sábado em casa, uma vez. Em qualquer outra semana devolve o mesmo estado. */
export function runHomeDay(state: FmCareerState): FmCareerState {
  const done = trainedDays(state);
  if (done & (1 << MATCH_DAY) || !isHomeWeek(state) || isBuilding(state)) return state;
  const block = homeBlock(state);
  const before: Pick<NonNullable<FmDiary['weekTraining']>, 'applied' | 'gains' | 'worth'> = done ? getDiary(state).weekTraining! : { applied: [] };
  const plans = state.plans!.map((x) => (x.season === state.season && x.week === state.week ? { ...x, work: block } : x));
  const after = { ...runBlock(state, block, MATCH_DAY), plans };
  return withDiary(after, {
    weekTraining: {
      ...before, weekAbs: absWeek(state), doneMask: done | (1 << MATCH_DAY), applied: [...before.applied, block],
      gains: { ...before.gains, [MATCH_DAY]: blockGains(state, after) },
    },
  });
}

/** O sábado em casa da semana passada: entra no jogo desta semana como mais um dia de treino. */
export const homeCarry = (state: FmCareerState): TrainingBlock | undefined =>
  state.plans?.find((x) => x.work && absWeek(x) === absWeek(state) - 1)?.work;

/** O sábado em casa de mentira, com o time de hoje: o bloco, e o save como ele chegaria ao jogo da semana seguinte. */
export function homeAhead(state: FmCareerState): { block: TrainingBlock; after: FmCareerState } {
  const block = homeBlock(state);
  return { block, after: { ...runBlock(state, block, MATCH_DAY), plans: [{ season: state.season, week: state.week - 1, tournamentId: null, work: block }] } };
}

/** Mapas em que a agenda mexe, para a tela. */
export const scheduledMaps = (state: FmCareerState): MapId[] =>
  MAP_IDS.filter((id) => getWeeklySchedule(state).blocks.some((b) => (b.kind === 'SCRIM' || b.kind === 'UTILITARIO') && !b.callId && (b.mapId ?? state.selectedMapId) === id));
