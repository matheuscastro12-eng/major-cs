// Grafite eternizado: lance histórico em playoff de Major vira tinta no chão do mapa 3D, no ponto exato em que aconteceu.
import type { HighlightClip, LiveMatchState, MapId } from '../../types.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import type { GraffitiIcon, MapGraffiti } from '../render3d/cs2Effects.ts';

export type GraffitiFeat = 'ACE' | 'CLUTCH' | 'QUADRA' | 'NOSCOPE' | 'DEFUSE_NINJA';

/** O que a cena 3D lê, mais a história do lance. */
export interface CareerGraffiti extends MapGraffiti {
  iconKind: GraffitiIcon;
  feat: GraffitiFeat;
  matchId: string;
  season: number;
  week: number;
  round: number;
}

/** Quantos cabem no save. Os mais antigos saem primeiro. */
export const GRAFFITI_LIMIT = 24;

/** Chão de cada bomb, em coordenadas da cena. Vem dos nós de public/maps3d/<mapa>_nav.json. */
export const SITE_FLOOR: Record<MapId, Record<'A' | 'B', [x: number, y: number, z: number]>> = {
  de_mirage: { A: [7.26, 2.5, 20.95], B: [-25.94, 2.5, -20.25] },
  de_inferno: { A: [36.41, 2.44, 17.12], B: [1.61, 4.74, -35.48] },
  de_dust2: { A: [30.09, 5.35, -34.09], B: [-34.91, 3.95, -35.49] },
  de_ancient: { A: [-21.87, 4.19, -23.07], B: [27.53, 5.69, -11.47] },
  de_anubis: { A: [22.17, -0.04, -20.93], B: [-22.03, 3.56, 3.07] },
  de_nuke: { A: [5.81, 5.16, 3.04], B: [9.41, 0.16, -1.16] },
  de_train: { A: [4.49, 3.26, -1.21], B: [12.09, 0.06, 30.99] },
};

export const clutchSizeOf = (clip: Pick<HighlightClip, 'kind' | 'label'>): number =>
  (clip.kind === 'CLUTCH' ? Number(/1v(\d)/.exec(clip.label)?.[1] ?? 0) : 0);

/** Onde o jogador estava no último abate do clipe, ou no último quadro se não houve abate. */
export function clipPosition(clip: HighlightClip, unitIndex: number): [number, number, number] | null {
  const last = clip.kills[clip.kills.length - 1];
  const frame = last
    ? clip.frames.reduce<(typeof clip.frames)[number] | null>((best, f) => (!best || Math.abs(f.t - last.t) < Math.abs(best.t - last.t) ? f : best), null)
    : clip.frames[clip.frames.length - 1];
  const at = frame?.units[unitIndex];
  return at ? [at[0], at[1], at[2]] : null;
}

const TITLE: Record<GraffitiFeat, (against: number) => string> = {
  ACE: () => 'ACE', QUADRA: () => '4K', CLUTCH: (n) => `CLUTCH 1V${n}`, NOSCOPE: () => 'NOSCOPE', DEFUSE_NINJA: () => 'DEFUSE NINJA',
};
const ICON: Record<GraffitiFeat, GraffitiIcon> = { ACE: 'ACE', QUADRA: 'HEADSHOT', CLUTCH: 'CLUTCH', NOSCOPE: 'AWP', DEFUSE_NINJA: 'DEFUSE' };

export interface GraffitiContext {
  season: number;
  week: number;
  majorName: string;
  /** Só playoff de Major pinta parede. */
  playoffs: boolean;
  color: string;
  /** Quem pode assinar: o elenco do técnico, ou só o jogador na carreira solo. */
  playerIds: string[];
}

/** O defuse conta como histórico com 12–11 ou mais no placar, no começo do round. */
const isDecisiveRound = (match: LiveMatchState, round: number) => {
  const before = match.roundLog.filter((r) => r.round < round);
  const mine = before.filter((r) => r.winner === 'USER').length;
  return Math.max(mine, before.length - mine) >= 12 && Math.min(mine, before.length - mine) >= 11;
};

/**
 * Lances que merecem tinta: ACE, clutch 1v3 ou maior, noscope e defuse ninja no round decisivo.
 * O ponto vem do replay; sem replay, do bomb do defuse. Sem nenhum dos dois não há grafite: posição não se inventa.
 */
