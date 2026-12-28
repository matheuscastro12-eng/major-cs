/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { LEGAL_KINDS, legalPage } from './src/legal/page.ts'
import { LEGAL_PATHS } from './src/legal.ts'
import type { LegalKind } from './src/legal.ts'
import { sitemap, sitePage, siteSheet } from './src/site/layout.ts'
import { SITE_PAGES } from './src/site/pages.ts'
import { assetVersions, dropRemote, packAssets, remoteHost, remoteSizes } from './scripts/heavy-assets.ts'

const isDesktop = process.env.VITE_DESKTOP_LAUNCHER === '1'
/** Toda preview da Vercel é alpha. Um endereço só para ela liga com RTM_ALPHA=1. A produção nunca é. */
const alpha = process.env.RTM_ALPHA === '1' || process.env.VERCEL_ENV === 'preview'
const site = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? 'roadtomajor.com.br'

/** O WhatsApp só mostra o cartão do link com endereço completo. A alpha fica fora do Google. */
const linkCard: Plugin = {
  name: 'cartao-do-link',
  transformIndexHtml: (html) => html
    .replaceAll('https://roadtomajor.com.br', `https://${site}`)
    .replace('</title>', alpha ? '</title>\n    <meta name="robots" content="noindex" />' : '</title>'),
}

/**
 * Folha de estilo no <head> segura o primeiro quadro até baixar. Depois da abertura, ela só segura o jogo.
 * A da partida chega depois, e o Vite a põe no fim do <head>: ficaria antes da geral e perderia todo empate de regra
 * (barra de vida sem cor, minimapa menor). Por isso ela vai para o fim do <body>.
 */
const openFirst: Plugin = {
  name: 'abertura-antes-do-css',
  transform(code, id) {
    if (!id.includes('vite/preload-helper')) return
    const late = code.replace('document.head.appendChild(', 'document.body.appendChild(')
    if (late === code) this.error('O Vite mudou como põe as folhas na página. Confira a ordem das folhas de estilo no build.')
    return { code: late, map: null }
  },
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const sheets = html.match(/^.*<link rel="stylesheet"[^>]*href="[^"]*assets\/[^>]*>\n/gm) ?? []
      return sheets.reduce((page, sheet) => page.replace(sheet, ''), html).replace('    <div id="root">', `${sheets.join('')}    <div id="root">`)
    },
  },
}

/** Termos, privacidade e reembolso saem prontos do build, com a folha de estilo do jogo e sem o jogo. */
const legalPages = (): Plugin => {
  let sheets = ['legal/legal', 'v3/styles/cabine'].map((name) => `<link rel="stylesheet" href="/src/${name}.css">`).join('')
  const page = (kind: LegalKind) =>
    legalPage(kind, readFileSync(new URL(`./src/legal${LEGAL_PATHS[kind]}.html`, import.meta.url), 'utf8'), { sheets, site, alpha, cents: process.env.PIX_PRICE_CENTS })
  return {
    name: 'paginas-legais',
    configureServer: ({ middlewares }) => {
      middlewares.use((req, res, next) => {
        const kind = LEGAL_KINDS.find((k) => LEGAL_PATHS[k] === req.url?.split('?')[0])
        if (kind) res.setHeader('Content-Type', 'text/html; charset=utf-8').end(page(kind))
        else next()
      })
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html, { bundle }) => {
        if (bundle) sheets = html.match(/<link rel="stylesheet"[^>]*assets\/[^>]*>/g)?.join('') ?? ''
      },
    },
    generateBundle: {
      order: 'post',
      handler() {
        if (!sheets.includes('assets/')) this.error('Página jurídica sem folha de estilo: o Vite mudou como a põe no index.html.')
        for (const kind of LEGAL_KINDS) this.emitFile({ type: 'asset', fileName: `${LEGAL_PATHS[kind].slice(1)}.html`, source: page(kind) })
      },
    },
  }
}

