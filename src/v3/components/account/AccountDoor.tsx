// A porta da conta, sempre ao lado do perfil. Quem não pagou vê "Entrar" e, no topo do site, a compra com o preço: são dois
// botões porque são duas vontades. Quem pagou vê o selo, que abre o painel.
import { useEffect } from "react";
import { useAccount } from "../../../state/account";
import { trackPaywallCta } from "../../../state/track";
import { useI18n } from "../../i18n";
import { sealName } from "./names";
import { askOffer, useOffer, useShortPrice } from "./offer";
import Seal from "./Seal";
import { openAccount } from "./ui";
import "./account.css";

export default function AccountDoor({ here, sell }: {
  /** A tela da conta que já está aberta. */
  here: "enter" | "buy" | null;
  /** Mostra também a compra. O menu do Manager não: lá a placa da conta vitalícia já a oferece. */
  sell?: boolean;
}) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = useShortPrice(),
    wait = !(up && ready) || undefined;
  useEffect(() => {
    const ask = () => void askOffer();
    ask();
    addEventListener("online", ask);
    return () => removeEventListener("online", ask);
  }, []);
  if (account?.paid)
    return (
      <button className="door" aria-haspopup="dialog" aria-label={`${t("account.yours")}: ${sealName(account, t)}`} onClick={openAccount}>
        {/* Só no menu do Manager, onde cada linha tem nome. */}
        <span>{t("account.yours")}</span>
        <Seal of={account} />
      </button>
    );
  if (up === false) return null;
  return (
    // Enquanto não se sabe, o lugar já é dela: o cabeçalho não anda quando a resposta chega.
    <>
      <a className="door" href="#entrar" aria-current={here === "enter" ? "page" : undefined} data-wait={wait}>
        {t("account.enter")}
      </a>
      {sell && (
        <a className="door" data-buy href="#entrar/criar" aria-current={here === "buy" ? "page" : undefined} data-wait={wait} onClick={() => { if (here !== "buy") trackPaywallCta("v3-topo"); }}>
          {t("account.buyFor", { price })}
        </a>
      )}
    </>
  );
}
