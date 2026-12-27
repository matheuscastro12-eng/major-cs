// O convite: o link da pessoa, quantos amigos já compraram e o que isso rendeu. O mesmo painel serve à trava, à tela própria e a
// Sua conta. Nunca diz quem são os amigos.
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { LEGAL_PATHS } from "../../../legal";
import { AccountError, useAccount } from "../../../state/account";
import { giveAccount, makeInvite, refreshInvite, shareLink, useInvite } from "../../../state/invite";
import type { Mine } from "../../../state/inviteLink";
import { tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import Field from "../account/Field";
import { day } from "../account/time";
import { EMAIL } from "../account/trouble";
import { sendText, useCopy } from "./sendLink";
import "./invite.css";

const NEED = 2;

/** Um pedido só de e-mail: criar o link ou dar a conta. */
function EmailAsk({ label, note, verb, send, done }: { label: string; note?: string; verb: string; send: (email: string) => Promise<void>; done?: (email: string) => void }) {
  const { t } = useI18n(),
    [email, write] = useState(""),
    [wrong, tell] = useState<TranslationKey | null>(null),
    [busy, hold] = useState(false),
    on = useRef(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (on.current) return;
    if (!EMAIL.test(email.trim())) return tell(tk("account.badEmail"));
    on.current = true;
    hold(true);
    tell(null);
    try {
      await send(email);
      done?.(email.trim());
    } catch (error) {
      const { status = -1, data = {} } = error instanceof AccountError ? error : {};
      tell(!status ? tk("account.offline") : data.taken ? tk("invite.taken") : data.login || data.has ? tk("account.hasAccount") : data.blocked ? tk("invite.cannot") : status === 429 ? tk("account.slowDown") : tk("account.down"));
    } finally {
      on.current = false;
      hold(false);
    }
  }
  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <Field label={label} name="email" type="email" inputMode="email" autoComplete={done ? "off" : "email"} autoCapitalize="none" spellCheck={false} value={email} write={write} note={note} wrong={wrong && t(wrong)} />
      <button className="second" aria-busy={busy || undefined}>{t(busy ? "account.wait" : verb as TranslationKey)}</button>
    </form>
  );
}

function Count({ mine }: { mine: Mine }) {
  const { t } = useI18n(),
    name = useId(),
    full = mine.lifetime && mine.gifts.given + mine.gifts.left >= mine.gifts.max,
    // Quem já tem a conta conta de dois em dois. Par completo que espera o prazo continua à vista, cheio.
    n = !mine.lifetime ? Math.min(NEED, mine.paid) : mine.readyAt && mine.paid % NEED === 0 ? NEED : mine.paid % NEED;
  if (full) return null;
  return (
    <div className="invite-count">
      <p id={name}>
        <span>{t(mine.lifetime ? "invite.toGift" : "invite.counting")}</span>
        <b>{t("invite.count", { n, need: NEED })}</b>
      </p>
      <div role="progressbar" aria-labelledby={name} aria-valuemin={0} aria-valuemax={NEED} aria-valuenow={n}>
        {Array.from({ length: NEED }, (_, i) => <i key={i} data-on={i < n || undefined} />)}
      </div>
    </div>
  );
}

/** O que já saiu e o que está para sair. */
function Won({ mine, paid }: { mine: Mine; paid: boolean }) {
  const { t } = useI18n();
  if (mine.lifetime && !paid)
    return (
      <p className="invite-won" role="status">
        <b>{t("invite.won")}</b> {t("invite.wonHow", { email: mine.email })} <a href="#entrar/senha">{t("account.makePassword")}</a>
      </p>
    );
  const said = [
    !mine.lifetime && mine.extraSeasons > 0 && t(mine.extraSeasons > 1 ? "invite.season3" : "invite.season2"),
    mine.readyAt && t(mine.lifetime ? "invite.giftAt" : "invite.readyAt", { date: day(mine.readyAt, "long") }),
  ].filter(Boolean);
  return said.length ? <p className="invite-won" role="status">{said.join(" ")}</p> : null;
}

function Gifts({ mine }: { mine: Mine }) {
  const { t } = useI18n(),
    [given, tell] = useState("");
  return (
    <>
      {given && <p className="invite-won" role="status">{t("invite.given", { email: given })}</p>}
      {mine.gifts.left > 0 && (
        <div className="invite-gift">
          <h4>{t("invite.gifts", { n: mine.gifts.left })}</h4>
          <EmailAsk key={given} label={t("invite.giftEmail")} verb="invite.give" send={giveAccount} done={tell} />
        </div>
      )}
    </>
  );
}

export default function InvitePanel({ src }: { /** De onde a pessoa abriu, para a medição. */ src: string }) {
  const { t } = useI18n(),
    { account } = useAccount(),
    { mine, on } = useInvite(),
    paid = !!account?.paid,
    [copied, copy] = useCopy(`convite-${src}`);
  useEffect(() => void refreshInvite(), [paid]);
  if (on === false || (!mine && !on)) return null;
  // A conta entrou agora e o link dela ainda está a caminho.
  const own = mine && (!paid || mine.email === account!.email) ? mine : null,
    link = shareLink();
  return (
    <div className="invite">
      {own ? (
        <>
          <Count mine={own} />
          <Won mine={own} paid={paid} />
          <div className="invite-link">
            <input readOnly aria-label={t("invite.yourLink")} value={link} onFocus={(e) => e.target.select()} />
            <button type="button" className="second" onClick={() => void copy(`https://${link}`)}>{t(copied === "done" ? "invite.copied" : "invite.copy")}</button>
            <button type="button" className="second" onClick={() => void sendText(t("invite.message", { link }), `convite-${src}`)}>{t("invite.share")}</button>
          </div>
          <p role="status">{copied === "hand" ? t("invite.byHand") : ""}</p>
          {paid && <Gifts mine={own} />}
        </>
      ) : !paid && (
        <EmailAsk label={t("account.email")} note={t("invite.emailNote")} verb="invite.make" send={(email) => makeInvite(email, src)} />
      )}
      <p>
        {!own?.lifetime && t("invite.wait")} <a href={LEGAL_PATHS.terms} hrefLang="pt-BR" target="_blank" rel="noreferrer">{t("invite.rules")}</a>
      </p>
    </div>
  );
}
