// Comparador de reforços: até três nomes do mercado lado a lado, com quem perderia a vaga para cada um. Junta o que a lista e o
// dossiê já mostram a todo mundo; o que a conta vitalícia dá é ver tudo na mesma tela.
import { useEffect, useRef, useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import PerkOffer from "../../account/PerkOffer";
import { usePerk } from "../../account/plan";
import { Icon } from "../../CsIcons";
import { afterExit } from "../../motion/afterExit";
import Portrait from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { linesOf, winners } from "./compareLines";

/** Quantos nomes cabem lado a lado. */
export const MOST = 3;
/** O que quem joga de graça vê antes do convite: já estava na lista, e mostra como a tabela é. */
const TASTE = 2;

export function CompareTable({ s, list, open }: { s: F.FmCareerState; list: readonly F.MarketTarget[]; open: boolean }) {
  const { t } = useI18n(),
    lines = linesOf(s, list, t);
  return (
    <table className="mkt-versus cmp-table">
      <thead>
        <tr>
          <td />
          {list.map(({ player: p }) => (
            <th scope="col" key={p.id}><Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} size="sm" /><a href={fmHref("mercado", p.id)}>{p.nick}</a></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {(open ? lines : lines.slice(0, TASTE)).map(({ label, cells, worth }) => {
          const best = open ? winners(worth) : [];
          return <tr key={label}><th scope="row">{label}</th>{cells.map((c, i) => <td key={list[i].player.id} data-best={best[i] || undefined}>{c}{best[i] && <span className="fm-sr"> ({t("cmp.best")})</span>}</td>)}</tr>;
        })}
      </tbody>
    </table>
  );
}

function Sheet({ s, list, close }: { s: F.FmCareerState; list: readonly F.MarketTarget[]; close: () => void }) {
  const { t } = useI18n(),
    open = usePerk("compare"),
    sheet = useRef<HTMLDialogElement>(null);
  useEffect(() => sheet.current?.showModal(), []);
  return (
    <dialog ref={sheet} className="sheet cmp" aria-labelledby="cmp-title" onClose={afterExit(close)} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div className="mkt">
        <div className="cmp-head">
          <h2 id="cmp-title" tabIndex={-1}>{t("perk.compare")}</h2>
          <button type="button" className="fm-textlink" aria-label={t("backstage.fechar")} onClick={() => sheet.current?.close()}><Icon name="Fechar" size={20} /></button>
        </div>
        <CompareTable s={s} list={list} open={open} />
        {!open && <PerkOffer src="v3-comparador" text={t("cmp.locked")} act={t("saves.buy")} />}
      </div>
    </dialog>
  );
}

export default function Compare({ s, picked, pick }: { s: F.FmCareerState; picked: readonly string[]; pick: (ids: readonly string[]) => void }) {
  const { t } = useI18n(),
    [opened, open] = useState(false),
    all = F.marketTargets(s),
    // Quem saiu do mercado enquanto isso sai da comparação.
    list = picked.flatMap((id) => all.find((x) => x.player.id === id) ?? []);
  if (!list.length) return null;
  return (
    <>
      <div className="cmp-tray" role="group" aria-label={t("perk.compare")}>
        {list.map(({ player: p }) => (
          <button type="button" key={p.id} aria-label={t("cmp.dropOf", { nick: p.nick })} onClick={() => pick(picked.filter((id) => id !== p.id))}>{p.nick} <Icon name="Fechar" size={14} /></button>
        ))}
        {list.length < 2 && <span role="status">{t("cmp.more")}</span>}
        <button type="button" className="fm-cta" disabled={list.length < 2} onClick={() => open(true)}>{t("cmp.see")}</button>
      </div>
      {opened && <Sheet s={s} list={list} close={() => open(false)} />}
    </>
  );
}
