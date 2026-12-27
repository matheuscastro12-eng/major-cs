// Os grupos de treino por nível: quem está em cada um, qual o nosso clube enxerga e a conversa dos outros times.
import { makeRng, shuffle } from '../../../../engine/rng.ts';
import type { RealClub } from '../../../data/realTeams.ts';
import { MAP_IDS } from '../../../data/maps.ts';
import { SEASON_WEEKS } from '../../../data/tournaments.ts';
import type { MapId } from '../../../types.ts';
import { hashSeed } from '../../career.ts';
import { getDepth } from '../depth/state.ts';
import { getDiary, MATCH_DAY } from '../diary.ts';
import { absWeek, drawKey, getUserClub, weekOfYear } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import type { ScrimMsg, ScrimMsgKind, ScrimRoom, ScrimTier } from './types.ts';

export const SCRIM_TIERS: readonly ScrimTier[] = ['S', 'A', 'B', 'C', 'D'];
/** Última posição do ranking que ainda entra em cada grupo. */
export const TIER_LAST: Record<ScrimTier, number> = { S: 16, A: 36, B: 64, C: 100, D: Infinity };
export const tierOf = (rank: number): ScrimTier => SCRIM_TIERS.find((t) => rank <= TIER_LAST[t])!;

const START_TRUST = 60;
export const getRoom = (state: FmCareerState): ScrimRoom => getDepth(state).scrimRoom ?? { trust: START_TRUST, talk: [], dates: [] };

/** O grupo do nosso clube. Fecha na segunda: a partida do fim de semana só muda o da semana seguinte. */
export function ownTier(state: FmCareerState): ScrimTier {
  const { week } = getRoom(state);
  return week?.abs === absWeek(state) ? week.own : tierOf(getUserClub(state).vrsRank);
}

export const membersNow = ({ clubs, userClubId }: Pick<FmCareerState, 'clubs' | 'userClubId'>, tier: ScrimTier): string[] =>
  clubs.filter((c) => c.id !== userClubId && c.players.length >= 5 && tierOf(c.vrsRank) === tier).sort((a, b) => a.vrsRank - b.vrsRank).map((c) => c.id);
/** Os outros clubes do grupo, do mais bem colocado ao último. */
export function groupClubs(state: FmCareerState, tier: ScrimTier): RealClub[] {
  const { week } = getRoom(state);
  const ids = (week?.abs === absWeek(state) ? week.clubs[tier] : undefined) ?? membersNow(state, tier);
  return ids.flatMap((id) => state.clubs.find((c) => c.id === id) ?? []);
}

const above = (tier: ScrimTier): ScrimTier | undefined => SCRIM_TIERS[SCRIM_TIERS.indexOf(tier) - 1];
const below = (tier: ScrimTier): ScrimTier | undefined => SCRIM_TIERS[SCRIM_TIERS.indexOf(tier) + 1];
/** Semanas que um convite dura depois da surpresa. */
export const INVITE_WEEKS = 4;

/** Quem surpreendeu um time do grupo de cima, em jogo ou em treino, treina lá por um tempo. */
export function tierInvite(state: FmCareerState): { tier: ScrimTier; clubId: string; until: number } | null {
  const tier = above(ownTier(state));
  if (!tier) return null;
  const now = absWeek(state);
  const top = new Set(groupClubs(state, tier).map((c) => c.id));
  const beaten = [
    ...state.matchHistory.filter((m) => m.result === 'V').map((m) => ({ clubId: m.opponentId, at: absWeek(m) })),
    ...getDepth(state).scrims.filter((r) => r.report && r.roundsUser > r.roundsOpponent).map((r) => ({ clubId: r.opponentId, at: r.absWeek })),
  ].filter(({ clubId, at }) => top.has(clubId) && now - at < INVITE_WEEKS).sort((a, b) => b.at - a.at);
  return beaten.length ? { tier, clubId: beaten[0].clubId, until: beaten[0].at + INVITE_WEEKS - 1 } : null;
}

export interface ScrimGroup {
  tier: ScrimTier;
  access: 'OWN' | 'BELOW' | 'INVITED' | 'LOCKED';
  clubs: number;
  /** LOCKED: posições que faltam. */
  missing?: number;
  /** INVITED: o time que vencemos, e a última semana do convite. */
  invite?: { clubId: string; until: number };
}
/** Os grupos que a tela mostra: o de cima, o nosso e o de baixo. */
export function scrimGroups(state: FmCareerState): ScrimGroup[] {
  const own = ownTier(state), up = above(own), down = below(own), invite = tierInvite(state);
  const size = (tier: ScrimTier) => groupClubs(state, tier).length + Number(tier === own);
  return [
    ...(up ? [{ tier: up, clubs: size(up), ...(invite ? { access: 'INVITED' as const, invite } : { access: 'LOCKED' as const, missing: Math.max(1, getUserClub(state).vrsRank - TIER_LAST[up]) }) }] : []),
    { tier: own, clubs: size(own), access: 'OWN' },
    ...(down ? [{ tier: down, clubs: size(down), access: 'BELOW' as const }] : []),
  ];
}
export const canEnter = (state: FmCareerState, tier: ScrimTier): boolean => scrimGroups(state).some((g) => g.tier === tier && g.access !== 'LOCKED');
/** O grupo em que dá para falar com este clube, se houver. */
export const sharedTier = (state: FmCareerState, clubId: string): ScrimTier | undefined =>
  scrimGroups(state).find((g) => g.access !== 'LOCKED' && groupClubs(state, g.tier).some((c) => c.id === clubId))?.tier;

