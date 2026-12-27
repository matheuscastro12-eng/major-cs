import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import type { TranslationKey } from "../i18n";
import { defaultKeys, isFreeKey, KEY_GROUPS, rebind, storeKeys } from "./callKeys";
import type { CallKeys, KeyGroup } from "./callKeys";

const TITLE = { MAIN: "calls.keysMain", TR: "calls.bookTR", CT: "calls.bookCT" } as const satisfies Record<KeyGroup, TranslationKey>;
/** Os botões de sempre mudam de nome com o lado e com a C4 no chão. */
const MAIN: Record<string, readonly TranslationKey[]> = {
  Z: ["calls.name.TR_ROTACIONAR", "calls.name.CT_ROTACIONAR"], C: ["calls.name.TR_FAKE", "calls.name.CT_ROTACIONAR"], V: ["calls.name.TR_SEGURAR_BOMB"], B: ["calls.name.CT_FAKE"], G: ["live.salvarArmas"],
  BOOK: ["calls.more"], GUIDE_AVANCA: ["guide.push"], GUIDE_SEGURA: ["guide.hold"], GUIDE_APOIA: ["guide.support"],
};

/** Trocar as teclas das chamadas: toca na linha, aperta a letra. Vale na hora e fica neste aparelho. */
export function CallKeysDialog({ keys, onChange, onClose }: { keys: CallKeys; onChange: (keys: CallKeys) => void; onClose: () => void }) {
  const { t } = useI18n(),
    box = useRef<HTMLDialogElement>(null),
    [asking, ask] = useState<{ group: KeyGroup; id: string } | null>(null),
    [refused, refuse] = useState("");
  const save = (next: CallKeys) => {
    storeKeys(next);
    onChange(next);
  };
  useEffect(() => box.current?.showModal(), []);
  const name = (group: KeyGroup, id: string): string => {
    if (group === "MAIN") return MAIN[id].map((k) => t(k)).filter((x, i, all) => all.indexOf(x) === i).join(" / ");
    const [, call, site] = /^(.+?)(?:_([AB]))?$/.exec(id)!;
    return site ? t(`calls.at.${call as "EXECUTAR"}`, { site }) : t(`calls.name.${call as "MEIO"}`);
  };
  return (
    <dialog
      ref={box}
      className="gotv-leave gotv-keys"
      aria-label={t("calls.keys")}
      onClose={onClose}
      onKeyDown={(e) => {
        if (!asking || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "Escape") {
          e.preventDefault();
          return ask(null);
        }
        if (e.key.length !== 1) return;
        e.preventDefault();
        const key = e.key.toUpperCase();
        if (!isFreeKey(key)) return refuse(key);
        save(rebind(keys, asking.group, asking.id, key));
        ask(null);
        refuse("");
      }}
    >
      <h2>{t("calls.keys")}</h2>
      <p role="status">{refused && asking ? t("calls.keyTaken", { key: refused }) : t(asking ? "calls.keyPress" : "calls.keysHow")}</p>
      <div className="gotv-keys-list">
        {KEY_GROUPS.map((group) => (
          <section key={group}>
            <h3>{t(TITLE[group])}</h3>
            {Object.keys(keys[group]).map((id) => {
              const on = asking?.group === group && asking.id === id;
              return (
                <button key={id} aria-pressed={on} onClick={() => (ask(on ? null : { group, id }), refuse(""))}>
                  <span>{name(group, id)}</span>
                  <kbd>{on ? "…" : keys[group][id]}</kbd>
                </button>
              );
            })}
          </section>
        ))}
      </div>
      <div>
        <button onClick={() => save(defaultKeys())}>{t("calls.keysReset")}</button>
        <button className="on" onClick={() => box.current?.close()}>{t("calls.keysDone")}</button>
      </div>
    </dialog>
  );
}
