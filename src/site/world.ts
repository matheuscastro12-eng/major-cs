// O que as páginas do site contam do jogo: clubes, campeonatos e quem joga o quê. Tudo sai de src/v3/data.
import { crestArt, LIGHT_LOGO } from '../v3/data/crest.ts'
import { REAL_CLUBS, STAND_INS } from '../v3/data/realTeams.ts'
import type { RealClub, RealPlayer, RegionId } from '../v3/data/realTeams.ts'
import { getEligibleTournamentsForClub, SEASON_CALENDAR, seriesOf, VENUE_THEMES } from '../v3/data/tournaments.ts'
import type { Tournament } from '../v3/data/tournaments.ts'
import ptBR from '../v3/i18n/locales/pt-BR.ts'

export const REGIONS: { id: RegionId; name: string; from: string; anchor: string }[] = [
  { id: 'BR/SA', name: 'Brasil e América do Sul', from: 'do Brasil e da América do Sul', anchor: 'america-do-sul' },
  { id: 'EU', name: 'Europa', from: 'da Europa', anchor: 'europa' },
  { id: 'CIS', name: 'CIS', from: 'da CIS', anchor: 'cis' },
  { id: 'NA', name: 'América do Norte', from: 'da América do Norte', anchor: 'america-do-norte' },
  { id: 'ASIA', name: 'Ásia e Oceania', from: 'da Ásia e da Oceania', anchor: 'asia' },
]
export const regionOf = (id: RegionId) => REGIONS.find((r) => r.id === id)!

export const slugOf = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// ─── Clubes ──────────────────────────────────────────────────────────────────

export const startersOf = (club: RealClub): RealPlayer[] => club.players.filter((p) => p.isStarter && !p.academy)
/** Clube sem os cinco não tem o que contar, e não ganha página. */
export const CLUBS = REAL_CLUBS.filter((c) => startersOf(c).length === 5)
export const clubPath = (club: Pick<RealClub, 'name'>) => `/times/${slugOf(club.name)}`

/** Titulares inventados para o jogo (realTeams.ts): a página avisa, e a descrição não os cita. */
const INVENTED = new Set([...Object.values(STAND_INS), 'fnatic-halvorn', 'sangal-bozdag'])
export const isInvented = (p: Pick<RealPlayer, 'id'>) => INVENTED.has(p.id)

/** ANCHOR aparece como Support, como no Manager. */
export const ROLE: Record<RealPlayer['role'], string> = {
  IGL: 'IGL', AWP: 'AWP', ENTRY: ptBR['roster.entry'], LURKER: ptBR['roster.lurker'], ANCHOR: ptBR['roster.support'],
}

/** O escudo do clube, como o jogo mostra. O nome está sempre ao lado: para o leitor de tela, ele é enfeite. */
export function crest(club: RealClub, lazy = true): string {
  if (club.logoUrl) return `<img class="crest" src="${club.logoUrl}" alt="" width="40" height="40"${lazy ? ' loading="lazy"' : ''}${LIGHT_LOGO.test(club.logoUrl) ? ' data-light' : ''} />`
  const { shape, layers, text } = crestArt(club), clip = `e-${club.id}`
  const paths = layers.map((l) => `<path d="${l.d}" fill="${l.fill ?? 'none'}" fill-rule="evenodd"${l.line ? ` stroke="${l.line}" stroke-width="${l.width}" stroke-linejoin="round"` : ''}${l.at ? ` transform="translate(${l.at[0]} ${l.at[1]}) scale(${l.at[2]})"` : ''}${l.inside ? ` clip-path="url(#${clip})"` : ''} />`)
  return `<svg class="crest" viewBox="0 0 100 108" width="40" height="40" aria-hidden="true">${shape && layers.some((l) => l.inside) ? `<clipPath id="${clip}"><path d="${shape}" /></clipPath>` : ''}${paths.join('')}${text ? `<text x="${text.x}" y="${text.y}" text-anchor="middle" font-size="${text.size}" font-weight="900" fill="${text.fill}">${text.value}</text>` : ''}</svg>`
}

// ─── Campeonatos ─────────────────────────────────────────────────────────────

/** Um campeonato junta as edições do ano: "Cash Cup 1" a "Cash Cup 18" são o mesmo, e uma página para cada não diria nada novo. */
export interface Cup {
  series: string
  name: string
  path: string
  /** A primeira edição: tier, formato, região e faixa do ranking não mudam entre elas. */
  first: Tournament
  editions: { name: string; weeks: number[]; t: Tournament }[]
}

