// Quintetos da casa, usados nos Squad Battles e como comunidade da Arena.
import { pick } from '../../../engine/rng.ts';
import type { Rng } from '../../../engine/rng.ts';
import { PLAYER_ROLES } from '../../data/realTeams.ts';
import { createUtCard, UT_CARD_CATALOG } from './cards.ts';
import type { UtCard, UtCardTemplate } from './types.ts';

export const BOT_CLUBS: [name: string, tag: string, color: string][] = [
  ['Lan do Tião', 'TIAO', '#E0A030'], ['Fumaça & Fé', 'FUMO', '#7FA6C9'], ['Rush B Futebol Clube', 'RUSH', '#D7263D'], ['Os Ecônomos', 'ECO', '#2BB673'],
  ['Kebab Five', 'KBB', '#C9713A'], ['Clube do Bolinha', 'BOLA', '#7A3FF2'], ['Meia-Noite CT', 'MNCT', '#3D7FD9'], ['Sem Kit', 'NOKIT', '#F5C518'],
  ['Vodka Juniors', 'VDK', '#8FA3B8'], ['Pixel Perfeito', 'PXL', '#2BD4C4'], ['Smoke Criminal', 'SMK', '#8D949C'], ['Banana Republic', 'BNN', '#E8C15A'],
];

/** Quinteto perto do nível pedido, puxando para compatriotas e colegas de clube para ter química de gente. */
export function buildBotSquad(target: number, rng: Rng, copy: string): UtCard[] {
  const theme = pick(rng, UT_CARD_CATALOG.filter((t) => Math.abs(t.overall - target) <= 3 || t.overall >= 93));
  const squad: UtCardTemplate[] = [];
  for (const role of PLAYER_ROLES) {
    const cost = (t: UtCardTemplate) => Math.abs(t.overall - target) * 1.5 + rng() * 3
      - (t.nationality === theme.nationality ? 4 : 0) - (squad.some((s) => s.realClubId === t.realClubId) ? 3 : 0);
    const [best] = UT_CARD_CATALOG
      .filter((t) => t.role === role && !squad.some((s) => s.playerId === t.playerId))
      .map((t) => ({ t, cost: cost(t) })).sort((a, b) => a.cost - b.cost);
    squad.push(best.t);
  }
  return squad.map((t, i) => createUtCard(t, 1 + Math.floor(rng() * 200), `${copy}${i}`));
}
