import { useI18n, td, formatNumber } from "../i18n";
import { useLayoutEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import * as F from "../engine/career/fmCareer";
import { ageText } from "../data/realTeams";
import type { RealPlayer } from "../data/realTeams";
import { STICKER_SLOTS } from "../engine/immersion/stickers";
import { RoleBadgeIcon } from "./CsIcons";
import { ReviewSquad } from "./career/arrival/Remembered";
import { FormMark } from "./career/FormMark";
import { fmHref, goTo } from "./career/fmRoutes";
import { deskLine, monthsText } from "./career/fmText";
import { decimal, moneyK } from "./career/fmWeek";
import { lineupSwap } from "./career/lineupSwap";
import { ROLE } from "./career/roles";
import NumberShift from "./motion/NumberShift";
import { useOver } from "./motion/over";
import { useReorder } from "./motion/useReorder";
import Portrait from "./PlayerJerseyPortrait";
const signed = (n: number) => (n > 0 ? "+" : "") + decimal(n, 1);
type SortKey =
  | "overall"
  | "rating"
  | "adr"
  | "kast"
  | "morale"
  | "salaryK"
  | "contractMonths";
const SORTS: Record<SortKey, (p: RealPlayer) => number> = {
  overall: (p) => p.overall,
  rating: (p) => p.stats.rating,
  adr: (p) => p.stats.adr,
  kast: (p) => p.stats.kast,
  morale: (p) => p.morale,
  salaryK: (p) => p.salaryK,
  contractMonths: (p) => p.contractMonths,
};
type View = "geral" | "desempenho" | "contratos";

/** Elenco da carreira de técnico: tabela para comparar. A ficha de cada um abre por cima. */
export default function RosterScreen({ s, set }: { s: F.FmCareerState; set: (s: F.FmCareerState) => void }) {
  const { t } = useI18n();
  const club = F.getUserClub(s),
    starters = club.players.filter((p) => p.isStarter),
    bench = club.players.filter((p) => !p.isStarter),
    { owned, equipped } = s.immersion.stickers,
    morale =
      starters.reduce((sum, p) => sum + p.morale, 0) /
      Math.max(1, starters.length),
    edge = F.clubMetaEdge(club, s.meta.current),
    rating = F.computeFmTeamRating(s),
    full = club.players.length >= F.MAX_ROSTER,
    // Mercado fechado para a base também, a não ser que falte gente.
    shut = !full && !!F.deskLock(s) && !F.needsCover(s),
    [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null),
    [view, setView] = useState<View>("geral"),
    over = useOver(),
    table = useRef<HTMLTableElement>(null),
    reorder = useReorder(table),
    /** Quem acabou de mudar de grupo pela tabela: subiu da base ou trocou com alguém. */
    [moved, move] = useState<{ id: string; up: string; down?: string }>();
  // As linhas trocam de lugar à vista, e a força e a química do alto andam junto.
  const change = (next: F.FmCareerState, who: typeof moved) => {
    reorder();
    move(who);
    set(next);
  };
  // A linha apertada foi para o outro grupo: o foco vai com ela.
  useLayoutEffect(() => {
    if (moved) table.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(moved.id)}"] .fm-swap`)?.focus({ preventScroll: true });
  }, [moved]);
  const order = (list: RealPlayer[]) =>
    sort
      ? [...list].sort(
          (a, b) =>
            (SORTS[sort.key](a) - SORTS[sort.key](b)) * sort.dir ||
            a.nick.localeCompare(b.nick),
        )
      : list;
  const head = (key: SortKey, short: string, long: string) => (
    <th
      scope="col"
      // A coluna de contrato ordena por meses, mas some junto com as células "contract".
      data-col={key === "contractMonths" ? "contract" : key}
      aria-sort={
        sort?.key === key
          ? sort.dir === 1
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      <button
        aria-label={t("roster.ordenarPor", { long: td(long) })}
        onClick={() =>
          setSort(
            sort?.key === key
              ? { key, dir: sort.dir === 1 ? -1 : 1 }
              : { key, dir: -1 },
          )
        }
      >
        <abbr title={td(long)}>{short}</abbr>
      </button>
    </th>
  );
  const row = (p: RealPlayer, group: "titular" | "banco" | "base") => {
    const x = group === "base" ? null : lineupSwap(s, p.id),
      href = fmHref("elenco", p.id),
      stop = (e: MouseEvent) => e.stopPropagation();
    return (
      <tr
        key={p.id}
        className="fm-player"
        data-row={p.id}
        data-role={p.role}
        aria-selected={over === href}
        // O link do nome já leva; a linha inteira leva junto.
        onClick={(e) => (e.target as Element).closest("a") || goTo(href)}
      >
        <td data-col="photo">
          <Portrait
            nick={p.nick}
            playerId={p.id}
            displayClubId={group === "base" ? club.id : p.clubId}
            clubs={s.clubs}
            size="sm"
          />
        </td>
        <td data-col="identity">
          <a className="fm-nick" href={href}>
            {p.nick}
          </a>
          <small>{t("roster.anos", { nationality: p.nationality, age: ageText(p), academy: "" })}{group !== "base" && p.academy && <span> {t("roster.base")}</span>}</small>
        </td>
        <td data-col="role">
          <span className="fm-role" data-role={p.role}>
            <RoleBadgeIcon role={p.role} /> {td(ROLE[p.role])}
          </span>
        </td>
        <td data-col="overall" className="fm-ovr">
          {p.overall}
        </td>
        <td data-col="rating">{decimal(p.stats.rating, 2)}</td>
        <td data-col="adr">{decimal(p.stats.adr, 1)}</td>
        <td data-col="kast">{Math.round(p.stats.kast)}%</td>
        <td data-col="morale">
          <span className="fm-morale" data-low={p.morale < 45 || undefined}>
            <progress
              max={100}
              value={p.morale}
              aria-label={t("roster.moralDe", { nick: p.nick })}
            />
            <b>{Math.round(p.morale)}</b>
            {p.morale < 45 && <span className="fm-sr">{t("roster.moralBaixa")}</span>}
          </span>
        </td>
        <td data-col="form">
          <span className="fm-formline">
            {[
              ...Array<null>(Math.max(0, 5 - p.form.length)).fill(null),
              ...p.form.slice(-5),
            ].map((r, i) => (
              <FormMark key={i} r={r} />
            ))}
          </span>
        </td>
        <td
          data-col="contract"
          data-warn={
            (group !== "base" && !p.loan && p.contractMonths <= 6) || undefined
          }
        >
          {group === "base" ? (
            <a className="fm-goto" href={href} title={t("grow.baseHint")}>{t("grow.baseLink")}</a>
          ) : (
            <span
              title={t("roster.usMilPorMes", { salaryK: formatNumber(p.salaryK), value: p.loan ? t("roster.semanasDeEmprestimo", { weeksLeft: p.loan.weeksLeft }) : t("roster.mesesRestantes", { contractMonths: p.contractMonths }) })}
            >
              <b>{t("roster.usMilMes", { salaryK: formatNumber(p.salaryK) })}</b>
              <small>
                {p.loan ? t("roster.nSemanas", { weeks: p.loan.weeksLeft }) : monthsText(p.contractMonths)}
              </small>
            </span>
          )}
        </td>
        <td data-col="action" onClick={stop}>
          {group === "base" ? (
            <button
              disabled={F.promoteAcademyProspect(s, p.id) === s}
              aria-label={t("roster.promoverAoElenco", { nick: p.nick })}
              onClick={() => change(F.promoteAcademyProspect(s, p.id), { id: p.id, up: p.nick })}
              title={full ? t("roster.libereUmaVaga", { count: club.players.length, maxRoster: F.MAX_ROSTER }) : F.deskLock(s) ? deskLine(s) : t("roster.contratoDe24MesesKMes", { salaryK: moneyK(p.salaryK) })}
            >{t("roster.promover")}</button>
          ) : (
            <button
              disabled={!x}
              className={p.isStarter ? "fm-swap fm-textlink" : "fm-swap"}
              aria-label={`${p.isStarter ? t("roster.banco") : t("roster.escalar")}: ${x ? t("roster.colocar", { nick: x.up.nick, nick2: x.down.nick }) : t("roster.semReservaParaEntrar2")}`}
              title={x ? `${t("roster.forca")} ${decimal(x.rating[0], 1)} → ${decimal(x.rating[1], 1)} · ${t("career.quimica")} ${x.chemistry[0]} → ${x.chemistry[1]}` : t("roster.semReservaParaEntrar2")}
              // O segundo clique do mesmo gesto desfaria a troca, com outra perda de química.
              onClick={(e) => x && e.detail < 2 && change(x.next, { id: p.id, up: x.up.nick, down: x.down.nick })}
            >
              {p.isStarter ? t("roster.banco") : t("roster.escalar")}
              {x && <small>{p.isStarter ? t("roster.entraNick", { nick: x.up.nick }) : t("roster.saiNick", { nick: x.down.nick })}</small>}
            </button>
          )}
        </td>
      </tr>
    );
  };
  const group = (
    title: string,
    list: RealPlayer[],
    kind: "titular" | "banco" | "base",
    empty: ReactNode,
  ) => (
    <tbody className="fm-group" data-group={kind}>
      <tr>
        <th scope="rowgroup" colSpan={11}>
          {td(title)} <span className="fm-num">{list.length}</span>
          {list.length > 0 && kind !== "banco" && !(kind === "base" && shut) && <small>{t(kind === "base" ? "grow.baseHint" : "grow.soloHint")}</small>}
          {kind === "base" && shut && list.length > 0 && <small>{deskLine(s)}</small>}
        </th>
      </tr>
      {list.length ? (
        order(list).map((p) => row(p, kind))
      ) : (
        <tr>
          <td colSpan={11} className="fm-empty-row">
            {empty}
          </td>
        </tr>
      )}
    </tbody>
  );
  return (
    <div className="fm-roster">
      <div className="fm-page-head">
        <h1>{t("career.elenco")}</h1>
        <div className="fm-ruler">
          <span>{t("roster.forca")}{" "}<b><NumberShift value={rating} digits={1} /></b>
          </span>
          <span className={morale < 45 ? "bad" : ""}>{t("career.moral")}{" "}<b>{Math.round(morale)}</b>
          </span>
          <span>{t("career.quimica")}{" "}<b><NumberShift value={Math.round(s.chemistry)} /></b>
          </span>
          {Math.abs(edge) >= 0.05 && <span className={edge < 0 ? "bad" : "good"}>{t("roster.patch", { version: s.meta.current.version })}{" "}<b>{signed(edge)}</b></span>}
          <span>
            {t("roster.vagas", { count: club.players.length, max: F.MAX_ROSTER })}
            {full && (" " + t("roster.libereUmaVaga2"))}
          </span>
          <ReviewSquad s={s} />
          <span className="fm-sr" role="status">{moved && (moved.down ? t("roster.trocou", { nick: moved.up, nick2: moved.down }) : t("roster.subiu", { nick: moved.up }))}</span>
        </div>
      </div>
      <div className="fm-views" role="group" aria-label={t("roster.colunasDaTabela")}>
        {(
          [
            ["geral", t("roster.geral")],
            ["desempenho", t("roster.desempenho")],
            ["contratos", t("roster.contratos")],
          ] as const
        ).map(([k, t]) => (
          <button
            key={k}
            className="fm-view"
            aria-pressed={view === k}
            onClick={() => setView(k)}
          >
            {t}
          </button>
        ))}
        {sort && <button onClick={() => setSort(null)}>{t("roster.restaurarOrdem")}</button>}
      </div>
      <div className="fm-scroll fm-table-wrap">
        <table ref={table} className="fm-roster-table" data-view={view}>
          <caption className="fm-sr">{t("roster.elencoDeTitularesBancoEAcademia", { name: club.name })}</caption>
          <thead>
            <tr>
              <th scope="col" data-col="photo">
                <span className="fm-sr">{t("roster.foto")}</span>
              </th>
              <th scope="col" data-col="identity">{t("roster.jogador")}</th>
              <th scope="col" data-col="role">{t("roster.papel")}</th>
              {head("overall", "OVR", t("roster.overall"))}
              {head("rating", t("hltv.rating21"), t("roster.rating21EstimativaDoJogo"))}
              {head("adr", "ADR", t("hltv.danoMedioPorRound"))}
              {head("kast", "KAST", t("roster.kast"))}
              {head("morale", t("career.moral"), t("career.moral"))}
              <th scope="col" data-col="form">{t("roster.forma")}</th>
              {head(
                "contractMonths",
                t("roster.contrato"),
                t("roster.salarioMensalEMesesDeContrato"),
              )}
              <th scope="col" data-col="action">
                <span className="fm-sr">{t("roster.acao")}</span>
              </th>
            </tr>
          </thead>
          {group(
            t("roster.titulares"),
            starters,
            "titular",
            t("roster.semTitulares"),
          )}
          {group(
            t("roster.banco"),
            bench,
            "banco",
            <>{t("roster.bancoVazio")}{" "}<a href="#carreira/mercado">{t("roster.buscarReforco")}</a>
            </>,
          )}
          {group(
            t("roster.academia"),
            s.academy,
            "base",
            <>{t("roster.academiaVazia")}{" "}<a href="#carreira/olheiros">{t("roster.enviarOlheiro")}</a>
            </>,
          )}
        </table>
      </div>
      <details className="fm-stickers">
        <summary>{t("roster.stickersEquipados")}</summary>
        <div className="grid">
          {STICKER_SLOTS.map((slot) => (
            <label key={slot}>
              {slot}
              <select
                value={equipped[slot] ?? ""}
                onChange={(e) =>
                  set(F.equipFmSticker(s, slot, e.target.value || null))
                }
              >
                <option value="">{t("roster.semSticker")}</option>
                {owned.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nick} / {o.majorLabel}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}
