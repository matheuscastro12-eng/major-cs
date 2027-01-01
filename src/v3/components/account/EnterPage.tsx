// Entrar, criar conta, recuperar e criar a senha: uma tela só, que muda de assunto sem perder o que já foi escrito.
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { confirmPasswordReset, hasSetupKey, login, requestPasswordReset, setInitialPassword, useAccount } from "../../../state/account";
import type { Account } from "../../../state/account";
import { usePaywallGate } from "../../../state/paywallGate";
import { setCheckoutSrc, setCheckoutVia } from "../../../state/track";
import type { FmCareerState } from "../../engine/career/fmCareer";
import { priceCents } from "../../../state/price";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { go } from "../motion/screen";
import "../motion/wayBack.css";
import Buy from "./Buy";
import type { Method } from "./Buy";
import CareerStage from "./CareerStage";
import { useCard } from "./card";
import { useCloud } from "./cloud";
import Field from "./Field";
import { useOffer, useShortPrice } from "./offer";
import { spent } from "./gate";
import { PLANS } from "./plan";
import Refusal from "./Refusal";
import Seal from "./Seal";
import type { Cards } from "./slots";
import Stage from "./Stage";
import { clock, day, useNow } from "./time";
import Title from "./Title";
import { EMAIL, PASSWORD_MIN, SUPPORT } from "./trouble";
import { inHurry, openAccount, say } from "./ui";
import { useAsk } from "./useAsk";
import "./account.css";

interface Form {
  email: string;
  password: string;
  nick: string;
  code: string;
}
interface Step {
  form: Form;
  write: (field: keyof Form) => (value: string) => void;
  /** Deu certo: a pessoa volta ao lugar de onde veio. */
  leave: () => void;
}
const VIEWS: Partial<Record<string, "buy" | "reset">> = { criar: "buy", senha: "reset" };
/** O servidor manda um código por minuto. */
const AGAIN = 60_000;

const EmailField = ({ form, write, wrong }: Pick<Step, "form" | "write"> & { wrong?: ReactNode }) => {
  const { t } = useI18n();
  return (
    <Field label={t("account.email")} name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} value={form.email} write={write("email")} wrong={wrong} />
  );
};

function Enter({ form, write, leave, free }: Step & { /** Ainda há o que jogar de graça neste aparelho. */ free: boolean }) {
  const { t } = useI18n(),
    gated = usePaywallGate(true),
    box = useRef<HTMLFormElement>(null),
    { busy, trouble, tell, ask } = useAsk(box);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!EMAIL.test(form.email.trim())) return tell({ text: "account.badEmail", field: "email" });
    if (!form.password) return tell({ text: "account.noPassword", field: "password" });
    if (await ask("login", "login", () => login(form.email.trim(), form.password))) leave();
  }
  return (
    <>
      <Title>{t("account.enterTitle")}</Title>
      <p>{t("account.sameLogin")}</p>
      {free && (
        <div className="enter-free">
          <p>{t("account.noNeed")}{gated && <> {t("account.firstFree", { n: PLANS.free.cups })}</>}</p>
          <a className="second" href="#carreira">{t("account.playFree")}</a>
        </div>
      )}
      <form ref={box} noValidate onSubmit={(e) => void submit(e)}>
        <EmailField form={form} write={write} wrong={trouble?.field === "email" && <Refusal trouble={trouble} />} />
        <Field
          label={t("account.password")}
          side={<a href="#entrar/senha">{t("account.forgot")}</a>}
          secret
          name="password"
          autoComplete="current-password"
          value={form.password}
          write={write("password")}
          wrong={trouble?.field === "password" && <Refusal trouble={trouble} />}
        />
        {trouble && !trouble.field && <p className="acct-wrong" role="alert"><Refusal trouble={trouble} /></p>}
        <button className="action" aria-busy={!!busy || undefined}>{t(busy ? "account.wait" : "account.enter")}</button>
      </form>
    </>
  );
}

