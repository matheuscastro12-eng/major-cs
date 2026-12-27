// Tudo o que a conta vitalícia dá, igual em cada tela que a vende. Só entra o que já funciona.
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { PLANS } from "./plan";
import "./perks.css";

export default function Gives({ short }: { /** Só os nomes: na compra, o botão de pagar fica à vista. */ short?: boolean }) {
  const { t } = useI18n(),
    { saves } = PLANS.paid;
  return (
    <ul className="gives" data-short={short || undefined}>
      {([
        ["MAJOR", t("perk.cups"), t("perk.cupsText")],
        ["Celular", t("perk.sync"), t("perk.syncText")],
        ["NovoSave", t("perk.saves", { limit: saves }), t("perk.savesText")],
        ["Olheiro", t("perk.compare"), t("perk.compareText")],
        ["Livro", t("perk.history"), t("perk.historyText")],
        ["Escudo", t("perk.dress"), t("perk.dressText")],
      ] as const).map(([icon, name, text]) => (
        <li key={icon}><span aria-hidden="true"><Icon name={icon} size={22} /></span><p><b>{name}</b>{!short && <> {text}</>}</p></li>
      ))}
    </ul>
  );
}
