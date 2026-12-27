import { LEGAL_KINDS, LEGAL_LINKS, LEGAL_SCRIPT } from '../legal/page.ts'
import { LEGAL_PATHS } from '../legal.ts'
import ptBR from '../v3/i18n/locales/pt-BR.ts'

/** Uma página pronta do site, sem o jogo. */
export interface SitePage {
  path: string
  title: string
  description: string
  /** Como ela aparece na trilha, a partir da capa. */
  crumbs: { name: string; path: string }[]
  /** Imagem do topo: a primeira coisa grande da tela, pedida antes do resto. */
  art?: Art
  body: string
}
interface Art { wide: string; tall?: string }
export interface SiteBuild { sheet: string; site: string; alpha: boolean }

export const NAV = [
  { name: 'Carreira', path: '/carreira' },
  { name: 'Times', path: '/times' },
  { name: 'Campeonatos', path: '/campeonatos' },
]

export const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const link = (path: string, text: string) => `<a href="${path}">${esc(text)}</a>`

export const picture = ({ wide, tall }: Art) =>
  `<picture>${tall ? `<source media="(max-width: 680px)" srcset="${tall}" />` : ''}<img src="${wide}" alt="" width="1600" height="900" fetchpriority="high" /></picture>`

/** Bloco de dados: o navegador não executa, e a CSP não pede resumo para ele. O "<" vai escapado para nada fechar a tag antes da hora. */
const jsonLd = (data: object) => `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`

const trail = (crumbs: SitePage['crumbs'], site: string) => jsonLd({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: [{ name: 'Road to Major', path: '/' }, ...crumbs].map(({ name, path }, i) => ({ '@type': 'ListItem', position: i + 1, name, item: `https://${site}${path}` })),
})

export function sitePage({ path, title, description, crumbs, art, body }: SitePage, { sheet, site, alpha }: SiteBuild): string {
  const url = `https://${site}${path}`, parents = crumbs.slice(0, -1)
  return `<!doctype html>
<html lang="pt-BR" class="rtm" data-color-mode="dark" style="--accent: #F2B441; --secondary: #1F8A5B">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/png" href="/favicon.png" />
    <link rel="apple-touch-icon" href="/favicon.png" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B1017" />
    <title>${esc(title)}</title>${alpha ? '\n    <meta name="robots" content="noindex" />' : ''}
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Road to Major" />
    <meta property="og:locale" content="pt_BR" />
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
    ${trail(crumbs, site)}
  </head>
  <body>
    <header class="top">
      <a class="brand" href="/" aria-label="Road to Major"><span aria-hidden="true"></span>RTM</a>
      <nav aria-label="Site">
        ${NAV.map((n) => `<a href="${n.path}"${n.path === path ? ' aria-current="page"' : n.path === crumbs[0].path ? ' data-in' : ''}>${n.name}</a>`).join('\n        ')}
      </nav>
      <a class="play" href="/#carreira">Jogar</a>
    </header>
    <main${art ? ' data-art' : ''}>${art ? `\n      <div class="art">${picture(art)}</div>` : ''}
${parents.length ? `      <nav class="trail" aria-label="Você está em">${parents.map((c) => link(c.path, c.name)).join('')}</nav>\n` : ''}${body}
    </main>
    <footer>
      <nav aria-label="Páginas">${NAV.map((n) => link(n.path, n.name)).join('')}${LEGAL_KINDS.map((k) => link(LEGAL_PATHS[k], LEGAL_LINKS[k])).join('')}</nav>
      <p>Road to Major é um jogo independente, sem vínculo com a Valve, a HLTV, os organizadores, os clubes ou os jogadores citados. Ranking, elencos e calendário são os do jogo.</p>
      <p>${esc(ptBR['landing.creditos'])}</p>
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
