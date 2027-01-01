// Comprar a conta vitalícia: só o e-mail, e o Pix ou o cartão. Quem paga cria a senha depois.
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { LEGAL_PATHS } from "../../../legal";
import { AccountError, beginCheckout, beginPix, emailSignup, getToken, refreshAccount, useAccount, useAccountStore } from "../../../state/account";
import { priceCents } from "../../../state/price";
import { checkoutVisit, trackBuyPage, trackCheckoutBlocked, trackCheckoutError, trackCheckoutOpen, trackPixCharge, trackSignup } from "../../../state/track";
import { tk, useI18n } from "../../i18n";
import Field from "./Field";
import { leaveForCard, useCard } from "./card";
import Gives from "./Gives";
import { useOffer, usePriceTag } from "./offer";
import { usePix } from "./pix";
import Price from "./Price";
import PixPay from "./PixPay";
import type { Bill } from "./PixPay";
import { EMAIL, refusedWhy, SUPPORT } from "./trouble";
import Refusal from "./Refusal";
import Title from "./Title";
import { useAsk } from "./useAsk";

export type Method = "pix" | "card";
const LAW = [
  ["account.terms", LEGAL_PATHS.terms],
  ["account.refund", LEGAL_PATHS.refund],
  ["account.privacy", LEGAL_PATHS.privacy],
] as const;

async function join(email: string) {
  trackSignup("start");
  await emailSignup(email);
  trackSignup("done");
}