function Reset({ form, write, leave }: Step) {
  const { t } = useI18n(),
    box = useRef<HTMLFormElement>(null),
    { busy, trouble, tell, ask } = useAsk(box),
    [sent, send] = useState<number | null>(null),
    now = useNow(1_000),
    email = form.email.trim(),
    wait = sent === null ? 0 : Math.ceil((sent + AGAIN - now) / 1000);
  async function mail() {
    if (!EMAIL.test(email)) return tell({ text: "account.badEmail", field: "email" });
    if (await ask("code", "mail", () => requestPasswordReset(email))) send(clock());
  }
  async function change() {
    if (!/^\d{6}$/.test(form.code.trim())) return tell({ text: "account.wrongCode", field: "code" });
    if (form.password.length < PASSWORD_MIN) return tell({ text: "account.shortPassword", field: "password" });
    let unpaid = false;
    if (!(await ask("reset", "change", async () => { unpaid = await confirmPasswordReset(email, form.code.trim(), form.password); }))) return;
    // Falta pagar: a compra que estava presa em outro navegador continua aqui.
    if (unpaid) {
      setCheckoutVia("falta-pagar");
      return go("#entrar/criar", undefined, { instead: true });
    }
    if (await ask("back", "change", () => login(email, form.password))) leave();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void (sent === null ? mail() : change());
  }
  // Este servidor não manda e-mail: nenhum código vai chegar, e a saída é falar com quem cuida do jogo.
  if (trouble?.way === "support")
    return (
      <>
        <Title key="mute">{t("account.resetTitle")}</Title>
        <p role="alert">{t(trouble.text)}</p>
        <div className="enter-acts">
          <a className="action" href={SUPPORT} target="_blank" rel="noreferrer">{t("account.support")}</a>
          <a className="link" href="#entrar">{t("account.gotPassword")}</a>
        </div>
      </>
    );
  return (
    <>
      <Title key="mail">{t("account.resetTitle")}</Title>
      <p role="status">{sent === null ? t("account.resetText") : t("account.codeSent", { email })}</p>
      <form ref={box} noValidate onSubmit={submit}>
        {sent === null ? (
          <EmailField form={form} write={write} wrong={trouble?.field === "email" && <Refusal trouble={trouble} />} />
        ) : (
          <>
            {/* O gerenciador de senhas precisa saber de quem é a senha nova. */}
            <input hidden readOnly name="email" autoComplete="username" value={email} />
            <Field
              label={t("account.code")}
              side={
                <button type="button" className="link" disabled={wait > 0} onClick={() => void mail()}>
                  {wait > 0 ? t("account.resendIn", { seconds: wait }) : t("account.resend")}
                </button>
              }
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={form.code}
              write={write("code")}
              wrong={trouble?.field === "code" && <Refusal trouble={trouble} />}
            />
            <Field
              label={t("account.newPassword")}
              secret
              name="new-password"
              autoComplete="new-password"
              value={form.password}
              write={write("password")}
              note={t("account.passwordRule", { min: PASSWORD_MIN })}
              wrong={trouble?.field === "password" && <Refusal trouble={trouble} />}
            />
          </>
        )}
        {trouble && !trouble.field && <p className="acct-wrong" role="alert"><Refusal trouble={trouble} /></p>}
        <div className="enter-acts">
          <button className="action" aria-busy={!!busy || undefined}>{t(busy ? "account.wait" : sent === null ? "account.sendCode" : "account.changePassword")}</button>
          {sent === null ? (
            <a className="link" href="#entrar">{t("account.gotPassword")}</a>
          ) : (
            <button type="button" className="link" onClick={() => send(null)}>{t("account.otherEmail")}</button>
          )}
        </div>
      </form>
    </>
  );
}

/** Quem pagou só com o e-mail escolhe a senha agora, ou depois. */
function MakePassword({ form, write, leave, account, receipt }: Step & { account: Account; receipt: ReactNode }) {
  const { t } = useI18n(),
    box = useRef<HTMLFormElement>(null),
    { busy, trouble, tell, ask } = useAsk(box),
    title = receipt ? "account.paidTitle" : "account.makeTitle";
  async function submit(e: FormEvent) {
    e.preventDefault();
    const nick = form.nick.trim();
    if (nick.length < 3 || nick.length > 24) return tell({ text: "account.badNick", field: "nick" });
    if (form.password.length < PASSWORD_MIN) return tell({ text: "account.shortPassword", field: "password" });
    if (await ask("password", "make", () => setInitialPassword(account.email, form.password, nick))) leave();
  }
  if (!hasSetupKey(account.email))
    return (
      <>
        <Title>{t(title)}</Title>
        {receipt}
        <p>{t("account.needsCode")}</p>
        <div className="enter-acts">
          <a className="action" href="#entrar/senha">{t("account.toReset")}</a>
          <button className="link" onClick={leave}>{t("account.later")}</button>
        </div>
      </>
    );
  return (
    <>
      <Title>{t(title)}</Title>
      {receipt}
      <p>{t("account.makeText")}</p>
      <form ref={box} noValidate onSubmit={(e) => void submit(e)}>
        <input hidden readOnly name="email" autoComplete="username" value={account.email} />
        <Field
          label={t("account.nick")}
          name="nick"
          autoComplete="nickname"
          spellCheck={false}
          maxLength={24}
          value={form.nick}
          write={write("nick")}
          note={t("account.nickRule")}
          wrong={trouble?.field === "nick" && <Refusal trouble={trouble} />}
        />
        <Field
          label={t("account.password")}
          secret
          name="new-password"
          autoComplete="new-password"
          value={form.password}
          write={write("password")}
          note={t("account.passwordRule", { min: PASSWORD_MIN })}
          wrong={trouble?.field === "password" && <Refusal trouble={trouble} />}
        />
        {trouble && !trouble.field && <p className="acct-wrong" role="alert"><Refusal trouble={trouble} /></p>}
        <div className="enter-acts">
          <button className="action" aria-busy={!!busy || undefined}>{t(busy ? "account.wait" : "account.makePassword")}</button>
          <button type="button" className="link" onClick={leave}>{t("account.later")}</button>
        </div>
      </form>
    </>
  );
}

