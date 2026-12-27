// O Pix aberto na tela. O banco não devolve a pessoa para cá: a página espera e muda sozinha quando o dinheiro cai.
import { useEffect, useRef, useState } from "react";
import { refreshAccount, useAccountStore } from "../../../state/account";
import type { PixCharge } from "../../../state/account";
import { formatPixCountdown, PIX_ASK_EVERY, PIX_ASK_STOP, PIX_EXPIRY_WARN_MS, pixAsks, pixExpiresAt, pixPanelView } from "../../../state/pixView";
import { pixStep, setPixStep, trackCheckoutAbandon, trackCheckoutOpen, trackPixConfirmed, trackPixCopy } from "../../../state/track";
import { useI18n } from "../../i18n";
import { SUPPORT } from "./trouble";
import { useNow } from "./time";

export interface Bill {
  charge: PixCharge;
  at: number;
}
/** Quem ainda não viu nada mudar ganha o botão de conferir. */
const LONG = 25_000;

/** O navegador de dentro de outro aplicativo costuma negar a cópia: sobra a seleção antiga e, sem ela, copiar à mão. */
async function copyText(field: HTMLInputElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(field.value);
    return true;
  } catch {
    field.focus();
    field.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

export default function PixPay({ bill, busy, failed, again, leaving }: {
  bill: Bill;
  /** Gerando outro código. */
  busy: boolean;
  failed: boolean;
  again: () => void;
  /** A pessoa trocou para o cartão: fechar esta tela não é desistir. */
  leaving: () => boolean;
}) {
  const { t } = useI18n(),
    { qrCodeImage, brCode, expiresIn, processing } = bill.charge,
    now = useNow(1_000),
    ends = pixExpiresAt(bill.at, expiresIn),
    view = pixPanelView({ hasCharge: true, hasCode: !!(qrCodeImage || brCode), generating: busy, error: failed, expiresAt: ends, now }),
    waited = now - bill.at,
    long = waited > LONG,
    [copied, copy] = useState<boolean | null>(null),
    [asking, ask] = useState(false),
    code = useRef<HTMLInputElement>(null),
    out = useRef(leaving);
  useEffect(() => {
    out.current = leaving;
  });
  // Uma abertura, mesmo que o código seja trocado no caminho.
  useEffect(() => {
    const opened = Date.now();
    let told = false;
    trackCheckoutOpen("pix");
    const end = (closed: boolean) => {
        const seconds = (Date.now() - opened) / 1000;
        if (useAccountStore.getState().account?.paid) trackPixConfirmed(seconds);
        else if (!told && !out.current()) trackCheckoutAbandon("pix", seconds, closed);
        told = true;
      },
      // Fechar a aba não desmonta a tela.
      hide = () => end(true);
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("pagehide", hide);
      end(false);
    };
  }, []);
  useEffect(() => setPixStep(pixStep({ view, error: failed, waitLong: long })), [view, failed, long]);
  useEffect(() => {
    const look = () => {
        if (!document.hidden) void refreshAccount();
      },
      id = setInterval(() => {
        if (pixAsks(Date.now() - bill.at)) look();
      }, PIX_ASK_EVERY);
    // Voltou do aplicativo do banco: confere na hora.
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", look);
    };
  }, [bill]);
  const check = (
    <button
      className="link"
      aria-busy={asking || undefined}
      onClick={() => {
        ask(true);
        void refreshAccount().finally(() => ask(false));
      }}
    >
      {t(asking ? "account.wait" : "account.check")}
    </button>
  );
  const help = <a href={SUPPORT} target="_blank" rel="noreferrer">{t("account.support")}</a>;
  // Já saiu do banco: mostrar o código de novo é convidar a pagar duas vezes.
  if (processing) return <p className="pix-long" role="status">{t("account.pixHeld")} {check} {long && help}</p>;
  if (view === "expired" || view === "error")
    return (
      <div className="pix-over" role="status">
        <p>{t(view === "expired" ? "account.pixOver" : "account.pixDown")}</p>
        <button className="action" aria-busy={busy || undefined} onClick={again}>{t(busy ? "account.wait" : "account.pixAgain")}</button>
      </div>
    );
  return (
    <>
      <div className="pix" data-plain={!qrCodeImage || undefined}>
        {qrCodeImage && <img src={qrCodeImage} alt={t("account.qr")} width={232} height={232} />}
        {brCode && (
          <div>
            <p>{t(qrCodeImage ? "account.pixHow" : "account.pixHowCode")}</p>
            <input ref={code} readOnly value={brCode} aria-label={t("account.pixCode")} onFocus={(e) => e.target.select()} />
            <button
              className="action"
              onClick={() =>
                void copyText(code.current!).then((ok) => {
                  copy(ok);
                  trackPixCopy(ok);
                })
              }
            >
              <span aria-live="polite">{t(copied ? "account.copied" : "account.copy")}</span>
            </button>
            {copied === false && <p role="alert">{t("account.copyByHand")}</p>}
          </div>
        )}
      </div>
      <p className="pix-wait">
        <span role="status">{t("account.pixWaiting")}</span>
        {ends !== null && <span data-soon={ends - now < PIX_EXPIRY_WARN_MS || undefined}>{t("account.pixLeft", { time: formatPixCountdown(ends - now) })}</span>}
      </p>
      {long && <p className="pix-long">{t(waited > PIX_ASK_STOP ? "account.pixAsleep" : "account.pixLong")} {check} {help}</p>}
    </>
  );
}
