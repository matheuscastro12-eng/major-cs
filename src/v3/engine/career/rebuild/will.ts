// O que pesa para alguém topar um clube que ainda não tem time: o tamanho do buraco, o passado do escudo e quem já assinou.
import { COMEBACK, dormantOrg, prestigeOf } from '../../../data/dormantOrgs.ts';
import { getAllRealPlayers } from '../../../data/realTeams.ts';
import type { RealPlayer } from '../../../data/realTeams.ts';
import { getUserClub, isBuilding } from '../shared.ts';
import type { FmCareerState, FmFounder } from '../types.ts';

export type RebuildWill = 'SEM_TIME' | 'HISTORIA' | 'COMPATRIOTA' | 'EX_COLEGA' | 'NOME_GRANDE' | 'CAPITAO';
export interface RebuildReason { code: RebuildWill; delta: number; data?: Record<string, string> }

/** Nível a partir do qual um contratado convence os outros de que o projeto é sério. */
export const BIG_NAME = 78;
/** Nível de um capitão que faz os outros quererem vir. */
const CAPTAIN = 74;
/** O que um elenco inteiro por montar tira de quem ouve: quanto maior o nome, mais ele tem a perder. */
const EMPTY = (overall: number) => (overall >= 80 ? 22 : overall >= 76 ? 14 : 6);
const DELTA = { COMPATRIOTA: 7, EX_COLEGA: 12, NOME_GRANDE: 10, CAPITAO: 6 } as const;
/** Degraus a mais no ranking que o passado e o primeiro nome grande alcançam. */
const BIG_REACH = 8;

let homes: Map<string, string> | null = null;
/** O clube em que ele jogava quando a carreira começou. */
const homeOf = (id: string): string | undefined => (homes ??= new Map(getAllRealPlayers().filter((p) => p.clubId !== 'free-agent').map((p) => [p.id, p.clubId]))).get(id);
/** Os dois dividiam o mesmo time no começo da carreira? */
export const wereMates = (a: string, b: string): boolean => a !== b && !!homeOf(a) && homeOf(a) === homeOf(b);

const founders = (state: FmCareerState): readonly FmFounder[] => state.rebuild?.signed ?? [];

/** Motivos que só existem enquanto a linha não fecha. */
export function rebuildReasons(state: FmCareerState, player: RealPlayer): RebuildReason[] {
  if (!isBuilding(state)) return [];
  const signed = founders(state), club = getUserClub(state);
  const org = dormantOrg(state.rebuild?.orgId);
  const reasons: RebuildReason[] = [{ code: 'SEM_TIME', delta: -EMPTY(player.overall) * (1 - club.players.length / 5) }];
  const by = (code: keyof typeof DELTA, who: FmFounder | undefined) => { if (who) reasons.push({ code, delta: DELTA[code], data: { nick: who.nick } }); };
  if (org) reasons.push({ code: 'HISTORIA', delta: prestigeOf(org), data: { club: org.name } });
  const mate = signed.find((f) => wereMates(f.id, player.id));
  by('EX_COLEGA', mate);
  // O motivo mais forte vale por ele: colega antigo não conta de novo como conterrâneo.
  by('COMPATRIOTA', signed.find((f) => f.id !== mate?.id && f.nation === player.nationality));
  by('NOME_GRANDE', signed.filter((f) => f.overall >= BIG_NAME && f.overall >= player.overall).sort((a, b) => b.overall - a.overall)[0]);
  const captain = club.players.find((p) => p.role === 'IGL' && p.overall >= CAPTAIN);
  if (player.role !== 'IGL') by('CAPITAO', signed.find((f) => f.id === captain?.id));
  return reasons;
}

/** Quanto mais longe do topo alguém de nível alto aceita descer por este projeto. */
export function rebuildReach(state: FmCareerState): number {
  if (!isBuilding(state)) return 0;
  const org = dormantOrg(state.rebuild?.orgId);
  return (org ? prestigeOf(org) : 0) + (founders(state).some((f) => f.overall >= BIG_NAME) ? BIG_REACH : 0);
}

/** O aporte de quem criou o clube agora. */
const NEW_BACK = 300;
/** Quanto os donos ainda põem para trazer um time pronto, enquanto não há time. */
export const ownersCapK = (state: FmCareerState): number => {
  if (!isBuilding(state)) return 0;
  const org = dormantOrg(state.rebuild?.orgId);
  return org ? COMEBACK[org.temper].backK : NEW_BACK;
};
/** Vir com o time todo e com o dono pagando: a org grande convence mais. */
export const ownersPull = (state: FmCareerState): number => { const org = dormantOrg(state.rebuild?.orgId); return 10 + (org?.temper === 'GIGANTE' ? 6 : 0); };

/** O que este nome muda na conversa dos outros, se assinar. */
export interface Draw {
  /** Quem já assinou e jogava com ele. */
  knows: string | null;
  /** Quem do mercado jogava com ele e ouviria melhor. */
  mates: string[];
  /** Quantos do mercado são do mesmo país, sem contar os colegas. */
  compatriots: number;
  /** Seria o primeiro nome grande, ou o capitão que falta. */
  big: boolean;
  captain: boolean;
}
export function drawOf(state: FmCareerState, player: RealPlayer, pool: readonly RealPlayer[]): Draw {
  const signed = founders(state);
  const others = pool.filter((p) => p.id !== player.id && !signed.some((f) => f.id === p.id));
  const mates = others.filter((p) => wereMates(p.id, player.id));
  const hasCountry = signed.some((f) => f.nation === player.nationality);
  return {
    knows: signed.find((f) => wereMates(f.id, player.id))?.nick ?? null,
    mates: mates.sort((a, b) => b.overall - a.overall).map((p) => p.nick),
    compatriots: hasCountry ? 0 : others.filter((p) => p.nationality === player.nationality).length - mates.filter((p) => p.nationality === player.nationality).length,
    big: player.overall >= BIG_NAME && !signed.some((f) => f.overall >= BIG_NAME),
    captain: player.role === 'IGL' && player.overall >= CAPTAIN && !getUserClub(state).players.some((p) => p.role === 'IGL' && p.overall >= CAPTAIN),
  };
}
