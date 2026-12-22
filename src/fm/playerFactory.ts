/** Criação de jogadores: dos stats reais do dataset e de jogadores fictícios com overall alvo. */
import { photoForNick } from '../data/media';
import agesJson from '../data/bo3-ages.json';
import type { Player } from '../types';
import { EMPTY_STATS, SKILL_KEYS, clamp, expectedSalary, fmRegionOf, marketValue, overallFor, refreshPlayer } from './dynamics';
import { fakePerson } from './names';
import { createRng, hashSeed } from './rng';
import type { Rng } from './rng';
import type { FMPlayer, PlayerAttributes, PlayerRole, Region } from './types';

const AGES = new Map(Object.entries(agesJson).map(([nick, info]) => [nick.toLowerCase(), info.age]));

const PEAK_AGE: Record<PlayerRole, number> = { Entry: 23, StarRifler: 24, AWP: 25, Lurker: 26, Support: 27, IGL: 30 };
const SECONDARY: Record<PlayerRole, PlayerRole> = {
  AWP: 'StarRifler', Entry: 'StarRifler', StarRifler: 'Entry', Lurker: 'Support', Support: 'Lurker', IGL: 'Support',
};

const stat = (value: number): number => Math.round(clamp(value, 20, 99));

/**
 * O dataset só distingue "Rifler". Aqui o melhor rifler do time vira Star Rifler e os
 * outros preenchem as vagas de Lurker e Suporte, para todo elenco ter identidade.
 */
export function assignRoles(players: readonly Player[]): PlayerRole[] {
  const taken = new Set(players.map((p) => p.role));
  const riflers = players.filter((p) => p.role === 'Rifler').sort((a, b) => b.aim - a.aim);
  const resolved = new Map<Player, PlayerRole>();
  riflers.forEach((p, index) => {
    if (index === 0) resolved.set(p, 'StarRifler');
    else if (!taken.has('Lurker')) { resolved.set(p, 'Lurker'); taken.add('Lurker'); }
    else if (!taken.has('Support')) { resolved.set(p, 'Support'); taken.add('Support'); }
    else resolved.set(p, 'StarRifler');
  });
  return players.map((p) => (p.role === 'Rifler' ? (resolved.get(p) ?? 'StarRifler') : p.role));
}

interface RawBuild {
  raw: Player;
  role: PlayerRole;
  /** Pontos retirados dos stats: corrige a inflação de ligas fracas e o tempo passado. */
  levelPenalty: number;
  season: number;
  age?: number;
  /** RNG da carreira: só mexe no que deve variar de um mundo para outro. */
  rng: Rng;
}

/**
 * Personalidade e atributos derivados usam o id como seed: são os mesmos em toda carreira, o que
 * cria um "cânone" que a comunidade pode discutir. Potencial e contrato variam por mundo.
 */
export function playerFromRaw({ raw, role, levelPenalty, season, age: forcedAge, rng }: RawBuild): FMPlayer {
  const own = createRng(hashSeed('player', raw.id));
  const nick = raw.nick.trim();
  const estimatedAge = Math.round(clamp(own.gauss(role === 'IGL' ? 27 : 23.5, 2.6), 17, 34));
  const age = forcedAge ?? AGES.get(nick.toLowerCase()) ?? estimatedAge;
  const aim = raw.aim - levelPenalty;
  const consistency = raw.consistency - levelPenalty;
  const veteran = clamp(age - 24, 0, 10);
  const isRole = (...roles: PlayerRole[]): boolean => roles.includes(role);
  const g = (mean: number, deviation: number): number => stat(own.gauss(mean, deviation));

  const attributes: PlayerAttributes = {
    aim: stat(aim),
    reflex: g(aim + (age <= 21 ? 3 : 0) - Math.max(0, age - 28) * 1.1, 2),
    spray: g(aim - (role === 'AWP' ? 6 : 1), 2.5),
    utility: g(consistency + (isRole('Support') ? 6 : isRole('IGL') ? 4 : isRole('Entry', 'AWP') ? -5 : -1), 3),
    gameSense: g(consistency + (isRole('IGL') ? 5 : isRole('Lurker', 'Support') ? 2 : -1) + veteran * 0.5, 2.5),
    clutch: g(raw.clutch - levelPenalty + (role === 'Lurker' ? 3 : 0), 2.5),
    entry: g(aim + (isRole('Entry') ? 4 : isRole('StarRifler') ? 0 : isRole('AWP') ? -10 : -6), 3),
    awp: stat(role === 'AWP' ? raw.awp - levelPenalty + own.int(0, 2) : raw.awp - levelPenalty),
    igl: stat(raw.igl - levelPenalty * (role === 'IGL' ? 0.6 : 1) + (role === 'IGL' ? veteran * 0.7 : 0)),
    composure: g(62 + (age - 20) * 1.5 + (aim - 75) * 0.5, 7),
    tiltResistance: g(54 + (age - 20) * 1.4, 13),
    ego: g(54 + (aim - 74) * 1.2, 15),
    loyalty: g(55, 16),
    professionalism: g(65 + (age - 22) * 0.8, 12),
    ambition: g(66 - (age - 22) * 0.9, 13),
    potential: 0,
  };
  return assemble({
    id: raw.id, nick, realName: raw.name, country: raw.country, age, role, attributes, season, rng,
    secondaryRole: role !== 'IGL' && raw.igl >= 70 ? 'IGL' : SECONDARY[role],
    photoUrl: photoForNick(nick) ?? null,
  });
}

