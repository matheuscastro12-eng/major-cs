import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { REAL_CLUBS } from '../../data/realTeams.ts';
import { bandColor, ClubKit, ClubWear, onSleeve } from './clubKit.ts';
import type { ClubBadge } from './clubKit.ts';

const club = (tag: string, primaryColor: string, secondaryColor = primaryColor, accentColor = primaryColor): ClubBadge => ({ tag, primaryColor, secondaryColor, accentColor });

describe('o clube no uniforme', () => {
  it('a faixa de todo clube de verdade se lê na manga dos dois lados', () => {
    for (const c of REAL_CLUBS) expect(onSleeve(bandColor(c)), c.tag).toBeGreaterThan(0.2);
  });

  it('no clube criado qualquer cor serve, até a da própria manga', () => {
    for (const hex of ['#000000', '#ffffff', '#808080', '#65768b', '#807663', '#ff6a1a']) expect(onSleeve(bandColor(club('EU', hex))), hex).toBeGreaterThan(0.2);
  });

  it('usa a cor principal, e só troca quando ela some', () => {
    const { r, g } = bandColor(club('A', '#ff2a2a', '#101010', '#ffffff'));
    expect(r).toBeGreaterThan(g * 8);
    expect(bandColor(club('B', '#65768b', '#101010', '#ffffff'))).toEqual(bandColor(club('B', '#ffffff')));
  });

  it('no intervalo os clubes trocam de lado sem refazer nada', () => {
    const wear = new ClubWear();
    const { TR, CT } = wear.sides;
    const clubs = { home: club('EU', '#ff2a2a'), rival: club('ELE', '#22c55e') };
    wear.dress(clubs, 'TR');
    const [mine, theirs] = [TR.uCrest.value, CT.uCrest.value];
    const [red, green] = [bandColor(clubs.home), bandColor(clubs.rival)];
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
