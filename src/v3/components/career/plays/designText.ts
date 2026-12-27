// Frases do desenho: o que o assistente vê, o que o domínio já dá e o que falta. O motor guarda números; o idioma entra só aqui.
import type { Play } from "../../../data/plays";
import { NADE_LIMIT, NAME_SIZE } from "../../../engine/playDesign";
import type { Issue } from "../../../engine/playDesign";
import { CRAFT, MASTERY_FROM } from "../../../engine/plays";
import { formatNumber, t, tk } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import type { PlayerRole, PlayMastery, Side } from "../../../types";
import { placeText } from "./places";

const site = (id?: "A" | "B") => (id ? t("plays.site", { site: id }) : "");
export const dollars = (n: number): string => `$${formatNumber(n)}`;

/** Um aviso do assistente, com quem e onde. */
export function issueText(play: Play, i: Issue, nickOf: (role: PlayerRole) => string): string {
  if (i.id === "NADES" && i.nade === undefined) return t("design.no.nades", { n: NADE_LIMIT.play });
  const place = (id?: string) => (id ? placeText(play.mapId, id) : ""),
    nade = i.nade === undefined ? undefined : play.nades[i.nade];
  return t(`design.i.${i.id}`, {
    min: NAME_SIZE.min, max: NAME_SIZE.max, n: i.n ?? 0, cost: dollars(i.n ?? 0), site: site(i.site), from: place(i.from), to: place(i.to),
    nick: i.role ? nickOf(i.role) : "", nade: nade ? t(`plays.nade.${nade.kind}`) : "",
  });
}

/** Com que domínio ela muda de nível. */
const NEXT: Record<PlayMastery, { to: TranslationKey; at: number } | null> = {
  RAW: { to: tk("plays.mastery.DRILLED"), at: MASTERY_FROM.DRILLED }, DRILLED: { to: tk("plays.mastery.SHARP"), at: MASTERY_FROM.SHARP }, SHARP: null,
};
/** O que o time já faz bem nela e o que ainda sai torto com este domínio: as mesmas diferenças que a partida aplica. */
const CRAFT_TEXT: Record<Side, Record<PlayMastery, { does: TranslationKey[]; lacks: TranslationKey[] }>> = {
  TR: {
    RAW: { does: [tk("design.c.place")], lacks: [tk("design.c.late"), tk("design.c.nades"), tk("design.c.apart")] },
    DRILLED: { does: [tk("design.c.time"), tk("design.c.nadesOk")], lacks: [tk("design.c.pack"), tk("design.c.flash")] },
    SHARP: { does: [tk("design.c.time"), tk("design.c.nadesOk"), tk("design.c.together"), tk("design.c.flashOk")], lacks: [] },
  },
  CT: {
    RAW: { does: [tk("design.c.place")], lacks: [tk("design.c.nades"), tk("design.c.read")] },
    DRILLED: { does: [tk("design.c.nadesOk"), tk("design.c.readOk")], lacks: [tk("design.c.trade")] },
    SHARP: { does: [tk("design.c.nadesOk"), tk("design.c.readOk"), tk("design.c.tradeOk")], lacks: [] },
  },
};
const said = (keys: readonly TranslationKey[]) => {
  const text = keys.map((k) => t(k, { n: CRAFT.RAW.late })).join(", ");
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
};
export function craftText(side: Side, mastery: PlayMastery): { does: string; lacks: string; next: string } {
  const { does, lacks } = CRAFT_TEXT[side][mastery], next = NEXT[mastery];
  return { does: said(does), lacks: said(lacks), next: next ? t("design.c.next", { mastery: t(next.to), n: next.at }) : "" };
}
