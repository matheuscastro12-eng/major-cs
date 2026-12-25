// Frases da inscrição: o motor diz o caso, o idioma entra aqui.
import * as F from "../../../engine/career/fmCareer";
import { t } from "../../../i18n";
import { cash } from "../spotText";

/** Dinheiro com sinal: "+US$ 3 mil". */
export const signedCash = (k: number): string => (Math.abs(k) < 0.05 ? cash(0) : (k > 0 ? "+" : "−") + cash(Math.abs(k)));

/** A fala do assistente ou do capitão. Duas por caso, para a mesma não voltar na semana seguinte. */
export const adviceText = (advice: F.EntryAdvice, week: number): string => t(`entry.say.${advice.code}.${week % 2 ? 1 : 2}` as const);
