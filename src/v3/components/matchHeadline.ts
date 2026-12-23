import type { MatchStoryline } from "../engine/matchStory";
import { useI18n } from "../i18n";

const HEADLINE = {
  COMEBACK: ["finale.comebackWin", "finale.comebackLoss"], STOMP: ["finale.stompWin", "finale.stompLoss"],
  THRILLER: ["finale.thrillerWin", "finale.thrillerLoss"], SOLID: ["finale.solidWin", "finale.solidLoss"],
} as const;

/** A partida em uma frase curta. */
export function useHeadline(story: MatchStoryline): string {
  const { t } = useI18n();
  return t(HEADLINE[story.kind][story.won ? 0 : 1], { n: story.deficit });
}
