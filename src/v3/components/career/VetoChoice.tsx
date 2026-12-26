import { useState } from "react";
import { useI18n } from "../../i18n";
import { readOwnVeto, saveOwnVeto } from "../viewPrefs";

/** Quem decide os mapas. Com o assistente, Jogar abre a partida na hora. */
export default function VetoChoice() {
  const { t } = useI18n(),
    [own, set] = useState(readOwnVeto);
  return (
    <div className="watch-choice" role="group" aria-label={t("fm.pre.check.veto")}>
      <span>{t("fm.pre.check.veto")}</span>
      <div>
        {[false, true].map((on) => (
          <button
            key={String(on)}
            type="button"
            aria-pressed={own === on}
            onClick={() => {
              set(on);
              saveOwnVeto(on);
            }}
          >
            {t(on ? "fm.pre.vetoMine" : "fm.pre.vetoStaff")}
          </button>
        ))}
      </div>
    </div>
  );
}
