// O que um nome muda na montagem, em frases curtas. A primeira é a que mais pesa.
import { t } from "../../../i18n";
import type { Draw } from "../../../engine/career/fmCareer";

export const drawLines = ({ knows, mates, compatriots, big, captain }: Draw): string[] => [
  big && t("montar.big"),
  knows && t("montar.knows", { nick: knows }),
  captain && t("montar.captain"),
  mates.length === 1 ? t("montar.mateOne", { nick: mates[0] }) : mates.length > 1 && t("montar.mates", { a: mates[0], b: mates[1] }),
  !mates.length && compatriots > 1 && t("montar.nation", { count: compatriots }),
].filter((x): x is string => !!x);
