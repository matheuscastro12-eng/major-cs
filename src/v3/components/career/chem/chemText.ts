import type * as F from "../../../engine/career/fmCareer";
import { t } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { CHEM_SUB, fmHref } from "../fmRoutes";

export const chemHref = fmHref("vestiario", CHEM_SUB);
/** Atividade que saiu do catálogo fica com o próprio código, em vez de derrubar a tela. */
export const outName = (id: string): string => t(`chem.out.${id}` as TranslationKey);
export const whyText = ({ why, about = "" }: F.ChemNote): string => (why === "ATIVIDADE" ? outName(about) : t(`chem.why.${why}`, { about }));
