// No Hub, onde os saves moram: quem ainda não tem conta vê que eles estão só ali, e quem jogou a versão anterior sabe o que
// houve com os saves dela.
import { useEffect, useState } from "react";
import { useAccount } from "../../../state/account";
import { setCheckoutSrc, trackPaywallView } from "../../../state/track";
import { useI18n } from "../../i18n";
import { useOffer, usePriceTag } from "./offer";
import { oldSavesHere } from "./oldSaves";
import "./account.css";

const READ = "rtm-v3-saves-antigos";
function news(): boolean {
  try {
    return !localStorage.getItem(READ) && oldSavesHere();
  } catch {
    return false;
  }
}

export default function HubNotes({ has }: { /** Há algum save desta versão neste aparelho. */ has: boolean }) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    price = usePriceTag(),
    [old, tell] = useState(news),
    alone = has && !!up && ready && !account?.paid;
  useEffect(() => {
    if (alone) trackPaywallView("v3-hub");
  }, [alone]);
  return (
    <>
      {old && (
        <p className="hub-note">
          <span>{t("account.oldSaves")}</span>
          <button
            className="second"
            onClick={() => {
              tell(false);
              try {
                localStorage.setItem(READ, "1");
              } catch {
                // Sem armazenamento, o aviso volta na próxima visita.
              }
            }}
          >
            {t("account.gotIt")}
          </button>
        </p>
      )}
      {alone && (
        <p className="hub-note">
          <span>{t("account.onlyHere")}</span>
          <a className="second" href="#entrar/criar" onClick={() => setCheckoutSrc("v3-hub")}>{t("saves.buy")}{price && ` · ${price}`}</a>
          <a className="second" href="#convite">{t("invite.open")}</a>
        </p>
      )}
    </>
  );
}
