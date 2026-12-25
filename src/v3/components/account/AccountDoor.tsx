// A porta da conta, sempre ao lado do perfil. Quem não entrou vê "Entrar"; quem entrou vê o selo, que abre o painel.
import { useEffect } from "react";
import { useAccount } from "../../../state/account";
import { useI18n } from "../../i18n";
import { sealName } from "./names";
import { askOffer, useOffer } from "./offer";
import Seal from "./Seal";
import { openAccount } from "./ui";
import "./account.css";

export default function AccountDoor({ here }: { /** A tela de entrar já está aberta. */ here: boolean }) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up);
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
    <a className="door" href="#entrar" aria-current={here ? "page" : undefined} data-wait={!(up && ready) || undefined}>
      {t("account.enter")}
    </a>
  );
}
