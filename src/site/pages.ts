import { ACTIVE_DUTY_MAPS } from '../v3/data/maps.ts'
import { realMajorsOf } from '../v3/data/majors.ts'
import type { RealClub } from '../v3/data/realTeams.ts'
import { BRAZIL_JOURNEY_MILESTONES, MAJOR_FIELD, SEASON_CALENDAR, SEASON_WEEKS, stageArt, VENUE_THEMES } from '../v3/data/tournaments.ts'
import type { Tournament } from '../v3/data/tournaments.ts'
import ptBR from '../v3/i18n/locales/pt-BR.ts'
import { esc, link } from './layout.ts'
import type { SitePage } from './layout.ts'
import {
  CLUBS, clubPath, count, country, crest, CUPS, cupOf, entrants, isInvented, isSecondWeek, list, money, placeOf, regionOf, REGIONS, ROLE, seasonOf, startersOf, weeksText,
} from './world.ts'
import type { Cup } from './world.ts'

/** Os endereços do jogo que estas páginas abrem (fmRoutes.ts, `pickHref`). */
export const PLAY = '/#carreira'
export const playWith = (club: RealClub) => `/#carreira/novo/${encodeURIComponent(club.id)}`
export const playBrazil = (club: RealClub) => `/#carreira/brasil/${encodeURIComponent(club.id)}`

const FREE = 'Abre no navegador, sem instalar. Os 3 primeiros campeonatos são grátis e não pedem conta.'
const majors = CUPS.filter((c) => c.first.kind === 'MAJOR')
const cupBy = (series: string) => CUPS.find((c) => c.series === series)!

// ─── Peças ───────────────────────────────────────────────────────────────────

const figures = (items: [value: string, label: string][]) =>
  `<dl class="figures">${items.map(([value, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`
const play = (href: string, text: string) => `<p class="go"><a class="action" href="${href}">${esc(text)}</a></p>\n<p class="note">${FREE}</p>`
const section = (title: string, body: string, { id = '', note = '' } = {}) =>
  `<section${id && ` id="${id}"`}>\n<h2>${esc(title)}</h2>\n${note && `<p class="note">${note}</p>\n`}${body}\n</section>`
const clubRows = (clubs: RealClub[]) =>
  `<ul class="clubs">\n${clubs.map((c) => `<li><a href="${clubPath(c)}"><b>${c.vrsRank}</b>${crest(c)}<span>${esc(c.name)}</span></a></li>`).join('\n')}\n</ul>`
/** Uma linha de campeonato: quando, qual, onde. */
const cupRow = (when: string, cup: Cup, name: string, detail: string) =>
  `<li><span class="when">${when}</span><a href="${cup.path}">${esc(name)}</a><span class="where">${esc(detail)}</span></li>`
const detailOf = (t: Tournament) => `Tier ${t.tier} · ${placeOf(t)}`

// ─── Clube ───────────────────────────────────────────────────────────────────

const lower = (text: string) => text[0].toLowerCase() + text.slice(1)

