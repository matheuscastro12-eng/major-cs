// Pick'Em do mundo e efeito azarão: quanto apostaram em cada lado, o chat da arena e a cor das luzes na zebra.
import { makeRng, pick } from '../../../engine/rng.ts';
import type { RealClub } from '../../data/realTeams.ts';
import type { LiveMatchState } from '../../types.ts';
import { clamp, hashSeed } from '../career.ts';
import { getOpponentScore, getUserScore } from '../liveMatch.ts';
import { underdogComeback } from '../render3d/broadcast.ts';
import type { PickemBoard } from './pickemBoard.ts';

export interface PickemRecord {
  matchId: string;
  season: number;
  week: number;
  opponentName: string;
  /** Palpites a favor do usuário, 0..100. */
  userPct: number;
  won: boolean;
  /** Venceu com 35% ou menos, ou perdeu com 65% ou mais. */
  upset: boolean;
}

export interface PickemState {
  /** Mais recente primeiro. */
  history: PickemRecord[];
  /** Cartelas do Major, da mais recente para a mais antiga. Save antigo não tem. */
  boards?: PickemBoard[];
}

const HISTORY_LIMIT = 40;
export const UNDERDOG_PCT = 35;

export interface MatchPickem {
  userPct: number;
  opponentPct: number;
  totalPicks: number;
  underdog: 'USER' | 'OPPONENT' | null;
}

/**
 * Palpite do público. publicChance é a chance pelo que o mundo vê (força e ranking), sem anti-strat nem vício revelado.
 * O público exagera no favorito, como todo público.
 */
export function computeMatchPickem(publicChance: number, seed: string, crowdSize = 0): MatchPickem {
  const rng = makeRng(hashSeed(`${seed}-pickem`));
  const p = clamp(publicChance, 0.02, 0.98) ** 1.35;
  const q = (1 - clamp(publicChance, 0.02, 0.98)) ** 1.35;
  const userPct = Math.round(clamp((100 * p) / (p + q) + rng() * 4 - 2, 2, 98));
  return {
    userPct, opponentPct: 100 - userPct, totalPicks: Math.round(18_000 + crowdSize * 14 + rng() * 9_000),
    underdog: userPct <= UNDERDOG_PCT ? 'USER' : userPct >= 100 - UNDERDOG_PCT ? 'OPPONENT' : null,
  };
}

export interface MajorPickRow {
  clubId: string;
  name: string;
  /** Percentual que aposta no título. A lista soma 100. */
  titlePct: number;
  isUser: boolean;
}

