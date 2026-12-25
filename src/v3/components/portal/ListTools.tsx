// O que toda lista comprida do portal tem: o recorte, a busca e o botão que traz mais linhas.
import { useI18n } from "../../i18n";

/** Um recorte por vez. Quem procura pelo nome procura no circuito inteiro. */
export function ListTools<T extends string>({ slices, everything, value: { slice, query }, keep, find }: {
  slices: { id: T; label: string }[]; everything: T; value: { slice: T; query: string }; keep: (next: { slice: T; query: string }) => void; find: string;
}) {
  const { t } = useI18n();
  return (
    <div className="hl-tools">
      <div role="group" aria-label={t("career.regiao")}>
        {slices.map((s) => <button type="button" key={s.id} aria-pressed={s.id === slice} onClick={() => keep({ slice: s.id, query: "" })}>{s.label}</button>)}
      </div>
      <input type="search" aria-label={find} placeholder={find} value={query} onChange={(e) => keep({ slice: everything, query: e.target.value })} />
    </div>
  );
}

/** Traz a página seguinte e leva o teclado para a primeira linha dela. */
export function More({ onMore }: { onMore: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="hl-show" onClick={(e) => {
      const box = e.currentTarget.parentElement!,
        before = box.querySelectorAll("[data-page]").length;
      onMore();
      requestAnimationFrame(() => box.querySelectorAll("[data-page]")[before]?.querySelector("a")?.focus({ preventScroll: true }));
    }}>
      {t("market.mostrarMais")}
    </button>
  );
}
