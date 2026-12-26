// O outro time também vive a temporada: treina toda semana, se entrosa e chega ao fim do ano mais pronto do que começou.
// Sem isto só o clube do jogador crescia, e o ano ficava mais fácil a cada mês.
import type { RealClub } from '../../data/realTeams.ts';
import { absWeek, mean, startersOf } from './shared.ts';
import type { FmCareerState } from './types.ts';

/** Semanas até um rival estar tão entrosado e treinado quanto a estrutura dele deixa. */
const SETTLED_WEEKS = 24;
/** Quanto da rotina de um clube de ponta cada divisão sustenta. */
const ROUTINE: Record<RealClub['tier'], number> = { 1: 1, 2: 0.85, 3: 0.65 };
/** Entrosamento do começo da temporada e o que o ano soma a ele, na mesma escala do nosso. */
const START_CHEMISTRY = 62;
const YEAR_CHEMISTRY = 34;

/** Do começo da carreira até a rotina cheia, 0..1. */
export const rivalRoutine = (state: FmCareerState, opponent: Pick<RealClub, 'tier'>): number =>
  Math.min(1, (absWeek(state) - 1) / SETTLED_WEEKS) * ROUTINE[opponent.tier];

/** Moral e entrosamento deles, em pontos de força e com os mesmos pesos dos nossos. */
export const rivalMood = (state: FmCareerState, opponent: RealClub): number =>
  (mean(startersOf(opponent).map((p) => p.morale)) - 70) * 0.04 + (START_CHEMISTRY + YEAR_CHEMISTRY * rivalRoutine(state, opponent) - 60) * 0.04;
