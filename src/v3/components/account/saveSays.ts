// O que dizer de cada save, e o que a pessoa pode fazer por ele. O painel e o aviso falam a mesma coisa.
import type { SlotView } from "../../../state/cloudSync";
import { tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { Translate } from "../../i18n/types";
import { saveBlob } from "../shareCard";
import { cloud, saveText } from "./cloud";
import { ago } from "./time";
import { choose } from "./ui";
import type { ModeSlot } from "./ui";

export interface Says {
  text: string;
  act?: { name: TranslationKey; run: () => void };
  /** Precisa da pessoa. */
  loud?: boolean;
}

export const fileOf = (slot: ModeSlot, text: string) => saveBlob(new Blob([text], { type: "application/json" }), `road-to-major-${slot}.json`);

export function saysOf(slot: ModeSlot, { phase, up }: SlotView, stuck: boolean, now: number, t: Translate): Says {
  const download = { name: tk("account.download"), run: () => fileOf(slot, saveText(slot) ?? "") };
  if (stuck) return { text: t("account.stuck"), act: download, loud: true };
  switch (phase) {
    case "checking":
      return { text: t("account.checking") };
    case "saved":
      return { text: t("account.savedAgo", { ago: ago(up ?? now, now) }) };
    case "waiting":
    case "sending":
      return { text: t("account.sending") };
    case "offline":
      return { text: t("account.offlineSave"), act: { name: tk("account.tryAgain"), run: () => void cloud.check() } };
    case "ask":
      return { text: t("account.twoSaves"), act: { name: tk("account.choose"), run: () => choose(slot) }, loud: true };
    case "rest":
      return { text: t("account.restSave"), act: { name: tk("account.bring"), run: () => void cloud.answer(slot, "there") } };
    case "space":
      return { text: t("account.spaceSave"), act: { name: tk("account.tryAgain"), run: () => void cloud.answer(slot, "there") }, loud: true };
    case "big":
      return { text: t("account.bigSave"), act: download, loud: true };
    case "newer":
      return { text: t("account.newerSave"), act: { name: tk("account.reload"), run: () => location.reload() }, loud: true };
    default:
      return { text: "" };
  }
}