export interface FakeBuild {
  id: string;
  region: Region;
  role: PlayerRole;
  targetOvr: number;
  age: number;
  /** Folga até o potencial. Sem isso, a idade decide. */
  upside?: number;
  season: number;
  usedNicks: Set<string>;
  rng: Rng;
}

export function fictionalPlayer({ id, region, role, targetOvr, age, upside, season, usedNicks, rng }: FakeBuild): FMPlayer {
  const person = fakePerson(region, usedNicks, rng);
  const g = (mean: number, deviation: number): number => stat(rng.gauss(mean, deviation));
  const attributes = {} as PlayerAttributes;
  for (const key of SKILL_KEYS) attributes[key] = g(targetOvr - 1, 5);
  if (role !== 'AWP') attributes.awp = g(targetOvr - 22, 5);
  if (role !== 'IGL') attributes.igl = g(targetOvr - 24, 6);
  attributes.tiltResistance = g(50 + (age - 18) * 2, 14);
  attributes.ego = g(52, 18);
  attributes.loyalty = g(62, 15);
  attributes.professionalism = g(60, 15);
  attributes.ambition = g(72, 13);
  attributes.potential = 0;
  // Desloca as habilidades até o overall bater com o alvo.
  for (let i = 0; i < 6; i++) {
    const gap = targetOvr - overallFor(attributes, role);
    if (gap === 0) break;
    for (const key of SKILL_KEYS) attributes[key] = stat(attributes[key] + gap);
  }
  const player = assemble({
    id, ...person, age, role, attributes, season, rng, secondaryRole: SECONDARY[role], photoUrl: null,
  });
  if (upside !== undefined) player.potential = stat(Math.max(player.ovr, player.ovr + upside));
  refreshPlayer(player);
  return player;
}

interface AssembleInput {
  id: string;
  nick: string;
  realName: string;
  country: string;
  age: number;
  role: PlayerRole;
  secondaryRole: PlayerRole;
  photoUrl: string | null;
  attributes: PlayerAttributes;
  season: number;
  rng: Rng;
}

function assemble(input: AssembleInput): FMPlayer {
  const { rng, role, attributes, age } = input;
  const peakAge = PEAK_AGE[role] + rng.int(-1, 2);
  const ovr = overallFor(attributes, role);
  const growth = age < peakAge ? (peakAge - age) * rng.float(0.5, 2.1) : 0;
  attributes.potential = stat(Math.max(ovr, ovr + growth));
  const player: FMPlayer = {
    ...attributes,
    id: input.id, nick: input.nick, realName: input.realName, country: input.country.toLowerCase(),
    region: fmRegionOf(input.country), age, peakAge, photoUrl: input.photoUrl, role, secondaryRole: input.secondaryRole, ovr,
    form: Math.round(clamp(rng.gauss(52, 8))), morale: Math.round(clamp(rng.gauss(64, 7))), fatigue: rng.int(5, 18),
    contract: { salary: 0, buyout: 0, endSeason: input.season, promisedRole: role, majorBonus: 0 },
    relationships: {}, traits: [], seasonStats: { ...EMPTY_STATS },
  };
  refreshPlayer(player);
  const salary = Math.round((expectedSalary(player) * rng.float(0.85, 1.15)) / 100) * 100;
  player.contract = {
    salary,
    buyout: Math.round((marketValue(player) * rng.float(1.05, 1.7)) / 1000) * 1000,
    endSeason: input.season + rng.weighted([0.25, 0.45, 0.3]),
    promisedRole: role,
    majorBonus: Math.round((salary * rng.float(0.5, 2)) / 500) * 500,
  };
  return player;
}
