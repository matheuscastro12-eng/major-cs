/** Gerador de jogadores e marcas fictícias. Nenhum nome daqui representa uma pessoa ou empresa real. */
import type { Region, Sponsor } from './types';
import type { Rng } from './rng';

const PEOPLE: Record<Region, { countries: string[]; first: string[]; last: string[] }> = {
  SA: {
    countries: ['br', 'br', 'br', 'br', 'ar', 'uy', 'cl', 'pe'],
    first: ['Caio', 'Davi', 'Enzo', 'Rafael', 'Thiago', 'Bruno', 'Igor', 'Matías', 'Joaquín', 'Vitor', 'Otávio', 'Kauã'],
    last: ['Sampaio', 'Teixeira', 'Moura', 'Batista', 'Figueira', 'Quintana', 'Acosta', 'Peixoto', 'Vilela', 'Barreto'],
  },
  EU: {
    countries: ['dk', 'se', 'fr', 'de', 'pl', 'fi', 'es', 'gb', 'pt', 'tr'],
    first: ['Emil', 'Oskar', 'Lucas', 'Jonas', 'Mikkel', 'Kacper', 'Elias', 'Hugo', 'Noah', 'Adrien', 'Deniz', 'Tomás'],
    last: ['Holm', 'Lindqvist', 'Moreau', 'Brandt', 'Nowicki', 'Salo', 'Ferreira', 'Whitlock', 'Aydin', 'Vestergaard'],
  },
  CIS: {
    countries: ['ru', 'ru', 'kz', 'by', 'uz', 'ge'],
    first: ['Artyom', 'Nikita', 'Danil', 'Timur', 'Ilya', 'Ruslan', 'Kirill', 'Alikhan', 'Maksim', 'Yegor'],
    last: ['Orlov', 'Sadykov', 'Belov', 'Karimov', 'Zaytsev', 'Morozov', 'Tarasov', 'Abenov', 'Lysenko', 'Gromov'],
  },
  NA: {
    countries: ['us', 'us', 'us', 'ca', 'ca', 'mx'],
    first: ['Tyler', 'Jordan', 'Mason', 'Ethan', 'Logan', 'Dylan', 'Carter', 'Owen', 'Diego', 'Wyatt'],
    last: ['Brooks', 'Hayes', 'Whitaker', 'Nguyen', 'Tremblay', 'Collins', 'Ramirez', 'Foster', 'Bennett', 'Shaw'],
  },
  ASIA: {
    countries: ['mn', 'mn', 'cn', 'cn', 'au', 'kr', 'id', 'in'],
    first: ['Temuulen', 'Bataar', 'Wei', 'Jian', 'Hao', 'Min-jae', 'Liam', 'Arjun', 'Rizky', 'Anand'],
    last: ['Bold', 'Ganzorig', 'Zhou', 'Lin', 'Xu', 'Kwon', 'Harris', 'Mehta', 'Pratama', 'Enkhbayar'],
  },
};

const NICK_START = ['vex', 'kry', 'zan', 'nox', 'hex', 'lum', 'fro', 'dra', 'kai', 'syn', 'ryo', 'ghu', 'tek', 'pyr', 'ozz', 'juno', 'mav', 'quill', 'bly', 'cro'];
const NICK_END = ['o', 'er', 'ix', 'zera', 'en', 'yx', 'ito', 'ar', 'us', 'ik', 'ão', 'ez', 'on', 'ty', 'ow', 'ane'];

export interface FakePerson {
  nick: string;
  realName: string;
  country: string;
}

/** (rascunho) Sorteia uma identidade e reserva o nick em `usedNicks` (minúsculos). */
export function fakePerson(region: Region, usedNicks: Set<string>, rng: Rng): FakePerson {
  const pool = PEOPLE[region];
  let nick = '';
  for (let attempt = 0; nick === '' || usedNicks.has(nick.toLowerCase()); attempt++) {
    nick = rng.pick(NICK_START) + rng.pick(NICK_END);
    if (rng.chance(0.2)) nick = nick[0].toUpperCase() + nick.slice(1);
    if (attempt > 8) nick += String(rng.int(1, 999));
  }
  usedNicks.add(nick.toLowerCase());
  return { nick, realName: `${rng.pick(pool.first)} ${rng.pick(pool.last)}`, country: rng.pick(pool.countries) };
}

const STAFF_NAMES: Record<Region, string[]> = {
  SA: ['Helena Prado', 'Rodrigo Salles', 'Marcela Duarte', 'Nando Vieira'],
  EU: ['Freja Damgaard', 'Marek Dudek', 'Claire Vasseur', 'Anton Berg'],
  CIS: ['Vera Kuznetsova', 'Oleg Sorokin', 'Aigerim Nur', 'Pavel Zhuk'],
  NA: ['Dana Whitfield', 'Marcus Lee', 'Joanna Price', 'Eli Romero'],
  ASIA: ['Oyuna Bat', 'Chen Yu', 'Priya Nair', 'Sam Whitford'],
};

export const staffName = (region: Region, rng: Rng): string => rng.pick(STAFF_NAMES[region]);

const BRANDS: { name: string; category: Sponsor['category'] }[] = [
  { name: 'Vortex Gear', category: 'peripherals' },
  { name: 'Kinetik Mice', category: 'peripherals' },
  { name: 'Relâmpago Energy', category: 'energy' },
  { name: 'Turbina Zero', category: 'energy' },
  { name: 'Norte Streetwear', category: 'apparel' },
  { name: 'Trama Uniformes', category: 'apparel' },
  { name: 'FibraMax', category: 'telecom' },
  { name: 'PingBaixo Telecom', category: 'telecom' },
  { name: 'Banco Órbita', category: 'fintech' },
  { name: 'Cofrin', category: 'fintech' },
  { name: 'Obsidian Monitors', category: 'hardware' },
  { name: 'Núcleo PCs', category: 'hardware' },
];

export function fakeSponsor(id: string, monthly: number, endSeason: number, takenNames: readonly string[], rng: Rng): Sponsor {
  const free = BRANDS.filter((brand) => !takenNames.includes(brand.name));
  const brand = rng.pick(free.length > 0 ? free : BRANDS);
  return {
    id,
    name: brand.name,
    category: brand.category,
    monthly: Math.max(500, Math.round(monthly / 100) * 100),
    endSeason,
    minFanHype: rng.int(10, 35),
    patience: rng.int(60, 85),
  };
}