export default function Buy({ email, back, write, method, settling }: {
  email: string;
  /** De onde a pessoa veio: é para lá que ela volta depois do cartão. */
  back: string;
  write: (email: string) => void;
  /** Como a pessoa está pagando: é o que o comprovante vai dizer. */
  method: (by: Method) => void;
  /** Voltou do cartão, e a confirmação ainda não chegou. */
  settling: "wait" | "late" | null;
}) {
  const { t, locale } = useI18n(),
    { account } = useAccount(),
    price = usePriceTag(),
    /** O valor que está escrito na tela agora. */
    seen = priceCents(),
    { up } = useOffer(),
    /** Voltou do cartão sem pagar. O aviso é desta visita à tela: na próxima, já foi lido. */
    [quit] = useState(() => useCard.getState().quit),
    form = useRef<HTMLFormElement>(null),
    carded = useRef(false),
    /** Até onde a pessoa chegou, para quando ela sai sem gerar cobrança. */
    [visit] = useState(checkoutVisit),
    /** Já há cobrança, ou a pessoa voltou de uma: sair daqui não é largar o formulário. */
    billed = useRef(!!settling),
    [bill, open] = useState<Bill | null>(null),
    [moved, move] = useState(false),
    { busy, trouble, tell, ask } = useAsk(form),
    pix = usePix(),
    order: readonly Method[] = !pix ? ["card"] : locale === "pt-BR" ? ["pix", "card"] : ["card", "pix"],
    /** "Pague do outro jeito" não serve a quem só tem o cartão. */
    said = !pix && trouble?.text === "account.payDown" ? { ...trouble, text: tk("account.cardDown") } : trouble;

  useEffect(() => {
    trackBuyPage(!!up && !billed.current);
    if (!up || billed.current) return;
    const opened = Date.now();
    let told = false;
    const end = () => {
      const seconds = (Date.now() - opened) / 1000;
      // Menos de um segundo é passagem, não desistência.
      if (told || billed.current || carded.current || seconds < 1 || useAccountStore.getState().account?.paid) return;
      told = true;
      visit.leave(seconds);
    };
    // Fechar a aba não desmonta a tela.
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      end();
    };
  }, [up, visit]);
  useEffect(() => useCard.setState({ quit: false }), []);

  /** Quem vai pagar é a conta que já está neste navegador, ou um cadastro novo feito só com o e-mail. */
  async function asPayer<T>(begin: () => Promise<T>): Promise<T> {
    const to = email.trim().toLowerCase(),
      known = !!getToken() && account?.email === to;
    if (!known) await join(to);
    try {
      return await begin();
    } catch (e) {
      // A sessão guardada venceu: o mesmo navegador refaz o cadastro, que continua sendo dele.
      if (!known || !(e instanceof AccountError) || e.status !== 401) throw e;
      await join(to);
      return begin();
    }
  }
  function pay(by: Method) {
    visit.reach("pagar");
    if (!EMAIL.test(email.trim())) {
      trackCheckoutBlocked("email");
      return tell({ text: "account.badEmail", field: "email" });
    }
    method(by);
    move(false);
    return void ask("buy", by, async () => {
      // A promoção pode acabar com a tela aberta: ninguém é cobrado por mais do que leu. O novo valor aparece, e o próximo clique vale.
      const dearer = () => priceCents() > seen;
      try {
        if (by === "pix") {
          const charge = await asPayer(beginPix);
          if (charge && !charge.processing && dearer()) return move(true);
          // null: esta conta já estava paga.
          if (charge) {
            billed.current = true;
            trackPixCharge(charge.brCode);
            open({ charge, at: Date.now() });
          } else await refreshAccount();
        } else {
          const url = await asPayer(beginCheckout);
          if (!url) return void (await refreshAccount());
          if (dearer()) return move(true);
          carded.current = true;
          trackCheckoutOpen("stripe");
          leaveForCard(back, url);
          // A página já está saindo: o botão não volta a aceitar clique nesse meio-tempo.
          await new Promise((ok) => setTimeout(ok, 8_000));
        }
      } catch (e) {
        carded.current = false;
        visit.reach("erro");
        trackCheckoutError(by === "pix" ? "pix" : "stripe", refusedWhy(e));
        throw e;
      }
    });
  }
  const submit = (e: FormEvent) => {
      e.preventDefault();
      pay(order[0]);
    },
    card = (
      <button type="button" className="second" aria-busy={busy === "card" || undefined} onClick={() => pay("card")}>{t(busy === "card" ? "account.wait" : "account.payCard")}</button>
    ),
    refusal = moved ? <p className="acct-wrong" role="alert">{t("promo.over", { price })}</p> : said && !said.field && <p className="acct-wrong" role="alert"><Refusal trouble={said} /></p>;

  if (settling)
    return (
      <>
        <Title key="settling">{t(settling === "wait" ? "account.settling" : "account.settlingLate")}</Title>
        <p role="status">{t(settling === "wait" ? "account.settlingText" : "account.settlingLateText")}</p>
        {settling === "late" && (
          <div className="enter-acts">
            <button className="action" onClick={() => void refreshAccount()}>{t("account.check")}</button>
            <a className="second" href={SUPPORT} target="_blank" rel="noreferrer">{t("account.support")}</a>
          </div>
        )}
      </>
    );
  if (bill)
    return (
      <>
        <Title key="pix">{t("account.pixTitle", { price })}</Title>
        <PixPay bill={bill} busy={busy === "pix"} failed={!!trouble} again={() => pay("pix")} leaving={() => carded.current} />
        {refusal}
        <div className="enter-acts">
          {card}
          <button type="button" className="link" onClick={() => open(null)}>{t("account.otherEmail")}</button>
        </div>
      </>
    );
  return (
    <>
      <Title key="buy">{t("perk.buyTitle")}</Title>
      {quit && <p className="enter-quit" role="status">{t(pix ? "account.cardBack" : "account.cardBackCard")}</p>}
      <Price />
      <form ref={form} noValidate onSubmit={submit}>
        <Field
          label={t("account.email")}
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          write={(value) => {
            visit.wrote(value);
            write(value);
          }}
          {...visit.field}
          note={t("account.emailNote")}
          wrong={trouble?.field === "email" && <Refusal trouble={trouble} />}
        />
        {refusal}
        <div className="enter-acts">
          {order.map((by, i) => (
            <button key={by} type={i ? "button" : "submit"} className={i ? "second" : "action"} aria-busy={busy === by || undefined} onClick={i ? () => pay(by) : undefined}>
              {t(busy === by ? "account.wait" : by === "pix" ? "account.payPix" : "account.payCard")}
            </button>
          ))}
        </div>
        <p className="enter-back">{t("account.refundDays")}</p>
        {order[0] === "pix" && <p className="enter-how">{t("account.pixNote")}</p>}
        <p className="enter-law">
          {t("account.law")}{" "}
          {LAW.map(([name, href]) => (
            <a key={href} href={href} hrefLang="pt-BR" target="_blank" rel="noreferrer">{t(name)}</a>
          ))}
        </p>
      </form>
      <Gives short />
    </>
  );
}