/** Endereço e nome de cada evento do calendário. A chave (seriesOf) mora no save e guarda nome antigo: não serve de endereço. */
const NAMES: Record<string, [slug: string, name: string]> = {
  'major-austin': ['major-austin', 'Major Austin'],
  'major-shanghai': ['major-shanghai', 'Major Shanghai'],
  'major-budapest': ['major-budapest', 'Major Budapest'],
  'iem-katowice': ['iem-krakow', 'IEM Kraków'],
  'iem-cologne': ['iem-cologne', 'IEM Cologne'],
  'iem-rio': ['iem-rio', 'IEM Rio'],
  'blast-open-copenhagen': ['blast-open', 'BLAST Open'],
  'blast-rivals-copenhagen': ['blast-rivals', 'BLAST Rivals'],
  'pgl-masters': ['pgl', 'PGL'],
  'esl-pro-league-malta': ['esl-pro-league', 'ESL Pro League'],
  'esports-world-cup-riyadh': ['esports-world-cup', 'Esports World Cup'],
  'esl-challenger-lan-malta': ['esl-challenger-malta', 'ESL Challenger Malta'],
  'esl-challenger-lan-copenhagen': ['esl-challenger-copenhagen', 'ESL Challenger Copenhagen'],
  'thunderpick-world-championship': ['thunderpick', 'Thunderpick'],
  'elisa-masters': ['elisa', 'Elisa'],
  'cct-global-finals': ['cct-global-finals', 'CCT Global Finals'],
  'closed-qualifier': ['closed-qualifier', 'Closed Qualifier'],
  'gc-se-rie-a': ['gc-serie-a', 'GC Série A'],
  'liga-dust2-brasil': ['liga-dust2-brasil', 'Liga Dust2 Brasil'],
  cbcs: ['cbcs', 'CBCS'],
  fireleague: ['fireleague', 'FiReLEAGUE'],
  'cct-south-america': ['cct-south-america', 'CCT South America'],
  'cct-europe': ['cct-europe', 'CCT Europe'],
  'esl-challenger-league-sa': ['esl-challenger-league-sa', 'ESL Challenger League SA'],
  'esl-challenger-league-eu': ['esl-challenger-league-eu', 'ESL Challenger League EU'],
  'esl-challenger-league-na': ['esl-challenger-league-na', 'ESL Challenger League NA'],
  'esl-challenger-league-ap': ['esl-challenger-league-ap', 'ESL Challenger League AP'],
  'cash-cup': ['cash-cup', 'Cash Cup'],
  'open-qualifier': ['open-qualifier', 'Open Qualifier'],
}

/** Segunda semana de um evento que começou na anterior. */
export const isSecondWeek = (t: Tournament) => !!t.opensAt || t.majorStage === 'LEGENDS'

function cups(): Cup[] {
  const found = new Map<string, Cup>()
  for (const { week, tournaments } of SEASON_CALENDAR) for (const t of tournaments) {
    if (t.kind === 'PAUSA') continue
    const series = seriesOf(t.id)
    if (!NAMES[series]) throw new Error(`Campeonato novo no calendário, sem endereço no site: ${series} (${t.name}). Ponha em NAMES, em src/site/world.ts.`)
    const [slug, name] = NAMES[series]
    const cup = found.get(series) ?? { series, name, path: `/campeonatos/${slug}`, first: t, editions: [] }
    if (isSecondWeek(t)) cup.editions.at(-1)!.weeks.push(week)
    else cup.editions.push({ name: t.name, weeks: [week], t })
    found.set(series, cup)
  }
  const order = Object.keys(NAMES)
  return [...found.values()].sort((a, b) => a.first.tier - b.first.tier || order.indexOf(a.series) - order.indexOf(b.series))
}
export const CUPS = cups()
export const cupOf = (t: Tournament) => CUPS.find((c) => c.series === seriesOf(t.id))!

/** Os clubes que o ranking do começo do jogo deixa entrar. */
export const entrants = ({ first: t }: Cup) =>
  CLUBS.filter((c) => c.vrsRank <= t.maxVrsRank && c.vrsRank >= t.minVrsRank && (!t.regions.length || t.regions.includes(c.region)))

/** A temporada que o jogo marca para o clube, sem mudar nada: em cada semana, o maior evento que o ranking abre. */
export function seasonOf(club: RealClub): { weeks: number[]; t: Tournament }[] {
  const season: { weeks: number[]; t: Tournament }[] = []
  for (const { week } of SEASON_CALENDAR) {
    const [t] = getEligibleTournamentsForClub(club.tier, club.vrsRank, week, false, club.region)
    if (!t || t.kind === 'PAUSA') continue
    if (isSecondWeek(t)) season.at(-1)!.weeks.push(week)
    else season.push({ weeks: [week], t })
  }
  return season
}

export const placeOf = (t: Tournament) => (t.venue === 'bootcamp' ? 'Online' : VENUE_THEMES[t.venue].city)

// ─── Palavras ────────────────────────────────────────────────────────────────

export const list = (words: (string | number)[]) => (words.length < 2 ? String(words[0] ?? '') : `${words.slice(0, -1).join(', ')} e ${words.at(-1)}`)
export const weeksText = (weeks: number[]) => `${weeks.length > 1 ? 'Semanas' : 'Semana'} ${list(weeks)}`
const number = new Intl.NumberFormat('pt-BR')
export const count = (n: number) => number.format(n)
export const money = (k: number) => (k >= 1000 ? `US$ ${number.format(k / 1000)} ${k < 2000 ? 'milhão' : 'milhões'}` : `US$ ${k} mil`)
const countries = new Intl.DisplayNames(['pt-BR'], { type: 'region' })
export const country = (code: string) => countries.of(code) ?? code