/** O que o Google lê: a Carreira, os times e os campeonatos, prontos do build e sem o jogo. O launcher não os leva. */
const sitePages = (): Plugin => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const sheet = () => siteSheet(read('./src/v3/styles/cabine.css'), read('./src/site/site.css'))
  const map = sitemap(['/', ...SITE_PAGES.map((p) => p.path), ...LEGAL_KINDS.map((k) => LEGAL_PATHS[k])], site)
  return {
    name: 'paginas-do-site',
    apply: () => !isDesktop,
    configureServer: ({ middlewares }) => {
      middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0], page = SITE_PAGES.find((p) => p.path === path)
        if (page) res.setHeader('Content-Type', 'text/html; charset=utf-8').end(sitePage(page, { sheet: '/site.css', site, alpha }))
        else if (path === '/site.css') res.setHeader('Content-Type', 'text/css').end(sheet())
        else if (path === '/sitemap.xml') res.setHeader('Content-Type', 'application/xml').end(map)
        else next()
      })
    },
    generateBundle() {
      const css = this.getFileName(this.emitFile({ type: 'asset', name: 'site.css', source: sheet() }))
      for (const page of SITE_PAGES) this.emitFile({ type: 'asset', fileName: `${page.path.slice(1)}.html`, source: sitePage(page, { sheet: `/${css}`, site, alpha }) })
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: map })
    },
  }
}

/**
 * O launcher leva os arquivos no próprio pacote: lá não há CDN nem cache para poupar.
 * No site, mapas, modelos, texturas e sons vêm do R2, e a Vercel não os publica. Eles só saem depois do build: a versão no endereço é calculada
 * de public/, que por isso não pode ir para o .vercelignore.
 */
const heavyAssets = (): Plugin => {
  const files = fileURLToPath(new URL('./public', import.meta.url))
  let out = '', host = ''
  return {
    name: 'arquivos-pesados',
    apply: (_, { command }) => command === 'build' && !isDesktop,
    config: (_, { mode }) => {
      host = remoteHost(loadEnv(mode, fileURLToPath(new URL('.', import.meta.url))).VITE_R2_ASSETS_URL)
      return {
        define: {
          __RTM_ASSETS__: JSON.stringify(assetVersions(files)),
          __RTM_REMOTE__: JSON.stringify({ host, sizes: host ? remoteSizes(files) : {} }),
        },
      }
    },
    configResolved: ({ root, build }) => void (out = resolve(root, build.outDir)),
    closeBundle() {
      if (process.env.VERCEL && host) {
        dropRemote(out)
        this.info(`mapas, modelos, texturas e sons fora do deploy: vêm de ${host}`)
      }
      const { files: packed, before, after } = packAssets(out)
      this.info(`${packed} arquivos do 3D comprimidos: ${(before / 1e6).toFixed(1)} MB viraram ${(after / 1e6).toFixed(1)} MB`)
    },
  }
}

export default defineConfig({
  plugins: [react(), openFirst, linkCard, legalPages(), sitePages(), heavyAssets()],
  define: { __RTM_BUILD__: JSON.stringify({ sha: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'local', alpha }) },
  ...(isDesktop ? { base: './', clearScreen: false } : {}),
  // O online do Ultimate em desenvolvimento: `npm run ut-online` (o endereço dele é o de PORT, 8787 por padrão).
  server: { proxy: { '/api/ut-online': 'http://127.0.0.1:8787' } },
  // Teste que joga centenas de rounds passa de 5 s com a máquina ocupada. O limite é para teste travado, não para teste lento.
  test: {
    setupFiles: ['./src/v3/i18n/everyLocale.setup.ts'],
    testTimeout: 60_000,
    // Os testes de conta e pagamento foram escritos para o executor do Node.
    alias: { 'node:test': fileURLToPath(new URL('./server/node-test.testkit.ts', import.meta.url)) },
  },
})
