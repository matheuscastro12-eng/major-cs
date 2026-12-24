// Ida e volta de uma partida contra a casa: montar, simular e fechar. Todos os modos solo passam por aqui.
import type { LiveMatchState, MapId, MapMeta } from '../../types.ts';
import { createCoach } from '../coach.ts';
import { mapSkillEdge } from '../mapVeto.ts';
import type { VetoSides } from '../mapVeto.ts';
import { MAP_IDS } from '../../data/maps.ts';
import { createLiveMatchFromLineups, getOpponentScore, getUserScore, tickLiveMatch } from '../liveMatch.ts';
import { averageOverall, squadProblem } from './cards.ts';
import { evoUpgradeMessage } from './cardEvo.ts';
import type { EvoUpgrade } from './cardEvo.ts';
import { addPairGames, strongMapsOf } from './chemistry.ts';
import type { ChemistryContext } from './chemistry.ts';
import { getActiveSquad, recordMatch } from './club.ts';
import { linesOfMatch } from './performance.ts';
import { utClubInfo, utLineup, utTeamwork } from './pvp.ts';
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

/** Química, PlayStyles e cartas Em Chamas dos dois lados. null com o quinteto incompleto. */
export function buildUtMatch({ id, mapId, stageLabel, squad, context, rival, elo, now }: UtMatchSetup): LiveMatchState | null {
  if (squadProblem(squad)) return null;
  const week = weekOf(now);
  const { us, them } = utVetoSides('', squad, rival);
  const mapEdge = mapSkillEdge(us, them, mapId);
  const shift = rival.level === undefined ? 0 : rival.level - averageOverall(rival.squad);
  return createLiveMatchFromLineups({
    id, mapId, stageLabel, opponent: utClubInfo(rival.id, rival.name, rival.tag, elo, rival.color), userMorale: 70, startRound: 1,
    user: utLineup(squad, 'u', { ...context, week }).map((u) => ({ ...u, skill: u.skill + mapEdge })), rival: utLineup(rival.squad, 'r', { week }).map((u) => ({ ...u, skill: u.skill + shift })),
    ...utTeamwork(mapId, squad, rival.squad, context),
    coach: createCoach(rival.id),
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
  /** Treino não conta para o nível do perfil: dá para repetir sem limite. */
  practice?: boolean;
}>;

export const refuseMatch = (state: UtState, message: string): UtMatchResult => ({ state, ok: false, message, record: null, upgrades: [] });

/** Quem jogou junto se entrosa: é o que enche a nota de entrosamento. */
const bond = (state: UtState): UtState => ({ ...state, pairGames: addPairGames(state.pairGames, getActiveSquad(state)) });

/** Lança a partida encerrada no clube e tira a partida ao vivo do save. */
export function settleUtMatch(
  state: UtState, match: LiveMatchState, mode: UtMatchRecord['mode'], pay: { coins: number; points: number }, now: number,
): UtMatchResult & { record: UtMatchRecord } {
  const won = match.winner === 'USER';
  const record: UtMatchRecord = {
    id: match.id, mode, opponentName: match.opponent.name, mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match),
    result: won ? 'V' : 'D', coins: pay.coins, points: pay.points, eloDelta: 0, forfeit: false,
  };
  const { state: played, upgrades } = recordMatch({ ...state, liveMatch: null }, record, { lines: linesOfMatch(match), now });
  // No Draft o quinteto é emprestado: não é o do clube que jogou.
  const next = mode === 'DRAFT' ? played : bond(played);
  const line = `${won ? 'Vitória' : 'Derrota'}: ${record.coins.toLocaleString('pt-BR')} moedas e ${record.points} pontos.`;
  return { state: next, ok: true, record, upgrades, message: [line, ...upgrades.map(evoUpgradeMessage)].join(' ') };
}

/** Treino jogado na tela: sem moeda, ponto, ELO nem missão, senão viraria máquina de prêmio. O que fica é o quinteto mais entrosado. */
export function settleTraining(state: UtState, match: LiveMatchState, mode: 'ARENA' | 'SUICO'): UtMatchResult & { record: UtMatchRecord } {
  const won = match.winner === 'USER';
  const record: UtMatchRecord = {
    id: match.id, mode, opponentName: match.opponent.name, mapId: match.mapId, scoreUser: getUserScore(match), scoreOpponent: getOpponentScore(match),
    result: won ? 'V' : 'D', coins: 0, points: 0, eloDelta: 0, forfeit: false,
  };
  return {
    state: bond(recordMatch({ ...state, liveMatch: null }, record, null).state), ok: true, record, upgrades: [], practice: true,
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
