import { MAX_ROSTER, STARTERS } from '../dynamics';
import type { CareerState } from '../types';

/** Percorre tudo e falha em NaN, Infinity, undefined ou função: o estado precisa caber em JSON. */
export function assertCleanData(value: unknown, path = 'state'): void {
  if (value === undefined || typeof value === 'function') throw new Error(`Valor não serializável em ${path}`);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`Número inválido em ${path}`);
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) assertCleanData(child, `${path}.${key}`);
  }
}

/** Regras que nenhuma semana pode quebrar. */
export function assertCareerInvariants(state: CareerState): void {
  assertCleanData(state);
  const owners = new Map<string, string>();
  for (const team of Object.values(state.teams)) {
    if (team.rosterIds.length < STARTERS || team.rosterIds.length > MAX_ROSTER) throw new Error(`${team.name} com ${team.rosterIds.length} jogadores`);
    for (const id of team.rosterIds) {
      if (!state.players[id]) throw new Error(`${team.name} aponta para jogador inexistente ${id}`);
      if (owners.has(id)) throw new Error(`${id} está em ${owners.get(id)} e ${team.id}`);
      owners.set(id, team.id);
    }
    for (const meter of [team.boardConfidence, team.fanHype, team.chemistry, ...Object.values(team.mapMastery)]) {
      if (meter < 0 || meter > 100) throw new Error(`${team.name} com barra fora de 0..100: ${meter}`);
    }
  }
  for (const id of state.freeAgentIds) if (owners.has(id)) throw new Error(`Free agent ${id} também tem clube`);
  for (const p of Object.values(state.players)) {
    for (const meter of [p.morale, p.form, p.fatigue]) if (meter < 0 || meter > 100) throw new Error(`${p.nick} com barra fora de 0..100`);
    for (const stat of [p.ovr, p.potential, p.aim, p.reflex, p.igl, p.ego]) if (stat < 1 || stat > 99) throw new Error(`${p.nick} com atributo fora de 1..99`);
    if (p.potential < p.ovr) throw new Error(`${p.nick} com potencial abaixo do overall`);
  }
  if (new Set(state.rankingIds).size !== Object.keys(state.teams).length) throw new Error('Ranking incompleto');
}

/** Congela em profundidade: qualquer mutação do estado de entrada vira TypeError. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}