function Receipt({ by, account }: { by: Method; account: Account }) {
  const { t, formatCurrency } = useI18n(),
    [at] = useState(() => Date.now());
  return (
    <div className="receipt">
      <Seal of={account} big />
      <p>
        {t(by === "pix" ? "account.paidPix" : "account.paidCard", {
          price: formatCurrency(priceCents() / 100, "BRL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
          date: day(at, "medium"),
        })}
      </p>
      <p>{account.email}</p>
    </div>
  );
}

export default function EnterPage({ tab, back, cards, nick, career, playing }: {
  tab: string;
  /** De onde a pessoa veio. */
  back: string;
  cards: Cards;
  /** O nome que ela já usa no jogo. */
  nick: string;
  /** A carreira de onde ela saiu para comprar. */
  career: FmCareerState | null;
  /** A carreira aberta neste aparelho, venha ela de onde vier. */
  playing: FmCareerState | null;
}) {
  const { t } = useI18n(),
    { account } = useAccount(),
    up = useOffer((o) => o.up),
    card = useCard((c) => c.state),
    price = useShortPrice(),
    page = useRef<HTMLElement>(null),
    came = useRef(true),
    // Quem já chegou pela tela de compra tem a origem de lá: ir e voltar pelas abas não a troca.
    [door] = useState(tab),
    gated = usePaywallGate(true),
    [form, fill] = useState<Form>(() => ({ email: account?.email ?? useCloud.getState().last, password: "", nick, code: "" })),
    [paidBy, pay] = useState<Method | null>(null),
    by = card ? "card" : paidBy,
    paid = account?.paid ? account : null,
    view = paid ? (tab === "senha" ? "reset" : paid.needsPassword ? "password" : "done") : up === false ? "off" : (VIEWS[tab] ?? "enter"),
    step: Step = {
      form,
      write: (field) => (value) => fill((old) => ({ ...old, [field]: value })),
      leave: () => {
        useCard.setState({ state: null });
        go(back, () => say("ready"), { instead: true });
      },
    },
    receipt = by && paid && <Receipt by={by} account={paid} />;
  useEffect(() => {
    const at = document.activeElement,
      free = came.current || !at || at === document.body || at.tagName === "H1";
    came.current = false;
    // No toque, o teclado taparia a tela antes de a pessoa ler. Quem vem do botão da trava já leu.
    if ((view === "buy" && inHurry()) || (free && matchMedia("(pointer: fine)").matches)) [...page.current!.querySelectorAll<HTMLInputElement>("form input:not([hidden])")].find((x) => !x.value)?.focus({ preventScroll: true });
  }, [view]);
  return (
    <main className="enter" ref={page} data-shell-in>
      <div className="enter-form" data-screen-in>
        <a className="way-back" data-up href={back} aria-label={t("app.voltarPara", { name: t(back === "#hub" ? "app.central" : "account.game") })}>
          <Icon name="Voltar" size={18} />
          <span>{t(back === "#hub" ? "app.central" : "account.game")}</span>
        </a>
        {(view === "enter" || view === "buy") && !card && (
          <div className="enter-ways">
            <a href="#entrar" aria-current={view === "enter" ? "page" : undefined}>{t("account.enter")}</a>
            <a href="#entrar/criar" aria-current={view === "buy" ? "page" : undefined} onClick={() => { if (view !== "buy" && door !== "criar") setCheckoutSrc("v3-aba"); }}>{price ? t("account.buyFor", { price }) : t("saves.buy")}</a>
          </div>
        )}
        {view === "enter" ? (
          <Enter {...step} free={!(gated && playing && spent(playing))} />
        ) : view === "buy" ? (
          <Buy email={form.email} back={back} write={step.write("email")} method={pay} settling={card === "wait" || card === "late" ? card : null} />
        ) : view === "reset" ? (
          <Reset {...step} />
        ) : view === "password" ? (
          <MakePassword {...step} account={paid!} receipt={receipt} />
        ) : view === "done" ? (
          <>
            <Title>{t(receipt ? "account.paidTitle" : "account.inTitle")}</Title>
            {receipt || <Seal of={paid!} big />}
            <p>{t("account.savesUp")}</p>
            <div className="enter-acts">
              <button className="action" onClick={step.leave}>{t("account.keepPlaying")}</button>
              <button className="second" onClick={openAccount}>{t("account.yours")}</button>
            </div>
          </>
        ) : (
          <>
            <Title>{t("account.offTitle")}</Title>
            <p>{t("account.offText")}</p>
            <div className="enter-acts">
              <a className="action" href={back}>{t("account.keepPlaying")}</a>
              <a className="second" href={SUPPORT} target="_blank" rel="noreferrer">{t("account.support")}</a>
            </div>
          </>
        )}
      </div>
      {view === "buy" && career ? <CareerStage s={career} /> : <Stage cards={cards} />}
    </main>
  );
}
