// O pedido de apoio no X. Aparece na Visão Geral logo depois de uma vitória grande, dentro da página, e não dá prêmio nenhum.
// Quando ele pode aparecer está em state/support.ts. O título de campeão tem o card dele, e o pedido fica para outra vitória.
import { useEffect, useState } from "react";
import { useAccount } from "../../../state/account";
import { answer, asked, askedThisSession, mayAsk, shown, tweetHref, useSupportTweet } from "../../../state/support";
import type * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { bigWin } from "./bigWin";
import "./invite.css";

export default function SupportCard({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    { account, ready } = useAccount(),
    moment = bigWin(s),
    // Decide na entrada da tela: o pedido não brota no meio dela, e o que já apareceu fica até a resposta.
    [free] = useState(() => mayAsk(asked(), Date.now(), askedThisSession())),
    [gone, leave] = useState(false),
    wants = free && !gone && !!moment && ready && !account?.paid,
    tweet = useSupportTweet(wants);
  useEffect(() => {
    if (tweet && moment) shown(moment);
  }, [tweet, moment]);
  if (!tweet || !moment) return null;
  const say = (what: "go" | "did" | "later") => {
    answer(what, moment);
    leave(true);
  };
  return (
    <section className="support" aria-labelledby="support-title">
      <div>
        <h2 id="support-title">{t("support.title")}</h2>
        <p>{t("support.text")}</p>
        <p>{t("support.note")}</p>
      </div>
      <div className="support-acts">
        <a href={tweetHref(tweet)} target="_blank" rel="noreferrer" onClick={() => say("go")}>{t("support.go")}</a>
        <button type="button" onClick={() => say("did")}>{t("support.did")}</button>
        <button type="button" onClick={() => say("later")}>{t("support.later")}</button>
      </div>
    </section>
  );
}
