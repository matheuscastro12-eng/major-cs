// Candidatos do mercado de comissão. Determinístico por clube e semana.
import { makeRng } from '../../../../engine/rng.ts';
import { clamp, hashSeed } from '../../career.ts';
import type { StaffRole } from '../types.ts';
import type { StaffAttributes, StaffCandidate } from './types.ts';

export const STAFF_ROLES: StaffRole[] = ['ASSISTENTE_TATICO', 'ANALISTA_DEMO', 'PSICOLOGO', 'OLHEIRO_CHEFE'];

/** Atributo que cada cargo mais usa. */
export const PRIMARY_ATTRIBUTE: Record<StaffRole, keyof StaffAttributes> = {
  ASSISTENTE_TATICO: 'tatica', ANALISTA_DEMO: 'analise', PSICOLOGO: 'psicologia', OLHEIRO_CHEFE: 'scouting',
};

const FIRST = ['Bruno', 'Helena', 'Marek', 'Astrid', 'Diego', 'Yulia', 'Tomás', 'Nadia', 'Kenji', 'Lívia', 'Oskar', 'Camila', 'Rafael', 'Ingrid', 'Pavel', 'Sofia'];
const LAST = ['Queiroz', 'Lindqvist', 'Novak', 'Moreau', 'Falcão', 'Ivanova', 'Bastos', 'Keller', 'Tanaka', 'Sampaio', 'Dahl', 'Peralta', 'Vianna', 'Sorokin', 'Amaral', 'Beck'];
const PER_ROLE = 2;

export const staffSalaryK = (level: number) => 2 * level;

/** Atributos de quem só tem nível: o do cargo acompanha o nível, os outros ficam na média. */
export function attributesForLevel(role: StaffRole, level: number): StaffAttributes {
  const base = 26 + level * 4;
  return { tatica: base, analise: base, psicologia: base, scouting: base, disciplina: 40 + level * 6, [PRIMARY_ATTRIBUTE[role]]: 30 + level * 13 };
}

/** Dois nomes por cargo, de níveis diferentes. */
export function rollStaffCandidates(seed: string, week: number): StaffCandidate[] {
  const rng = makeRng(hashSeed(`${seed}-comissao-${week}`));
  return STAFF_ROLES.flatMap((role) => Array.from({ length: PER_ROLE }, (_, i): StaffCandidate => {
    const level = i === 0 ? 1 + Math.floor(rng() * 2) : 3 + Math.floor(rng() * 2);
    const base = attributesForLevel(role, level);
    const attributes = Object.fromEntries(
      Object.entries(base).map(([k, v]) => [k, Math.round(clamp(v + (rng() - 0.5) * 24, 10, 99))]),
    ) as unknown as StaffAttributes;
    // Disciplina e cargo acima da média encarecem.
    const quality = (attributes[PRIMARY_ATTRIBUTE[role]] - base[PRIMARY_ATTRIBUTE[role]] + attributes.disciplina - base.disciplina) / 24;
    return {
      id: `cand-${week}-${role}-${i}`, name: `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`,
      role, level, attributes, salaryK: Math.max(1, Math.round(staffSalaryK(level) + quality)), signingFeeK: Math.max(4, Math.round(level * 9 + quality * 4)),
    };
  }));
}
