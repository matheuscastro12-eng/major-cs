/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEGAL_PATHS } from '../legal'
import { clubOffers } from '../v3/engine/career/fmCareer'
import { FORMATS } from '../v3/engine/career/formats'
import { pickHref } from '../v3/components/career/fmRoutes'
import { SEASON_CALENDAR } from '../v3/data/tournaments'
import { sitemap, sitePage, siteSheet } from './layout'
import { playBrazil, playWith, SITE_PAGES, teamsOf } from './pages'
import { CLUBS, CUPS, isInvented, seasonOf, startersOf } from './world'

const at = { sheet: '/assets/site.css', site: 'roadtomajor.com.br', alpha: false }
const html = new Map(SITE_PAGES.map((p) => [p.path, sitePage(p, at)]))
const home = readFileSync('index.html', 'utf8')
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }
const all = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => m[1])
const real = new Set(['/', ...html.keys(), ...Object.values(LEGAL_PATHS)])

describe('páginas do site', () => {
  it('uma para a Carreira, uma lista e uma página por time e por campeonato', () => {
    expect(SITE_PAGES).toHaveLength(3 + CLUBS.length + CUPS.length)
    expect(new Set(html.keys()).size, 'endereço repetido').toBe(SITE_PAGES.length)
    for (const path of html.keys()) expect(path).toMatch(/^\/[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)?$/)
  })

  it('cada uma tem título e descrição só dela, um h1 e o próprio canonical', () => {
    for (const field of ['title', 'description'] as const) expect(new Set(SITE_PAGES.map((p) => p[field])).size, field).toBe(SITE_PAGES.length)
    for (const p of SITE_PAGES) {
      const page = html.get(p.path)!
      expect(p.title.length, p.title).toBeLessThanOrEqual(70)
      expect(p.description.length, p.description).toBeLessThanOrEqual(165)
      expect(all(page, /<h1>(.+?)<\/h1>/g), p.path).toHaveLength(1)
      expect(all(page, /<title>(.+?)<\/title>/g)).toHaveLength(1)
      expect(all(page, /rel="canonical" href="([^"]+)"/g)).toEqual([`https://roadtomajor.com.br${p.path}`])
      expect(page).not.toMatch(/undefined|NaN|\[object|noindex/)
      expect(sitePage(p, { ...at, alpha: true })).toContain('<meta name="robots" content="noindex" />')
    }
  })

  it('todo link leva a uma página que existe, à seção certa dela, ou ao jogo; e toda imagem está em public/', () => {
    for (const [path, page] of [...html, ['index.html', home.slice(home.indexOf('<body>'))]]) {
      for (const href of all(page, /<a [^>]*?href="([^"]+)"/g)) {
        const [to, hash] = href.split('#')
        if (to === '/' && hash) expect(hash, `${path} -> ${href}`).toMatch(/^carreira/)
        else {
          expect(real, `${path} -> ${href}`).toContain(to)
          if (hash) expect(html.get(to), `${path} -> ${href}`).toContain(`id="${hash}"`)
        }
      }
      for (const src of all(page, /(?:src|srcset)="(\/[^"]+\.(?:webp|png|jpg))"/g)) expect(existsSync(`public${src}`), `${path}: ${src}`).toBe(true)
    }
  })

  it('ninguém fica órfão: de alguma outra página dá para chegar em cada uma', () => {
    for (const path of html.keys()) expect([...html].some(([from, page]) => from !== path && page.includes(`href="${path}"`)), path).toBe(true)
  })

  it('o sitemap tem todas, e a Vercel serve o arquivo de cada uma', () => {
    expect(all(sitemap([...real], 'roadtomajor.com.br'), /<loc>https:\/\/roadtomajor\.com\.br([^<]+)<\/loc>/g)).toEqual([...real])
    expect(readFileSync('public/robots.txt', 'utf8')).toContain('Sitemap: https://roadtomajor.com.br/sitemap.xml')
    // Um sitemap em public/ passaria na frente do que sai do build.
    expect(existsSync('public/sitemap.xml')).toBe(false)
    for (const path of html.keys()) {
      const rule = vercel.rewrites.find(({ source }) => new RegExp(`^${source.replace('/:path*', '(/.*)?').replace(':slug', '[^/]+')}$`).test(path))
      expect(rule?.destination.replace(':slug', path.split('/')[2])).toBe(`${path}.html`)
    }
  })

  it('o único script que roda é o do tema, e o bloco de dados é JSON inteiro', () => {
    for (const page of [...html.values(), home]) {
      for (const data of all(page, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) expect(JSON.parse(data)['@context']).toBe('https://schema.org')
    }
    for (const page of html.values()) expect(page.match(/<script[^>]*>/g)).toEqual(['<script>', '<script type="application/ld+json">'])
  })

  it('o botão do clube abre a carreira com ele, no endereço que o jogo usa', () => {
    const offered = new Set(clubOffers().map((x) => x.club.id))
    for (const club of CLUBS) {
      expect(offered).toContain(club.id)
      expect(playWith(club)).toBe(`/${pickHref(false, club.id)}`)
      expect(playBrazil(club)).toBe(`/${pickHref(true, club.id)}`)
    }
  })

  it('de pessoa, só nick e função; e jovem da base ou menor de idade não aparece', () => {
    for (const club of CLUBS) {
      const page = html.get(SITE_PAGES.find((p) => p.crumbs.at(-1)!.name === club.name)!.path)!
      expect(startersOf(club).every((p) => p.age >= 18 && !p.academy), club.name).toBe(true)
      const squad = all(page, /<ul class="squad">([\s\S]*?)<\/ul>/g)[0]
      expect(all(squad, /<b>(.*?)<\/b>/g)).toHaveLength(5 + Number(!!club.coach))
      for (const p of club.players) if (p.name && p.name.includes(' ') && p.name !== club.name) expect(page, p.nick).not.toContain(p.name)
      if (startersOf(club).some(isInvented)) expect(page).toMatch(/inventados? para o jogo/)
    }
  })

  it('o que a página diz do formato é o que o jogo joga', () => {
    for (const { first } of CUPS) expect(teamsOf(first), first.name).toBe(FORMATS[first.format!].size)
    // "Os oito primeiros entram na fase 3, os oito seguintes na 2, e 16 na 1."
    expect(FORMATS.MAJOR.stages.slice(0, 3).map((s) => s.direct)).toEqual([[16, 31], [8, 15], [0, 7]])
  })

  it('toda edição do calendário está na página do campeonato dela, e a temporada de um clube não marca dois eventos na mesma semana', () => {
    const weeks = CUPS.flatMap((c) => c.editions.flatMap((e) => e.weeks))
    expect(weeks).toHaveLength(SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((t) => t.kind !== 'PAUSA').length)
    for (const club of CLUBS) {
      const taken = seasonOf(club).flatMap((x) => x.weeks)
      expect(new Set(taken).size, club.name).toBe(taken.length)
    }
  })

  it('textos: sem travessão, sem o nome antigo, sem modo fechado e sem valor fixo de preço', () => {
    for (const page of [...html.values(), home]) expect(page.replace(/<!--[\s\S]*?-->/g, '')).not.toMatch(/—|MAJOR\/\/CS|Ultimate|Road to Pro|PvP|R\$ ?\d/)
  })

  it('a capa conta os clubes que o jogo tem', () => {
    expect(new Set(all(home, /(\d+) (?:times|clubes)/g))).toEqual(new Set([String(CLUBS.length)]))
  })
})

it('a folha do site tira de cabine.css a marca e o botão, e cobra se eles saírem de lá', () => {
  const cabine = readFileSync('src/v3/styles/cabine.css', 'utf8'), sheet = siteSheet(cabine, '')
  expect(sheet).toMatch(/\.action \{[^}]*font: 800 17px\/1\.1 var\(--display\)/)
  expect(sheet).toContain('[data-color-mode="light"] {')
  expect(sheet.length).toBeLessThan(12_000)
  expect(() => siteSheet(cabine.replaceAll('\n.brand {', '\n.marca {'), '')).toThrow('.brand')
})
