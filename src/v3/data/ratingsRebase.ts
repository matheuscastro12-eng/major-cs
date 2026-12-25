// Save gravado antes de 24/12/2026 guarda o jogador com a nota e a função antigas. Aqui cada um anda a mesma distância que
// a base andou: o que ele evoluiu na carreira, a moral, o contrato e o dinheiro continuam como estavam.
import type { PlayerAttributes, PlayerRole, PlayerStats } from '../types.ts';
import { buildPlayer, FREE_AGENT_CLUB_ID, getAllRealPlayers, PLAYER_RATINGS, PLAYER_ROLES, STAND_INS } from './realTeams.ts';
import type { RealPlayer } from './realTeams.ts';

/** Sobe quando a base muda de novo. Save sem o número é o primeiro. */
export const RATINGS_REV = 1;

/** O que muda em um jogador, seja no elenco ou na carta do Ultimate. */
interface Rated { role: PlayerRole; overall: number; potential?: number; attributes: PlayerAttributes; stats: PlayerStats }
interface Move { from: RealPlayer; to: RealPlayer }

const moves = new Map<string, Move>();
for (const to of getAllRealPlayers()) {
  const was = PLAYER_RATINGS[to.id]?.w;
  if (!was) continue;
  const { id, nick, nationality, age, clubId, isStarter, potential } = to;
  // Sem perfil nem número real, a mesma chave refaz o jogador exatamente como ele nasceu no save.
  moves.set(id, {
    to, from: buildPlayer({ id, nick, nationality, age, clubId, isStarter, overall: was[0], role: was[1], ...(clubId === FREE_AGENT_CLUB_ID ? { potential } : {}) }),
  });
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Quem não é jogador real, ou não mudou, volta na mesma referência. */
export function rebaseRated<T extends Rated>(player: T, realId: string): T {
  const move = moves.get(STAND_INS[realId] ?? realId);
  if (!move) return player;
  const { from, to } = move;
  const overall = clamp(player.overall + to.overall - from.overall, 60, 99);
  return {
    ...player, overall,
    role: player.role === from.role ? to.role : player.role,
    ...(player.potential === undefined ? {} : { potential: clamp(player.potential + to.potential - from.potential, overall, 99) }),
    attributes: player.attributes.map((v, i) => clamp(v + to.attributes[i] - from.attributes[i], 35, 99)) as PlayerAttributes,
    stats: {
      rating: round2(player.stats.rating + to.stats.rating - from.stats.rating), adr: round2(player.stats.adr + to.stats.adr - from.stats.adr),
      kast: clamp(player.stats.kast + to.stats.kast - from.stats.kast, 50, 90), impact: round2(player.stats.impact + to.stats.impact - from.stats.impact),
    },
  };
}

const orders = (list: PlayerRole[]): PlayerRole[][] =>
  (list.length < 2 ? [list] : list.flatMap((r) => orders(list.filter((x) => x !== r)).map((rest) => [r, ...rest])));
const ORDERS = orders(PLAYER_ROLES);

/** Um elenco inteiro. Em clube que já trocou de jogador, a função nova pode bater com a de outro titular: cada vaga fica com quem mais combina. */
export function rebaseRoster(players: RealPlayer[]): RealPlayer[] {
  const next = players.map((p) => rebaseRated(p, p.id));
  const at = next.flatMap((p, i) => (p.isStarter ? [i] : []));
  if (at.length !== PLAYER_ROLES.length || new Set(at.map((i) => next[i].role)).size === at.length) return next;
  const fit = (order: PlayerRole[]) => at.reduce((s, i, n) => s + (order[n] === next[i].role ? 2 : 0) + (order[n] === players[i].role ? 1 : 0), 0);
  const best = ORDERS.reduce((a, b) => (fit(b) > fit(a) ? b : a));
  return next.map((p, i) => (at.includes(i) ? { ...p, role: best[at.indexOf(i)] } : p));
}
