/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LEGAL_PATHS } from './legal'
import { movedTo } from './oldAddress'

const at = (href: string) => movedTo(new URL(href, 'https://roadtomajor.com.br'))
const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] }
/** Só o que estas regras usam: grupo com alternativas e `:path*`. */
const served = (path: string) => rewrites.find(({ source }) => new RegExp(`^${source.replace('/:path*', '(/.*)?')}$`).test(path))?.destination

describe('endereços do site antigo', () => {
  // Os do vercel.json, do sitemap e das telas da produção.
  it.each([
    ['/jogar', '/#hub'],
    ['/diario', '/#hub'],
    ['/jogo/draft', '/#hub'],
    ['/jogo/partida/detalhes', '/#hub'],
    ['/perfil', '/#perfil'],
    ['/criar-manager', '/#perfil'],
    ['/ranking', '/#hltv/ranking'],
    ['/hall', '/#hltv/hall'],
    ['/ultimate', '/#ut'],
    ['/ultimateteam', '/#ut'],
    ['/ultimate-team', '/#ut'],
    ['/online', '/#ut'],
    ['/online/AB12C', '/#ut'],
    ['/road-to-pro', '/#solo'],
    ['/carreira', '/#carreira'],
    ['/carreira/saves', '/#carreira'],
    ['/carreira/jogador/123', '/#carreira'],
    ['/editor', '/#carreira'],
    ['/major-singapore', '/'],
    ['/banners', '/'],
    ['/design', '/'],
    ['/premium', '/#entrar/criar'],
    ['/jogar/', '/#hub'],
  ])('%s abre a página do jogo e cai em %s', (path, to) => {
    expect(served(path)).toBe('/index.html')
    expect(at(path)).toBe(to)
  })

  it('leva junto o que vem depois do ?, que é por onde o pagamento volta', () => {
    expect(at('/jogar?conta=ok&cs=cs_test_$&1')).toBe('/?conta=ok&cs=cs_test_$&1#hub')
    // Quem desiste no Stripe volta pelo mesmo caminho.
    expect(at('/jogar?conta=cancelada')).toBe('/?conta=cancelada#hub')
    expect(at('/ultimate?coins=ok')).toBe('/?coins=ok#ut')
    expect(at('/diario?ref=daily&utm_source=share')).toBe('/?ref=daily&utm_source=share#hub')
    expect(at('/major-singapore?p=abc')).toBe('/?p=abc')
  })

  it.each([
    ['/#hall', '/#hltv/hall'],
    ['/#banners', '/'],
    ['/#admin', '/admin'],
    ['/#carreira-crm', '/admin'],
    ['/#carreira-acessos', '/admin/receita'],
  ])('tela antiga por #: %s vai para %s', (from, to) => expect(at(from)).toBe(to))

  it.each(['/', '/?ref=x', '/#hub', '/#carreira/elenco', '/#hltv/hall', '/admin/receita', '/termos', '/constructor'])('%s já é daqui e fica como está', (href) => expect(at(href)).toBeNull())

  it('a sala com um amigo fica no endereço do convite, e a página abre', () => {
    expect(at('/online?sala=ABC234')).toBeNull()
    expect(served('/online')).toBe('/index.html')
    expect(at('/online?ref=x')).toBe('/?ref=x#ut')
  })

  it('os textos jurídicos têm página própria, e arquivo que falta continua 404', () => {
    for (const path of Object.values(LEGAL_PATHS)) expect(served(path)).toBe(`${path}.html`)
    for (const path of ['/assets/index-velho.js', '/players/x.webp', '/api/account', '/jogarx', '/nada', '/og.jpg']) expect(served(path)).toBeUndefined()
  })
})
