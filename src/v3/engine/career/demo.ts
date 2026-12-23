// Análise de demo: mapa de calor do adversário e opções de anti-strat.
import { makeRng } from '../../../engine/rng.ts';
import { MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { RADAR_POINTS } from '../../data/radarPoints.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { MapId, Side } from '../../types.ts';
import { clamp, hashSeed, mapDisplayName } from '../career.ts';
import { findPath } from '../liveMatch.ts';
import { pushNews, staffLevel, startersOf } from './shared.ts';
import type { AntiStratOption, FmCareerState, HeatmapPoint, MapZone, OpponentHeatmap } from './types.ts';

const ZONES: MapZone[] = ['A', 'MID', 'B'];
const ZONE_LABEL: Record<MapZone, string> = { A: 'bomb A', MID: 'meio', B: 'bomb B' };

/** Zona pela distância em corredores, não pelo radar: na Nuke os dois bombs se sobrepõem na imagem. */
function zoneOf(mapId: MapId, landmark: string): MapZone {
  const p = MAP_UNIT_POSITIONS[mapId];
  const steps = (to: string) => findPath(mapId, landmark, to).length;
  const byZone: [MapZone, number][] = [['A', steps(p.siteA)], ['B', steps(p.siteB)], ['MID', steps(p.mid) + 0.5]];
  return byZone.reduce((best, z) => (z[1] < best[1] ? z : best))[0];
}

/** Inteiros que somam 100. */
function toPercents(raw: Record<MapZone, number>): Record<MapZone, number> {
  const total = raw.A + raw.MID + raw.B;
  const A = Math.round((100 * raw.A) / total);
  const MID = Math.round((100 * raw.MID) / total);
  return { A, MID, B: 100 - A - MID };
}

const extreme = (rates: Record<MapZone, number>, sign: 1 | -1) =>
  ZONES.reduce((best, z) => (sign * rates[z] > sign * rates[best] ? z : best));

/**
 * Leitura do adversário num mapa. demoAnalystLevel (0..5) traz mais pontos e menos erro nas taxas.
 * O mesmo adversário, mapa e nível dão sempre o mesmo relatório.
 */
export function generateOpponentHeatmap(opponent: RealClub, mapId: MapId, demoAnalystLevel: number): OpponentHeatmap {
  const level = clamp(Math.floor(demoAnalystLevel), 0, 5);
  // Tendência real do time; o nível do analista só entra no erro da leitura.
  const truth = makeRng(hashSeed(`${opponent.id}-${mapId}-tendencia`));
  const reading = makeRng(hashSeed(`${opponent.id}-${mapId}-leitura-${level}`));
  const starters = startersOf(opponent);
  const ofRole = (role: string) => starters.find((p) => p.role === role);
  const lurkPull = clamp(((ofRole('LURKER')?.overall ?? 75) - 75) / 100, 0, 0.2);
  const awpPull = clamp(((ofRole('AWP')?.overall ?? 75) - 75) / 100, 0, 0.2);
  const error = () => (reading() * 2 - 1) * (5 - level) * 0.02;
  const rates = (midPull: number) => {
    const siteLean = 0.28 + truth() * 0.32;
    const mid = 0.16 + truth() * 0.12 + midPull;
    return toPercents({
      A: Math.max(0.05, siteLean + error()), B: Math.max(0.05, 0.88 - siteLean + error()), MID: Math.max(0.05, mid + error()),
    });
  };
  const attackRates = rates(lurkPull);
  const defenseRates = rates(awpPull);
  const aggression = clamp(((ofRole('ENTRY')?.overall ?? 75) - 70) / 100, 0, 0.25);
  const forceBuyPct = Math.round(100 * clamp(0.3 + truth() * 0.35 + aggression + error(), 0.1, 0.95));
  const ecoRushPct = Math.round(100 * clamp(0.2 + truth() * 0.4 + aggression + error(), 0.05, 0.95));

  const positions = MAP_UNIT_POSITIONS[mapId];
  const plans = MAP_TACTICAL_PLANS[mapId];
  const spots: Record<Side, string[]> = {
    TR: [...positions.tr, ...plans.flatMap((p) => p.routes.flat())],
    CT: [...positions.ct, positions.siteA, positions.siteB, ...plans.flatMap((p) => (p.ctRotations ?? []).flat())],
  };
  const points: HeatmapPoint[] = (['TR', 'CT'] as const).flatMap((side) => {
    const sideRates = side === 'TR' ? attackRates : defenseRates;
    const top = Math.max(...ZONES.map((z) => sideRates[z]));
    return [...new Set(spots[side])].filter((name) => name !== 'TSpawn').flatMap((name) => {
      const [rx, ry] = RADAR_POINTS[mapId][name];
      const zone = zoneOf(mapId, name);
      return Array.from({ length: 1 + Math.floor(level / 2) }, (_, i): HeatmapPoint => {
        const spread = i === 0 ? 0.006 : 0.02;
        return {
          rx: clamp(rx + (reading() * 2 - 1) * spread, 0, 1),
          ry: clamp(ry + (reading() * 2 - 1) * spread, 0, 1),
          weight: Math.round(clamp((sideRates[zone] / top) * (0.65 + reading() * 0.35), 0.05, 1) * 100) / 100,
          side, zone,
        };
      });
    });
  });

  const favorite = extreme(attackRates, 1);
  const weakest = extreme(defenseRates, -1);
  const awper = ofRole('AWP');
  const option = (
    key: string, zone: MapZone, raw: number, label: string, description: string,
  ): AntiStratOption => ({
    id: `${opponent.id}-${mapId}-${key}`, zone, label, description,
    bonusPct: Math.round(clamp(raw + level * 0.4, 1.5, 9) * 10) / 10,
  });
  const options = [
    option('stack', favorite, 2.5 + (attackRates[favorite] - 33) * 0.1, `Stack no ${ZONE_LABEL[favorite]}`,
      `${opponent.name} leva ${attackRates[favorite]}% dos ataques para o ${ZONE_LABEL[favorite]}. Reforce cedo e guarde utilitária para a entrada.`),
    option('brecha', weakest, 2.5 + (33 - defenseRates[weakest]) * 0.12, `Explorar o ${ZONE_LABEL[weakest]}`,
      `Só ${defenseRates[weakest]}% da defesa fica no ${ZONE_LABEL[weakest]}. Default lento e explosão no fim do round.`),
    option('economia', 'MID', 1.5 + forceBuyPct * 0.035, 'Punir a compra forçada',
      `Forçam em ${forceBuyPct}% dos rounds depois do pistol e fazem rush em ${ecoRushPct}% das ecos. Joguem longe e sem entregar arma.`),
    option('awp', 'MID', 2 + awpPull * 12, awper ? `Isolar a AWP de ${awper.nick}` : 'Isolar a AWP',
      `Flash dupla e avanço em par nas linhas longas de ${mapDisplayName(mapId)}, antes que ${awper?.nick ?? 'o AWPer'} se posicione.`),
  ].sort((a, b) => b.bonusPct - a.bonusPct);

  return {
    opponentId: opponent.id, mapId, points, attackRates, defenseRates, forceBuyPct, ecoRushPct,
    confidencePct: 50 + level * 9, options,
  };
}

/** Leituras já feitas, por escalação: a tela pede a mesma várias vezes. */
const readings = new WeakMap<RealClub, Map<string, OpponentHeatmap>>();
export function readHeatmap(state: FmCareerState, opponent: RealClub, mapId: MapId): OpponentHeatmap {
  const level = staffLevel(state, 'ANALISTA_DEMO');
  const known = readings.get(opponent) ?? new Map<string, OpponentHeatmap>();
  readings.set(opponent, known);
  const key = `${mapId}-${level}`;
  const map = known.get(key) ?? generateOpponentHeatmap(opponent, mapId, level);
  known.set(key, map);
  return map;
}

/** stack, brecha, economia ou awp: a mesma resposta existe em todo mapa, com valor próprio em cada um. */
const responseKey = (optionId: string) => optionId.slice(optionId.lastIndexOf('-') + 1);

/** A mesma resposta, no valor que ela tem em outro mapa. */
export function optionOnMap(state: FmCareerState, opponentId: string, optionId: string, mapId: MapId): AntiStratOption | undefined {
  const opponent = state.clubs.find((c) => c.id === opponentId);
  return opponent && readHeatmap(state, opponent, mapId).options.find((o) => responseKey(o.id) === responseKey(optionId));
}

/** A resposta ensaiada contra este adversário, no valor que ela tem neste mapa. */
export function rehearsedOption(state: FmCareerState, opponentId: string, mapId: MapId): AntiStratOption | undefined {
  const review = state.demoReview;
  const chosen = review?.opponentId === opponentId ? review.selectedAntiStratId : null;
  return chosen ? optionOnMap(state, opponentId, chosen, mapId) : undefined;
}

/** Abre a demo do próximo adversário. Sem mapId, usa o mapa selecionado. A resposta já ensaiada continua valendo. */
export function openDemoReview(state: FmCareerState, mapId: MapId = state.selectedMapId): FmCareerState {
  const opponent = state.clubs.find((c) => c.id === state.nextOpponentId);
  if (!opponent) return state;
  return { ...state, demoReview: { ...readHeatmap(state, opponent, mapId), selectedAntiStratId: rehearsedOption(state, opponent.id, mapId)?.id ?? null } };
}

/** Escolhe a resposta da demo aberta. Vale contra esse adversário, em todo mapa da série, e toma o lugar da contra-tática. */
export function selectAntiStrat(state: FmCareerState, antiStratId: string): FmCareerState {
  const review = state.demoReview;
  const option = review?.options.find((o) => o.id === antiStratId);
  if (!review || !option || review.selectedAntiStratId === antiStratId) return state;
  return pushNews({
    ...state, demoReview: { ...review, selectedAntiStratId: antiStratId }, demoRoom: { ...state.demoRoom, activeCounterId: null },
  }, {
    category: 'Equipe',
    title: `Anti-strat ensaiado: ${option.label}`,
    body: `${option.description} Ganho estimado de ${option.bonusPct.toLocaleString('pt-BR')} pontos por round em ${mapDisplayName(review.mapId)}.`,
  });
}
