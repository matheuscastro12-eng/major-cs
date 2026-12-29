// Ida e volta de uma partida contra a casa: montar, simular e fechar. Todos os modos solo passam por aqui.
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createCoach, matchupPp } from '../coach.ts';
import { mapSkillEdge } from '../mapVeto.ts';
import type { VetoSides } from '../mapVeto.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { createLiveMatchFromLineups, getOpponentScore, getUserScore, tickLiveMatch } from '../liveMatch.ts';
import type { LineupUnit } from '../liveMatch.ts';
import { averageOverall, squadProblem } from './cards.ts';
import { evoUpgradeMessage } from './cardEvo.ts';
import type { EvoUpgrade } from './cardEvo.ts';
import { addPairGames, findCoach, lineupTeamwork, strongMapsOf } from './chemistry.ts';
import type { ChemistryContext, UtCoach } from './chemistry.ts';
import { getActiveSquad, recordMatch } from './club.ts';
import { coachCards, coachPlans, fieldChance, HOUSE_BENCH, readSquad } from './coaching.ts';
import type { UtField } from './coaching.ts';
import { linesOfMatch, momentOf } from './performance.ts';
import type { UtMoment } from './performance.ts';
import { utClubInfo, utLineup } from './pvp.ts';
import { weekOf } from './totw.ts';
import type { UtCard, UtMatchRecord, UtResult, UtState } from './types.ts';

export interface UtRival {
  id: string;
  name: string;
  tag: string;
  color: string;
  squad: UtCard[];
  /** Média de overall com que o time joga. Sem ela, vale a das cartas. */
  level?: number;
}

export interface UtMatchSetup {
  id: string;
  mapId: MapId;
  stageLabel: string;
  squad: UtCard[];
  context: ChemistryContext;
  rival: UtRival;
  elo: number;
  now: number;
}

/** Domínio de mapa de um quinteto: cada carta traz três mapas fortes. */
const squadMapRates = (squad: UtCard[]): Record<MapId, number> => {
  const pools = squad.map(strongMapsOf);
  return Object.fromEntries(MAP_IDS.map((id) => [id, 40 + pools.filter((p) => p.includes(id)).length * 5])) as Record<MapId, number>;
};

/** Os dois lados da mesa de veto de uma partida contra a casa. */
export const utVetoSides = (tag: string, squad: UtCard[], rival: { id: string; tag: string; squad: UtCard[] }): VetoSides => ({
  us: { id: 'ut', tag, mapWinrates: squadMapRates(squad) }, them: { id: rival.id, tag: rival.tag, mapWinrates: squadMapRates(rival.squad) },
});

/** Uma partida ainda por abrir. Sem mapa, o veto ainda vai decidir, e o domínio de mapa fica fora da conta. */
export type UtFixture = Pick<UtMatchSetup, 'squad' | 'context' | 'rival' | 'now'> & { mapId?: MapId };

/** Os dois quintetos como entram em campo: química, Em Chamas, mapa, idade e atributos, e o banco da casa. */
function fieldOf({ mapId, squad, context, rival, now }: UtFixture): UtField {
  const week = weekOf(now);
  const { us, them } = utVetoSides('', squad, rival);
  const dress = (units: LineupUnit[], cards: UtCard[], by: number) =>
    units.map((u, i): LineupUnit => ({ ...u, skill: u.skill + by, age: cards[i].age, attributes: cards[i].attributes }));
  const level = rival.level === undefined ? 0 : rival.level - averageOverall(rival.squad);
  return {
    user: dress(utLineup(squad, 'u', { ...context, week }), squad, mapId ? mapSkillEdge(us, them, mapId) : 0),
    rival: dress(utLineup(rival.squad, 'r', { week }), rival.squad, level + HOUSE_BENCH),
    teamwork: lineupTeamwork(squad, context, mapId), rivalTeamwork: lineupTeamwork(rival.squad, {}, mapId),
  };
}

/** Chance de ganhar o mapa com o técnico do contexto, 0..1. null com o quinteto incompleto. */
export const utChance = (fixture: UtFixture): number | null =>
  (squadProblem(fixture.squad) ? null : fieldChance(fieldOf(fixture), fixture.context.coachId, readSquad(fixture.rival.squad).style));

/** Pontos por round do estilo do técnico contra o deste rival, enquanto os dois se mantêm. */
export const styleEdge = (coach: UtCoach | null, rival: UtRival): number => matchupPp(coach?.style ?? 'PADRAO', readSquad(rival.squad).style);

export interface CoachOption {
  coach: UtCoach | null;
  /** 0..1, com ele no banco. */
  chance: number;
  /** styleEdge contra este rival. */
  pp: number;
}

/** O que cada técnico faz desta partida, na ordem recebida. Vazio com o quinteto incompleto. */
export const coachOptions = (fixture: UtFixture, coaches: (UtCoach | null)[]): CoachOption[] =>
  coaches.flatMap((coach) => {
    const chance = utChance({ ...fixture, context: { ...fixture.context, coachId: coach?.id ?? null } });
    return chance === null ? [] : [{ coach, chance, pp: styleEdge(coach, fixture.rival) }];
  });

