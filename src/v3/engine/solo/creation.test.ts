import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../engine/rng.ts';
import { getClubById, PLAYER_ROLES, regionOfNation } from '../../data/realTeams.ts';
import { SEASON_CALENDAR } from '../../data/tournaments.ts';
import type { LiveMatchState } from '../../types.ts';
import {
  createSoloCareer, createSoloMatch, drawAppearance, FACE_COUNT, FACIAL_HAIRS, generateSoloKeyMoment, HAIR_COLORS, HAIR_STYLES, HEADSET_STYLES, homeEvents, momentOdds,
  ROLE_MOMENTS, SKIN_TONES, SOLO_AGES, SOLO_ARCHETYPES, SOLO_COUNTRIES, SOLO_PLAYER_ID, soloAcademies, soloStart, soloSuitors, STAGE_PRESSURE, stagePoints,
} from './soloCareer.ts';
import type { SoloArchetype, SoloKeyMoment, SoloMomentKind } from './soloCareer.ts';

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

  it('cada função tem um estilo que rende tanto quanto o melhor nela, e um momento que é a cara dela', () => {
    for (const role of PLAYER_ROLES) {
      const overall = (archetype: SoloArchetype) => soloStart({ role, archetype, age: 17, seed: 7 }).overall;
      const best = STYLES.find((a) => SOLO_ARCHETYPES[a].bestRole === role)!;
      expect(overall(best)).toBeGreaterThanOrEqual(Math.max(...STYLES.map(overall)) - 1);
    }
    expect(new Set(PLAYER_ROLES.map((role) => ROLE_MOMENTS[role][0][0])).size).toBe(PLAYER_ROLES.length);
  });

  it('o acerto que a tela mostra é a média das três jogadas que o momento oferece na partida', () => {
    const scenes: Partial<LiveMatchState>[] = [
      { roundPhase: 'setup', roundElapsedSec: 15 }, { roundPhase: 'setup', roundElapsedSec: 7, ecoSide: 'TR' }, { roundPhase: 'execute' },
      { roundPhase: 'execute', c4State: 'planted', c4TimerSec: 20 }, { roundPhase: 'execute', clutch: { unitId: SOLO_PLAYER_ID, against: 1 } },
    ];
    for (const role of PLAYER_ROLES) {
      const { player, ...state } = createSoloCareer({ nick: 'faísca', age: 17, role, archetype: 'AGRO_ENTRY', seed: 7, startPath: 'ACADEMIA' });
      const match = createSoloMatch({ ...state, player })!, found = new Map<SoloMomentKind, SoloKeyMoment>();
      for (const userSide of ['TR', 'CT'] as const) for (let round = 1; round < 90; round++) for (const scene of scenes) {
        // No clutch, mano a mano: cada adversário a mais pesa numa conta própria.
        const units = match.units.filter((u, i) => !scene.clutch || u.id === SOLO_PLAYER_ID || i === 5)
          .map((u) => ({ ...u, side: (u.side === match.userSide) === (userSide === 'TR') ? 'TR' as const : 'CT' as const, ...(role === 'AWP' && { weapon: 'AWP' as const }) }));
        const m = { ...match, ...scene, round, userSide, units };
        const moment = generateSoloKeyMoment(m, player);
        if (moment) found.set(moment.kind, moment);
      }
      const { tilt } = match.units.find((u) => u.id === SOLO_PLAYER_ID)!;
      for (const [kind] of ROLE_MOMENTS[role]) {
        const { choices } = found.get(kind)!;
        expect(Math.abs(momentOdds(kind, player.attributes) + tilt * 0.06 - choices.reduce((n, c) => n + c.successPct, 0) / choices.length)).toBeLessThan(0.6);
      }
    }
  });

  it('o estilo da função melhora o momento que é a cara dela', () => {
    for (const role of PLAYER_ROLES) {
      const archetype = STYLES.find((a) => SOLO_ARCHETYPES[a].bestRole === role)!, [kind] = ROLE_MOMENTS[role][0];
      const { attributes, added } = soloStart({ role, archetype, age: 17, seed: 7 });
      expect(momentOdds(kind, attributes)).toBeGreaterThan(momentOdds(kind, attributes.map((v, i) => v - added[i]) as typeof attributes) + 1);
    }
  });

  it('quem procura é clube da base da região, com o titular da função, e o primeiro contrato é de um dos três', () => {
    for (const nationality of SOLO_COUNTRIES) for (const role of PLAYER_ROLES) {
      const region = regionOfNation(nationality), suitors = soloSuitors({ role, nationality, seed: 41 });
      expect(new Set(suitors.map((s) => s.clubId)).size).toBe(3);
      for (const { clubId, clubName, holder } of suitors) {
        const club = getClubById(clubId)!;
        expect([club.tier, club.region, club.name]).toEqual([3, region, clubName]);
        expect(club.players).toContainEqual(expect.objectContaining({ nick: holder.nick, role, overall: holder.overall, isStarter: true }));
      }
      expect(soloAcademies(region)).toBeGreaterThan(suitors.length);
      const { contract } = createSoloCareer({ nick: 'faísca', nationality, role, archetype: 'FRIO_CLUTCH', age: 17, seed: 41, startPath: 'ACADEMIA' });
      expect(suitors.map((s) => s.clubId)).toContain(contract!.clubId);
    }
    const clubs = new Set(Array.from({ length: 60 }, (_, seed) => createSoloCareer({ nick: 'faísca', role: 'ENTRY', archetype: 'AGRO_ENTRY', age: 17, seed, startPath: 'ACADEMIA' }).contract!.clubId));
    expect(clubs.size).toBeGreaterThan(6);
  });

  it('nenhum país se repete na lista', () => {
    expect(new Set(SOLO_COUNTRIES).size).toBe(SOLO_COUNTRIES.length);
  });
});

