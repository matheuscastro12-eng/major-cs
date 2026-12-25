import type { MatchStoryline } from "../engine/matchStory";
import { useI18n } from "../i18n";

const HEADLINE = {
  COMEBACK: ["finale.comebackWin", "finale.comebackLoss"], STOMP: ["finale.stompWin", "finale.stompLoss"],
  THRILLER: ["finale.thrillerWin", "finale.thrillerLoss"], SOLID: ["finale.solidWin", "finale.solidLoss"],
} as const;

/** A partida em uma frase curta. `zebra`: a chance que havia antes de uma vitória que ninguém esperava. */
export function useHeadline(story: MatchStoryline, zebra?: number): string {
  const { t } = useI18n();
  return zebra === undefined ? t(HEADLINE[story.kind][story.won ? 0 : 1], { n: story.deficit }) : t("finale.zebra", { pct: zebra });
}
