// Frases das causas de uma partida. Servem a todos os modos.
import { getLocale, t } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { MatchTopic, TopicTally } from "../types";

export const TOPIC_NAME = {
  RETAKE: "cause.retake", POSTPLANT: "cause.postplant", EXECUTE: "cause.execute", SITE_A: "cause.siteA", SITE_B: "cause.siteB",
  OPENING: "cause.opening", TRADES: "cause.trades", ANTI_ECO: "cause.antiEco",
} as const satisfies Record<MatchTopic, TranslationKey>;
/** O assunto no meio de uma frase: "treino de entrada no bomb". Em alemão o substantivo continua com maiúscula, e "A" é nome de bomb. */
export const topicInText = (topic: MatchTopic): string => {
  const name = t(TOPIC_NAME[topic]);
  return getLocale() === "de" ? name : name.replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLocaleLowerCase(getLocale()));
};
const BAD = {
  RETAKE: "cause.retake.bad", POSTPLANT: "cause.postplant.bad", EXECUTE: "cause.execute.bad", SITE_A: "cause.site.bad", SITE_B: "cause.site.bad",
  OPENING: "cause.opening.bad", TRADES: "cause.trades.bad", ANTI_ECO: "cause.antiEco.bad",
} as const satisfies Record<MatchTopic, TranslationKey>;
const GOOD = {
  RETAKE: "cause.retake.good", POSTPLANT: "cause.postplant.good", EXECUTE: "cause.execute.good", SITE_A: "cause.site.good", SITE_B: "cause.site.good",
  OPENING: "cause.opening.good", TRADES: "cause.trades.good", ANTI_ECO: "cause.antiEco.good",
} as const satisfies Record<MatchTopic, TranslationKey>;

/** "Perdemos 5 de 6 retomadas". */
export const causeText = ({ topic, won, total }: TopicTally & { topic: MatchTopic }, good = false): string =>
  t((good ? GOOD : BAD)[topic], { won, total, lost: total - won, site: topic === "SITE_B" ? "B" : "A" });
