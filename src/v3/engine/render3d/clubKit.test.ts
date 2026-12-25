import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { bandColor, ClubKit, ClubWear, reads } from './clubKit.ts';
import type { ClubBadge } from './clubKit.ts';
import { BANDED } from './players3d.ts';

const club = (tag: string, primaryColor: string, secondaryColor = primaryColor, accentColor = primaryColor): ClubBadge => ({ tag, primaryColor, secondaryColor, accentColor });

describe('o clube no uniforme', () => {
  const band = (c: ClubBadge) => bandColor(c, BANDED);

  it('a faixa de todo clube de verdade se lê na manga e no colete dos dois lados', () => {
    for (const c of REAL_CLUBS) expect(reads(band(c), BANDED), c.tag).toBeGreaterThan(0.16);
  });

  it('no clube criado qualquer cor serve, até preto ou a cor de um dos panos', () => {
    for (const hex of ['#000000', '#ffffff', '#808080', '#ff6a1a', ...BANDED.map((cloth) => `#${cloth.toString(16).padStart(6, '0')}`)]) expect(reads(band(club('EU', hex)), BANDED), hex).toBeGreaterThan(0.16);
  });

  it('usa a cor principal, e só troca quando ela some', () => {
    const { r, g } = band(club('A', '#ff2a2a', '#101010', '#ffffff'));
    expect(r).toBeGreaterThan(g * 8);
    // Preto some no colete: vai a segunda cor. Cinza some na camisa do CT, e a segunda, no colete: vai a terceira.
    expect(band(club('B', '#101010', '#22c55e', '#0b0b0b'))).toEqual(band(club('B', '#22c55e')));
    expect(band(club('C', '#65768b', '#101010', '#ff2a2a'))).toEqual(band(club('C', '#ff2a2a')));
    expect(band(club('D', '#101010'))).toEqual(band(club('D', '#ffffff')));
  });

  it('no intervalo os clubes trocam de lado sem refazer nada', () => {
    const wear = new ClubWear();
    const { TR, CT } = wear.sides;
    const clubs = { home: club('EU', '#ff2a2a'), rival: club('ELE', '#22c55e') };
    wear.dress(clubs, 'TR');
    const [mine, theirs] = [TR.uCrest.value, CT.uCrest.value];
    const [red, green] = [bandColor(clubs.home, []), bandColor(clubs.rival, [])];
    expect(TR.uClub.value).toEqual(red);
    expect(CT.uClub.value).toEqual(green);
    wear.dress(clubs, 'CT');
    expect(CT.uCrest.value).toBe(mine);
    expect(TR.uCrest.value).toBe(theirs);
    expect(CT.uClub.value).toEqual(red);
    // A tela remonta o objeto a cada desenho: com o mesmo clube, o remendo é o mesmo.
    wear.dress({ home: { ...clubs.home }, rival: { ...clubs.rival } }, 'CT');
    expect(CT.uCrest.value).toBe(mine);
    wear.dispose();
  });

  it('sem clube, ou sem onde desenhar, o remendo é liso e da cor da faixa', () => {
    for (const kit of [new ClubKit(null), new ClubKit(club('EU', '#ff2a2a'))]) {
      const data = (kit.crest as THREE.DataTexture).image.data!;
      const seen = new THREE.Color().setRGB(data[0] / 255, data[1] / 255, data[2] / 255, THREE.SRGBColorSpace);
      expect(seen.getHexString()).toBe(kit.band.getHexString());
    }
  });
});
