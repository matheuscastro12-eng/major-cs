// O que entra nas notícias da Visão Geral. Sem JSX, para os testes lerem o mesmo que a tela.
import { chaptersOf, daysAgo, topicOf } from "../../engine/hltv/desk";
import type { Today } from "../../engine/hltv/desk";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";

const SHOWN = 5;
/** Do circuito, sempre cabe uma: o mundo anda junto. */
const OURS = 4;
/** Depois disso, a notícia do clube já é passado. */
const FRESH_DAYS = 21;

/** De quem são as notícias da frente (sem dizer, do clube) e quantas a lista mostra ao todo. */
export interface NewsPick { isOurs?: (a: HltvArticle) => boolean; shown?: (ours: number) => number }

/** Uma por assunto: a do nosso clube que mais pesa na frente, as outras dele e o que o circuito tem de maior. Depois da primeira, da mais nova para a mais velha. */
export function careerNews(all: HltvArticle[], today: Today, clubId: string | null, { isOurs: about = (a) => !!clubId && a.clubIds.includes(clubId), shown = () => SHOWN }: NewsPick = {}): HltvArticle[] {
  // Um dia custa mais de meio ponto: a provocação de hoje passa o jogo de sábado.
  const pull = (a: HltvArticle) => a.weight - daysAgo(a, today) * 0.6,
    // O nosso jogo já tem a matéria dele: o resumo do circuito contaria de novo.
    twice = (a: HltvArticle) => a.kind === "CIRCUITO" && !!clubId && a.clubIds.includes(clubId),
    seen = new Set<string>(),
    list = all.filter((a) => !twice(a) && !chaptersOf(all, a).after.length).sort((a, b) => pull(b) - pull(a)).filter((a) => {
      const topic = topicOf(a);
      return !seen.has(topic) && !!seen.add(topic);
    }),
    isOurs = (a: HltvArticle) => about(a) && daysAgo(a, today) <= FRESH_DAYS,
    ours = list.filter(isOurs).slice(0, OURS),
    [lead, ...rest] = [...ours, ...list.filter((a) => !isOurs(a)).slice(0, shown(ours.length) - ours.length)];
  return lead ? [lead, ...rest.sort((a, b) => daysAgo(a, today) - daysAgo(b, today))] : [];
}

/** Na carreira solo as notícias são do atleta: a história, a entrevista e os jogos dele, por qualquer clube. O lance de outro no jogo dele, não. */
export const aboutAthlete = (nick: string) => (a: HltvArticle): boolean => (a.star ? a.star.nick === nick : !!a.matchId || a.kind === "ENTREVISTA");
/** Do circuito, uma; sem nenhuma dele, duas. */
export const soloNews = (all: HltvArticle[], today: Today, clubId: string | null, nick: string): HltvArticle[] =>
  careerNews(all.filter((a) => !a.matchId || aboutAthlete(nick)(a)), today, clubId, { isOurs: aboutAthlete(nick), shown: (ours) => Math.max(2, ours + 1) });
