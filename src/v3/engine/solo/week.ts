// O que a semana do atleta leva para o jogo. Cada treino vira ficha, e a mesma conta serve à partida, à simulada e ao
// número que aparece no botão antes do clique.
import type { LineupUnit } from '../liveMatch.ts';
import type { PrepCard, TeamStyle } from '../../types.ts';
import { readLineupStyle } from '../coach.ts';
import { averageCard, STRENGTH_PER_PP, STYLE_ANSWER } from '../rivalCards.ts';
import type { SoloAction, SoloCareerState } from './types.ts';

/** A segunda sessão igual na semana. */
export const SOLO_REPEAT_YIELD = 0.6;

/** Uma sessão inteira de mira, em pontos de OVR do próprio jogador, só no jogo da semana. */
export const AIM_FORM = 4.5;
/** Uma sessão inteira com o time, em pontos por round na média do mapa. */
export const STUDY_PP = 1.3;
export const TACTIC_PP = 1;
/** O outro lado também treinou: em força. Quem passa a semana parado entra atrás. */
export const RIVAL_WEEK = 1;

/** Sessões inteiras que a semana já tem deste treino. Save de antes desta conta só guardava os nomes. */
export const weekWork = (s: Pick<SoloCareerState, 'weekWork' | 'weekActions'>, action: SoloAction): number =>
  s.weekWork?.[action] ?? s.weekActions.filter((a) => a === action).reduce((sum, _, i) => sum + (i ? SOLO_REPEAT_YIELD : 1), 0);

/** Pontos por round na média do mapa que o time ganha com o estudo e com o treino tático desta semana. */
export const studyAverage = (s: SoloCareerState): number => weekWork(s, 'ESTUDO_DEMO') * STUDY_PP;
export const tacticAverage = (s: SoloCareerState): number => weekWork(s, 'TREINO_TATICO') * TACTIC_PP;

/** O que o time ensaiou para este rival. O IGL canta este nome quando a jogada sai. */
export const STUDY_NAME: Record<TeamStyle, string> = {
  AGRESSIVO: 'Primeiro duelo contra quem corre', LENTO: 'Retomada contra quem espera', ANTI_STRAT: 'Entrada contra quem estuda', PADRAO: 'Troca contra o padrão',
};

/** O jeito de jogar do quinteto que está do outro lado, e quem puxa. */
export const readRival = (rival: LineupUnit[]) => readLineupStyle(rival.map(({ nick, role, skill, age }) => ({ nick, role, skill, age })));

/**
 * As fichas que entram em campo. Mira e cansaço já estão na força do jogador: as fichas deles só mostram quanto pesam e
 * contam em quantos rounds deu certo. `aim` e `tired` vêm em pontos de OVR.
 */
export function soloCards(s: SoloCareerState, rival: LineupUnit[], { aim, tired }: { aim: number; tired: number }): PrepCard[] {
  const mine = (ovr: number) => ovr / 5 / STRENGTH_PER_PP;
  const study = studyAverage(s);
  const tactic = tacticAverage(s);
  return [
    ...(study ? [averageCard('answer', 'STUDY', STYLE_ANSWER[readRival(rival).style], study, STUDY_NAME[readRival(rival).style])] : []),
    ...(aim ? [{ ...averageCard('aim', 'TRAINING', 'OPENING', mine(aim), 'Mira treinada'), logit: 0 }] : []),
    ...(tactic ? [
      averageCard('tactic-execute', 'TRAINING', 'EXECUTE', tactic / 2, 'Utilitária treinada', { trained: true }),
      averageCard('tactic-retake', 'TRAINING', 'RETAKE', tactic / 2, 'Retomada treinada', { trained: true }),
    ] : []),
    ...(tired < 0 ? [{ ...averageCard('tired', 'PEOPLE', 'ALWAYS', mine(tired), 'Seu cansaço'), logit: 0 }] : []),
  ];
}
