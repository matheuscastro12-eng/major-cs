// A recusa e a saída dela. Sem campo, ela fala do pedido inteiro.
import { tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { SUPPORT } from "./trouble";
import type { Trouble } from "./trouble";

const WAYS: Record<NonNullable<Trouble["way"]>, [TranslationKey, string]> = {
  enter: [tk("account.enter"), "#entrar"],
  buy: [tk("account.toPay"), "#entrar/criar"],
  reset: [tk("account.toReset"), "#entrar/senha"],
  support: [tk("account.support"), SUPPORT],
};

export default function Refusal({ trouble }: { trouble: Trouble }) {
  const { t } = useI18n(),
    way = trouble.pay ? ([tk("account.payCard"), trouble.pay] as const) : trouble.way && WAYS[trouble.way];
  return (
    <>
      {t(trouble.text)} {way && <a href={way[1]} {...(way[1] === SUPPORT && { target: "_blank", rel: "noreferrer" })}>{t(way[0])}</a>}
    </>
  );
}
