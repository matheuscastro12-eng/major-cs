// O que aconteceu no CS até 24/12/2026, antes de qualquer carreira começar. O link de cada fato serve para conferir e nunca vai para a tela.
// São pessoas de verdade: só jogo, contrato e desempenho, e nenhuma fala. Quem monta a notícia é engine/hltv/opening.ts, com os números de cada carreira.
import type { HltvArticleKind } from '../engine/hltv/hltvEngine.ts';
import type { HltvTrust, TaleCode, TaleWords } from '../engine/hltv/tale.ts';

export interface WorldStory {
  /** Dia do fato: AAAA-MM-DD. */
  date: string;
  source: string;
  code: TaleCode;
  kind: HltvArticleKind;
  weight: 1 | 2 | 3;
  trust?: HltvTrust;
  /** O assunto primeiro. Em negócio, quem contratou e de quem. */
  clubs: string[];
  /** A chave de quem a notícia cita, com o dono da foto na frente. Ela só sai se todos estiverem num dos clubes dela ou, na chave "fa-", sem clube. */
  people?: string[];
  /** Lista de quem está sem clube: quem já assinou nesta carreira sai dela, e a notícia fica. */
  pool?: string[];
  /** Um parágrafo por linha. "quem" apresenta o primeiro nome, e "estreia" só entra quando o calendário já diz qual é. */
  say: string[][];
  /** Números e nomes que não estão no elenco. */
  words?: TaleWords;
  /** O desenho em cima do título: um placar, o negócio ou a saída. */
  draw?: [number, number] | 'NEGOCIO' | 'SAIDA';
}

const MAJOR = 'https://www.hltv.org/news/46243';
const TRACKER = 'https://www.hltv.org/news/46270/rostermania-tracker-winter-2026';
const VALVE = 'https://github.com/ValveSoftware/counter-strike_regional_standings/blob/main/live/2026/standings_global_2026_12_07.md';

/** Do fato mais antigo ao mais novo. */
export const WORLD_NEWS: readonly WorldStory[] = [
  {
    date: '2026-12-07', source: VALVE, code: 'NOME_NOVO', kind: 'EDITORIAL', weight: 1, clubs: ['3dmax', 'sharks'],
    say: [['nomesDesde'], ['abremEm']], words: { old: '3DMAX', old2: 'Sharks' },
  },
  {
    date: '2026-12-13', source: MAJOR, code: 'MELHOR_DO_MAJOR', kind: 'MVP', weight: 2, clubs: ['furia'], people: ['furia-molodoy'],
    say: [['premioDoMajor'], ['quem']],
  },
  {
    date: '2026-12-13', source: MAJOR, code: 'CAMPEA', kind: 'CIRCUITO', weight: 3, clubs: ['furia', 'navi'], people: ['furia-fallen'],
    say: [['primeiroMajor'], ['mapasDaFinal'], ['abremEm', 'proximoMajor']], draw: [3, 1],
  },
  {
    date: '2026-12-21', source: TRACKER, code: 'DESPEDIDA', kind: 'MERCADO', weight: 2, trust: 'OFICIAL', clubs: ['astralis'], people: ['fa-hooxi'],
    say: [['motivoLIVRE'], ['quem']], draw: 'SAIDA',
  },
  {
    date: '2026-12-24', source: TRACKER, code: 'SEM_CLUBE', kind: 'MERCADO', weight: 2, clubs: [],
    pool: ['fa-n1ssim', 'fa-snax', 'fa-moseyuh', 'fa-hooxi', 'fa-ksloks', 'fa-history', 'fa-keoz', 'fa-nut-nut', 'fa-spooke', 'fa-bodyy', 'fa-sixer'],
    say: [['livresPreco'], ['livresTopo', 'livresMais']],
  },
  {
    date: '2026-12-24', source: 'https://www.hltv.org/news/46306', code: 'TOP20', kind: 'EDITORIAL', weight: 2, clubs: ['furia'], people: ['furia-yekindar'],
    say: [['contagem'], ['quem', 'foiCampeao']], words: { place: 19 },
  },
  {
    date: '2026-12-24', source: 'https://www.hltv.org/news/46310/genone-overhaul-roster-with-ex3rcice-chucky-and-jackz-as-new-coach', code: 'REFORMA', kind: 'MERCADO', weight: 1, trust: 'OFICIAL',
    clubs: ['genone'], people: ['genone-ex3rcice', 'genone-chucky', 'fa-keoz', 'fa-sixer'], say: [['chegam', 'tecnicoNovo'], ['saem', 'noRanking']], words: { coach: 'JACKZ' },
  },
  {
    date: '2026-12-24', source: 'https://www.hltv.org/news/46309', code: 'TROCA_SECA', kind: 'MERCADO', weight: 2, trust: 'OFICIAL', clubs: ['legacy', '9z'],
    people: ['legacy-huasopeek', '9z-dav1deus', '9z-ivz'], say: [['vagaDesde'], ['quem'], ['estreia', 'repoe']], draw: 'NEGOCIO',
  },
];

/** Conversa que já corria no mercado: sem link, sem acordo e sem dia certo. Por isso sai como boato e sem data. */
export const WORLD_RUMORS: readonly { playerId: string; from: string; to: string }[] = [
  { playerId: 'faze-frozen', from: 'faze', to: 'falcons' },
  { playerId: 'mibr-insani', from: 'mibr', to: 'navi' },
  { playerId: 'faze-twistzz', from: 'faze', to: 'navi' },
];
