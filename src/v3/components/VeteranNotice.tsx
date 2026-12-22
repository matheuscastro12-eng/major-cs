import { useEffect, useRef, useState } from "react";
import { td, useI18n } from "../i18n";
import { getUtPack } from "../engine/ut/store";
import { veteranCosmetic } from "../engine/veteran";
import type { VeteranState } from "../engine/veteran";
import { CosmeticSwatch } from "./ut/SeasonBattlesPanel";

/** Aviso de recomeço para quem já jogava, com o que a pessoa ganhou. */
export default function VeteranNotice({
  v,
  hasClub,
  failed,
  retry,
  loggedIn,
  close,
}: {
  v: VeteranState;
  hasClub: boolean;
  /** A última consulta ao servidor não deu resposta. */
  failed: boolean;
  retry: () => void;
  loggedIn: () => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    [busy, lock] = useState(false),
    [error, say] = useState(""),
    item = veteranCosmetic(),
    pack = v.packId && getUtPack(v.packId),
    won = v.pack === "PRONTO" || v.pack === "ENTREGUE";
  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
  }, []);
  return (
    <dialog
      ref={sheet}
      className="sheet veteran"
      aria-labelledby="veteran-title"
      onClose={close}
    >
      <h2 id="veteran-title">{t("veteran.titulo")}</h2>
      <p>{t("veteran.recomeco")}</p>
      {(v.item || won) && (
        <>
          <p>{t("veteran.ganhou")}</p>
          <ul>
            {v.item && (
              <li>
                <CosmeticSwatch item={item} />
                <strong>{td(item.name)}</strong> {td(item.description)}
              </li>
            )}
            {won && pack && (
              <li>
                <strong>{t("veteran.pacote", { pack: td(pack.name) })}</strong>
              </li>
            )}
          </ul>
          <p>{t(hasClub ? "veteran.noClube" : "veteran.crieClube")}</p>
        </>
      )}
      <div role="status">
        {v.pack === "PENDENTE" && (
          <p>{t(failed ? "veteran.tentarDepois" : "veteran.confirmando")}</p>
        )}
        {v.pack === "OUTRO_APARELHO" && <p>{t("veteran.outroAparelho")}</p>}
        {v.pack === "SEM_DIREITO" && <p>{t("veteran.contaNova")}</p>}
      </div>
      {v.pack === "PENDENTE" && failed && (
        <button onClick={retry}>{t("veteran.tentarDeNovo")}</button>
      )}
      {v.pack === "LOGIN" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            lock(true);
            say("");
            const { loginVeteran } = await import("../engine/veteranClient");
            const result = await loginVeteran(
              String(f.get("email")),
              String(f.get("password")),
            );
            lock(false);
            if (result === "OK") loggedIn();
            else
              say(
                t(result === "SENHA" ? "veteran.loginInvalido" : "veteran.semConexao"),
              );
          }}
        >
          <p>{t("veteran.pacoteLogin")}</p>
          <div className="flex">
            <label>
              {t("veteran.email")}
              <input name="email" type="email" autoComplete="username" required />
            </label>
            <label>
              {t("veteran.senha")}
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button disabled={busy}>{t("veteran.entrar")}</button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      <button className="action" onClick={() => sheet.current?.close()}>
        {t("veteran.jogar")}
      </button>
    </dialog>
  );
}
