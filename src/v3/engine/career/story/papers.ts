// O que uma história do clube vira na imprensa: a frase dita na sala cheia, a provocação, o reencontro, a live que passou da hora.
// Só sai o que gente de fora veria ou ouviria. O que se falou a portas fechadas fica na caixa, ou vaza como boato.
import { publishArticle } from '../../hltv/hltvEngine.ts';
import { plainTitle, says } from '../../hltv/tale.ts';
import type { TaleCode } from '../../hltv/tale.ts';
import { getDiary } from '../diary.ts';
import { getUserClub } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import type { StoryArc } from './types.ts';

interface Paper {
  code: TaleCode;
  say: string[];
  weight?: 2;
  mood?: 'BOM' | 'RUIM';
  /** Quem falou: a frase da carta entra entre aspas. */
  quote?: true;
  /** Vale também para quem não respondeu: de fora, o silêncio parece a mesma coisa. */
  silent?: true;
  rumor?: true;
  /** Só com esta versão da cena. */
  only?: string;
}

/** A chave é o passo da história: a cena que abriu, a resposta dada ou o final. */
const PAPERS: Record<string, Paper> = {
  'TITULO.ABRE.CHORA': { code: 'H_CHORA', say: ['hTaca'], weight: 2, mood: 'BOM', quote: true },
  'TITULO.ABRE.ELENCO': { code: 'H_ELENCO', say: ['hTaca'], weight: 2, mood: 'BOM', quote: true },
  'TITULO.ABRE.CUTUCA': { code: 'H_CUTUCA', say: ['hTaca'], weight: 2, quote: true },
  'TITULO.ABRE.PROXIMA': { code: 'H_PROXIMA', say: ['hTaca'], weight: 2, mood: 'BOM', quote: true },
  'TITULO.fim.CALOU': { code: 'H_CALOU', say: ['hReencontro'], weight: 2, mood: 'BOM' },
  'TITULO.fim.PAGOU': { code: 'H_PAGOU', say: ['hReencontro'], weight: 2, mood: 'RUIM' },
  'QUEDA.ABRE.CULPA': { code: 'H_CULPA', say: ['hQueda'], weight: 2, mood: 'RUIM', quote: true },
  'QUEDA.ABRE.COBRA': { code: 'H_COBRA', say: ['hQueda'], weight: 2, mood: 'RUIM', quote: true },
  'QUEDA.ABRE.PACTO': { code: 'H_PACTO', say: ['hPrazo'], weight: 2, quote: true },
  'QUEDA.ABRE.SAI': { code: 'H_SAI', say: ['hQueda'], weight: 2, mood: 'RUIM', quote: true, silent: true },
  'QUEDA.VOLTA.CHORA': { code: 'H_VOLTA', say: ['hVolta'], weight: 2, mood: 'BOM', quote: true },
  'QUEDA.VOLTA.ELES': { code: 'H_VOLTA', say: ['hVolta'], weight: 2, mood: 'BOM', quote: true },
  'QUEDA.VOLTA.TRABALHO': { code: 'H_VOLTA', say: ['hVolta'], weight: 2, mood: 'BOM', quote: true, silent: true },
  'QUEDA.fim.NAO_VOLTOU': { code: 'H_NAO_VOLTOU', say: ['hNaoVoltou'], weight: 2, mood: 'RUIM' },
  'PROVOCA.ABRE': { code: 'H_PROVOCA', say: [], weight: 2, quote: true },
  'PROVOCA.ABRE.RESPONDE': { code: 'H_RESPONDE', say: [], weight: 2, quote: true },
  'PROVOCA.fim.CALOU': { code: 'H_CALOU', say: ['hReencontro'], weight: 2, mood: 'BOM' },
  'PROVOCA.fim.PAGOU': { code: 'H_PAGOU', say: ['hReencontro'], weight: 2, mood: 'RUIM' },
  'PROVOCA.fim.VINGOU': { code: 'H_CALOU', say: ['hReencontro'], weight: 2, mood: 'BOM' },
  'PROVOCA.fim.DE_NOVO': { code: 'H_PAGOU', say: ['hReencontro'], weight: 2, mood: 'RUIM' },
  'PROVOCA.fim.MEME': { code: 'H_MEME', say: ['hMeme'], mood: 'BOM' },
  'PROVOCA.fim.VIROU_MEME': { code: 'H_VIROU_MEME', say: ['hVirouMeme'], mood: 'RUIM' },
  'POST.ABRE': { code: 'H_POST', say: ['hPost'] },
  'POST.fim.VIRALIZOU': { code: 'H_VIRAL', say: ['hViral'], mood: 'BOM' },
  'POST.fim.PEGOU_MAL': { code: 'H_PEGOU_MAL', say: ['hPegouMal'], mood: 'RUIM' },
  'TORCIDA.ABRE.ABRE': { code: 'H_PORTAS', say: ['hTorcida'], mood: 'BOM' },
  'TORCIDA.ABRE.FOTO': { code: 'H_FOTO', say: ['hTorcida'] },
  'TORCIDA.ABRE.FECHA': { code: 'H_FECHADO', say: ['hTorcida'], mood: 'RUIM', silent: true },
  'VAZOU.ABRE': { code: 'H_VAZOU', say: ['hVazou'] },
  'MADRUGADA.ABRE': { code: 'H_LIVE', say: ['hLive'], only: 'LIVE' },
  'CONVITE.ABRE.VAI': { code: 'H_EVENTO', say: ['hCache'] },
  'CONVITE.ABRE.TODOS': { code: 'H_EVENTO_TODOS', say: ['hCache'] },
  'TRETA.fim.RACHOU': { code: 'H_CLIMA', say: ['hClima'], mood: 'RUIM', rumor: true },
  'CRISE.fim.RACHADO': { code: 'H_CLIMA', say: ['hClima'], mood: 'RUIM', rumor: true },
  'MANIA.ABRE.TODOS': { code: 'H_MANIA', say: ['hMania'] },
  'MOMENTO.ABRE.CAPA': { code: 'H_CAPA', say: ['hCapa'], mood: 'BOM' },
  'DESPEDIDA.ABRE.TURNE': { code: 'H_DESPEDIDA', say: ['hIdade'], weight: 2 },
  'DESPEDIDA.fim.PAROU': { code: 'H_APOSENTA', say: ['hIdade'], weight: 2 },
  'DESPEDIDA.fim.PAROU_CEDO': { code: 'H_APOSENTA', say: ['hIdade'], weight: 2 },
  'DESPEDIDA.fim.VIROU_COMISSAO': { code: 'H_APOSENTA', say: ['hIdade', 'hComissao'], weight: 2 },
};

