import { useId, useRef, useState } from "react";
import { useI18n } from "../i18n";
import type { Locale } from "../i18n";

export default function LanguageSelector() {
  const { locale, locales, setLocale, t } = useI18n();
  const current = locales.find((l) => l.code === locale) ?? locales[0];
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLDivElement>(null);
  /** O idioma que está chegando, ou o que não chegou. Cada um é um arquivo, baixado no primeiro uso. */
  const [coming, setComing] = useState<{ code: Locale; failed: boolean } | null>(null);
  const last = useRef<Locale>(locale);
  async function pick(code: Locale) {
    last.current = code;
    setComing({ code, failed: false });
    const arrived = await setLocale(code).then(
      () => true,
      () => false,
    );
    if (last.current !== code) return;
    setComing(arrived ? null : { code, failed: true });
    if (!arrived || !options.current?.matches(":popover-open")) return;
    options.current.hidePopover();
    trigger.current?.focus();
  }

  return (
    <div className="langPicker">
      <button
        type="button"
        ref={trigger}
        popoverTarget={id}
        className="langTrigger"
        aria-label={`${t("app.idioma")} · ${current.nativeName} · ${current.shortCode}`}
        title={t("app.idioma")}
      >
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <circle cx="10" cy="10" r="8.5" />
          <ellipse cx="10" cy="10" rx="3.6" ry="8.5" />
          <path d="M2 10h16" />
        </svg>
        <span lang={locale}>{current.nativeName}</span>
        {current.shortCode}
      </button>
      <div
        id={id}
        ref={options}
        className="langOptions"
        popover="auto"
        role="group"
        aria-label={t("app.idioma")}
        onToggle={(event) => {
          const panel = event.currentTarget;
          if (!panel.matches(":popover-open")) return;
          const anchor = trigger.current!.getBoundingClientRect();
          const width = document.documentElement.clientWidth;
          const height = window.innerHeight;
          const top = anchor.bottom + 6;
          const above = anchor.top - panel.offsetHeight - 6;
          panel.style.left =
            Math.max(8, Math.min(anchor.right, width - 8) - panel.offsetWidth) +
            "px";
          panel.style.top =
            Math.max(8, top + panel.offsetHeight <= height - 8 ? top : above) +
            "px";
          panel
            .querySelector<HTMLButtonElement>('[aria-pressed="true"]')
            ?.focus();
        }}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget) &&
            event.relatedTarget !== trigger.current
          )
            event.currentTarget.hidePopover();
        }}
        onKeyDown={(event) => {
          const buttons = Array.from(
            event.currentTarget.querySelectorAll("button"),
          );
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          const next = new Map([
            ["Home", 0],
            ["End", buttons.length - 1],
            ["ArrowDown", index + 1],
            ["ArrowUp", index - 1],
          ]).get(event.key);
          if (next === undefined) return;
          event.preventDefault();
          buttons[(next + buttons.length) % buttons.length].focus();
        }}
      >
        {locales.map(({ code, nativeName, shortCode }) => (
          <button
            type="button"
            key={code}
            lang={code}
            aria-pressed={code === locale}
            aria-busy={(coming?.code === code && !coming.failed) || undefined}
            onClick={() => void pick(code)}
          >
            {nativeName}
            <span>{shortCode}</span>
          </button>
        ))}
        {coming?.failed && <p role="alert">{t("app.idiomaNaoBaixou")}</p>}
      </div>
    </div>
  );
}