/** Palpites de título do Major para os 16 melhores, mais o clube do usuário se ele chegou de fora. */
export function computeMajorPickem(clubs: RealClub[], userClubId: string | null): MajorPickRow[] {
  const ranked = [...clubs].sort((a, b) => a.vrsRank - b.vrsRank);
  const field = ranked.slice(0, 16);
  const user = ranked.find((c) => c.id === userClubId);
  if (user && !field.includes(user)) field[15] = user;
  const weights = field.map((c) => 1.24 ** (20 - c.vrsRank) * (1 + c.form.filter((r) => r === 'V').length * 0.05));
  const total = weights.reduce((s, w) => s + w, 0);
  const exact = weights.map((w) => (100 * w) / total);
  const pct = exact.map(Math.floor);
  // As sobras vão para quem perdeu mais no arredondamento: a soma fecha em 100.
  const order = exact.map((v, i) => ({ i, rest: v - pct[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let k = 0, left = 100 - pct.reduce((s, v) => s + v, 0); k < left; k++) pct[order[k].i]++;
  return field.map((c, i) => ({ clubId: c.id, name: c.name, titlePct: pct[i], isUser: c.id === userClubId })).sort((a, b) => b.titlePct - a.titlePct);
}

export function recordPickem(state: PickemState, record: Omit<PickemRecord, 'upset'>): PickemState {
  if (state.history.some((h) => h.matchId === record.matchId)) return state;
  const upset = record.won ? record.userPct <= UNDERDOG_PCT : record.userPct >= 100 - UNDERDOG_PCT;
  return { ...state, history: [{ ...record, upset }, ...state.history].slice(0, HISTORY_LIMIT) };
}

// ─── Arena ───────────────────────────────────────────────────────────────────

/** Lado azarão que está fazendo história agora, ou null. */
export function arenaUnderdog(match: LiveMatchState, pickem: MatchPickem | null): 'USER' | 'OPPONENT' | null {
  const comeback = underdogComeback(match);
  if (comeback) return comeback;
  if (!pickem?.underdog || match.roundLog.length < 8) return null;
  // Azarão das apostas com o jogo na mão também acende a arena, mesmo sem ter ficado atrás.
  const lead = getUserScore(match) - getOpponentScore(match);
  return (pickem.underdog === 'USER' ? lead : -lead) >= 3 ? pickem.underdog : null;
}

/** Cor da organização para as luzes da arena, ou null para manter a cor do evento. Vai direto em arenaAccentColor. */
export function getArenaAccentColor(match: LiveMatchState, colors: { user: string; opponent: string }, pickem: MatchPickem | null = null): string | null {
  const side = arenaUnderdog(match, pickem);
  return side && (side === 'USER' ? colors.user : colors.opponent);
}

export interface ArenaChatLine {
  id: string;
  user: string;
  text: string;
}

export interface ArenaChat {
  /** 0..1: velocidade do chat e barulho da arena. */
  intensity: number;
  lines: ArenaChatLine[];
}

const CHAT_USERS = ['gabs_awp', 'mid_ou_nada', 'tia_do_cs', 'ZywNoob', 'smokeiro77', 'cadeira_12B', 'kitnovo', 'pistoleira', 'rush_b_sempre', 'caster_de_casa'];
const CHAT = {
  ZEBRA: ['NÃO É POSSÍVEL', 'MEU PICKEM MORREU E EU ESTOU FELIZ', 'A ARENA VAI CAIR', 'VIRA VIRA VIRA', 'EU TÔ TREMENDO', 'ZEBRAAAA', 'quem apostou contra levanta a mão', 'APAGA A LUZ E ACENDE DE NOVO'],
  CLUTCH: ['silêncio que ele tá ouvindo passo', 'NÃO OLHA', 'respira respira respira', 'ELE NÃO VAI FAZER ISSO', 'coração não aguenta'],
  QUENTE: ['que round foi esse', 'timeout AGORA', 'clipa isso', 'que mira é essa', 'agora ficou bom'],
  CALMO: ['boa noite chat', 'alguém explica a eco?', 'default de novo', 'primeira vez assistindo, quem é o time bom?', 'água, gente'],
};

/** Chat do momento. O mesmo instante da partida dá sempre as mesmas linhas. */
export function getArenaChat(match: LiveMatchState, pickem: MatchPickem | null = null): ArenaChat {
  const upset = arenaUnderdog(match, pickem);
  const total = getUserScore(match) + getOpponentScore(match);
  const close = Math.abs(getUserScore(match) - getOpponentScore(match)) <= 2;
  const intensity = clamp(
    0.15 + (upset ? 0.5 : 0) + (match.clutch ? 0.25 : 0) + (match.c4State === 'planted' ? 0.1 : 0) + (total >= 18 && close ? 0.2 : 0)
      + Math.min(0.15, (match.venueContext?.crowdSize ?? 0) / 120_000), 0, 1,
  );
  const mood = upset ? 'ZEBRA' : match.clutch ? 'CLUTCH' : intensity >= 0.4 ? 'QUENTE' : 'CALMO';
  const beat = `${match.id}-${match.round}-${match.roundKills?.length ?? 0}-${match.roundPhase}`;
  const rng = makeRng(hashSeed(beat));
  const lines = Array.from({ length: 2 + Math.round(intensity * 8) }, (_, i): ArenaChatLine => ({
    id: `${beat}-${i}`, user: pick(rng, CHAT_USERS), text: pick(rng, CHAT[mood]),
  }));
  return { intensity: Math.round(intensity * 100) / 100, lines };
}