describe('jogar em casa', () => {
  const at = (nationality: string, perks: 'PULSO_PALCO'[] = []) => ({ nationality, perks }),
    rio = { venueId: 'rio', pressure: 'MAXIMA' } as const,
    full = STAGE_PRESSURE.MAXIMA;

  it('a arena cheia tira de quem vem de fora e soma para quem é do país; Pulso de Palco soma por cima', () => {
    expect(stagePoints(at('SE'), rio)).toBe(-full);
    expect(stagePoints(at('BR'), rio)).toBe(full / 2);
    expect(stagePoints(at('SE', ['PULSO_PALCO']), rio)).toBe(full / 2);
    expect(stagePoints(at('BR', ['PULSO_PALCO']), rio)).toBe(full);
    expect(stagePoints(at('BR'), undefined)).toBe(0);
  });

  it('o circuito online não é a casa de ninguém', () => {
    for (const nation of SOLO_COUNTRIES) expect(stagePoints(at(nation), { venueId: 'bootcamp', pressure: 'MEDIA' })).toBe(-STAGE_PRESSURE.MEDIA);
  });

  it('os torneios em casa são os de arena cheia do calendário, uma vez cada, do que mais pesa ao que menos pesa', () => {
    const big = SEASON_CALENDAR.flatMap((w) => w.tournaments).filter((t) => STAGE_PRESSURE[t.pressure] >= STAGE_PRESSURE.ALTA);
    const homes = SOLO_COUNTRIES.map((nation) => homeEvents(nation));
    expect(homes.some((list) => list.length > 1)).toBe(true);
    for (const list of homes) {
      expect(new Set(list.map((e) => e.name)).size).toBe(list.length);
      expect(list.map((e) => e.toll)).toEqual(list.map((e) => e.toll).sort((a, b) => b - a));
      for (const { name, push, toll } of list) expect([big.some((t) => t.name === name && STAGE_PRESSURE[t.pressure] === toll), push]).toEqual([true, toll / 2]);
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
