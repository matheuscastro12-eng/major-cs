import { ACTIVE_DUTY_MAPS } from '../v3/data/maps.ts'
import { realMajorsOf } from '../v3/data/majors.ts'
import type { RealClub } from '../v3/data/realTeams.ts'
import { BRAZIL_JOURNEY_MILESTONES, MAJOR_FIELD, SEASON_CALENDAR, SEASON_WEEKS, stageArt, VENUE_THEMES } from '../v3/data/tournaments.ts'
import type { Tournament } from '../v3/data/tournaments.ts'
import { esc, link } from './layout.ts'
import type { SitePage } from './layout.ts'
import { anchorOf, CLUBS, crest, CUPS, cupOf, entrants, isInvented, isSecondWeek, REGIONS, ROLE, seasonOf, slugOf, startersOf } from './world.ts'
import type { Cup } from './world.ts'
import { countryIn, LANGS, said } from './words/index.ts'
import type { Words } from './words/index.ts'

/** Os endereços do jogo que estas páginas abrem (fmRoutes.ts, `pickHref`). */
export const PLAY = '/#carreira'
export const playWith = (club: RealClub) => `/#carreira/novo/${encodeURIComponent(club.id)}`
export const playBrazil = (club: RealClub) => `/#carreira/brasil/${encodeURIComponent(club.id)}`

const majors = CUPS.filter((c) => c.first.kind === 'MAJOR')
const cupBy = (series: string) => CUPS.find((c) => c.series === series)!
const FORMAT = /^\d+/
/** O texto do formato começa pelo número de equipes, em todos os idiomas em que a página o cita. */
export const teamsOf = (t: Tournament) => Number(FORMAT.exec(LANGS[0].catalog[`cup.format.${t.format!}`])![0])