/** Química, PlayStyles e cartas Em Chamas dos dois lados, e o técnico no nosso banco. null com o quinteto incompleto. */
export function buildUtMatch({ id, mapId, stageLabel, squad, context, rival, elo, now }: UtMatchSetup): LiveMatchState | null {
  const chance = utChance({ mapId, squad, context, rival, now });
  if (chance === null) return null;
  const read = readSquad(rival.squad);
  const prep = coachCards(context.coachId);
  const without = utChance({ mapId, squad, context: { ...context, coachId: null }, rival, now })!;
  return createLiveMatchFromLineups({
    id, mapId, stageLabel, opponent: utClubInfo(rival.id, rival.name, rival.tag, elo, rival.color), userMorale: 70, startRound: 1,
    ...fieldOf({ mapId, squad, context, rival, now }), ...(prep.length > 0 && { prep }),
    coach: {
      ...createCoach(rival.id, coachPlans(context.coachId), read),
      opening: { coachId: findCoach(context.coachId)?.id ?? null, rival: read.style, chance, points: (chance - without) * 100 },
    },
  });
}

const STEP_SEC = 2;

/** Joga até o fim com a mesma engine da tela 3D. A mesma partida dá sempre o mesmo placar. */
export function runUtMatch(match: LiveMatchState, meta: MapMeta): LiveMatchState {
  if (meta.map !== match.mapId) throw new Error(`meta de ${meta.map} para partida em ${match.mapId}`);
  let m: LiveMatchState = { ...match, paused: false };
  while (!m.finished) m = tickLiveMatch(m, STEP_SEC, meta);
  return m;
}

export type UtMatchResult = UtResult<{
  record: UtMatchRecord | null;
  upgrades: EvoUpgrade[];
  /** O lance de uma carta nossa que mais pesou. */
  moment?: UtMoment | null;
  /** Treino não conta para o nível do perfil: dá para repetir sem limite. */
  practice?: boolean;
  /** O servidor refez a partida e o placar da tela não era o dele: o recibo diz por quê. */
  rechecked?: boolean;
}>;

export const refuseMatch = (state: UtState, message: string): UtMatchResult => ({ state, ok: false, message, record: null, upgrades: [] });

/** Quem jogou junto se entrosa: é o que enche a nota de entrosamento. */
const bond = (state: UtState): UtState => ({ ...state, pairGames: addPairGames(state.pairGames, getActiveSquad(state)) });

/** O que o técnico fez: a chance na largada, os rounds no estilo dele e os rounds em que a ficha dele valeu. */
export function benchOf({ coach, prep }: LiveMatchState): Pick<UtMatchRecord, 'bench'> {
  if (!coach?.opening) return {};
  const mine = findCoach(coach.opening.coachId)?.style ?? 'PADRAO';
  const [won, lost] = coach.record[mine] ?? [0, 0];
  const work = prep?.find((c) => c.id === 'coach');
  return { bench: { ...coach.opening, mine, style: [won, won + lost], work: [work?.won ?? 0, work?.rounds?.length ?? 0] } };
}

/** Lança a partida encerrada no clube e tira a partida ao vivo do save. */
export function settleUtMatch(
  state: UtState, match: LiveMatchState, mode: UtMatchRecord['mode'], pay: { coins: number; points: number }, now: number,
): UtMatchResult & { record: UtMatchRecord } {
  const won = match.winner === 'USER';
  const record: UtMatchRecord = {
    id: match.id, mode, opponentName: match.opponent.name, mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match),
    result: won ? 'V' : 'D', coins: pay.coins, points: pay.points, eloDelta: 0, forfeit: false, ...benchOf(match),
  };
  const { state: played, upgrades } = recordMatch({ ...state, liveMatch: null }, record, { lines: linesOfMatch(match), now });
  // No Draft o quinteto é emprestado: não é o do clube que jogou.
  const next = mode === 'DRAFT' ? played : bond(played);
  const line = `${won ? 'Vitória' : 'Derrota'}: ${record.coins.toLocaleString('pt-BR')} moedas e ${record.points} pontos.`;
  return { state: next, ok: true, record, upgrades, moment: momentOf(match), message: [line, ...upgrades.map(evoUpgradeMessage)].join(' ') };
}

/** Treino jogado na tela: sem moeda, ponto, ELO nem missão, senão viraria máquina de prêmio. O que fica é o quinteto mais entrosado. */
export function settleTraining(state: UtState, match: LiveMatchState, mode: 'ARENA' | 'SUICO'): UtMatchResult & { record: UtMatchRecord } {
  const won = match.winner === 'USER';
  const record: UtMatchRecord = {
    id: match.id, mode, opponentName: match.opponent.name, mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match),
    result: won ? 'V' : 'D', coins: 0, points: 0, eloDelta: 0, forfeit: false, ...benchOf(match),
  };
  return {
    state: bond(recordMatch({ ...state, liveMatch: null }, record, null).state), ok: true, record, upgrades: [], moment: momentOf(match), practice: true,
    message: `${won ? 'Vitória' : 'Derrota'} por ${record.scoreUser} a ${record.scoreOpponent} contra ${record.opponentName}.`,
  };
}

/** Cria, simula e fecha de uma vez, para quem não quer assistir. */
export function playUtMatch(
  state: UtState, match: LiveMatchState | null, meta: MapMeta, finish: (state: UtState, match: LiveMatchState) => UtMatchResult,
): UtMatchResult {
  if (state.liveMatch) return refuseMatch(state, 'Termine a partida em andamento antes.');
  if (!match) return refuseMatch(state, 'Não há partida para jogar: confira o quinteto e a campanha.');
  if (match.mapId !== meta.map) return refuseMatch(state, `Esta partida é em ${match.mapId}.`);
  return finish(state, runUtMatch(match, meta));
}