function clubPage(club: RealClub): SitePage {
  const { name, vrsRank: rank } = club, starters = startersOf(club), season = seasonOf(club), region = regionOf(club.region)
  const invented = starters.filter(isInvented).length, titles = realMajorsOf(club)
  const at = CLUBS.indexOf(club), from = Math.max(0, Math.min(at - 3, CLUBS.length - 7)), near = CLUBS.slice(from, from + 7).filter((c) => c !== club)
  const known = starters.filter((p) => !isInvented(p)).slice(0, 3).map((p) => p.nick)
  const majorRun = season.filter(({ t }) => t.kind === 'MAJOR').length
  const top = season.filter(({ t }) => t.tier === 1).length
  const journey = club.region === 'BR/SA' && club.tier > 1
  const calendar = majorRun
    ? `Com a posição do começo, ${esc(name)} entra nos ${majorRun} Majors do ano${top > majorRun ? ` e em mais ${top - majorRun} ${top - majorRun > 1 ? 'eventos' : 'evento'} Tier 1` : ''}.`
    : `${esc(name)} começa fora do Major: os convites vão para os ${MAJOR_FIELD} primeiros do ranking, e faltam ${rank - MAJOR_FIELD} ${rank - MAJOR_FIELD > 1 ? 'posições' : 'posição'}.`
  return {
    path: clubPath(club),
    title: `${name}: elenco de CS2 e campeonatos · Road to Major`,
    description: `Comande ${name} no Road to Major, manager de CS2 no navegador. ${rank}º no ranking do jogo, com ${list(known)}. 3 campeonatos grátis.`,
    crumbs: [{ name: 'Times', path: '/times' }, { name, path: clubPath(club) }],
    body: `<div class="lead">
<div>
<div class="club">${crest(club, false)}<div><p class="kicker">${esc(`${country(club.country)} · Tier ${club.tier}`)}</p><h1>${esc(name)}</h1></div></div>
<p class="intro">${esc(name)} começa a carreira em ${rank}º entre os ${CLUBS.length} clubes do jogo. O que a diretoria pede: ${esc(lower(club.boardExpectation))}.</p>
${play(playWith(club), `Assumir ${name}`)}
${journey ? `<p class="note">Também dá para começar pela <a href="${playBrazil(club)}">Jornada Brasil</a>, só com clubes daqui e com o Major como destino.</p>` : ''}
</div>
${figures([[`${rank}º`, 'no ranking do jogo'], [count(club.vrsPoints), 'pontos no ranking'], [String(season.length), 'campeonatos na 1ª temporada']])}
</div>
<div class="cols">
${section('Elenco', `<ul class="squad">\n${starters.map((p) => `<li><b>${esc(p.nick)}</b><span>${ROLE[p.role]}</span></li>`).join('\n')}\n${club.coach ? `<li><b>${esc(club.coach)}</b><span>Técnico</span></li>\n` : ''}</ul>`,
      { note: `Os cinco titulares do começo do jogo. Você pode trocar, vender e contratar.${invented ? ` ${invented > 1 ? 'Há jogadores inventados' : 'Há um jogador inventado'} para o jogo nesta lista.` : ''}` })}
${section('Primeira temporada', `<ol class="cups">\n${season.map(({ weeks, t }) => cupRow(weeksText(weeks), cupOf(t), t.name, detailOf(t))).join('\n')}\n</ol>`,
      { note: `${calendar} Este é o calendário que o jogo marca no começo. Ele muda com o ranking, e você pode escolher outro evento ou treinar em casa.` })}
</div>
${titles.length ? section(titles.length > 1 ? `${titles.length} Majors na história` : 'Um Major na história', `<ul class="squad wide">\n${titles.map((m) => `<li><b>${esc(m.event)}</b><span>${m.year}${m.as ? `, como ${esc(m.as)}` : ''}</span></li>`).join('\n')}\n</ul>`, { note: 'Títulos conquistados antes de a sua carreira começar.' }) : ''}
${section('Perto no ranking', `${clubRows(near)}\n<p class="more"><a href="/times#${region.anchor}">Ver todos os clubes ${region.from}</a></p>`)}`,
  }
}

// ─── Campeonato ──────────────────────────────────────────────────────────────

const formatOf = (t: Tournament) => ptBR[`cup.format.${t.format!}`]
/** O texto do formato começa pelo número de equipes. */
export const teamsOf = (t: Tournament) => parseInt(formatOf(t))

/** Quem entra, pela regra de convite do jogo (competition.ts e spots.ts). */
function entryText({ first: t, series }: Cup): string {
  const open = cupBy('open-qualifier'), closed = cupBy('closed-qualifier')
  if (t.kind === 'MAJOR') {
    const cut = SEASON_CALENDAR.find((w) => w.cutFor === t.majorCycle)!.week
    return `<p>Entram os ${MAJOR_FIELD} primeiros do ranking. A lista fecha no fim da semana ${cut}, e nenhum qualificatório dá vaga.</p>
<p>Os oito primeiros da lista entram direto na fase 3, os oito seguintes na fase 2, e os outros 16 começam na fase 1.</p>`
  }
  if (t.tier === 1) return `<p>Entram os ${t.maxVrsRank} primeiros do ranking.</p>
<p>${series === 'blast-rivals-copenhagen' ? `O campeão do ${link(closed.path, closed.name)} só ganha vaga aqui se já entrar pelo ranking nos outros eventos Tier 1.` : `Fora dessa faixa, o caminho é ganhar o ${link(closed.path, closed.name)}: o campeão leva vaga no próximo evento Tier 1 que o ranking dele não abre.`}</p>`
  const range = t.tier === 2 ? `Entram clubes do ${t.minVrsRank}º ao ${t.maxVrsRank}º lugar do ranking` : `Entram clubes ${t.regions.length ? list(t.regions.map((r) => regionOf(r).from)) : 'de qualquer região'}, do ${t.minVrsRank}º lugar para baixo`
  const rivals = `São ${teamsOf(t)} vagas, e o jogo chama quem está perto de você no ranking${t.tier === 3 && !t.regions.length ? ', a começar pela sua região' : ''}.`
  const prize = series === closed.series ? `<p>O campeão ganha vaga no próximo evento Tier 1 que o ranking dele não abre. O vice do ${link(open.path, open.name)} também joga este qualificatório.</p>`
    : series === open.series ? `<p>O campeão ganha vaga no próximo evento Tier 2 que o ranking dele não abre. O vice vai ao próximo ${link(closed.path, closed.name)}.</p>`
      : t.tier === 2 ? `<p>Quem está abaixo disso pode chegar aqui ganhando o ${link(open.path, open.name)}.</p>` : ''
  return `<p>${range}. ${rivals}</p>\n${prize}`
}

