import { describe, expect, it } from 'vitest'
import { draft5Hash, legacyHash } from './portalAddress'

describe('endereço do portal DRAFT5', () => {
  it.each([
    ['#hltv', '#draft5'],
    ['#hltv/noticias', '#draft5/noticias'],
    ['#hltv/noticia/a1', '#draft5/noticia/a1'],
    ['#carreira/hltv/noticias', '#carreira/draft5/noticias'],
    ['#carreira/hltv/noticia/a1', '#carreira/draft5/noticia/a1'],
    ['#solo/hltv/time/furia', '#solo/draft5/time/furia'],
  ])('link antigo %s aparece como %s', (old, now) => {
    expect(draft5Hash(old)).toBe(now)
    expect(legacyHash(now)).toBe(old)
  })

  it.each(['', '#hub', '#carreira/hub', '#carreira/elenco', '#draft5/noticias', '#carreira/draft5/hall', '#solo/hub', '#ut/hltv'])('%s não muda', (hash) => {
    expect(draft5Hash(hash)).toBe(hash)
  })

  it('o nome antigo só conta no lugar do portal', () => {
    expect(legacyHash('#hub')).toBe('#hub')
    expect(legacyHash('#carreira/draft5')).toBe('#carreira/hltv')
    expect(draft5Hash('#carreira/inbox/hltv')).toBe('#carreira/inbox/hltv')
  })
})
