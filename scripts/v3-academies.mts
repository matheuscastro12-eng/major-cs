// Os academies dos clubes do circuito, em src/v3/data/academies.json: nome, escudo, técnico e os jogadores reais.
// Uso: node scripts/v3-academies.mts [pasta com os escudos em png]
//
//  1. O que existe de verdade vem de academy-facts.json, com fonte e data. Jogador real só com 18 anos completos no dia da conferência.
//  2. Os outros clubes ganham um nome que varia por país. Todo técnico é fictício, com nome sorteado.
//  3. As vagas que sobram não entram aqui: o jogo inventa o garoto na hora, sempre o mesmo (data/academies.ts).
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isRealPlayer, REAL_CLUBS } from '../src/v3/data/realTeams.ts';
import facts from './academy-facts.json' with { type: 'json' };

interface Fact { nick: string; name: string; country: string; born?: string; age?: number; role: string; overall: number; potential: number; source: string }
interface Row { club: string; name: string; logo?: string; seen: string | null; source: string; players?: Fact[] }

const OUT = 'src/v3/data/academies.json', crests = process.argv[2];
const hash = (text: string) => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const pick = <T,>(list: readonly T[], topic: string): T => list[hash(topic) % list.length];

const WORDS: Record<string, string[]> = {
  BR: ['Academy', 'Crias', 'Base', 'Next', 'Jovens'], PT: ['Academy', 'Formação'], AR: ['Academy', 'Cantera', 'Juveniles'], MX: ['Academy', 'Cantera'], ES: ['Academy', 'Cantera'],
  RU: ['Academy', 'Junior', 'Molodezhka', 'Next'], UA: ['Academy', 'Junior', 'Youngsters'], BY: ['Academy', 'Junior'], KZ: ['Academy', 'Jas', 'Junior'], KG: ['Academy', 'Jash'],
  DE: ['Academy', 'Nachwuchs'], FR: ['Academy', 'Espoirs'], PL: ['Academy', 'Juniorzy'], TR: ['Academy', 'Altyapı', 'Genç'], CZ: ['Academy', 'Junioři'], SE: ['Academy', 'Talang', 'Rising'],
  DK: ['Talent', 'Rising', 'Academy'], FI: ['Academy', 'Juniorit'], RO: ['Academy', 'Juniori'], HU: ['Academy', 'Utánpótlás'],
};
const PLAIN = ['Academy', 'Rising', 'Junior', 'Next', 'Talent', 'Youngsters'];
const COACHES: Record<string, [first: string[], last: string[]]> = {
  'BR/SA': [['Renan', 'Thales', 'Ícaro', 'Danilo', 'Murilo', 'Joana', 'Bruna', 'Ariel', 'Nahuel', 'Caetano', 'Lorena', 'Otávio'], ['Bragança', 'Teixeira', 'Quintela', 'Sampaio', 'Vilar', 'Peixoto', 'Arantes', 'Luque', 'Figueroa', 'Moraes', 'Tavares', 'Brandão']],
  EU: [['Anton', 'Mikkel', 'Ralf', 'Ilona', 'Henrik', 'Tomasz', 'Clara', 'Joost', 'Emre', 'Radu', 'Pauline', 'Sven'], ['Lindqvist', 'Kowalczyk', 'Brandt', 'Marchal', 'Horvat', 'Dahl', 'Ferrand', 'Novotny', 'Yildirim', 'Ionescu', 'Vermeer', 'Aalto']],
  CIS: [['Artur', 'Gleb', 'Marat', 'Vera', 'Stepan', 'Daniyar', 'Oksana', 'Rodion', 'Taras', 'Yegor', 'Alina', 'Askar'], ['Belov', 'Kravets', 'Sadykov', 'Morozov', 'Hrynko', 'Zaytsev', 'Akhmetov', 'Lysenko', 'Orlov', 'Tkach', 'Gromov', 'Nurlan']],
  NA: [['Trevor', 'Marcus', 'Paige', 'Logan', 'Derek', 'Naomi', 'Curtis', 'Hannah'], ['Whitlock', 'Barrow', 'Kessler', 'Moreau', 'Delgado', 'Hargrove', 'Prescott', 'Langley']],
  ASIA: [['Batu', 'Ganzorig', 'Wei', 'Lachlan', 'Dewi', 'Hao', 'Mia', 'Tuguldur'], ['Dorjiin', 'Zhang', 'Whitaker', 'Santoso', 'Enkhbat', 'Liu', 'Hartley', 'Chuluun']],
};

/** Idade no dia da conferência. Sem data nem idade na fonte, fora. */
function ageOf({ nick, born, age }: Fact): number {
  if (!born) return age ?? 0;
  const [y, m, d] = facts.checked.split('-').map(Number), [by, bm, bd] = born.split('-').map(Number);
  if (!by || !bm || !bd) throw new Error(`Data inválida: ${nick}`);
  return y - by - Number(m < bm || (m === bm && d < bd));
}

const rows = new Map((facts.academies as Row[]).map((r) => [r.club, r])), wrong: string[] = [], coaches = new Set<string>();
const out = Object.fromEntries(REAL_CLUBS.map((club) => {
  const fact = rows.get(club.id);
  rows.delete(club.id);
  let logo: string | undefined;
  if (fact?.logo) {
    logo = `${club.id}-academy.webp`;
    const from = crests && resolve(crests, fact.logo), to = `public/logos/${logo}`;
    // Nunca aumenta: escudo pequeno fica do tamanho que veio.
    if (from && existsSync(from)) execFileSync('cwebp', ['-quiet', '-q', '86', '-alpha_q', '95', '-resize_mode', 'down_only', '-resize', '0', '256', from, '-o', to]);
    if (!existsSync(to)) wrong.push(`${club.id}: sem o arquivo do escudo`);
  }
  let coach = '';
  for (let i = 0; !coach || coaches.has(coach); i++) coach = `${pick(COACHES[club.region][0], `${club.id}-nome-${i}`)} ${pick(COACHES[club.region][1], `${club.id}-sobrenome-${i}`)}`;
  coaches.add(coach);
  const players = (fact?.players ?? []).map((p) => {
    const age = ageOf(p);
    if (age < 18) wrong.push(`${p.nick}: ${age} anos`);
    if (isRealPlayer(p.nick)) wrong.push(`${p.nick}: já joga em outro clube do jogo`);
    return [p.nick, p.name, p.country, age, p.role, p.overall, p.potential];
  });
  return [club.id, { name: fact?.name ?? `${club.name} ${pick(WORDS[club.country] ?? PLAIN, `${club.id}-academy`)}`, coach, ...(logo && { logo }), ...(fact && { real: true }), ...(players.length && { players }) }];
}));
wrong.push(...[...rows.keys()].map((id) => `${id}: fora do circuito`));
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
writeFileSync(OUT, `{\n${Object.entries(out).map(([id, a]) => `${JSON.stringify(id)}:${JSON.stringify(a)}`).join(',\n')}\n}\n`);
console.log(`${Object.keys(out).length} academies, ${facts.academies.length} de verdade, ${(facts.academies as Row[]).flatMap((r) => r.players ?? []).length} jogadores reais.`);
