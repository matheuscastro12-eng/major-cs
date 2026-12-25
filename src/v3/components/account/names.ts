// Como cada modo e cada conta se chamam na tela.
import type { Account } from "../../../state/account";
import { tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { Translate } from "../../i18n/types";
import type { ModeSlot } from "./ui";

export const MODES: readonly ModeSlot[] = ["manager", "solo", "ut"];
export const MODE_NAME: Record<ModeSlot, TranslationKey> = { manager: tk("app.manager"), solo: tk("app.jogadorSolo"), ut: tk("app.ultimateTeam") };

export const sealName = ({ founder, founderNo }: Pick<Account, "founder" | "founderNo">, t: Translate) => (founder && founderNo ? t("account.founderNo", { n: founderNo }) : t("account.lifetime"));
