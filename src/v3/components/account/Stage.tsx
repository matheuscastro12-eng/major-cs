// O palco ao lado de quem vai entrar ou comprar: o que a pessoa já tem neste aparelho.
import { useI18n } from "../../i18n";
import { shownModes } from "./names";
import SaveFace from "./SaveFace";
import type { Cards } from "./slots";

export default function Stage({ cards }: { cards: Cards }) {
  const { t } = useI18n();
  return (
    <aside className="enter-stage" aria-labelledby="enter-here">
      <h2 id="enter-here">{t("account.here")}</h2>
      {shownModes(cards).map((slot) => (
        <SaveFace key={slot} slot={slot} card={cards[slot]} />
      ))}
    </aside>
  );
}
