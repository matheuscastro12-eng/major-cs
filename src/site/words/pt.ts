import catalog from '../../v3/i18n/locales/pt-BR.ts'
import type { RegionId } from '../../v3/data/realTeams.ts'

/** "Semanas 3 e 4" no meio de uma frase. */
const lower = (text: string) => text[0].toLowerCase() + text.slice(1)
const list = (words: (string | number)[]) => (words.length < 2 ? String(words[0] ?? '') : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`)
const number = new Intl.NumberFormat('pt-BR')

/** Tudo o que as páginas do site dizem em português. Os outros idiomas têm as mesmas chaves, e o compilador cobra a que faltar. */
export const pt = {
  lang: 'pt-BR',
  /** O que o Google lê no hreflang: a página serve a todo o português. */
  hreflang: 'pt',
  og: 'pt_BR',
  name: 'Português',
  catalog: catalog as Record<string, string>,
  paths: { home: '/', career: '/carreira', teams: '/times', cups: '/campeonatos' },
  /** A região de quem lê: a lista de um campeonato mundial começa por ela. */
  near: 'BR/SA' as RegionId | null,

  // ─── Palavras ───
  list,
  lower,
  weeks: (weeks: number[]) => `${weeks.length > 1 ? 'Semanas' : 'Semana'} ${list(weeks)}`,
  count: (n: number) => number.format(n),
  money: (k: number) => (k >= 1000 ? `US$ ${number.format(k / 1000)} ${k < 2000 ? 'milhão' : 'milhões'}` : `US$ ${k} mil`),
  nth: (n: number) => `${n}º`,
  /** Meta da diretoria que muda só no número. */
  boardTop: (n: string) => `Atingir o top ${n} do VRS`,
  regions: {
    'BR/SA': { name: 'Brasil e América do Sul', from: 'do Brasil e da América do Sul' },
    EU: { name: 'Europa', from: 'da Europa' },
    CIS: { name: 'CIS', from: 'da CIS' },
    NA: { name: 'América do Norte', from: 'da América do Norte' },
    ASIA: { name: 'Ásia e Oceania', from: 'da Ásia e da Oceania' },
  } as Record<RegionId, { name: string; from: string }>,

  // ─── Moldura ───
  nav: { career: 'Carreira', teams: 'Times', cups: 'Campeonatos', play: 'Jogar', trail: 'Você está em', pages: 'Páginas', languages: 'Idiomas' },
  independent: 'Road to Major é um jogo independente, sem vínculo com a Valve, a HLTV, os organizadores, os clubes ou os jogadores citados. Ranking, elencos e calendário são os do jogo.',
  free: 'Abre no navegador, sem instalar. Os 5 primeiros campeonatos são grátis e não pedem conta.',

  // ─── Clube ───
  club: {
    title: (name: string) => `${name}: elenco de CS2 e campeonatos · Road to Major`,
    description: (name: string, rank: number, known: string[]) => `Comande ${name} no Road to Major, manager de CS2 no navegador. ${rank}º no ranking do jogo, com ${list(known)}. 5 campeonatos grátis.`,
    intro: (name: string, rank: number, clubs: number, goal: string) => `${name} começa a carreira em ${rank}º entre os ${clubs} clubes do jogo. O que a diretoria pede: ${goal}.`,
    play: (name: string) => `Assumir ${name}`,
    journey: (href: string) => `Também dá para começar pela <a href="${href}">Jornada Brasil</a>, só com clubes daqui e com o Major como destino.`,
    figures: { rank: 'no ranking do jogo', points: 'pontos no ranking', cups: 'campeonatos na 1ª temporada' },
    squad: 'Elenco',
    coach: 'Técnico',
    squadNote: 'Os cinco titulares do começo do jogo. Você pode trocar, vender e contratar.',
    invented: (n: number) => `${n > 1 ? 'Há jogadores inventados' : 'Há um jogador inventado'} para o jogo nesta lista.`,
    season: 'Primeira temporada',
    inMajors: (name: string, majors: number, more: number) => `Com a posição do começo, ${name} entra nos ${majors} Majors do ano${more > 0 ? ` e em mais ${more} ${more > 1 ? 'eventos' : 'evento'} Tier 1` : ''}.`,
    outOfMajors: (name: string, field: number, missing: number) => `${name} começa fora do Major: os convites vão para os ${field} primeiros do ranking, e faltam ${missing} ${missing > 1 ? 'posições' : 'posição'}.`,
    seasonNote: 'Este é o calendário que o jogo marca no começo. Ele muda com o ranking, e você pode escolher outro evento ou treinar em casa.',
    titles: (n: number) => (n > 1 ? `${n} Majors na história` : 'Um Major na história'),
    as: (name: string) => `, como ${name}`,
    titlesNote: 'Títulos conquistados antes de a sua carreira começar.',
    near: 'Perto no ranking',
    all: (from: string) => `Ver todos os clubes ${from}`,
  },

  // ─── Campeonato ───
  cup: {
    online: 'online',
    onlineName: 'Online',
    lan: 'Presencial',
    at: (cities: string[]) => `em ${list(cities)}`,
    title: (name: string) => `${name}: formato, sede e clubes · Road to Major`,
    description: (name: string, tier: number, where: string, teams: number, when: string) => `${name} no Road to Major, manager de CS2 no navegador: Tier ${tier}, ${where}, ${teams} equipes, ${when}. Veja o formato e quem entra.`,
    perSeason: (n: number) => `${n} edições por temporada`,
    editions: (n: number) => `${n} edições`,
    once: (weeks: number[], season: number) => `Um evento por temporada, na${weeks.length > 1 ? 's' : ''} ${weeks.length > 1 ? 'semanas' : 'semana'} ${list(weeks)} de ${season}`,
    figures: { teams: 'equipes', prize: 'em prêmios', prizeEach: 'em prêmios por edição', crowd: 'pessoas na arena', crowdMax: 'pessoas na maior arena' },
    format: 'Formato',
    entry: 'Quem entra',
    major: (field: number, cut: number) => `<p>Entram os ${field} primeiros do ranking. A lista fecha no fim da semana ${cut}, e nenhum qualificatório dá vaga.</p>
<p>Os oito primeiros da lista entram direto na fase 3, os oito seguintes na fase 2, e os outros 16 começam na fase 1.</p>`,
    tier1: (max: number) => `Entram os ${max} primeiros do ranking.`,
    tier1Rivals: (closed: string) => `O campeão do ${closed} só ganha vaga aqui se já entrar pelo ranking nos outros eventos Tier 1.`,
    tier1Path: (closed: string) => `Fora dessa faixa, o caminho é ganhar o ${closed}: o campeão leva vaga no próximo evento Tier 1 que o ranking dele não abre.`,
    tier2: (min: number, max: number) => `Entram clubes do ${min}º ao ${max}º lugar do ranking`,
    tier3: (from: string[], min: number) => `Entram clubes ${from.length ? list(from) : 'de qualquer região'}, do ${min}º lugar para baixo`,
    spots: (teams: number, ownRegion: boolean) => `São ${teams} vagas, e o jogo chama quem está perto de você no ranking${ownRegion ? ', a começar pela sua região' : ''}.`,
    closedPrize: (open: string) => `O campeão ganha vaga no próximo evento Tier 1 que o ranking dele não abre. O vice do ${open} também joga este qualificatório.`,
    openPrize: (closed: string) => `O campeão ganha vaga no próximo evento Tier 2 que o ranking dele não abre. O vice vai ao próximo ${closed}.`,
    tier2Path: (open: string) => `Quem está abaixo disso pode chegar aqui ganhando o ${open}.`,
    calendar: 'No calendário',
    calendarNote: (weeks: number, href: string) => `A temporada tem ${weeks} semanas. <a href="${href}">Ver o calendário inteiro</a>.`,
    venue: (n: number): string => (n > 1 ? 'Sedes' : 'Sede'),
    clubs: 'Clubes que podem entrar',
    clubsNear: 'Clubes do Brasil e da América do Sul que podem entrar',
    clubsNote: 'Pelo ranking do começo do jogo.',
    clubsWorld: (n: number, href: string) => `Contando as outras regiões, são ${n}: <a href="${href}">veja todos os clubes</a>.`,
    clubsPick: 'Escolha um para ver o elenco e a temporada dele.',
    playThis: 'Jogue este campeonato',
    others: (tier: number) => `Outros campeonatos Tier ${tier}`,
  },
  start: 'Começar a Carreira',

  // ─── Listas ───
  teams: {
    title: 'Times de CS2 para comandar na Carreira · Road to Major',
    description: (n: number) => `Os ${n} clubes de CS2 do Road to Major, por região e posição no ranking. Veja o elenco de cada um e experimente a demo grátis no navegador.`,
    h1: (n: number) => `${n} times para comandar`,
    intro: 'Todos podem ser seus na Carreira, do líder ao último do ranking. Abra um para ver o elenco, a meta da diretoria e a primeira temporada.',
    play: 'Escolher meu clube',
    note: 'O número é a posição no ranking do começo do jogo. Também dá para fundar a sua organização ou reerguer uma que parou.',
  },
  cups: {
    title: 'Campeonatos de CS2: calendário e formatos · Road to Major',
    description: (n: number, majors: number, weeks: number) => `Os ${n} campeonatos da Carreira do Road to Major, manager de CS2 no navegador: ${majors} Majors, sedes, formatos, prêmios e o calendário das ${weeks} semanas.`,
    h1: 'O caminho até o Major',
    intro: (weeks: number) => `Uma temporada da Carreira tem ${weeks} semanas. O ranking abre os campeonatos, e o topo dele leva ao Major.`,
    figures: { majors: 'Majors por temporada', cups: 'campeonatos', weeks: 'semanas' },
    tiers: {
      1: 'A elite: arena cheia, os maiores prêmios e os Majors.',
      2: 'O degrau do meio, para clubes do 8º ao 36º lugar.',
      3: 'A base do circuito, quase toda online e dividida por região.',
    },
    weekly: 'Semana a semana',
    pause: 'Pausa dos jogadores',
    pauseNote: 'Ninguém joga nesta semana.',
    final: ' (final)',
    cut: (field: number) => `No fim desta semana, o ranking fecha os ${field} convites do Major.`,
    enter: 'Entre no circuito',
  },

  // ─── Carreira ───
  career: {
    title: 'Modo Carreira: seja o técnico de um clube de CS2 · Road to Major',
    description: (n: number) => `Escolha um dos ${n} clubes, treine, contrate, faça o veto e chegue ao Major. Manager de CS2 no navegador, com 5 campeonatos grátis.`,
    kicker: 'Modo Carreira',
    h1: 'Comande um clube de CS2',
    intro: 'Você é o técnico: escolhe os cinco, prepara a semana, faz o veto e responde pela campanha. O destino é o Major.',
    play: 'Jogar a Carreira',
    figures: { clubs: 'clubes para escolher', weeks: 'semanas por temporada', majors: 'Majors por ano' },
    where: 'Escolha por onde começar',
    circuit: 'Um clube do circuito',
    circuitText: (last: number, href: string) => `Do primeiro ao ${last}º do ranking, cada um com o seu elenco, o seu caixa e a sua cobrança. <a href="${href}">Ver os times</a>.`,
    journey: 'Jornada Brasil',
    journeyText: (steps: number, first: string, last: string, href: string) => `Só clubes da América do Sul fora da elite, com ${steps} passos: o primeiro é ${first}, e o último, ${last}. <a href="${href}">Abrir a Jornada</a>.`,
    own: 'A sua organização',
    ownText: 'Funde um clube do zero, com nome e cores seus, ou reerga uma organização que parou de jogar.',
    week: 'O que você decide na semana',
    weekItems: [
      ['Tática e treino', 'As jogadas de cada mapa e o que o time ensaia até o dia do jogo.'],
      ['Sala de demo', 'O estudo do próximo adversário: como ele joga e o que costuma repetir.'],
      ['Vestiário', 'A moral e a química dos cinco.'],
      ['Mercado', 'Compra, venda, empréstimo e renovação de contrato.'],
      ['Olheiros', 'Gente nova, antes de os outros clubes chegarem.'],
      ['Academia', 'Os jovens da base, até a vaga no time principal.'],
      ['Diretoria', 'A meta do ano, o caixa e a confiança no seu trabalho.'],
    ] as [name: string, text: string][],
    day: 'O dia do jogo',
    dayText: (maps: number) => `Você faz o veto entre ${maps} mapas ou deixa com o assistente, monta o plano dos dois lados e acompanha a partida em 3D ou no radar.`,
    season: 'A temporada',
    seasonText: (field: number, majors: string[]) => `Ganhar rende pontos no ranking, e o ranking abre campeonatos maiores. Os ${field} primeiros são convidados para cada Major: ${list(majors)}. Quem está fora sobe pela base ou por um qualificatório.`,
    allCups: (n: number) => `Ver os ${n} campeonatos e o calendário`,
    free: 'Grátis para começar',
    freeText: 'Os 5 primeiros campeonatos são grátis e sem conta, e a carreira fica salva no seu navegador. Depois deles, o jogo pede a conta vitalícia: um pagamento só, sem mensalidade, com até cinco carreiras salvas, save na nuvem, cores do seu clube e a história completa da carreira. Ele avisa antes, e a sua carreira continua guardada.',
    terms: 'Ler os termos',
    clubs: 'Clubes daqui',
    clubsNote: 'Os mais bem colocados do Brasil e da América do Sul no começo do jogo.',
    allClubs: (n: number) => `Ver os ${n} times`,
  },

  /** A capa em português é o próprio jogo, em `/`. Os outros idiomas têm uma página. */
  home: null as Home | null,
}

export interface Home {
  title: string
  description: (clubs: number) => string
  kicker: string
  h1: string
  intro: (clubs: number) => string
  play: string
  figures: { clubs: string; cups: string; price: string; free: string }
  how: string
  steps: [name: string, text: string][]
  ranking: string
  rankingNote: string
  majors: string
  majorsText: (field: number) => string
  questions: string
  /** Perguntas de quem ainda não jogou. */
  faq: [question: string, answer: string][]
  /** Para o bloco de dados do Google. */
  about: string
  offer: string
}
export type Words = typeof pt
