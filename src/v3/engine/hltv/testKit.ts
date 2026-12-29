// Só para testes: uma carreira solo em que o atleta joga partida oficial, e o que ficou em português num texto traduzido.
import { shortText, storyText } from '../../components/portal/tale.ts';
import { td } from '../../i18n';
import type { Locale } from '../../i18n';
import type { HltvArticle } from './hltvEngine.ts';
import { advanceSoloWeek, createSoloCareer, getSoloSquadStatus, respondSoloOffer, simulateSoloMatch } from '../solo/soloCareer.ts';
import type { SoloCareerState } from '../solo/soloCareer.ts';

/** O save de cada semana. Quem chama e quem é titular depende da lista de clubes: vale a primeira semente que chega lá, no menor clube que chamou. */
export function soloAsStarter(weeks: number): SoloCareerState[] {
  for (let seed = 1; seed <= 20; seed++) {
    const saves = [createSoloCareer({ nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed })];
    while (saves.length < weeks) {
      let s = saves[saves.length - 1];
      const rankOf = (clubId: string) => s.clubs.find((c) => c.id === clubId)?.vrsRank ?? 0;
      const [offer] = s.contract ? [] : [...s.offers].sort((a, b) => rankOf(b.clubId) - rankOf(a.clubId));
      if (offer) s = respondSoloOffer(s, offer.id, 'ACEITAR');
      saves.push(advanceSoloWeek(simulateSoloMatch(s)));
    }
    if (saves.some((s) => getSoloSquadStatus(s) === 'TITULAR')) return saves;
  }
  throw new Error('nenhuma semente chegou a titular');
}

/** O que o save guarda escrito, em português. A notícia que guarda o fato só tem aqui os comentários. */
export const textsOf = (a: HltvArticle): string[] => [a.headline, a.lead, ...(a.paragraphs ?? []), ...a.comments.map((c) => c.text)].filter((x): x is string => !!x);
/** O título como a pessoa lê, no idioma de agora. */
export const titleOf = (a: HltvArticle): string => storyText(a).headline;
/** Título, linha de apoio, parágrafos e notas como a pessoa lê, no idioma de agora. */
export const linesOf = (a: HltvArticle): string[] => {
  const { headline, lead, paragraphs } = storyText(a);
  return [headline, lead, ...paragraphs, ...(a.shorts ?? []).map((n) => shortText(a, n))];
};

/** Em espanhol estas ficam iguais. */
const SAME: Partial<Record<Locale, string[]>> = { es: ['Otávio Prado, agente', 'Página 1.'] };
/** Palavra que só o português tem entre estes idiomas: se aparece, uma frase foi traduzida pela metade. */
const LEFTOVER = /(?<![\p{L}])(para|pelo|pela|contra|não|você|uma|dos|com|foi|mais|sem|meses|quem|seu|torcida|jogos?|camisas?|taças?)(?![\p{L}])/iu;
/** Em turco, "para" é dinheiro. */
const leftover = (text: string, code: Locale): boolean => LEFTOVER.test(code === 'tr' ? text.replace(/(?<!\p{L})para(?!\p{L})/giu, '') : text);
/** O que o idioma de agora deixou em português, inteiro ou pela metade. */
export const untranslated = (texts: Iterable<string>, code: Locale): string[] => [...new Set(texts)].filter((x) => {
  const said = td(x);
  return (said === x && !SAME[code]?.includes(x)) || (code !== 'es' && code !== 'fr' && leftover(said, code));
});
/** Das notícias que guardam o fato: frase que faltou, nome que ficou entre chaves, ponto dobrado ou palavra em português. */
export const unsaid = (articles: Iterable<HltvArticle>, code: Locale): string[] => [...articles].filter((a) => a.tale).flatMap(linesOf)
  .filter((x) => !x.trim() || /[{}]|^ | $| {2}|(?<!\.)\.\.(?!\.)/.test(x) || (!['pt-BR', 'pt-PT', 'es', 'fr'].includes(code) && leftover(x, code)));
