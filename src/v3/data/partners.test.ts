import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { eventLogo, partnerLogo, partnersOf, PARTNER_RANKS } from './partners';
import { REAL_CLUBS } from './realTeams';
import { SEASON_CALENDAR } from './tournaments';

const onDisk = (url: string | undefined) => !!url && existsSync(`public${url}`);

describe('marcas', () => {
  it('todo clube, em toda faixa, tem três patrocinadores diferentes e com arte no pacote', () => {
    for (const { id } of REAL_CLUBS)
      for (const rank of [1, PARTNER_RANKS[0] + 1, PARTNER_RANKS[1] + 1]) {
        const names = partnersOf(id, rank);
        expect(new Set(names).size, id).toBe(3);
        expect(names.filter((n) => !onDisk(partnerLogo(n))), id).toEqual([]);
      }
  });

  it('só troca de marca quem troca de faixa', () => {
    expect(partnersOf('furia', 2)).toEqual(partnersOf('furia', PARTNER_RANKS[0]));
    expect(partnersOf('furia', PARTNER_RANKS[0] + 1)).not.toEqual(partnersOf('furia', PARTNER_RANKS[0]));
  });

  it('marca inventada de save antigo e o conselho ficam sem arte', () => {
    expect([partnerLogo('Volt Energia'), partnerLogo('Conselho do clube'), partnerLogo(undefined)]).toEqual([undefined, undefined, undefined]);
  });

  it('a marca do campeonato existe no pacote, e a específica vence a geral', () => {
    const urls = SEASON_CALENDAR.flatMap((w) => w.tournaments).flatMap((e) => eventLogo(e.name) ?? []);
    expect(urls.length).toBeGreaterThan(20);
    expect(urls.filter((u) => !onDisk(u))).toEqual([]);
    expect([eventLogo('BLAST Rivals Spring'), eventLogo('BLAST Open Fall'), eventLogo('Cash Cup 1')]).toEqual(['/events/rivals.webp', '/events/blast.webp', undefined]);
  });
});