/** Publica o passo, se ele é notícia. */
export function tellPaper(state: FmCareerState, arc: StoryArc, step: string, silent = false): FmCareerState {
  const paper = PAPERS[`${arc.kind}.${step}`];
  const { facts } = arc;
  if (!paper || (silent && !paper.silent) || (paper.only && facts.v !== paper.only)) return state;
  const us = getUserClub(state);
  const rivalSays = step === 'ABRE' && arc.kind === 'PROVOCA';
  const quote = paper.quote && !silent && `story.${arc.kind}.${step}${rivalSays ? `_${facts.v}` : ''}`;
  const nick = facts.rival ?? facts.nick;
  const { score, event, titles, age } = facts;
  const hltv = publishArticle(state.hltv, { season: state.season, week: state.week, day: getDiary(state).day }, {
    kind: 'ENTREVISTA', weight: paper.weight ?? 1, clubIds: [us.id, ...(facts.clubId ? [String(facts.clubId)] : [])],
    ...(nick && { star: { nick: String(nick), clubId: facts.rival ? String(facts.clubId) : us.id } }), ...(paper.rumor && { trust: 'BOATO' as const }),
    tale: {
      code: paper.code, say: says([quote && (rivalSays ? 'hDisseNick' : 'hDisse')], paper.say),
      w: { club: us.name, ...(facts.club && { rival: facts.club }), ...(nick && { nick }), ...Object.fromEntries(Object.entries({ score, event, titles, age }).filter(([, v]) => v !== undefined && v !== '')), ...(quote && { quote }) },
    },
  }, paper.mood);
  // O portal ainda mostra a mesma manchete, em todas as versões: repetir não é notícia.
  return state.hltv.articles.map(plainTitle).includes(plainTitle(hltv.articles[0])) ? state : { ...state, hltv };
}