export function detectGraffiti(match: LiveMatchState, ctx: GraffitiContext): CareerGraffiti[] {
  if (!ctx.playoffs) return [];
  const found: CareerGraffiti[] = [];
  const paint = (feat: GraffitiFeat, playerId: string, nick: string, round: number, at: [number, number, number] | null, against = 0) => {
    if (!at || found.some((g) => g.round === round && g.playerNick === nick)) return;
    found.push({
      id: `graf-${match.id}-r${round}-${playerId}`, mapId: match.mapId, x: at[0], y: at[1], z: at[2],
      // Pintado no chão: a cena encosta a tinta na superfície de verdade.
      normalX: 0, normalZ: 0, title: TITLE[feat](against), playerNick: nick, majorName: ctx.majorName, iconKind: ICON[feat], color: ctx.color,
      feat, matchId: match.id, season: ctx.season, week: ctx.week, round,
    });
  };
  const highlights = match.highlights ?? [];
  const at = (clip: HighlightClip | undefined) => (clip ? clipPosition(clip, match.units.findIndex((u) => u.id === clip.playerId)) : null);
  // O lance raro primeiro: num mesmo round, o noscope vale mais que o clutch que ele fechou.
  for (const f of match.feats ?? []) {
    if (!ctx.playerIds.includes(f.playerId)) continue;
    const clip = highlights.find((h) => h.round === f.round && h.playerId === f.playerId);
    if (f.kind === 'NOSCOPE') paint('NOSCOPE', f.playerId, f.nick, f.round, f.at ?? at(clip));
    else if (f.site && isDecisiveRound(match, f.round)) paint('DEFUSE_NINJA', f.playerId, f.nick, f.round, SITE_FLOOR[match.mapId][f.site]);
  }
  for (const clip of highlights) {
    if (!ctx.playerIds.includes(clip.playerId)) continue;
    const against = clutchSizeOf(clip);
    if (clip.kind === 'ACE') paint('ACE', clip.playerId, clip.nick, clip.round, at(clip));
    else if (against >= 3) paint('CLUTCH', clip.playerId, clip.nick, clip.round, at(clip), against);
  }
  // Sem mini-game, a simulação só diz quem desarmou no round que fechou a partida: é o CT de pé.
  const last = match.roundLog[match.roundLog.length - 1];
  if (last?.reason === 'DEFUSE' && last.winner === 'USER' && match.c4Site && isDecisiveRound(match, last.round)
    && getUserScore(match) > getOpponentScore(match)) {
    const standing = match.units.filter((u) => u.alive && ctx.playerIds.includes(u.id));
    const hero = standing.find((u) => u.hasKit) ?? standing[0];
    if (hero) paint('DEFUSE_NINJA', hero.id, hero.nick, last.round, SITE_FLOOR[match.mapId][match.c4Site]);
  }
  return found;
}

/** Lance do jogador que dá direito a pintar: ACE, clutch ou 4K. */
export const canSpray = (clip: Pick<HighlightClip, 'kind'>): boolean => clip.kind !== '3K';

/**
 * Tinta pedida na hora, em qualquer partida. O ponto é o do replay do lance; sem ele, null. O id é o mesmo do grafite
 * automático do Major: o lance não pinta duas vezes.
 */
export function sprayHighlight(match: LiveMatchState, clip: HighlightClip, ctx: Pick<GraffitiContext, 'season' | 'week' | 'majorName' | 'color'>): CareerGraffiti | null {
  const at = canSpray(clip) ? clipPosition(clip, match.units.findIndex((u) => u.id === clip.playerId)) : null;
  if (!at) return null;
  const feat: GraffitiFeat = clip.kind === 'ACE' ? 'ACE' : clip.kind === 'CLUTCH' ? 'CLUTCH' : 'QUADRA';
  return {
    id: `graf-${match.id}-r${clip.round}-${clip.playerId}`, mapId: match.mapId, x: at[0], y: at[1], z: at[2], normalX: 0, normalZ: 0,
    title: TITLE[feat](clutchSizeOf(clip)), playerNick: clip.nick, majorName: ctx.majorName, iconKind: ICON[feat], color: ctx.color, feat,
    matchId: match.id, season: ctx.season, week: ctx.week, round: clip.round,
  };
}

/** Mais recente primeiro, sem repetir lance. */
export function addGraffiti(wall: CareerGraffiti[], fresh: CareerGraffiti[]): CareerGraffiti[] {
  const known = new Set(wall.map((g) => g.id));
  const added = fresh.filter((g) => !known.has(g.id));
  return added.length ? [...added, ...wall].slice(0, GRAFFITI_LIMIT) : wall;
}
