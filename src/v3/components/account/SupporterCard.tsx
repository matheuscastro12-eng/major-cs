// O apoio mensal ao lado das carreiras salvas. Só conta e leva a Sua conta, onde se assina e se cancela.
import { useRef } from "react";
import { useAccount } from "../../../state/account";
import { track } from "../../../state/track";
import { useI18n } from "../../i18n";
import { SupporterMark } from "./Seal";
import { brl, inviteSupport, isSupporter, useSupportView } from "./support";
import { day } from "./time";
import { openSupport } from "./ui";
import "./account.css";

export default function SupporterCard() {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    box = useRef<HTMLElement>(null),
    cents = ready ? inviteSupport(account) : 0,
    mine = account?.paid ? account.supporter : undefined;
  useSupportView("saves", box, !!cents);
  if (!cents && !mine) return null;
  const open = () => {
    if (cents) track("supporter_click", { src: "saves" });
    openSupport("saves");
  };
  return (
    <section ref={box} className="saves-support" aria-labelledby="saves-support">
      <h2 id="saves-support">{mine && isSupporter(account) ? <SupporterMark /> : t("supporter.title")}</h2>
      <p>
        {!mine ? t("supporter.text")
          : mine.state === "late" ? t("supporter.late")
          : t(mine.state === "ending" ? "supporter.ending" : "supporter.next", { price: brl(mine.cents), date: day(mine.until, "long") })}
      </p>
      {!mine && <p><b>{t("supporter.month", { price: brl(cents) })}</b></p>}
      <button type="button" className="fm-choice" aria-haspopup="dialog" onClick={open}>{t(mine ? "supporter.manage" : "supporter.see")}</button>
    </section>
  );
}
