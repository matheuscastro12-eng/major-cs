import type { TrainingBlockKind } from "../../../engine/career/fmCareer";

/** O desenho de cada treino: o mesmo no cartão do dia e nas opções dele. */
export const BLOCK_ICON: Record<TrainingBlockKind, string> = {
  SCRIM: "Equipe", UTILITARIO: "Tática", DEMO_REVIEW: "Filme", AIM_DM: "AWP", BOOTCAMP: "Local", RETAKE: "ANCHOR", DESCANSO: "Descanso", MEDIA_DAY: "Patrocínio",
};
