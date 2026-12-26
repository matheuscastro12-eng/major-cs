// Frases da inscrição: o motor diz o caso, o idioma entra aqui.
import * as F from "../../../engine/career/fmCareer";
import { t, td } from "../../../i18n";
import { signed } from "../fmText";
import { mapName } from "../fmWeek";
import { cash } from "../spotText";

/** Dinheiro com sinal: "+US$ 3 mil". */
export const signedCash = (k: number): string => (Math.abs(k) < 0.05 ? cash(0) : (k > 0 ? "+" : "−") + cash(Math.abs(k)));

/** A fala do assistente ou do capitão. Duas por caso, para a mesma não voltar na semana seguinte. */
export const adviceText = (advice: F.EntryAdvice, week: number): string => t(`entry.say.${advice.code}.${week % 2 ? 1 : 2}` as const);

/** O que o sábado em casa deixa, antes de escolher. */
export const homeText = ({ block, lift, chemistry, fatigue }: F.HomeForecast): string => {
  const said = { lift: signed(Math.round(lift * 100)), fatigue: signed(Math.round(fatigue)) };
  return block.kind === "DESCANSO" ? t("entry.work.DESCANSO", said) : t("entry.work.BOOTCAMP", { ...said, map: mapName(block.mapId!), chemistry: signed(chemistry) });
};

/** Quantas vitórias a distância dá hoje. Vazio sem evento à vista. */
export function winsText(s: F.FmCareerState, points: number): string {
  const worth = F.nextStakes(s);
  if (!worth || worth.win <= 0) return "";
  const count = Math.ceil(points / worth.win);
  return t(count === 1 ? "entry.winsOne" : "entry.wins", { win: signed(worth.win), count });
}

/** Quando a campanha fecha: o que a escolha rendeu, ao lado do que o padrão daria em média. */
export function resultText(s: F.FmCareerState, week: number): string {
  const r = F.entryResult(s, week);
  if (!r) return "";
  const said = { event: td(r.usual.name), usualPrize: cash(r.usualPrizeK), usualPoints: signed(Math.round(r.usualPoints)) };
  return r.event ? t("entry.result.event", { ...said, prize: cash(r.prizeK), points: signed(r.points) }) : t("entry.result.home", said);
}

/** A mesma linha no balanço do campeonato que o técnico escolheu. Vazia no do padrão, no da copa de domingo e no de outra temporada. */
export function campaignResultText(s: F.FmCareerState, v: F.FmCompetitionView): string {
  const week = v.season === s.season ? v.matches[0]?.week : undefined,
    chosen = week && F.entryResult(s, week)?.event;
  return chosen && F.competitionIdOf(s.season, chosen) === v.id ? resultText(s, week) : "";
}
