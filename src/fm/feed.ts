/** Escrita no feed HLTV/X. Perfis de torcida e jornalistas são fictícios; nenhum criador real é citado. */
import { clamp, gameDate, newId } from './dynamics';
import { hashSeed } from './rng';
import type { CareerState, SocialOutlet, SocialPost } from './types';

const FANS: { handle: string; name: string }[] = [
  { handle: '@smokedacasinha', name: 'Smoke da Casinha' }, { handle: '@ecoquevira', name: 'Eco que Vira' },
  { handle: '@rushBsempre', name: 'Rush B Sempre' }, { handle: '@tabelaCS', name: 'Tabela CS' },
  { handle: '@dropaaawp', name: 'dropa a awp' }, { handle: '@clutchdiario', name: 'Clutch Diário' },
  { handle: '@bangnaporta', name: 'Bang na Porta' }, { handle: '@vrsdepressao', name: 'VRS da Depressão' },
];
const OUTLETS: Record<Exclude<SocialOutlet, 'X'>, { handle: string; name: string }> = {
  HLTV: { handle: '@HLTVorg', name: 'HLTV' },
  Dust2BR: { handle: '@dust2br', name: 'Dust2 Brasil' },
  InsideCS: { handle: '@insidecs', name: 'Inside CS' },
};

export interface PostDraft {
  outlet: SocialOutlet;
  text: string;
  sentiment: SocialPost['sentiment'];
  /** 1 = nota de rodapé, 5 = o assunto do dia. */
  weight: number;
}

export const FEED_LIMIT = 80;

/** (rascunho) Publica no topo do feed. O engajamento cresce com o peso da notícia e o hype do time. */
export function pushPost(state: CareerState, draft: PostDraft): SocialPost {
  const id = newId(state, 'post');
  const noise = hashSeed(state.seed, id);
  const author = draft.outlet === 'X' ? FANS[noise % FANS.length] : OUTLETS[draft.outlet];
  const reach = 40 * 3 ** clamp(draft.weight, 1, 5) * (0.5 + state.teams[state.userTeamId].fanHype / 60);
  const likes = Math.round(reach * (0.7 + (noise % 1000) / 1600));
  const post: SocialPost = {
    id, handle: author.handle, authorName: author.name, verified: draft.outlet !== 'X', outlet: draft.outlet, text: draft.text,
    likes, reposts: Math.round(likes * (0.08 + (noise % 97) / 800)),
    timestamp: gameDate(state.season, state.week, 8 + (noise % 14)), sentiment: draft.sentiment,
  };
  state.feed = [post, ...state.feed].slice(0, FEED_LIMIT);
  return post;
}
