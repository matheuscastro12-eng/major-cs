// Um save do jeito que a pessoa reconhece: escudo, nome e até onde foi.
import { divisionLabel } from "../../engine/ut/divisions";
import { td, useI18n } from "../../i18n";
import { dayFull } from "../career/fmText";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { modeName, slotNoOf } from "./names";
import type { SaveCard } from "./slots";
import type { ModeSlot } from "./ui";

const iconOf = (slot: ModeSlot) => (slotNoOf(slot) ? "Tática" : slot === "solo" ? "AWP" : "Cartas");
/** O número não se separa da palavra dele na quebra de linha: "temporada 2" e "4-дивизион" andam juntos. */
const bound = (text: string) => text.replace(/(\p{L}) (\d)/gu, "$1\u00a0$2").replace(/(\d-)(?=\p{L})/gu, "$1\u2060");

export default function SaveFace({ slot, card }: { slot: ModeSlot; card: SaveCard | null }) {
  const { t } = useI18n(),
    mode = modeName(slot, t);
  return (
    <div className="save-face" data-empty={!card || undefined}>
      <span className="save-crest">{card?.crest ? <Logo id={card.crest.id} clubs={card.crest.clubs} /> : <Icon name={iconOf(slot)} size={26} />}</span>
      <div>
        <b>{card?.name ?? mode}</b>
        <span>
          {bound(
            !card
              ? t("account.noSave")
              : card.season
                ? card.day === undefined
                  ? t("account.at", { mode, season: card.season, week: card.week })
                  : t("account.atDay", { mode, season: card.season, week: card.week, day: dayFull(card.day) })
                : [mode, card.division && td(divisionLabel(card.division)), card.record && t("hub.recorde", card.record)].filter(Boolean).join(", "),
          )}
        </span>
      </div>
    </div>
  );
}
