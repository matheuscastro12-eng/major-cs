export type Grade = "S" | "A" | "B" | "C";
/** Nota de tela a partir da qualidade 0..1 do gesto. */
export const gradeOf = (quality: number): Grade =>
  quality >= 0.88 ? "S" : quality >= 0.65 ? "A" : quality >= 0.35 ? "B" : "C";
