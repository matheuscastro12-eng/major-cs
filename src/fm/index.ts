/**
 * Porta de entrada da engine v2 para a UI.
 *
 * Este módulo puxa os datasets (cerca de 300 kB de JSON). Importe com `import()` dinâmico para
 * manter o bundle inicial leve, como a v1 já faz com a tela de carreira.
 */
export * from './types';
export * from './careerStore';
export * from './market';
export * from './matchEngine';
export * from './monetization';
export { STORY_LIBRARY, applyEventChoice, describeEffect, eligibleEvents, openEvents } from './narrative';
export { createRng, decodeSeed, encodeSeed, hashSeed, isoWeek, weeklyChallengeSeed } from './rng';
export type { Rng } from './rng';
export {
  REGION_NAMES, ROLE_LABELS, SKILL_KEYS, buildSquad, dressingRoom, marketValue, expectedSalary, money, relationOf, roleWeight, seasonRating,
  teamStrength, userRoster, userStarters, userTeam,
} from './dynamics';
export { GOAL_LABELS, STAGE_LABELS } from './season';
export { currentFixtures, standings } from './tournament';
export { TWIST_LABELS, hydrateRealWorld, scenarioById } from './worldGen';
export { createMemoryStorage } from './storage';
export type { StorageLike } from './storage';
