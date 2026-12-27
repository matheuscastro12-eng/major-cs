// As frases da vida fora do servidor. O motor guarda roteiro, versão e fatos: a chave e o número no idioma saem daqui.
import { formatCurrency, formatDecimal, formatNumber, formatPercent, t, td } from "../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../i18n";
import * as S from "../../../engine/solo/soloCareer";
import { ROLE } from "../../career/roles";

export const sayKey = (script: string, what: string) => `rp.scene.${script}.${what}` as TranslationKey;
export const signedNumber = (n: number) => (n < 0 ? "−" : "+") + formatNumber(Math.abs(n));
const rating = (n: number) => formatDecimal(n, 2);

type Told = Pick<S.SoloScene, "script" | "v" | "who" | "facts">;
/** Os fatos do save, prontos para a frase. */
function factsOf({ script, facts }: Pick<Told, "script" | "facts">): TranslationParams {
  const { n } = facts;
  return {
    nick: facts.nick ?? "", club: facts.club ?? "", rival: td(facts.rival ?? ""), score: facts.score ?? "", event: td(facts.event ?? ""),
    role: facts.role ? td(ROLE[facts.role]) : "", rating: facts.rating === undefined ? "" : rating(facts.rating),
    n: n === undefined ? "" : script === "MULTA" || script === "SALARIO_ATRASADO" ? formatCurrency(n) : script === "LESAO" ? formatPercent(n / 100) : formatNumber(n),
  };
}
export const sayText = (scene: Told): string => t(sayKey(scene.script, `say.${scene.v}`), factsOf(scene));
/** Quem tem nome vai pelo nome. O resto, pelo papel: a torcida, a casa, a diretoria. */
export const whoName = ({ who, facts }: Pick<Told, "who" | "facts">): string => (facts.nick && who !== "TORCIDA" ? facts.nick : t(`rp.life.who.${who}`));

export const pactText = ({ maps, rating: need }: { maps: number; rating: number }): string => t(maps === 1 ? "rp.life.pactOne" : "rp.life.pact", { maps, rating: rating(need) });
export const closedText = ({ maps, rating: mean }: { maps: number; rating: number }): string => t(maps === 1 ? "rp.life.meanOne" : "rp.life.mean", { maps, rating: rating(mean) });

/** O que a resposta muda além dos medidores: proposta, salário, função e relações. */
export function sceneEffects(scene: S.SoloScene, o: S.SoloSceneOption): { text: string; tone?: "up" | "down" }[] {
  const mate = scene.who === "IGL" || scene.who === "COLEGA",
    tone = (n: number) => (n > 0 ? "up" as const : "down" as const),
    act = o.act && t(`rp.life.act.${o.act}`, {
      n: S.LONGER, role: scene.facts.role ? td(ROLE[scene.facts.role]) : "", pct: formatPercent((o.act === "FORCA_SAIDA" ? S.FORCED_BONUS : S.STAY_RAISE) - 1),
    });
  return [
    ...(act ? [{ text: act }] : []),
    ...(mate && o.bond ? [{ text: t("rp.life.bond", { name: whoName(scene), value: signedNumber(o.bond) }), tone: tone(o.bond) }] : []),
    ...(o.room ? [{ text: t("rp.life.room", { value: signedNumber(o.room) }), tone: tone(o.room) }] : []),
  ];
}
