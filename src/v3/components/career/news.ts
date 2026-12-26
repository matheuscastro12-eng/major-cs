// O que entra nas notícias da Visão Geral. Sem JSX, para os testes lerem o mesmo que a tela.
import { chaptersOf, daysAgo, topicOf } from "../../engine/hltv/desk";
import type { Today } from "../../engine/hltv/desk";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";

const SHOWN = 5;
/** Do circuito, sempre cabe uma: o mundo anda junto. */
const OURS = 4;
/** Depois disso, a notícia do clube já é passado. */
const FRESH_DAYS = 21;

/** Uma por assunto: a do nosso clube que mais pesa na frente, as outras dele e o que o circuito tem de maior. Depois da primeira, da mais nova para a mais velha. */
export function careerNews(all: HltvArticle[], today: Today, clubId: string | null): HltvArticle[] {
  // Um dia custa mais de meio ponto: a provocação de hoje passa o jogo de sábado.
  const pull = (a: HltvArticle) => a.weight - daysAgo(a, today) * 0.6,
    // O nosso jogo já tem a matéria dele: o resumo do circuito contaria de novo.
    twice = (a: HltvArticle) => a.kind === "CIRCUITO" && !!clubId && a.clubIds.includes(clubId),
    seen = new Set<string>(),
    list = all.filter((a) => !twice(a) && !chaptersOf(all, a).after.length).sort((a, b) => pull(b) - pull(a)).filter((a) => {
      const topic = topicOf(a);
      return !seen.has(topic) && !!seen.add(topic);
    }),
    isOurs = (a: HltvArticle) => !!clubId && a.clubIds.includes(clubId) && daysAgo(a, today) <= FRESH_DAYS,
    ours = list.filter(isOurs).slice(0, OURS),
    [lead, ...rest] = [...ours, ...list.filter((a) => !isOurs(a)).slice(0, SHOWN - ours.length)];
  return lead ? [lead, ...rest.sort((a, b) => daysAgo(a, today) - daysAgo(b, today))] : [];
}
