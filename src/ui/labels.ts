/** Textos em português para os valores que a engine guarda em código. */
import type { EventCategory, StageOutcome, TacticalPlan, TrainingPlan, Urgency } from '../fm/types';

export const PACE_LABELS: Record<TacticalPlan['pace'], string> = { slow: 'Lento', default: 'Padrão', explosive: 'Explosivo' };
export const FOCUS_LABELS: Record<TacticalPlan['siteFocus'], string> = { A: 'Bomb A', B: 'Bomb B', mid: 'Meio', balanced: 'Equilibrado' };
export const CT_LABELS: Record<TacticalPlan['ctSetup'], string> = {
  default: 'Padrão', aggressive: 'Agressivo', stack_a: 'Reforço no A', stack_b: 'Reforço no B', retake: 'Retake',
};
export const ECO_LABELS: Record<TacticalPlan['ecoPolicy'], string> = { disciplined: 'Disciplinada', balanced: 'Equilibrada', gambler: 'Arriscada' };
export const TRAINING_LABELS: Record<TrainingPlan['intensity'], string> = { rest: 'Descanso', normal: 'Normal', hard: 'Pesado' };
export const CATEGORY_LABELS: Record<EventCategory, string> = {
  dressing_room: 'Vestiário', press: 'Imprensa', transfer_leak: 'Vazamento', sponsor: 'Patrocínio', board: 'Diretoria',
  bootcamp: 'Bootcamp', lan_drama: 'Bastidores de LAN', academy: 'Academy',
};
export const URGENCY_LABELS: Record<Urgency, string> = { low: 'Pode esperar', medium: 'Importante', high: 'Urgente', critical: 'Crítico' };
export const OUTCOME_LABELS: Record<StageOutcome, string> = {
  pending: 'Em disputa', advanced: 'Classificado', eliminated: 'Eliminado', champion: 'Campeão', skipped: 'Fora',
};

/** Tom de uma barra de 0 a 100. `invert` é para medidas em que alto é ruim (fadiga, tilt). */
export function toneOf(value: number, invert = false): 'good' | 'warn' | 'bad' {
  const health = invert ? 100 - value : value;
  return health >= 60 ? 'good' : health >= 35 ? 'warn' : 'bad';
}