// ─── A conversa dos outros ───────────────────────────────────────────────────

/** Quantas frases existem de cada tipo. Os textos moram na tela. */
export const LINES: Record<ScrimMsgKind, number> = {
  OFFER: 8, DEAL: 6, THANKS: 6, CANCEL: 5, FLAKE: 5, ASK: 3, YES: 4, OTHER: 3, BUSY: 4, LEVEL: 3, TRUST: 2, CLOSED: 2, WE_CANCEL: 2, AFTER: 4, LEAKED: 2,
};
export const HOURS = [14, 16, 18, 20, 21] as const;

/** Uma mensagem sem dono: o clube entra na hora de mostrar, com quem está no grupo naquela semana. */
type Line = Pick<ScrimMsg, 'kind' | 'v' | 'day' | 'minute' | 'on' | 'hour' | 'maps' | 'score' | 'open'> & { thread: number; second: boolean };

/** O que a frase diz, sem o clube: duas iguais na mesma temporada não acontecem. */
const said = ({ kind, v, on, hour, maps, score }: Omit<Line, 'thread' | 'second' | 'day' | 'minute'>) =>
  [kind, v, kind === 'OFFER' || kind === 'DEAL' ? on : '', kind === 'THANKS' ? '' : hour, maps, score].join('|');

const scripts = new Map<string, Line[][]>();
/** O roteiro de uma temporada inteira de um grupo, semana a semana. Só depende da carreira, do grupo e da temporada. */
function seasonScript(key: string): Line[][] {
  const known = scripts.get(key);
  if (known) return known;
  const rng = makeRng(hashSeed(key));
  const pick = (n: number) => Math.floor(rng() * n);
  const used = new Set<string>();
  /** A primeira frase do tipo que ainda não foi dita com estes fatos. null quando todas já foram. */
  const fresh = <T extends Omit<Line, 'v'>>(line: T): (T & { v: number }) | null => {
    const from = pick(LINES[line.kind]);
    for (let i = 0; i < LINES[line.kind]; i++) {
      const next = { ...line, v: (from + i) % LINES[line.kind] };
      if (used.has(said(next))) continue;
      used.add(said(next));
      return next;
    }
    return null;
  };
  const weeks = Array.from({ length: SEASON_WEEKS }, () => {
    const lines: Line[] = [];
    const push = (line: Omit<Line, 'v'>) => {
      const next = fresh(line);
      if (next) lines.push(next);
      return !!next;
    };
    let thread = 0;
    for (let day = 0; day < MATCH_DAY; day++) {
      for (let i = 0; i < (day < 3 ? 2 : 1); i++, thread++) {
        // Um de cada dia fica aberto: sempre há com quem fechar.
        const taken = i > 0 || (day >= 3 && rng() < 0.5);
        const on = Math.min(MATCH_DAY - 1, day + pick(3));
        const minute = 9 * 60 + pick(200);
        let offer: Omit<Line, 'v'>;
        do {
          const maps = shuffle(rng, [...MAP_IDS]).slice(0, 2) as MapId[];
          offer = { kind: 'OFFER', thread, second: false, day, minute, on, hour: HOURS[pick(HOURS.length)], maps, ...(!taken && { open: true }) };
        } while (!push(offer));
        if (!taken) continue;
        const mapId = offer.maps![pick(2)];
        const about = { thread, on, hour: offer.hour, maps: [mapId] };
        push({ ...about, kind: 'DEAL', second: true, day, minute: minute + 4 + pick(50) });
        const end = rng();
        const night = offer.hour! * 60 + 100 + pick(60);
        if (end < 0.66) {
          const won = 7 + pick(11);
          push({ ...about, kind: 'THANKS', second: rng() < 0.5, day: on, minute: night, score: [won, 24 - won] });
        } else if (end < 0.84) push({ ...about, kind: 'CANCEL', second: rng() < 0.5, day: on, minute: Math.max(minute + 60, offer.hour! * 60 - 90 + pick(60)) });
        else push({ ...about, kind: 'FLAKE', second: rng() < 0.5, day: on, minute: offer.hour! * 60 + 20 + pick(25) });
      }
    }
    return lines.sort((a, b) => a.day - b.day || a.minute - b.minute);
  });
  if (scripts.size > 12) scripts.clear();
  scripts.set(key, weeks);
  return weeks;
}

/** A conversa do grupo nesta semana até hoje, com o que se falou com o nosso clube. Da mais antiga à mais nova. */
export function groupFeed(state: FmCareerState, tier: ScrimTier, day: number = getDiary(state).day): ScrimMsg[] {
  const clubs = groupClubs(state, tier);
  const now = absWeek(state);
  const talk = getRoom(state).talk.filter((m) => m.tier === tier && m.day <= day && m.id.startsWith(`${now}-`));
  if (clubs.length < 2) return talk;
  const script = seasonScript(`${drawKey(state)}-${state.season}-grupo-${tier}`)[weekOfYear(now) - 1] ?? [];
  const order = shuffle(makeRng(hashSeed(`${drawKey(state)}-${now}-grupo-${tier}`)), clubs.map((c) => c.id));
  const ambient = script.filter((l) => l.day <= day).map(({ thread, second, ...line }, i): ScrimMsg => {
    const pair = [order[(thread * 2) % order.length], order[(thread * 2 + 1) % order.length]];
    const [from, them] = second ? [pair[1], pair[0]] : pair;
    return { ...line, id: `${now}-${tier}-${i}`, tier, from, ...(line.kind !== 'OFFER' && { them }) };
  });
  return [...ambient, ...talk].sort((a, b) => a.day - b.day || a.minute - b.minute);
}
