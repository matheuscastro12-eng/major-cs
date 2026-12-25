// O que um dia de agenda mudou, em números: o clube antes e depois do bloco.
import { MAP_IDS } from '../../../data/maps.ts';
import type { MapId } from '../../../types.ts';
import { getUserClub, startersOf } from '../shared.ts';
import type { FmCareerState } from '../types.ts';
import { getStarterPairs } from './lockerRoom.ts';
import { getMapPlaybook, levelOf } from './playbook.ts';
import { getPlayerKnowledge } from './scouting.ts';

export type GainOf = 'MAP' | 'PLAY' | 'UTILITY' | 'RETAKE' | 'ANTI_ECO' | 'PAIRS' | 'RIVAL' | 'SKILL' | 'FANS' | 'MORALE' | 'FATIGUE';
/** Uma medida que andou. PLAY é o domínio de uma jogada, MAP o do livro inteiro. SKILL conta os pontos de atributo que o elenco ganhou no dia. */
export interface BlockGain { of: GainOf; from: number; to: number; mapId?: MapId; playId?: string }

const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

/** Do que mais explica o bloco ao que ele cobra: a fadiga fecha a lista. */
export function blockGains(before: FmCareerState, after: FmCareerState): BlockGain[] {
  const gains: BlockGain[] = [];
  const add = (of: GainOf, read: (state: FmCareerState) => number, more: Partial<BlockGain> = {}) => {
    const [from, to] = [Math.round(read(before)), Math.round(read(after))];
    if (from !== to) gains.push({ of, from, to, ...more });
  };
  for (const mapId of MAP_IDS) {
    const [old, now] = [getMapPlaybook(before, mapId), getMapPlaybook(after, mapId)];
    const learned = Object.keys(now.mastery).filter((id) => now.mastery[id] !== old.mastery[id]);
    if (learned.length === 1) add('PLAY', (s) => levelOf(getMapPlaybook(s, mapId), learned[0]), { mapId, playId: learned[0] });
    else if (learned.length) add('MAP', (s) => getMapPlaybook(s, mapId).familiarity, { mapId });
  }
  add('UTILITY', (s) => s.weeklyPlan.proficiency.utility);
  add('RETAKE', (s) => s.weeklyPlan.proficiency.retake);
  add('ANTI_ECO', (s) => s.weeklyPlan.proficiency.antiEco);
  add('SKILL', (s) => getUserClub(s).players.reduce((sum, p) => sum + p.attributes.reduce((a, b) => a + b, 0), 0));
  add('PAIRS', (s) => mean(getStarterPairs(s).map((p) => p.affinity)));
  const rival = before.nextOpponentId;
  add('RIVAL', (s) => { const club = s.clubs.find((c) => c.id === rival); return club ? mean(startersOf(club).map((p) => getPlayerKnowledge(s, p))) : 0; });
  add('FANS', (s) => s.hltv.fanSupport);
  add('MORALE', (s) => mean(startersOf(getUserClub(s)).map((p) => p.morale)));
  add('FATIGUE', (s) => mean(startersOf(getUserClub(s)).map((p) => p.fatigue)));
  return gains;
}
