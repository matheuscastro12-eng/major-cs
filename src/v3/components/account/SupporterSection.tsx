// O apoio mensal dentro de Sua conta: o convite, ou como o apoio está e como sair dele.
import { useEffect, useRef, useState } from "react";
import { askSupporter } from "../../../state/account";
import type { Account } from "../../../state/account";
import { track } from "../../../state/track";
import { useI18n } from "../../i18n";
import Refusal from "./Refusal";
import { brl, inviteSupport, useSupportView } from "./support";
import { day } from "./time";
import { useUi } from "./ui";
import { useAsk } from "./useAsk";

export default function SupporterSection({ account }: { account: Account }) {
  const { t } = useI18n(),
    { busy, trouble, ask } = useAsk(),
    from = useUi((u) => u.support),
    box = useRef<HTMLElement>(null),
    [leaving, leave] = useState(false),
    cents = inviteSupport(account),
    mine = account.supporter,
    here = !!cents || !!mine,
    src = from ?? "conta",
    price = t("supporter.month", { price: brl(mine?.cents || cents) });
  useSupportView("conta", box, !!cents);
  useEffect(() => {
    if (from && here) box.current?.scrollIntoView({ block: "center" });
  }, [from, here]);
  if (!here) return null;

  const start = () => {
      track("supporter_click", { src });
      void ask("support", "go", async () => {
        const url = await askSupporter("Checkout");
        if (!url) return; // já apoiava em outro aparelho: a tela mostra como está
        track("supporter_start", { src });
        location.assign(url);
      });
    },
    pay = () => void ask("support", "pay", async () => {
      const url = await askSupporter("Pay");
      if (url) location.assign(url);
    }),
    stop = async () => {
      if (await ask("support", "stop", () => askSupporter("Cancel"))) {
        track("supporter_cancel");
        leave(false);
      }
    },
    until = mine ? day(mine.until, "long") : "",
    name = (what: string, text: string) => (busy === what ? t("account.wait") : text);
  return (
    <section ref={box} className="acct-support" aria-labelledby="acct-support">
      <h3 id="acct-support">{t("supporter.title")}</h3>
      {!mine ? (
        <>
          <p>{t("supporter.text")}</p>
          <div className="acct-support-go">
            <b>{price}</b>
            <button className="action" aria-busy={busy === "go" || undefined} onClick={start}>{name("go", t("supporter.go"))}</button>
          </div>
          <p>{t("supporter.terms")}</p>
        </>
      ) : (
        <>
          <p role="status">
            {mine.state === "late" ? t("supporter.late")
              : mine.state === "ending" ? t("supporter.ending", { date: until })
              : <>{t("supporter.thanks")} {t("supporter.next", { price: brl(mine.cents), date: until })}</>}
          </p>
          {leaving && mine.state !== "ending" ? (
            <div className="acct-support-ask" role="group" aria-labelledby="acct-support-ask">
              <p id="acct-support-ask">{mine.state === "late" ? t("supporter.askLate") : t("supporter.ask", { date: until })}</p>
              <button className="second" aria-busy={busy === "stop" || undefined} onClick={() => void stop()}>{name("stop", t("supporter.yes"))}</button>
              <button className="link" autoFocus onClick={() => leave(false)}>{t("supporter.keep")}</button>
            </div>
          ) : (
            <div className="acct-support-go">
              {mine.state === "late" && <button className="action" aria-busy={busy === "pay" || undefined} onClick={pay}>{name("pay", t("supporter.pay"))}</button>}
              {mine.state === "ending"
                ? <button className="second" aria-busy={busy === "back" || undefined} onClick={() => void ask("support", "back", () => askSupporter("Resume"))}>{name("back", t("supporter.resume"))}</button>
                : <button className="second" onClick={() => leave(true)}>{t("supporter.cancel")}</button>}
            </div>
          )}
        </>
      )}
      {trouble && <p className="acct-wrong" role="alert"><Refusal trouble={trouble} /></p>}
    </section>
  );
}