function cupPage(cup: Cup): SitePage {
  const { first: t, name, editions } = cup, teams = teamsOf(t), cities = [...new Set(editions.map((e) => placeOf(e.t)))], online = t.venue === 'bootcamp'
  const venues = [...new Set(editions.map((e) => e.t.venue))].filter((v) => v !== 'bootcamp').map((v) => VENUE_THEMES[v])
  const allowed = entrants(cup), world = t.tier === 3 && !t.regions.length, shown = world ? allowed.filter((c) => c.region === 'BR/SA') : allowed
  const others = CUPS.filter((c) => c !== cup && c.first.tier === t.tier), stage = !online && t.crowdSize >= 1000
  const weeks = editions.flatMap((e) => e.weeks), once = editions.length === 1
  const crowd = Math.max(...editions.map((e) => e.t.crowdSize))
  const where = online ? 'online' : `em ${list(cities)}`
  const when = once ? weeksText(weeks).toLowerCase() : `${editions.length} edições por temporada`
  return {
    path: cup.path,
    title: `${name}: formato, sede e clubes · Road to Major`,
    description: `${name} no Road to Major, manager de CS2 no navegador: Tier ${t.tier}, ${where}, ${teams} equipes, ${when}. Veja o formato e quem entra.`,
    crumbs: [{ name: 'Campeonatos', path: '/campeonatos' }, { name, path: cup.path }],
    ...(stage && { art: { wide: `/art/arena/${stageArt(t.venue)}.webp`, tall: `/art/arena/${stageArt(t.venue)}-tall.webp` } }),
    body: `<div class="lead">
<div>
<p class="kicker">Tier ${t.tier} · ${online ? 'Online' : 'Presencial'}</p>
<h1>${esc(name)}</h1>
<p class="intro">${once ? `Um evento por temporada, na${weeks.length > 1 ? 's' : ''} ${weeksText(weeks).toLowerCase()} de ${SEASON_WEEKS}` : `${editions.length} edições por temporada`}, ${where}.</p>
</div>
${figures([[String(teams), 'equipes'], [money(t.prizePoolK), once ? 'em prêmios' : 'em prêmios por edição'], ...(crowd ? [[count(crowd), venues.length > 1 ? 'pessoas na maior arena' : 'pessoas na arena'] as [string, string]] : [])])}
</div>
<div class="cols">
<div>
${section('Formato', `<p>${esc(formatOf(t))}</p>`)}
${section('Quem entra', entryText(cup))}
</div>
<div>
${section('No calendário', `<ol class="cups">\n${editions.map((e) => `<li><span class="when">${weeksText(e.weeks)}</span><b>${esc(e.name)}</b><span class="where">${esc(placeOf(e.t))}</span></li>`).join('\n')}\n</ol>`,
      { note: `A temporada tem ${SEASON_WEEKS} semanas. <a href="/campeonatos#calendario">Ver o calendário inteiro</a>.` })}
${venues.length ? section(venues.length > 1 ? 'Sedes' : 'Sede', venues.map((v) => `<p><b>${esc(v.arena)}, ${esc(v.city)}.</b> ${esc(v.atmosphere)}</p>`).join('\n')) : ''}
</div>
</div>
${section(world ? 'Clubes do Brasil e da América do Sul que podem entrar' : 'Clubes que podem entrar', clubRows(shown),
      { note: `Pelo ranking do começo do jogo.${world ? ` Contando as outras regiões, são ${allowed.length}: <a href="/times">veja todos os clubes</a>.` : ' Escolha um para ver o elenco e a temporada dele.'}` })}
${section('Jogue este campeonato', play(PLAY, 'Começar a Carreira'))}
${section(`Outros campeonatos Tier ${t.tier}`, `<p class="links">${others.map((c) => link(c.path, c.name)).join('')}</p>`)}`,
  }
}

