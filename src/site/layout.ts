import { LEGAL_KINDS, LEGAL_LINKS, LEGAL_SCRIPT } from '../legal/page.ts'
import { LEGAL_PATHS } from '../legal.ts'
import { LANGS } from './words/index.ts'
import type { Words } from './words/index.ts'

/** Uma página pronta do site, sem o jogo. */
export interface SitePage {
  words: Words
  path: string
  /** O endereço da mesma página em cada idioma, com o dela. É o que o Google usa para mostrar a certa a cada pessoa. */
  same: Alternate[]
  title: string
  description: string
  /** Como ela aparece na trilha, a partir da capa. */
  crumbs: { name: string; path: string }[]
  /** Bloco de dados no lugar da trilha: só a página de entrada de um idioma tem. */
  data?: object
  /** Imagem do topo: a primeira coisa grande da tela, pedida antes do resto. */
  art?: Art
  body: string
}
export interface Alternate { hreflang: string; name: string; path: string }
interface Art { wide: string; tall?: string }
export interface SiteBuild { sheet: string; site: string; alpha: boolean }

const navOf = ({ nav, paths }: Words) => [
  { name: nav.career, path: paths.career },
  { name: nav.teams, path: paths.teams },
  { name: nav.cups, path: paths.cups },
]

const LEGAL_TEXT = { terms: 'landing.termos', privacy: 'landing.privacidade', refund: 'landing.reembolso' }

export const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const link = (path: string, text: string) => `<a href="${path}">${esc(text)}</a>`

export const picture = ({ wide, tall }: Art) =>
  `<picture>${tall ? `<source media="(max-width: 680px)" srcset="${tall}" />` : ''}<img src="${wide}" alt="" width="1600" height="900" fetchpriority="high" /></picture>`

/** Bloco de dados: o navegador não executa, e a CSP não pede resumo para ele. O "<" vai escapado para nada fechar a tag antes da hora. */
const jsonLd = (data: object) => `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`

const trail = (crumbs: SitePage['crumbs'], home: string, site: string) => jsonLd({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: [{ name: 'Road to Major', path: home }, ...crumbs].map(({ name, path }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: `https://${site}${path}` })),
})

/** Quem fala um idioma sem página vai para a em inglês; na capa, para o jogo, que se abre no idioma do navegador. */
const fallback = (same: Alternate[]) => (same.find((a) => a.path === '/') ?? same.find((a) => a.hreflang === 'en'))?.path

export function sitePage({ words: w, path, same, data, title, description, crumbs, art, body }: SitePage, { sheet, site, alpha }: SiteBuild): string {
  const url = `https://${site}${path}`, parents = crumbs.slice(0, -1), nav = navOf(w), others = same.filter((a) => a.path !== path)
  return `<!doctype html>
<html lang="${w.lang}" class="rtm" data-color-mode="dark" style="--accent: #F2B441; --secondary: #1F8A5B">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/favicon.png" />
    <link rel="apple-touch-icon" href="/favicon.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B1017" />
    <title>${esc(title)}</title>${alpha ? '\n    <meta name="robots" content="noindex" />' : ''}
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    ${same.map((a) => `<link rel="alternate" hreflang="${a.hreflang}" href="https://${site}${a.path}" />`).join('\n    ')}
    <link rel="alternate" hreflang="x-default" href="https://${site}${fallback(same)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Road to Major" />
    <meta property="og:locale" content="${w.og}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="https://${site}/og.jpg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <script>${LEGAL_SCRIPT}</script>
    <link rel="preload" as="font" type="font/woff2" href="/fonts/inter-latin-wght-normal.woff2" crossorigin />
    <link rel="preload" as="font" type="font/woff2" href="/fonts/barlow-condensed-latin-800-normal.woff2" crossorigin />
    <link rel="stylesheet" href="${sheet}" />
    ${data ? jsonLd(data) : trail(crumbs, w.paths.home, site)}
  </head>
  <body>
    <header class="top">
      <a class="brand" href="${w.paths.home}" aria-label="Road to Major"><span aria-hidden="true"></span>RTM</a>
      <nav aria-label="Site">
        ${nav.map((n) => `<a href="${n.path}"${n.path === path ? ' aria-current="page"' : n.path === crumbs[0]?.path ? ' data-in' : ''}>${n.name}</a>`).join('\n        ')}
      </nav>
      <a class="play" href="/#carreira">${w.nav.play}</a>
    </header>
    <main${art ? ' data-art' : ''}>${art ? `\n      <div class="art">${picture(art)}</div>` : ''}
${parents.length ? `      <nav class="trail" aria-label="${w.nav.trail}">${parents.map((c) => link(c.path, c.name)).join('')}</nav>\n` : ''}${body}
    </main>
    <footer>
      <nav aria-label="${w.nav.pages}">${nav.map((n) => link(n.path, n.name)).join('')}${LEGAL_KINDS.map((k) => w === LANGS[0] ? link(LEGAL_PATHS[k], LEGAL_LINKS[k]) : `<a href="${LEGAL_PATHS[k]}" hreflang="pt-BR">${esc(w.catalog[LEGAL_TEXT[k]])}</a>`).join('')}</nav>
      <nav aria-label="${w.nav.languages}">${others.map((a) => `<a href="${a.path}" hreflang="${a.hreflang}" lang="${a.hreflang}">${a.name}</a>`).join('')}</nav>
      <p>${w.independent}</p>
      <p>${esc(w.catalog['landing.creditos'])}</p>
    </footer>
  </body>
</html>
`
}

export const sitemap = (paths: string[], site: string) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((path) => `  <url><loc>https://${site}${path}</loc></url>`).join('\n')}
</urlset>
`

/**
 * As regras da folha do jogo que estas páginas usam: fontes, tintas, marca e botão. Saem dela no build, para não existirem duas vezes,
 * e o resto fica: a folha inteira tem 670 KB, e quem vem do Google só quer ler.
 */
const SHARED = [':root', '.rtm', '[data-color-mode="light"]', '*', 'body', ':focus-visible', '.brand', '.brand span', '.action']
export function siteSheet(cabine: string, own: string): string {
  const fonts = cabine.match(/^@font-face \{[^}]*\}/gm) ?? []
  const rules = SHARED.map((name) => {
    // Sem vírgula antes: o último nome de uma lista de seletores é outra regra.
    const at = cabine.search(new RegExp(`(?<!,)\\n${name.replace(/[.*[\]]/g, '\\$&')} \\{`))
    if (at < 0) throw new Error(`Folha das páginas do site: "${name}" saiu de cabine.css.`)
    return cabine.slice(at, cabine.indexOf('\n}', at) + 2)
  })
  return [...fonts, ...rules, own].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n\s*/g, '\n').replace(/\n+/g, '\n').trim() + '\n'
}
