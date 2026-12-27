// Como cada modo e cada conta se chamam na tela.
import type { Account } from "../../../state/account";
import { tk } from "../../i18n";
import { isOpen } from "../../openModes";
import type { TranslationKey } from "../../i18n";
import type { Translate } from "../../i18n/types";
import type { SlotId, Views } from "../../../state/cloudSync";
import type { SlotNo } from "../../engine/career/careerSlots";
import type { Cards } from "./slots";
import { isSupporter } from "./support";
import type { CareerSlot, ModeSlot } from "./ui";

const CAREERS: readonly CareerSlot[] = ["manager", "manager-2", "manager-3", "manager-4", "manager-5"];
export const MODES: readonly ModeSlot[] = [...CAREERS, "solo", "ut"];
const isCareer = (slot: SlotId): slot is CareerSlot => slot.startsWith("manager");
/** O nome da vaga na conta. A 1 guarda o de quando só havia ela. */
export const careerSlot = (n: SlotNo): CareerSlot => CAREERS[n - 1];
/** null: o save não é de uma carreira de Manager. */
export const slotNoOf = (slot: SlotId): SlotNo | null => (isCareer(slot) ? ((CAREERS.indexOf(slot) + 1) as SlotNo) : null);
const MODE_NAME: Record<"manager" | "solo" | "ut", TranslationKey> = { manager: tk("app.manager"), solo: tk("app.jogadorSolo"), ut: tk("app.ultimateTeam") };
export const modeName = (slot: ModeSlot, t: Translate): string => {
  const n = slotNoOf(slot);
  return n ? (n === 1 ? t(MODE_NAME.manager) : t("saves.slotName", { mode: t(MODE_NAME.manager), n })) : t(MODE_NAME[slot as "solo" | "ut"]);
};
/** Os modos abertos aparecem sempre. Das vagas extras da Carreira, só as que têm alguma coisa, aqui ou na conta. */
export const shownModes = (cards: Cards, views?: Views): ModeSlot[] =>
  MODES.filter((slot) => (slot === "solo" || slot === "ut") ? isOpen(slot) : slotNoOf(slot) === 1 || !!cards[slot] || (!!views && ["rest", "space", "ask", "newer", "big"].includes(views[slot].phase)));

export const sealName = (of: Pick<Account, "founder" | "founderNo" | "supporter">, t: Translate) =>
  [of.founder && of.founderNo ? t("account.founderNo", { n: of.founderNo }) : t("account.lifetime"), isSupporter(of) && t("supporter.badge")].filter(Boolean).join(", ");
