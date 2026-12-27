// O selo de quem apoiou: Fundador com número, ou conta vitalícia. O mesmo no cabeçalho, no painel e no comprovante.
import type { Account } from "../../../state/account";
import { useI18n } from "../../i18n";

export function SupporterMark() {
  const { t } = useI18n();
  return <span className="seal-plus"><span>{t("supporter.badge")}</span></span>;
}

export default function Seal({ of, big }: { of: Pick<Account, "founder" | "founderNo">; big?: boolean }) {
  const { t } = useI18n(),
    n = of.founder && of.founderNo;
  return (
    <span className="seal" data-big={big || undefined}>
      <b>{n ? t("account.no", { n }) : t("account.lifetime")}</b>
      {n && <span>{t("account.founder")}</span>}
    </span>
  );
}
