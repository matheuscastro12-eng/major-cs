import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import "./linkNotice.css";

/** A tela parou, e este é o motivo: o servidor calou ou o rival caiu. Por cima do veto, da compra e do round. */
export default function LinkNotice({ silence, away }: {
  /** Segundos até a partida sair da tela. */
  silence: number | null;
  /** Segundos que o rival tem para voltar. */
  away: { sec: number; excused: boolean } | null;
}) {
  const { t } = useI18n();
  if (silence === null && !away) return null;
  return createPortal(
    <div className="gotv ut-link">
      <div>
        <strong role="alert">{t(silence === null ? "ut.rv.rivalOut" : "ut.rv.waitServer")}</strong>
        <p role="timer">
          {silence !== null ? t("ut.rv.waitServerNote", { n: silence }) : away && t(away.excused ? "ut.rv.rivalOutVoid" : "ut.rv.rivalOutWin", { n: away.sec })}
        </p>
      </div>
    </div>,
    // O veto é um <dialog> modal: nada de fora dele aparece por cima.
    document.querySelector(".fm-vetoshow[open]") ?? document.querySelector(".rtm") ?? document.body,
  );
}