/** As páginas de um idioma. Os dados são os mesmos em todos; as palavras vêm de `words/`. */
function pagesIn(w: Words): SitePage[] {
  const { paths, club: C, cup: K, career: J } = w
  const clubPath = (club: RealClub) => `${paths.teams}/${slugOf(club.name)}`
  const cupPath = (cup: Cup) => `${paths.cups}/${cup.slug}`
  const placeOf = (t: Tournament) => (t.venue === 'bootcamp' ? K.onlineName : said(w, VENUE_THEMES[t.venue].city))
  const formatOf = (t: Tournament) => w.catalog[`cup.format.${t.format!}`]
  const same = (path: (l: Words) => string) => LANGS.map((l) => ({ hreflang: l.hreflang, name: l.name, path: path(l) }))

  // ─── Peças ─────────────────────────────────────────────────────────────────

  const figures = (items: [value: string, label: string][]) =>
    `<dl class="figures">${items.map(([value, label]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`
  const play = (href: string, text: string) => `<p class="go"><a class="action" href="${href}">${esc(text)}</a></p>\n<p class="note">${w.free}</p>`
  const section = (title: string, body: string, { id = '', note = '' } = {}) =>
    `<section${id && ` id="${id}"`}>\n<h2>${esc(title)}</h2>\n${note && `<p class="note">${note}</p>\n`}${body}\n</section>`
  const clubRows = (clubs: RealClub[]) =>
    `<ul class="clubs">\n${clubs.map((c) => `<li><a href="${clubPath(c)}"><b>${c.vrsRank}</b>${crest(c)}<span>${esc(c.name)}</span></a></li>`).join('\n')}\n</ul>`
  /** Uma linha de campeonato: quando, qual, onde. */
  const cupRow = (when: string, cup: Cup, name: string, detail: string) =>
    `<li><span class="when">${when}</span><a href="${cupPath(cup)}">${esc(name)}</a><span class="where">${esc(detail)}</span></li>`
  const cupLink = (cup: Cup, text = cup.name) => link(cupPath(cup), text)
  const terms = (items: [name: string, text: string][]) => `<dl class="terms">\n${items.map(([name, text]) => `<div><dt>${esc(name)}</dt><dd>${esc(text)}</dd></div>`).join('\n')}\n</dl>`

  // ─── Clube ─────────────────────────────────────────────────────────────────

  function clubPage(club: RealClub): SitePage {
    const { name, vrsRank: rank } = club, starters = startersOf(club), season = seasonOf(club)
    const invented = starters.filter(isInvented).length, titles = realMajorsOf(club)
    const at = CLUBS.indexOf(club), from = Math.max(0, Math.min(at - 3, CLUBS.length - 7)), near = CLUBS.slice(from, from + 7).filter((c) => c !== club)
    const known = starters.filter((p) => !isInvented(p)).slice(0, 3).map((p) => p.nick)
    const majorRun = season.filter(({ t }) => t.kind === 'MAJOR').length
    const top = season.filter(({ t }) => t.tier === 1).length
    const journey = club.region === 'BR/SA' && club.tier > 1
    const calendar = majorRun ? C.inMajors(esc(name), majorRun, top - majorRun) : C.outOfMajors(esc(name), MAJOR_FIELD, rank - MAJOR_FIELD)
    return {
      words: w,
      path: clubPath(club),
      same: same((l) => `${l.paths.teams}/${slugOf(name)}`),
      title: C.title(name),
      description: C.description(name, rank, known),
      crumbs: [{ name: w.nav.teams, path: paths.teams }, { name, path: clubPath(club) }],
      body: `<div class="lead">
<div>
<div class="club">${crest(club, false)}<div><p class="kicker">${esc(`${countryIn(w, club.country)} · Tier ${club.tier}`)}</p><h1>${esc(name)}</h1></div></div>
<p class="intro">${C.intro(esc(name), rank, CLUBS.length, esc(w.lower(said(w, club.boardExpectation))))}</p>
${play(playWith(club), C.play(name))}
${journey ? `<p class="note">${C.journey(playBrazil(club))}</p>` : ''}
</div>
${figures([[w.nth(rank), C.figures.rank], [w.count(club.vrsPoints), C.figures.points], [String(season.length), C.figures.cups]])}
</div>
<div class="cols">
${section(C.squad, `<ul class="squad">\n${starters.map((p) => `<li><b>${esc(p.nick)}</b><span>${ROLE[p.role]}</span></li>`).join('\n')}\n${club.coach ? `<li><b>${esc(club.coach)}</b><span>${C.coach}</span></li>\n` : ''}</ul>`,
        { note: `${C.squadNote}${invented ? ` ${C.invented(invented)}` : ''}` })}
${section(C.season, `<ol class="cups">\n${season.map(({ weeks, t }) => cupRow(w.weeks(weeks), cupOf(t), t.name, `Tier ${t.tier} · ${placeOf(t)}`)).join('\n')}\n</ol>`,
        { note: `${calendar} ${C.seasonNote}` })}
</div>
${titles.length ? section(C.titles(titles.length), `<ul class="squad wide">\n${titles.map((m) => `<li><b>${esc(m.event)}</b><span>${m.year}${m.as ? C.as(esc(m.as)) : ''}</span></li>`).join('\n')}\n</ul>`, { note: C.titlesNote }) : ''}
${section(C.near, `${clubRows(near)}\n<p class="more"><a href="${paths.teams}#${anchorOf(club.region)}">${C.all(w.regions[club.region].from)}</a></p>`)}`,
    }
  }

  // ─── Campeonato ────────────────────────────────────────────────────────────

  /** Quem entra, pela regra de convite do jogo (competition.ts e spots.ts). */
  function entryText({ first: t, series }: Cup): string {
    const open = cupBy('open-qualifier'), closed = cupBy('closed-qualifier')
    if (t.kind === 'MAJOR') return K.major(MAJOR_FIELD, SEASON_CALENDAR.find((x) => x.cutFor === t.majorCycle)!.week)
    if (t.tier === 1) return `<p>${K.tier1(t.maxVrsRank)}</p>
<p>${series === 'blast-rivals-copenhagen' ? K.tier1Rivals(cupLink(closed)) : K.tier1Path(cupLink(closed))}</p>`
    const range = t.tier === 2 ? K.tier2(t.minVrsRank, t.maxVrsRank) : K.tier3(t.regions.map((r) => w.regions[r].from), t.minVrsRank)
    const rivals = K.spots(teamsOf(t), t.tier === 3 && !t.regions.length)
    const prize = series === closed.series ? `<p>${K.closedPrize(cupLink(open))}</p>`
      : series === open.series ? `<p>${K.openPrize(cupLink(closed))}</p>`
        : t.tier === 2 ? `<p>${K.tier2Path(cupLink(open))}</p>` : ''
    return `<p>${range}. ${rivals}</p>\n${prize}`
  }

  function cupPage(cup: Cup): SitePage {
    const { first: t, name, editions } = cup, teams = teamsOf(t), cities = [...new Set(editions.map((e) => placeOf(e.t)))], online = t.venue === 'bootcamp'
    const venues = [...new Set(editions.map((e) => e.t.venue))].filter((v) => v !== 'bootcamp').map((v) => VENUE_THEMES[v])
    // Campeonato do mundo inteiro: a lista começa pela região de quem lê, se o idioma tiver uma.
    const allowed = entrants(cup), world = t.tier === 3 && !t.regions.length, shown = world ? allowed.filter((c) => !w.near || c.region === w.near).slice(0, w.near ? undefined : 24) : allowed
    const others = CUPS.filter((c) => c !== cup && c.first.tier === t.tier), stage = !online && t.crowdSize >= 1000
    const weeks = editions.flatMap((e) => e.weeks), once = editions.length === 1
    const crowd = Math.max(...editions.map((e) => e.t.crowdSize))
    const where = online ? K.online : K.at(cities)
    return {
      words: w,
      path: cupPath(cup),
      same: same((l) => `${l.paths.cups}/${cup.slug}`),
      title: K.title(name),
      description: K.description(name, t.tier, where, teams, once ? w.weeks(weeks).toLowerCase() : K.perSeason(editions.length)),
      crumbs: [{ name: w.nav.cups, path: paths.cups }, { name, path: cupPath(cup) }],
      ...(stage && { art: { wide: `/art/arena/${stageArt(t.venue)}.webp`, tall: `/art/arena/${stageArt(t.venue)}-tall.webp` } }),
      body: `<div class="lead">
<div>
<p class="kicker">Tier ${t.tier} · ${online ? K.onlineName : K.lan}</p>
<h1>${esc(name)}</h1>
<p class="intro">${once ? K.once(weeks, SEASON_WEEKS) : K.perSeason(editions.length)}, ${where}.</p>
</div>
${figures([[String(teams), K.figures.teams], [w.money(t.prizePoolK), once ? K.figures.prize : K.figures.prizeEach], ...(crowd ? [[w.count(crowd), venues.length > 1 ? K.figures.crowdMax : K.figures.crowd] as [string, string]] : [])])}
</div>
<div class="cols">
<div>
${section(K.format, `<p>${esc(formatOf(t))}</p>`)}
${section(K.entry, entryText(cup))}
</div>
<div>
${section(K.calendar, `<ol class="cups">\n${editions.map((e) => `<li><span class="when">${w.weeks(e.weeks)}</span><b>${esc(e.name)}</b><span class="where">${esc(placeOf(e.t))}</span></li>`).join('\n')}\n</ol>`,
        { note: K.calendarNote(SEASON_WEEKS, `${paths.cups}#calendario`) })}
${venues.length ? section(K.venue(venues.length), venues.map((v) => `<p><b>${esc(said(w, v.arena))}, ${esc(said(w, v.city))}.</b> ${esc(said(w, v.atmosphere))}</p>`).join('\n')) : ''}
</div>
</div>
${section(world ? K.clubsNear : K.clubs, clubRows(shown),
        { note: `${K.clubsNote} ${world ? K.clubsWorld(allowed.length, paths.teams) : K.clubsPick}` })}
${section(K.playThis, play(PLAY, w.start))}
${section(K.others(t.tier), `<p class="links">${others.map((c) => cupLink(c)).join('')}</p>`)}`,
    }
  }

  // ─── Listas ────────────────────────────────────────────────────────────────

  const teamsPage = (): SitePage => ({
    words: w,
    path: paths.teams,
    same: same((l) => l.paths.teams),
    title: w.teams.title,
    description: w.teams.description(CLUBS.length),
    crumbs: [{ name: w.nav.teams, path: paths.teams }],
    body: `<div class="lead">
<div>
<h1>${w.teams.h1(CLUBS.length)}</h1>
<p class="intro">${w.teams.intro}</p>
${play(PLAY, w.teams.play)}
</div>
${figures(REGIONS.map((r) => [String(CLUBS.filter((c) => c.region === r.id).length), w.regions[r.id].name]))}
</div>
${REGIONS.map((r) => section(w.regions[r.id].name, clubRows(CLUBS.filter((c) => c.region === r.id)), { id: r.anchor })).join('\n')}
<p class="note">${w.teams.note}</p>`,
  })

  const cupsPage = (): SitePage => ({
    words: w,
    path: paths.cups,
    same: same((l) => l.paths.cups),
    title: w.cups.title,
    description: w.cups.description(CUPS.length, majors.length, SEASON_WEEKS),
    crumbs: [{ name: w.nav.cups, path: paths.cups }],
    art: { wide: '/art/arena/budapest.webp', tall: '/art/arena/budapest-tall.webp' },
    body: `<div class="lead">
<div>
<h1>${w.cups.h1}</h1>
<p class="intro">${w.cups.intro(SEASON_WEEKS)}</p>
</div>
${figures([[String(majors.length), w.cups.figures.majors], [String(CUPS.length), w.cups.figures.cups], [String(SEASON_WEEKS), w.cups.figures.weeks]])}
</div>
${([1, 2, 3] as const).map((tier) => section(`Tier ${tier}`, `<ol class="cups grid">\n${CUPS.filter((c) => c.first.tier === tier).map((c) => cupRow(c.editions.length > 1 ? K.editions(c.editions.length) : w.weeks(c.editions[0].weeks), c, c.name, `${w.list([...new Set(c.editions.map((e) => placeOf(e.t)))])} · ${w.money(c.first.prizePoolK)}`)).join('\n')}\n</ol>`, { note: w.cups.tiers[tier] })).join('\n')}
${section(w.cups.weekly, `<ol class="weeks">\n${SEASON_CALENDAR.map(({ week, label, tournaments, cutFor }) => {
      const games = tournaments.filter((t) => t.kind !== 'PAUSA')
      return `<li><b class="n">${week}</b><div><h3>${esc(games.length ? said(w, label) : w.cups.pause)}</h3>${games.length ? `<p>${games.map((t) => cupLink(cupOf(t), t.name + (isSecondWeek(t) ? w.cups.final : ''))).join('')}</p>` : `<p>${w.cups.pauseNote}</p>`}${cutFor ? `<p class="note">${w.cups.cut(MAJOR_FIELD)}</p>` : ''}</div></li>`
    }).join('\n')}\n</ol>`, { id: 'calendario' })}
${section(w.cups.enter, play(PLAY, w.start))}`,
  })

  // ─── Carreira ──────────────────────────────────────────────────────────────

  function careerPage(): SitePage {
    const ours = CLUBS.filter((c) => !w.near || c.region === w.near).slice(0, 12)
    const step = (at: number) => esc(w.lower(said(w, BRAZIL_JOURNEY_MILESTONES.at(at)!.label)))
    return {
      words: w,
      path: paths.career,
      same: same((l) => l.paths.career),
      title: J.title,
      description: J.description(CLUBS.length),
      crumbs: [{ name: w.nav.career, path: paths.career }],
      art: { wide: '/art/mode-manager.webp' },
      body: `<div class="lead">
<div>
<p class="kicker">${J.kicker}</p>
<h1>${J.h1}</h1>
<p class="intro">${J.intro}</p>
${play(PLAY, J.play)}
</div>
${figures([[String(CLUBS.length), J.figures.clubs], [String(SEASON_WEEKS), J.figures.weeks], [String(majors.length), J.figures.majors]])}
</div>
${section(J.where, `<div class="three">
<div><h3>${J.circuit}</h3><p>${J.circuitText(CLUBS.length, paths.teams)}</p></div>
<div><h3>${J.journey}</h3><p>${J.journeyText(BRAZIL_JOURNEY_MILESTONES.length, step(0), step(-1), '/#carreira/brasil')}</p></div>
<div><h3>${J.own}</h3><p>${J.ownText}</p></div>
</div>`)}
${section(J.week, terms(J.weekItems))}
${section(J.day, `<p>${J.dayText(ACTIVE_DUTY_MAPS.length)}</p>
${terms(ACTIVE_DUTY_MAPS.map((m) => [m.displayName, said(w, m.description)]))}`)}
${section(J.season, `<p>${J.seasonText(MAJOR_FIELD, majors.map((c) => cupLink(c)))}</p>
<p class="more"><a href="${paths.cups}">${J.allCups(CUPS.length)}</a></p>`)}
${section(J.free, `<p>${J.freeText}</p>
<p class="more"><a href="/termos">${J.terms}</a></p>`)}
${section(J.clubs, `${clubRows(ours)}\n<p class="more"><a href="${paths.teams}">${J.allClubs(CLUBS.length)}</a></p>`, { note: J.clubsNote })}`,
    }
  }

  // ─── Entrada ───────────────────────────────────────────────────────────────

  /** A porta de quem não lê português: `/` é o próprio jogo, com título e cartão em português. */
  function homePage(h: NonNullable<Words['home']>): SitePage {
    return {
      words: w,
      path: paths.home,
      same: same((l) => l.paths.home),
      title: h.title,
      description: h.description(CLUBS.length),
      crumbs: [],
      data: {
        '@context': 'https://schema.org', '@type': ['VideoGame', 'WebApplication'], name: 'Road to Major', url: 'https://roadtomajor.com.br/', inLanguage: w.lang,
        description: h.about, image: 'https://roadtomajor.com.br/og.jpg', genre: ['Manager', 'Simulation', 'Esports'], gamePlatform: 'Web browser', applicationCategory: 'GameApplication',
        operatingSystem: 'Any', playMode: 'https://schema.org/SinglePlayer', offers: { '@type': 'Offer', price: '0', priceCurrency: 'BRL', description: h.offer },
      },
      art: { wide: '/art/mode-manager.webp' },
      body: `<div class="lead">
<div>
<p class="kicker">${h.kicker}</p>
<h1>${h.h1}</h1>
<p class="intro">${h.intro(CLUBS.length)}</p>
${play(PLAY, h.play)}
</div>
${figures([[String(CLUBS.length), h.figures.clubs], [String(CUPS.length), h.figures.cups], [h.figures.free, h.figures.price]])}
</div>
${section(h.how, `${terms(h.steps)}\n<p class="more"><a href="${paths.career}">${esc(w.catalog['landing.sobreCarreira'])}</a></p>`)}
${section(h.ranking, `${clubRows(CLUBS.slice(0, 12))}\n<p class="more"><a href="${paths.teams}">${J.allClubs(CLUBS.length)}</a></p>`, { note: h.rankingNote })}
${section(h.majors, `<p>${h.majorsText(MAJOR_FIELD)}</p>\n<p class="links">${majors.map((c) => cupLink(c)).join('')}</p>\n<p class="more"><a href="${paths.cups}">${J.allCups(CUPS.length)}</a></p>`)}
${section(h.questions, terms(h.faq))}`,
    }
  }

  return [...(w.home ? [homePage(w.home)] : []), careerPage(), teamsPage(), ...CLUBS.map(clubPage), cupsPage(), ...CUPS.map(cupPage)]
}

export const SITE_PAGES: SitePage[] = LANGS.flatMap(pagesIn)
