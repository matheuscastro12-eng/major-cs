/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const isDesktop = process.env.VITE_DESKTOP_LAUNCHER === '1'

/** Folha de estilo no <head> segura o primeiro quadro até baixar. Depois da abertura, ela só segura o jogo. */
const openFirst: Plugin = {
  name: 'abertura-antes-do-css',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const sheets = html.match(/^.*<link rel="stylesheet"[^>]*href="[^"]*assets\/[^>]*>\n/gm) ?? []
      return sheets.reduce((page, sheet) => page.replace(sheet, ''), html).replace('    <div id="root">', `${sheets.join('')}    <div id="root">`)
    },
  },
}

export default defineConfig({
  plugins: [react(), openFirst],
  ...(isDesktop ? { base: './', clearScreen: false } : {}),
  // Teste que joga centenas de rounds passa de 5 s com a máquina ocupada. O limite é para teste travado, não para teste lento.
  test: { setupFiles: ['./src/v3/i18n/everyLocale.setup.ts'], testTimeout: 60_000 },
})