// ─── Listas ──────────────────────────────────────────────────────────────────

const timesPage = (): SitePage => ({
  path: '/times',
  title: 'Times de CS2 para comandar na Carreira · Road to Major',
  description: `Os ${CLUBS.length} clubes de CS2 do Road to Major, por região e posição no ranking. Veja o elenco de cada um e comece a carreira grátis no navegador.`,
  crumbs: [{ name: 'Times', path: '/times' }],
  body: `<div class="lead">
<div>
<h1>${CLUBS.length} times para comandar</h1>
<p class="intro">Todos podem ser seus na Carreira, do líder ao último do ranking. Abra um para ver o elenco, a meta da diretoria e a primeira temporada.</p>
${play(PLAY, 'Escolher meu clube')}
</div>
${figures(REGIONS.map((r) => [String(CLUBS.filter((c) => c.region === r.id).length), r.name]))}
</div>
${REGIONS.map((r) => section(r.name, clubRows(CLUBS.filter((c) => c.region === r.id)), { id: r.anchor })).join('\n')}
<p class="note">O número é a posição no ranking do começo do jogo. Também dá para fundar a sua organização ou reerguer uma que parou.</p>`,
})

const TIERS = {
  1: 'A elite: arena cheia, os maiores prêmios e os Majors.',
  2: 'O degrau do meio, para clubes do 8º ao 36º lugar.',
  3: 'A base do circuito, quase toda online e dividida por região.',
} as const

const cupsPage = (): SitePage => ({
  path: '/campeonatos',
  title: 'Campeonatos de CS2: calendário e formatos · Road to Major',
  description: `Os ${CUPS.length} campeonatos da Carreira do Road to Major, manager de CS2 no navegador: ${majors.length} Majors, sedes, formatos, prêmios e o calendário das ${SEASON_WEEKS} semanas.`,
  crumbs: [{ name: 'Campeonatos', path: '/campeonatos' }],
  art: { wide: '/art/arena/budapest.webp', tall: '/art/arena/budapest-tall.webp' },
  body: `<div class="lead">
<div>
<h1>O caminho até o Major</h1>
<p class="intro">Uma temporada da Carreira tem ${SEASON_WEEKS} semanas. O ranking abre os campeonatos, e o topo dele leva ao Major.</p>
</div>
${figures([[String(majors.length), 'Majors por temporada'], [String(CUPS.length), 'campeonatos'], [String(SEASON_WEEKS), 'semanas']])}
</div>
${([1, 2, 3] as const).map((tier) => section(`Tier ${tier}`, `<ol class="cups grid">\n${CUPS.filter((c) => c.first.tier === tier).map((c) => cupRow(c.editions.length > 1 ? `${c.editions.length} edições` : weeksText(c.editions[0].weeks), c, c.name, `${list([...new Set(c.editions.map((e) => placeOf(e.t)))])} · ${money(c.first.prizePoolK)}`)).join('\n')}\n</ol>`, { note: TIERS[tier] })).join('\n')}
${section('Semana a semana', `<ol class="weeks">\n${SEASON_CALENDAR.map(({ week, label, tournaments, cutFor }) => {
    const games = tournaments.filter((t) => t.kind !== 'PAUSA')
    return `<li><b class="n">${week}</b><div><h3>${esc(games.length ? label : 'Pausa dos jogadores')}</h3>${games.length ? `<p>${games.map((t) => link(cupOf(t).path, t.name + (isSecondWeek(t) ? ' (final)' : ''))).join('')}</p>` : '<p>Ninguém joga nesta semana.</p>'}${cutFor ? `<p class="note">No fim desta semana, o ranking fecha os ${MAJOR_FIELD} convites do Major.</p>` : ''}</div></li>`
  }).join('\n')}\n</ol>`, { id: 'calendario' })}
${section('Entre no circuito', play(PLAY, 'Começar a Carreira'))}`,
})

// ─── Carreira ────────────────────────────────────────────────────────────────

