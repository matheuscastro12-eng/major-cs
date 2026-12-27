// A primeira edição do portal: o que já tinha acontecido quando a carreira começa. Os fatos moram em data/worldNews.ts; aqui eles viram notícia com os números desta carreira.
import { FREE_AGENTS } from '../../data/realTeams.ts';
import type { RealClub, RealPlayer } from '../../data/realTeams.ts';
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import { WORLD_NEWS, WORLD_RUMORS } from '../../data/worldNews.ts';
import type { WorldStory } from '../../data/worldNews.ts';
import type { HltvArticle, HltvFact } from './hltvEngine.ts';
import { scoreText } from './newsroom.ts';
import { aboutPlayer, isStar, ratingOf, says, whoLine } from './tale.ts';
import type { HltvTale, TaleWords } from './tale.ts';

export interface OpeningWorld {
  clubs: RealClub[];
  userClubId: string | null;
  /** Quem comanda o clube é a pessoa: o técnico novo dele é ela. */
  coached: boolean;
  /** O próximo campeonato de um clube, onde a carreira já sabe qual é. */
  debutOf?: (clubId: string) => TaleWords | null;
}
type OpeningStory = Pick<HltvArticle, 'kind' | 'weight' | 'trust' | 'clubIds' | 'star' | 'fact' | 'date'> & { tale: Omit<HltvTale, 'v'> };

/** nick, nick2, nick3... */
const numbered = (key: string, values: (string | number)[]): TaleWords => Object.fromEntries(values.map((v, i) => [i ? `${key}${i + 1}` : key, v]));
/** Quantos nomes a lista de livres cita: os três maiores ratings e os dois mais fortes do resto. */
const POOL = { top: 3, named: 5 };

/** Do fato mais antigo ao boato de hoje. O que o elenco desta carreira desmente fica de fora. */
export function openingNews({ clubs, userClubId, coached, debutOf }: OpeningWorld): OpeningStory[] {
  const clubOf = new Map(clubs.map((c) => [c.id, c]));
  const homeOf = new Map(clubs.flatMap((club) => club.players.map((player) => [player.id, { player, club }] as const)));
  const freeOne = (id: string) => (homeOf.has(id) ? undefined : FREE_AGENTS.find((p) => p.id === id));
  const isOurs = (ids: string[]) => !!userClubId && ids.includes(userClubId);
  // A manchete do dia só cede a capa para uma história do nosso clube que não seja ela mesma.
  const ourCover = !isOurs(WORLD_NEWS.find((n) => n.weight === 3)!.clubs);
  const weigh = (ids: string[], weight: 1 | 2 | 3) => (ourCover && isOurs(ids) ? 3 : weight);

  /** Quem a notícia cita, ou null quando alguém não está onde ela diz. */
  function castOf({ people = [], pool, clubs: at }: WorldStory): RealPlayer[] | null {
    if (pool) {
      const list = pool.flatMap((id) => freeOne(id) ?? []).sort((a, b) => ratingOf(b) - ratingOf(a) || b.overall - a.overall);
      return list.length < POOL.named ? null : [...list.slice(0, POOL.top), ...list.slice(POOL.top).sort((a, b) => b.overall - a.overall)];
    }
    const cast = people.flatMap((id) => {
      const home = homeOf.get(id);
      return (home ? at.includes(home.club.id) && home.player : freeOne(id)) || [];
    });
    return cast.length === people.length ? cast : null;
  }

  function tell(story: WorldStory): OpeningStory[] {
    const teams = story.clubs.flatMap((id) => clubOf.get(id) ?? []);
    const cast = castOf(story);
    if (!cast || teams.length < story.clubs.length) return [];
    const [first] = cast as (RealPlayer | undefined)[];
    const [one, two] = teams as (RealClub | undefined)[];
    const deal = story.draw === 'NEGOCIO';
    const lines = story.say.flat();
    const debut = lines.includes('estreia') && one ? debutOf?.(one.id) ?? null : null;
    const spoken: Record<string, string | false> = {
      quem: !!first && whoLine(first), estreia: !!debut && 'estreia', tecnicoNovo: !(coached && one?.id === userClubId) && 'tecnicoNovo',
    };
    const fact: HltvFact | undefined = Array.isArray(story.draw) ? { kind: 'PLACAR', clubIds: [one!.id, two!.id], score: story.draw, ranks: null, trophy: true }
      : deal ? { kind: 'NEGOCIO', playerId: first!.id, from: two!.id, to: one!.id, priceK: 0 }
      : story.draw ? { kind: 'SAIDA', playerIds: [first!.id], clubId: one!.id, to: 'LIVRE' } : undefined;
    return [{
      date: story.date, kind: story.kind, weight: weigh(story.clubs, story.weight), clubIds: story.clubs, ...(story.trust && { trust: story.trust }), ...(fact && { fact }),
      ...(first && { star: { nick: first.nick, clubId: homeOf.get(first.id)?.club.id ?? null } }),
      tale: {
        code: story.code, say: says(...story.say.map((line) => line.map((s) => spoken[s] ?? s))),
        w: {
          ...story.words, ...debut, ...numbered('nick', cast.slice(0, POOL.named).map((p) => p.nick)),
          ...(first && lines.includes('quem') && aboutPlayer(first)), ...(story.pool && { n: cast.length, ...numbered('rating', cast.slice(0, POOL.top).map(ratingOf)) }),
          ...(deal ? { to: one!.name, from: two!.name } : { ...numbered('club', teams.map((c) => c.name)), ...numbered('rank', teams.map((c) => c.vrsRank)) }),
          ...(Array.isArray(story.draw) && { score: scoreText(...story.draw) }),
          ...(lines.includes('proximoMajor') && { week: SEASON_CALENDAR.find((w) => w.tournaments.some((t) => t.kind === 'MAJOR'))!.week }),
        },
      },
    }];
  }

  const rumors = WORLD_RUMORS.flatMap(({ playerId, from, to }): OpeningStory[] => {
    const home = homeOf.get(playerId);
    const buyer = clubOf.get(to);
    return home?.club.id !== from || !buyer ? [] : [{
      kind: 'MERCADO', weight: weigh([to, from], isStar(home.player) ? 2 : 1), trust: 'BOATO', clubIds: [to, from], star: { nick: home.player.nick, clubId: from },
      fact: { kind: 'NEGOCIO', playerId, from, to, priceK: 0, rumor: true },
      tale: {
        code: 'BOATO', say: says(['motivoDEGRAU'], [whoLine(home.player)], ['semAcordo']),
        w: { ...aboutPlayer(home.player), to: buyer.name, from: home.club.name, toRank: buyer.vrsRank, fromRank: home.club.vrsRank },
      },
    }];
  });
  return [...WORLD_NEWS.flatMap(tell), ...rumors];
}
