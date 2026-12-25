// Campo com o rótulo em cima, o erro embaixo e, na senha, o botão de ver o que se escreveu.
import { useId, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";

export default function Field({ label, side, wrong, note, secret, value, write, ...input }: {
  label: string;
  /** Na linha do rótulo, do outro lado. No Tab vem depois do campo. */
  side?: ReactNode;
  wrong?: ReactNode;
  /** A regra do campo, dita antes do erro. */
  note?: string;
  secret?: boolean;
  value: string;
  write: (value: string) => void;
} & Omit<ComponentProps<"input">, "value" | "onChange">) {
  const { t } = useI18n(),
    id = useId(),
    [seen, see] = useState(false),
    says = [wrong && `${id}-wrong`, note && `${id}-note`].filter(Boolean).join(" ");
  return (
    <div className="acct-field">
      <label htmlFor={id}>{label}</label>
      <div className="acct-input">
        <input
          {...input}
          id={id}
          value={value}
          onChange={(e) => write(e.target.value)}
          aria-invalid={!!wrong || undefined}
          aria-describedby={says || undefined}
          {...(secret && { type: seen ? "text" : "password", autoCapitalize: "none", autoCorrect: "off", spellCheck: false })}
        />
        {secret && (
          <button type="button" aria-pressed={seen} aria-label={t("account.showPassword")} onClick={() => see(!seen)}>
            <Icon name={seen ? "Ocultar" : "Ver"} size={20} />
          </button>
        )}
      </div>
      {side && <div className="acct-side">{side}</div>}
      {wrong && <p id={`${id}-wrong`} className="acct-wrong" role="alert">{wrong}</p>}
      {note && <p id={`${id}-note`}>{note}</p>}
    </div>
  );
}
