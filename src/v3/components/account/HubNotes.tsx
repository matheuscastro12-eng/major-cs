// No Hub, onde os saves moram: quem ainda não tem conta vê que eles estão só ali, e quem jogou a versão anterior sabe o que
// houve com os saves dela.
import { useEffect, useRef, useState } from "react";
import { useAccount } from "../../../state/account";
import { trackPaywallCta, trackPaywallView } from "../../../state/track";
import { useI18n } from "../../i18n";
import { useOffer, usePriceTag } from "./offer";
import { oldSavesHere } from "./oldSaves";
import { brl, inviteSeen, inviteSupport, readSupportNote, useSupportView } from "./support";
import { openSupport } from "./ui";
import { Was } from "./Price";
import { useSeen } from "./useSeen";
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
    alone = has && !!up && ready && !account?.paid,
    note = useRef<HTMLParagraphElement>(null),
    ask = useRef<HTMLParagraphElement>(null),
    seen = useSeen(ask, alone),
    [read, hide] = useState(readSupportNote),
    // Só para quem já é vitalício e joga. Um aviso por vez: o dos saves antigos vem antes.
    cents = has && ready && !old && !read ? inviteSupport(account) : 0,
    enough = () => { hide(true); inviteSeen(); };
  useSupportView("hub", note, !!cents);
  useEffect(() => {
    if (seen) trackPaywallView("v3-hub");
  }, [seen]);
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
      {!!cents && (
        <p ref={note} className="hub-note">
          <span>{t("supporter.hub", { price: brl(cents) })}</span>
          <button className="second" aria-haspopup="dialog" onClick={() => { enough(); openSupport("hub"); }}>{t("supporter.see")}</button>
          <button className="second" onClick={enough}>{t("supporter.hide")}</button>
        </p>
      )}
      {alone && (
        <p ref={ask} className="hub-note">
          <span>{t("account.onlyHere")}</span>
          <a className="second" href="#entrar/criar" onClick={() => trackPaywallCta("v3-hub")}><span>{t("offer.cloud")}{price && <> · <Was />{price}</>}</span></a>
          <a className="second" href="#convite">{t("invite.open")}</a>
        </p>
      )}
    </>
  );
}
