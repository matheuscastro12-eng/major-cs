// O save que não abriu: baixar o arquivo, tentar de novo ou jogar fora. Nada aqui apaga uma carreira que abre.
import { useState } from "react";
import * as C from "../../../engine/career/careerSlots";
import type { SlotNo, UnreadCopy } from "../../../engine/career/careerSlots";
import { formatNumber, tk, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { saveBlob } from "../../shareCard";
import type { CareerDesk } from "../careerDesk";
import { usePress } from "../deal/press";
import "./saves.css";

const REFUSED: Record<"broken" | "full" | "space", TranslationKey> = { broken: tk("saves.copyBroken"), full: tk("saves.copyFull"), space: tk("saves.space") };

function Copy({ desk, copy: { n, size }, limit }: { desk: CareerDesk; copy: UnreadCopy; limit: number }) {
  const { t } = useI18n(),
    [asking, ask] = useState(false),
    [refused, refuse] = useState<TranslationKey | null>(null),
    press = usePress(String(asking));
  const restore = () => {
    const out = desk.restore(n, limit);
    if (typeof out === "string") refuse(REFUSED[out]);
  };
  return (
    <li>
      <p>{t("saves.copyText", { n, size: formatNumber(Math.ceil(size / 1024)) })}</p>
      {refused && <p role="alert">{t(refused)}</p>}
      {asking ? (
        <div className="saves-acts">
          <p role="alert">{t("saves.copyDiscardAsk")}</p>
          <button type="button" className="fm-choice" autoFocus onClick={() => ask(false)}>{t("account.cancel")}</button>
          <button type="button" className="fm-choice" data-danger {...press(() => desk.discard(n))}>{t("saves.copyDiscard")}</button>
        </div>
      ) : (
        <div className="saves-acts">
          <button type="button" className="fm-choice" onClick={() => saveBlob(new Blob([C.copyText(n)], { type: "application/json" }), `road-to-major-carreira-${n}.json`)}>{t("account.download")}</button>
          <button type="button" className="fm-choice" onClick={restore}>{t("saves.copyRestore")}</button>
          <button type="button" className="fm-textlink" onClick={() => { refuse(null); ask(true); }}>{t("saves.copyDiscard")}</button>
        </div>
      )}
    </li>
  );
}

export default function UnreadSaves({ desk, copies, limit }: { desk: CareerDesk; copies: UnreadCopy[]; limit: number }) {
  const { t } = useI18n();
  if (!copies.length) return null;
  return (
    <section className="saves-lost" aria-labelledby="saves-lost">
      <h2 id="saves-lost">{t("saves.copyTitle")}</h2>
      <ul>{copies.map((copy) => <Copy key={`${copy.n}-${copy.size}` satisfies `${SlotNo}-${number}`} desk={desk} copy={copy} limit={limit} />)}</ul>
    </section>
  );
}
