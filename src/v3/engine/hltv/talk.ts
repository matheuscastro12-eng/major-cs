// O termômetro da notícia: quantos comentários ela junta, pelo tamanho do fato, do clube e do nome.
import { makeRng } from '../../../engine/rng.ts';
import { getAllRealPlayers } from '../../data/realTeams.ts';
import { clamp, hashSeed } from '../career.ts';
import type { HltvArticle, HltvArticleKind } from './hltvEngine.ts';

/** O que cada tipo junta no maior clube do mundo: nota, destaque e capa. O que não está aqui é partida. */
const FACT_SIZE: Partial<Record<HltvArticleKind, readonly [number, number, number]>> = {
  MERCADO: [260, 420, 620], CIRCUITO: [260, 380, 900], TITULO: [380, 600, 900], RANKING: [70, 160, 300], ENTREVISTA: [160, 220, 300],
  META: [420, 420, 420], EDITORIAL: [60, 120, 300], CURTAS: [60, 60, 60],
};
const MATCH_SIZE = [160, 260, 480] as const;
/** No boato todo mundo tem um palpite. */
const RUMOR_SIZE = 380;
/** Tantas posições abaixo do topo, metade da torcida. */
const HALF_CROWD = 14;

const crowdOf = (rank: number) => HALF_CROWD / (HALF_CROWD - 1 + rank);
let known: Map<string, number> | undefined;
/** O nome vale pelo que ele era quando o ano começou: a fama não cai na semana ruim. */
const fameOf = (nick?: string) => {
  known ??= new Map(getAllRealPlayers().map((p) => [p.nick, p.overall]));
  return clamp(((nick && known.get(nick)) || 0) / 20 - 3.3, 0.05, 1.3);
};

/** Conta uma vez, na hora de publicar: a notícia fica com o tamanho que o clube tinha naquela semana. */
export function talkOf(a: Pick<HltvArticle, 'id' | 'kind' | 'weight' | 'clubIds' | 'trust' | 'star'>, ranks: Record<string, number>): number {
  const fact = a.trust === 'BOATO' ? RUMOR_SIZE : (FACT_SIZE[a.kind] ?? MATCH_SIZE)[a.weight - 1];
  // Sem clube é assunto do circuito inteiro. No mercado, o nome pesa mais que a camisa.
  const crowd = a.clubIds.length ? Math.max(...a.clubIds.map((id) => crowdOf(ranks[id] ?? Infinity))) : 1;
  const size = a.kind === 'MERCADO' ? 0.45 * crowd + 0.75 * fameOf(a.star?.nick) : crowd;
  return Math.max(2, Math.round(fact * size ** 1.5 * (0.75 + makeRng(hashSeed(`${a.id}-conversa`))() * 0.5)));
}
