import type { ScenarioId } from './types';

/** Lista leve de cenários: deixa a tela de planos carregar sem puxar o dataset de 80 times. */
export const SCENARIO_IDS: readonly ScenarioId[] = [
  'open_qualifier', 'fallen_giant', 'br_last_dance', 'club_title_race', 'club_rebuild', 'weekly_challenge', 'pro_bankrupt_giant', 'pro_historic_2016',
];

/** Assumir um clube real é o modo base: vale em qualquer plano e não conta entre as histórias liberadas. */
export const CLUB_MODE_IDS: readonly ScenarioId[] = ['club_title_race', 'club_rebuild'];
