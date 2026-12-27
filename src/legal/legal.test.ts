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
  // Resumo do texto publicado: termos e privacidade de 26 de dezembro de 2026 (trava da segunda temporada, Woovi e indicação de amigos, pedido do Matheus), reembolso de 22 de junho de 2026. É contrato com quem pagou:
  // se este teste quebrar, o texto mudou, e a mudança precisa da aprovação do dono e de data nova.
  it.each<[LegalKind, string]>([
    ['terms', '544fb137e7d773284c79d944a653d982869a31806c95417d74ddb357ea8e9fe5'],
    ['privacy', 'b215ec6e303bec25d4786621a32af0ffbbdf11269f9aa260879cff5c002fc662'],
    ['refund', '9aa83dbb38e34bac7558c3b0039b52573ca80de779ca5458ecd766d27d5de90d'],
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
    expect(terms).toContain('a primeira temporada completa é gratuita')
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