const WEEK: [name: string, text: string][] = [
  ['Tática e treino', 'As jogadas de cada mapa e o que o time ensaia até o dia do jogo.'],
  ['Sala de demo', 'O estudo do próximo adversário: como ele joga e o que costuma repetir.'],
  ['Vestiário', 'A moral e a química dos cinco.'],
  ['Mercado', 'Compra, venda, empréstimo e renovação de contrato.'],
  ['Olheiros', 'Gente nova, antes de os outros clubes chegarem.'],
  ['Academia', 'Os jovens da base, até a vaga no time principal.'],
  ['Diretoria', 'A meta do ano, o caixa e a confiança no seu trabalho.'],
]

function careerPage(): SitePage {
  const ours = CLUBS.filter((c) => c.region === 'BR/SA').slice(0, 12)
  return {
    path: '/carreira',
    title: 'Modo Carreira: seja o técnico de um clube de CS2 · Road to Major',
    description: `Escolha um dos ${CLUBS.length} clubes, treine, contrate, faça o veto e chegue ao Major. Manager de CS2 no navegador, com 3 campeonatos grátis.`,
    crumbs: [{ name: 'Carreira', path: '/carreira' }],
    art: { wide: '/art/mode-manager.webp' },
    body: `<div class="lead">
<div>
<p class="kicker">Modo Carreira</p>
<h1>Comande um clube de CS2</h1>
<p class="intro">Você é o técnico: escolhe os cinco, prepara a semana, faz o veto e responde pela campanha. O destino é o Major.</p>
${play(PLAY, 'Jogar a Carreira')}
</div>
${figures([[String(CLUBS.length), 'clubes para escolher'], [String(SEASON_WEEKS), 'semanas por temporada'], [String(majors.length), 'Majors por ano']])}
</div>
${section('Escolha por onde começar', `<div class="three">
<div><h3>Um clube do circuito</h3><p>Do primeiro ao ${CLUBS.length}º do ranking, cada um com o seu elenco, o seu caixa e a sua cobrança. <a href="/times">Ver os times</a>.</p></div>
<div><h3>Jornada Brasil</h3><p>Só clubes da América do Sul fora da elite, com ${BRAZIL_JOURNEY_MILESTONES.length} passos: o primeiro é ${esc(lower(BRAZIL_JOURNEY_MILESTONES[0].label))}, e o último, ${esc(lower(BRAZIL_JOURNEY_MILESTONES.at(-1)!.label))}. <a href="/#carreira/brasil">Abrir a Jornada</a>.</p></div>
<div><h3>A sua organização</h3><p>Funde um clube do zero, com nome e cores seus, ou reerga uma organização que parou de jogar.</p></div>
</div>`)}
${section('O que você decide na semana', `<dl class="terms">\n${WEEK.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('\n')}\n</dl>`)}
${section('O dia do jogo', `<p>Você faz o veto entre ${ACTIVE_DUTY_MAPS.length} mapas ou deixa com o assistente, monta o plano dos dois lados e acompanha a partida em 3D ou no radar.</p>
<dl class="terms">\n${ACTIVE_DUTY_MAPS.map((m) => `<div><dt>${m.displayName}</dt><dd>${esc(m.description)}</dd></div>`).join('\n')}\n</dl>`)}
${section('A temporada', `<p>Ganhar rende pontos no ranking, e o ranking abre campeonatos maiores. Os ${MAJOR_FIELD} primeiros são convidados para cada Major: ${list(majors.map((c) => link(c.path, c.name)))}. Quem está fora sobe pela base ou por um qualificatório.</p>
<p class="more"><a href="/campeonatos">Ver os ${CUPS.length} campeonatos e o calendário</a></p>`)}
${section('Grátis para começar', `<p>Os 3 primeiros campeonatos são grátis e sem conta, e a carreira fica salva no seu navegador. Depois deles, o jogo pede a conta vitalícia: um pagamento só, sem mensalidade, com até cinco carreiras salvas, save na nuvem, cores do seu clube e a história completa da carreira. Ele avisa antes, e a sua carreira continua guardada.</p>
<p class="more"><a href="/termos">Ler os termos</a></p>`)}
${section('Clubes daqui', `${clubRows(ours)}\n<p class="more"><a href="/times">Ver os ${CLUBS.length} times</a></p>`, { note: 'Os mais bem colocados do Brasil e da América do Sul no começo do jogo.' })}`,
  }
}

export const SITE_PAGES: SitePage[] = [careerPage(), timesPage(), ...CLUBS.map(clubPage), cupsPage(), ...CUPS.map(cupPage)]
