/// <reference types="node" />
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { accountPriceCents } from '../../server/payments'
import { LEGAL_PATHS } from '../legal'
import type { LegalKind } from '../legal'
import { VENUE_THEMES } from '../v3/data/tournaments'
import { LEGAL_KINDS, LEGAL_SCRIPT, legalPage } from './page'

const text = (kind: LegalKind) => readFileSync(`src/legal${LEGAL_PATHS[kind]}.html`, 'utf8')
const page = (kind: LegalKind, cents?: string, alpha = false) => legalPage(kind, text(kind), { sheets: '<link rel="stylesheet" href="/assets/index.css">', site: 'roadtomajor.com.br', alpha, cents })
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const article = (html: string) => /<article>([\s\S]*?)<\/article>/.exec(html)![1]

describe('páginas jurídicas', () => {
  // Resumo do texto publicado: as três páginas de 27 de dezembro de 2026 (cinco campeonatos grátis, Woovi, indicação de amigos e lançamento só com a carreira, a pedido do Matheus). É contrato com quem pagou:
  // se este teste quebrar, o texto mudou, e a mudança precisa da aprovação do dono e de data nova.
  it.each<[LegalKind, string]>([
    ['terms', '5aaec2c4920a1e761f5eae0ac58f608c875fbf50bcfd03dfd4c6b517537fa397'],
    ['privacy', 'a55528d10cbb6e4eede9d4d836c9918c1b1fed4f73c8c8156e15bb21a56d2e2e'],
    ['refund', '15440e0ef7dd7f09f3979ff1070c0ca711729c86c4928e4fa2a3de4f94962847'],
  ])('%s: o texto é o aprovado, palavra por palavra', (kind, sum) => {
    expect(createHash('sha256').update(words(article(page(kind)))).digest('hex')).toBe(sum)
  })

  it.each([undefined, '', '2000', '3500', ' 3500\n', '\uFEFF3500', '99', 'abc', '1990.4'])('os termos citam o preço que o servidor cobra (PIX_PRICE_CENTS = %j)', (cents) => {
    const before = process.env.PIX_PRICE_CENTS
    if (cents === undefined) delete process.env.PIX_PRICE_CENTS
    else process.env.PIX_PRICE_CENTS = cents
    const charged = (accountPriceCents() / 100).toFixed(2).replace('.', ',')
    if (before === undefined) delete process.env.PIX_PRICE_CENTS
    else process.env.PIX_PRICE_CENTS = before
    expect(words(page('terms', cents))).toContain(`2. O que é a conta de R$ ${charged}`)
  })

  it('os textos dizem o que o jogo faz: a trava, a Woovi no Pix e a indicação', () => {
    const terms = words(page('terms')), privacy = words(page('privacy'))
    expect(terms).toContain('os cinco primeiros campeonatos são gratuitos')
    expect(terms).toContain('8 dias depois do segundo pagamento')
    expect(terms).not.toMatch(/Não existe compra obrigatória, conteúdo jogável exclusivo/)
    expect(privacy).toContain('a Woovi processa o Pix e o Stripe processa o cartão')
    expect(privacy).toContain('A exclusão da conta apaga também o link de indicação')
    expect(privacy).not.toContain('todos os modos')
  })

  it('cada página leva às outras, marca a atual e não carrega o jogo', () => {
    for (const kind of LEGAL_KINDS) {
      const html = page(kind)
      for (const other of LEGAL_KINDS) expect(html).toContain(`<a href="${LEGAL_PATHS[other]}"${other === kind ? ' aria-current="page"' : ''}>`)
      expect(html).toContain(`<link rel="canonical" href="https://roadtomajor.com.br${LEGAL_PATHS[kind]}" />`)
      expect(html.match(/<script[^>]*>/g)).toEqual(['<script>'])
      expect(html).toContain(LEGAL_SCRIPT)
      expect(html).not.toContain('{preço}')
      expect(html).not.toContain('noindex')
      expect(page(kind, undefined, true)).toContain('noindex')
    }
  })

  it('usa a cor da casa', () => {
    expect(page('terms')).toContain(`--accent: ${VENUE_THEMES.rio.accent}; --secondary: ${VENUE_THEMES.rio.accentSoft}`)
  })
})
