// Análise de demo: mapa de calor do adversário e opções de anti-strat.
import { makeRng } from '../../../engine/rng.ts';
import { MAP_TACTICAL_PLANS, MAP_UNIT_POSITIONS } from '../../data/maps.ts';
import { RADAR_POINTS } from '../../data/radarPoints.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { LiveMatchState, MapId, Side } from '../../types.ts';
import { clamp, hashSeed, mapDisplayName } from '../career.ts';
import { habitSite } from '../habits.ts';
import { findPath } from '../liveMatch.ts';
import { averageSetup, demoAttackShare, lightOn } from '../tactics/demoPlaybooks.ts';
import { getHiddenVices } from './depthMechanics.ts';
import { stampPrep } from './diary.ts';
import { drawPrefix, pushNews, staffLevel, startersOf } from './shared.ts';
import type { AntiStratOption, FmCareerState, HeatmapPoint, MapZone, OpponentHeatmap, ViceKind } from './types.ts';

const ZONES: MapZone[] = ['A', 'MID', 'B'];
const ZONE_LABEL: Record<MapZone, string> = { A: 'bomb A', MID: 'meio', B: 'bomb B' };

/** Zona pela distância em corredores, não pelo radar: na Nuke os dois bombs se sobrepõem na imagem. */
export function zoneOf(mapId: MapId, landmark: string): MapZone {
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

const favoriteOf = (rates: Record<MapZone, number>) => ZONES.reduce((best, z) => (rates[z] > rates[best] ? z : best));
const byZone = ({ A, M, B }: Record<'A' | 'M' | 'B', number>): Record<MapZone, number> => ({ A: A / 5, MID: M / 5, B: B / 5 });
const setupZone = (zone: MapZone) => (zone === 'MID' ? 'M' : zone);

/** Quanto da defesa fica em cada zona deste mapa na média dos profissionais, em porcentagem. */
export const usualDefense = (mapId: MapId) => toPercents(byZone(averageSetup(mapId)));
/** Acima disto a zona continua cheia, mesmo com menos gente do que o normal do mapa. */
const LIGHT_PCT = 45;
/** A zona em que a defesa mais fica abaixo do normal do mapa, entre as que ficam mesmo com pouca gente. */
export function lightestZone(mapId: MapId, rates: Record<MapZone, number>): MapZone {
  const usual = usualDefense(mapId);
  return ZONES.filter((z) => rates[z] <= LIGHT_PCT).reduce((best, z) => (rates[z] - usual[z] < rates[best] - usual[best] ? z : best));
}
/** As zonas que um time pode deixar leves neste mapa: onde costuma haver alguém e a falta aparece. */
const lightZones = (mapId: MapId) => ZONES.filter((z) => {
  const zone = setupZone(z);
  return averageSetup(mapId)[zone] >= 0.6 && averageSetup(mapId, lightOn(mapId, zone))[zone] <= LIGHT_PCT / 20;
});

/** O bomb que este time repete neste mapa, se tem esse costume. É a mesma conta que a partida usa. */
export const repeatedSite = (opponentId: string, mapId: MapId): 'A' | 'B' => habitSite({ opponent: { id: opponentId }, mapId } as LiveMatchState);
/** Parte dos ataques no bomb repetido: ele cai no costume em sete de cada dez rounds, e no resto joga como todo mundo. */
const REPEATED_LEAN = 0.85;
/** Quanto um time se afasta da média dos profissionais no mapa, para um lado ou para o outro. */
const TEAM_LEAN = 0.18;
/** O que não passa pelo meio, na soma antes de virar porcentagem. */
const SITES = 0.88;
/** Quem tem o costume de forçar depois do pistol quase nunca deixa de forçar. */
const ALWAYS_FORCES = 0.93;
/** Os costumes que mudam os números do mapa de calor: o bomb que o time repete e o force depois do pistol. */
interface RivalWays { repeated?: 'A' | 'B' | null; forces?: boolean }

/**
 * Leitura do adversário num mapa. demoAnalystLevel (0..5) traz mais pontos e menos erro nas taxas. Os costumes do time
 * aparecem no mapa de calor. O mesmo adversário, mapa e nível dão sempre o mesmo relatório.
 */
export function generateOpponentHeatmap(opponent: RealClub, mapId: MapId, demoAnalystLevel: number, { repeated, forces }: RivalWays = {}, career: Pick<FmCareerState, 'seed'> = {}): OpponentHeatmap {
  const level = clamp(Math.floor(demoAnalystLevel), 0, 5);
  // Tendência real do time; o nível do analista só entra no erro da leitura.
  const truth = makeRng(hashSeed(`${drawPrefix(career)}${opponent.id}-${mapId}-tendencia`));
  const reading = makeRng(hashSeed(`${drawPrefix(career)}${opponent.id}-${mapId}-leitura-${level}`));
  const starters = startersOf(opponent);
  const ofRole = (role: string) => starters.find((p) => p.role === role);
  const lurkPull = clamp(((ofRole('LURKER')?.overall ?? 75) - 75) / 100, 0, 0.2);
  const awpPull = clamp(((ofRole('AWP')?.overall ?? 75) - 75) / 100, 0, 0.2);
  const zones = lightZones(mapId);
  const light = zones[Math.floor(truth() * zones.length)];
  const error = () => (reading() * 2 - 1) * (5 - level) * 0.02;
  const read = ({ A, MID, B }: Record<MapZone, number>) => toPercents({
    A: Math.max(0.03, A + error()), B: Math.max(0.03, B + error()), MID: Math.max(0.03, MID + error()),
  });
  const toA = repeated ? (repeated === 'A' ? REPEATED_LEAN : 1 - REPEATED_LEAN) : clamp(demoAttackShare(mapId) + (truth() * 2 - 1) * TEAM_LEAN, 0.2, 0.8);
  const attackRates = read({ A: SITES * toA, B: SITES * (1 - toA), MID: 0.16 + truth() * 0.12 + lurkPull });
  const defenseRates = read(byZone(averageSetup(mapId, lightOn(mapId, setupZone(light)))));
  const aggression = clamp(((ofRole('ENTRY')?.overall ?? 75) - 70) / 100, 0, 0.25);
  const force = 0.3 + truth() * 0.35 + aggression;
  const forceBuyPct = Math.round(100 * clamp((forces ? ALWAYS_FORCES : force) + error(), 0.1, 0.97));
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

  const favorite = favoriteOf(attackRates);
  const weakest = lightestZone(mapId, defenseRates);
  const usual = usualDefense(mapId)[weakest];
  const awper = ofRole('AWP');
  const option = (
    key: string, zone: MapZone, raw: number, label: string, description: string,
  ): AntiStratOption => ({
    id: `${opponent.id}-${mapId}-${key}`, zone, label, description,
    bonusPct: Math.round(clamp(raw, 0.4, 1.1) * 100) / 100,
  });
  const options = [
    option('stack', favorite, 0.5 + (attackRates[favorite] - 40) * 0.02, `Stack no ${ZONE_LABEL[favorite]}`,
      `${opponent.name} leva ${attackRates[favorite]}% dos ataques para o ${ZONE_LABEL[favorite]}. Reforce cedo e guarde utilitária para a entrada.`),
    option('brecha', weakest, 0.5 + (usual - defenseRates[weakest]) * 0.03, `Explorar o ${ZONE_LABEL[weakest]}`,
      `Só ${defenseRates[weakest]}% da defesa fica no ${ZONE_LABEL[weakest]}, e o normal neste mapa é ${usual}%. Default lento e explosão no fim do round.`),
    option('economia', 'MID', 0.3 + forceBuyPct * 0.008, 'Punir a compra forçada',
      `Forçam em ${forceBuyPct}% dos rounds depois do pistol e fazem rush em ${ecoRushPct}% das ecos. Joguem longe e sem entregar arma.`),
    option('awp', 'MID', 0.45 + awpPull * 2, awper ? `Isolar a AWP de ${awper.nick}` : 'Isolar a AWP',
      `Flash dupla e avanço em par nas linhas longas de ${mapDisplayName(mapId)}, antes que ${awper?.nick ?? 'o AWPer'} se posicione.`),
  ].sort((a, b) => b.bonusPct - a.bonusPct);

  return {
    opponentId: opponent.id, mapId, points, attackRates, defenseRates, forceBuyPct, ecoRushPct,
    confidencePct: 50 + level * 9, options,
  };
}

/** Leituras já feitas, por escalação: a tela pede a mesma várias vezes. */
const readings = new WeakMap<RealClub, Map<string, OpponentHeatmap>>();
const BEST_ANALYST = 5;
export function readHeatmap(state: FmCareerState, opponent: RealClub, mapId: MapId, level = staffLevel(state, 'ANALISTA_DEMO')): OpponentHeatmap {
  const known = readings.get(opponent) ?? new Map<string, OpponentHeatmap>();
  readings.set(opponent, known);
  const key = `${drawPrefix(state)}${mapId}-${level}-${state.season}`;
  const has = (kind: ViceKind) => getHiddenVices(opponent, state.season, state).some((v) => v.kind === kind && (v.mapId === null || v.mapId === mapId));
  const map = known.get(key) ?? generateOpponentHeatmap(opponent, mapId, level, {
    repeated: has('EXECUCAO_REPETIDA') ? repeatedSite(opponent.id, mapId) : null, forces: has('FORCA_ECO'),
  }, state);
  known.set(key, map);
  return map;
}

/** O que o rival faz mesmo em campo: a leitura de um analista que não erra. O estudo mostra isto com o erro do analista do clube. */
export function rivalLean(state: FmCareerState, opponent: RealClub, mapId: MapId): NonNullable<LiveMatchState['rivalLean']> {
  const { attackRates: { A, B }, defenseRates, forceBuyPct, ecoRushPct } = readHeatmap(state, opponent, mapId, BEST_ANALYST);
  return {
    attackA: Math.round((100 * A) / (A + B)) / 100, light: setupZone(lightestZone(mapId, defenseRates)),
    force: forceBuyPct / 100, rush: ecoRushPct / 100,
  };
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

/** Analista novo lê melhor: a demo já aberta é refeita com ele. */
export const rereadDemo = (state: FmCareerState): FmCareerState => (state.demoReview ? openDemoReview(state, state.demoReview.mapId) : state);

/** Escolhe a resposta da demo aberta. Vale contra esse adversário, em todo mapa da série, e toma o lugar da contra-tática. */
export function selectAntiStrat(state: FmCareerState, antiStratId: string): FmCareerState {
  const review = state.demoReview;
  const option = review?.options.find((o) => o.id === antiStratId);
  if (!review || !option || review.selectedAntiStratId === antiStratId) return state;
  return pushNews(stampPrep({
    ...state, demoReview: { ...review, selectedAntiStratId: antiStratId }, demoRoom: { ...state.demoRoom, activeCounterId: null },
  }, 'answer'), { category: 'Equipe', title: `Anti-strat ensaiado: ${option.label}`, body: option.description });
}
