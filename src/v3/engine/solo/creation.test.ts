import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { getClubById, PLAYER_ROLES, regionOfNation } from '../../data/realTeams.ts';
import {
  createSoloCareer, drawAppearance, FACE_COUNT, FACIAL_HAIRS, HAIR_COLORS, HAIR_STYLES, HEADSET_STYLES, ROLE_MOMENTS, SKIN_TONES, SOLO_AGES, SOLO_ARCHETYPES,
  SOLO_CITIES, soloStart, soloSuitors,
} from './soloCareer.ts';
import type { SoloArchetype } from './soloCareer.ts';

const STYLES = Object.keys(SOLO_ARCHETYPES) as SoloArchetype[];

describe('o que a tela de criação mostra', () => {
  it('a ficha da prévia é a ficha com que o jogador nasce, em toda função, estilo e idade', () => {
    for (const role of PLAYER_ROLES) for (const archetype of STYLES) for (const age of SOLO_AGES) {
      const start = soloStart({ role, archetype, age, seed: 90210 });
      const { player } = createSoloCareer({ nick: 'faísca', city: 'Recife', nationality: 'PT', role, archetype, age, seed: 90210 });
      expect([player.attributes, player.overall, player.potential, player.age]).toEqual([start.attributes, start.overall, start.potential, age]);
    }
  });

  it('a parte do estilo é exatamente o que ele soma', () => {
    for (const archetype of STYLES) expect(soloStart({ role: 'ENTRY', archetype, age: 17, seed: 7 }).added).toEqual(SOLO_ARCHETYPES[archetype].bonus);
  });

  it('mais novo começa mais cru e vai mais longe', () => {
    const [young, , , old] = SOLO_AGES.map((age) => soloStart({ role: 'AWP', archetype: 'AWP_IMPACTO', age, seed: 3 }));
    expect(young.overall).toBeLessThan(old.overall);
    expect(young.potential).toBeGreaterThan(old.potential);
  });

  it('cada função tem o estilo que rende mais nela e um momento que é a cara dela', () => {
    for (const role of PLAYER_ROLES) {
      const overall = (archetype: SoloArchetype) => soloStart({ role, archetype, age: 17, seed: 7 }).overall;
      const best = STYLES.find((a) => SOLO_ARCHETYPES[a].bestRole === role)!;
      for (const archetype of STYLES) expect(overall(best)).toBeGreaterThanOrEqual(overall(archetype));
    }
    expect(new Set(PLAYER_ROLES.map((role) => ROLE_MOMENTS[role][0][0])).size).toBe(PLAYER_ROLES.length);
  });

  it('quem procura é clube da base da região, com o titular da função para ser passado', () => {
    for (const nation of ['BR', 'DE', 'KZ', 'CN', 'US']) for (const role of PLAYER_ROLES) {
      const region = regionOfNation(nation), suitors = soloSuitors(role, region);
      expect(suitors).toHaveLength(3);
      for (const { clubId, clubName, holder } of suitors) {
        const club = getClubById(clubId)!;
        expect([club.tier, club.region, club.name]).toEqual([3, region, clubName]);
        expect(club.players).toContainEqual(expect.objectContaining({ nick: holder.nick, role, overall: holder.overall, isStarter: true }));
      }
      expect(suitors.map((s) => s.holder.overall)).toEqual(suitors.map((s) => s.holder.overall).sort((a, b) => a - b));
    }
  });

  it('todo país oferecido tem cidades para escolher', () => {
    for (const cities of Object.values(SOLO_CITIES)) {
      expect(cities.length).toBeGreaterThan(1);
      expect(new Set(cities).size).toBe(cities.length);
    }
  });
});

describe('aparência', () => {
  it('o sorteio só usa o que a tela oferece, e a mesma semente dá a mesma cara', () => {
    for (let seed = 0; seed < 200; seed++) {
      const look = drawAppearance(makeRng(seed));
      expect(look).toEqual(drawAppearance(makeRng(seed)));
      expect(SKIN_TONES).toContain(look.skinTone);
      expect(HAIR_STYLES).toContain(look.hairStyle);
      expect(HAIR_COLORS).toContain(look.hairColor);
      expect(FACIAL_HAIRS).toContain(look.facialHair);
      expect(HEADSET_STYLES).toContain(look.headsetStyle);
      expect(look.face).toBeGreaterThanOrEqual(0);
      expect(look.face).toBeLessThan(FACE_COUNT);
    }
  });

  it('o rosto escolhido fica no save; quem não escolheu continua sem rosto', () => {
    const base = { nick: 'faísca', age: 17, city: 'Recife', role: 'ENTRY', archetype: 'AGRO_ENTRY', seed: 7 } as const;
    expect(createSoloCareer({ ...base, appearance: { face: 3, hairStyle: 'COQUE' } }).player.appearance).toMatchObject({ face: 3, hairStyle: 'COQUE' });
    expect(createSoloCareer(base).player.appearance.face).toBeUndefined();
  });
});
