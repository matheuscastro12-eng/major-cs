// A recusa e a saída dela. Sem campo, ela fala do pedido inteiro.
import { Fragment } from "react";
import { setCheckoutVia } from "../../../state/track";
import { tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { SUPPORT } from "./trouble";
import type { Trouble, Way } from "./trouble";

const WAYS: Record<Way, [TranslationKey, string]> = {
  enter: [tk("account.enter"), "#entrar"],
  buy: [tk("account.toPay"), "#entrar/criar"],
  reset: [tk("account.toReset"), "#entrar/senha"],
  code: [tk("account.byCode"), "#entrar/senha"],
  support: [tk("account.support"), SUPPORT],
};

export default function Refusal({ trouble }: { trouble: Trouble }) {
  const { t } = useI18n(),
    ways = [...(trouble.pay ? [[tk("account.payCard"), trouble.pay] as const] : trouble.way ? [WAYS[trouble.way]] : []), ...(trouble.also ?? []).map((way) => WAYS[way])];
  return (
    <>
      {t(trouble.text)}{" "}
      {ways.map(([name, href], i) => (
        <Fragment key={href}>{i > 0 && " · "}<a href={href} {...(href === SUPPORT && { target: "_blank", rel: "noreferrer" })} {...(href === WAYS.buy[1] && { onClick: () => setCheckoutVia("falta-pagar") })}>{t(name)}</a></Fragment>
      ))}
    </>
  );
}
