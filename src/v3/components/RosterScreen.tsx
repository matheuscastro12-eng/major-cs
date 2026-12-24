import { useI18n, td, tk, formatNumber } from "../i18n";
import type { TranslationKey } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import * as F from "../engine/career/fmCareer";
import type { RealPlayer } from "../data/realTeams";
import { STICKER_SLOTS } from "../engine/immersion/stickers";
import { RoleBadgeIcon } from "./CsIcons";
import { FormMark } from "./career/FormMark";
import { blockText } from "./career/deal/dealText";
import { sit } from "./career/deal/sit";
import { LaterButton } from "./career/Desk";
import { parseFmHash } from "./career/fmRoutes";
import { deskLine, monthsText } from "./career/fmText";
import { decimal, moneyK } from "./career/fmWeek";
import { ROLE } from "./career/roles";
import { afterExit } from "./motion/afterExit";
import Portrait from "./PlayerJerseyPortrait";
const signed = (n: number) => (n > 0 ? "+" : "") + decimal(n, 1);
const ATTRS = [
  tk("roster.mira"),
  tk("roster.reflexo"),
  tk("roster.posicionamento"),
  tk("roster.utilitaria"),
  tk("roster.clutch"),
  tk("roster.comunicacao"),
  tk("roster.lideranca"),
  tk("roster.consistencia"),
  tk("roster.mental"),
];
const VERDICT = { VALEU: "mesa.verdict.VALEU", NORMAL: "mesa.verdict.NORMAL", PESOU: "mesa.verdict.PESOU" } as const satisfies Record<NonNullable<F.Arrival["verdict"]>, TranslationKey>;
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
const href = (id = "") =>
  "#carreira/elenco" + (id ? "/" + encodeURIComponent(id) : "");

/** Elenco da carreira de técnico: tabela para comparar, ficha para decidir. */
export default function RosterScreen({
  s,
  set,
  focusId = "",
  notice,
}: {
  s: F.FmCareerState;
  set: (s: F.FmCareerState) => void;
  focusId?: string;
  /** Decisão pendente sobre o jogador aberto: entra no alto da ficha. */
  notice?: ReactNode;
}) {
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
    id = focusId,
    focus =
      club.players.find((p) => p.id === id) ??
      s.academy.find((p) => p.id === id) ??
      null,
    lastFocus = useRef<string | null>(null);
  useEffect(() => {
    if (focus) lastFocus.current = focus.id;
  }, [focus]);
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
    const canSwap = p.isStarter ? bench.length > 0 : starters.length > 0,
      open = () => (location.hash = href(p.id)),
      stop = (e: MouseEvent) => e.stopPropagation();
    return (
      <tr
        key={p.id}
        className="fm-player"
        data-role={p.role}
        aria-selected={focus?.id === p.id}
        onClick={open}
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
          <a
            className="fm-nick"
            href={href(p.id)}
            onClick={stop}
            data-focus={p.id}
          >
            {p.nick}
          </a>
          <small>{t("roster.anos", { nationality: p.nationality, age: p.age, academy: p.academy && (" " + t("roster.base")) })}</small>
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
            "—"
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
              onClick={() => set(F.promoteAcademyProspect(s, p.id))}
              title={full ? t("roster.libereUmaVaga", { count: club.players.length, maxRoster: F.MAX_ROSTER }) : F.deskLock(s) ? deskLine(s) : t("roster.contratoDe24MesesKMes", { salaryK: moneyK(p.salaryK) })}
            >{t("roster.promover")}</button>
          ) : (
            <button
              disabled={!canSwap}
              className={p.isStarter ? "fm-textlink" : undefined}
              aria-label={`${p.isStarter ? t("roster.moverAoBanco") : t("roster.escalar")} ${p.nick}`}
              onClick={() => set(F.toggleStarterStatus(s, p.id))}
            >
              {p.isStarter ? t("roster.banco") : t("roster.escalar")}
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
          <span>{t("roster.forca")}{" "}<b>{decimal(rating, 1)}</b>
          </span>
          <span className={morale < 45 ? "bad" : ""}>{t("career.moral")}{" "}<b>{Math.round(morale)}</b>
          </span>
          <span>{t("career.quimica")}{" "}<b>{Math.round(s.chemistry)}</b>
          </span>
          <span className={edge < 0 ? "bad" : edge > 0 ? "good" : ""}>{t("roster.patch", { version: s.meta.current.version })}{" "}<b>{signed(edge)}</b>
          </span>
          <span>
            {club.players.length}/{F.MAX_ROSTER}
            {full && (" " + t("roster.libereUmaVaga2"))}
          </span>
          <a href="#carreira/mercado">{t("career.mercado")}</a>
          <a href="#carreira/tatica">{t("roster.prancheta")}</a>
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
        <table className="fm-roster-table" data-view={view}>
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
            <>{t("roster.academiaVazia")}{" "}<a href="#carreira/mercado">{t("roster.enviarOlheiro")}</a>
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
      {focusId && !focus && (
        <p role="status" className="fm-note">{t("roster.jogadorNaoEncontradoNoElenco")}{" "}<a href={href()}>{t("roster.voltarATabela")}</a>
        </p>
      )}
      {focus && (
        <PlayerSheet
          key={focus.id}
          p={focus}
          s={s}
          set={set}
          notice={notice}
          academy={!club.players.some((x) => x.id === focus.id)}
          onClose={() => {
            // Enquanto esta ficha saía, a pessoa abriu a de outro jogador: é a dele que fica.
            if (parseFmHash(location.hash).sub !== focus.id) return;
            const back = lastFocus.current;
            location.hash = href();
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>(
                  `[data-focus="${CSS.escape(back ?? "")}"]`,
                )
                ?.focus(),
            );
          }}
        />
      )}
    </div>
  );
}

function PlayerSheet({
  p,
  s,
  set,
  academy,
  notice,
  onClose,
}: {
  p: RealPlayer;
  s: F.FmCareerState;
  set: (s: F.FmCareerState) => void;
  academy: boolean;
  notice?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    club = F.getUserClub(s),
    delta = F.playerMetaDelta(p, s.meta.current),
    swap = academy ? s : F.toggleStarterStatus(s, p.id),
    swapClub = F.getUserClub(swap),
    partner =
      swap === s
        ? null
        : swapClub.players.find(
            (x) =>
              x.id !== p.id &&
              x.isStarter !==
                club.players.find((y) => y.id === x.id)?.isStarter,
          ),
    arrival = F.getDepth(s).arrivals.find((a) => a.playerId === p.id),
    full = club.players.length >= F.MAX_ROSTER,
    promoted = academy ? F.promoteAcademyProspect(s, p.id) : s;
  useEffect(() => {
    sheet.current?.showModal();
  }, []);
  return (
    <dialog
      ref={sheet}
      className="sheet fm-player-sheet"
      aria-labelledby="fm-sheet-title"
      onClose={afterExit(onClose)}
      onClick={(e) => e.target === sheet.current && sheet.current?.close()}
    >
      <div className="fm-sheet-head">
        <button className="fm-back" onClick={() => sheet.current?.close()}>{t("roster.elenco")}</button>
      </div>
      {notice}
      <div className="fm-identity">
        <Portrait
          nick={p.nick}
          playerId={p.id}
          displayClubId={academy ? club.id : p.clubId}
          clubs={s.clubs}
          size="lg"
          showOrgBadge
        />
        <div>
          <h2 id="fm-sheet-title">{p.nick}</h2>
          {p.name && <p>{p.name}</p>}
          <small>{t("roster.anos2", { nationality: p.nationality, age: p.age, value: academy ? t("roster.academia") : club.tag })}</small>
          <span className="fm-role" data-role={p.role}>
            <RoleBadgeIcon role={p.role} /> {td(ROLE[p.role])}
            {p.role === "ANCHOR" && (" " + t("roster.ancoraNaDefesa"))}
          </span>
          <p className="fm-ovr-line">
            <b>{p.overall}</b>{" "}{t("roster.ovrPotencial", { potential: p.potential })}</p>
        </div>
      </div>
      <h3>{t("roster.rendimento")}</h3>
      <dl className="fm-stat-grid">
        <div>
          <dt>{t("hltv.rating21")}</dt>
          <dd>{decimal(p.stats.rating, 2)}</dd>
        </div>
        <div>
          <dt>{t("roster.adr")}</dt>
          <dd>{decimal(p.stats.adr, 1)}</dd>
        </div>
        <div>
          <dt>{t("roster.kast2")}</dt>
          <dd>{Math.round(p.stats.kast)}%</dd>
        </div>
        <div>
          <dt>{t("hltv.impact")}</dt>
          <dd>{decimal(p.stats.impact, 2)}</dd>
        </div>
        <div>
          <dt>{t("career.moral")}</dt>
          <dd className={p.morale < 45 ? "bad" : ""}>{Math.round(p.morale)}</dd>
        </div>
        <div>
          <dt>{t("roster.fadiga")}</dt>
          <dd className={p.fatigue > 65 ? "bad" : ""}>
            {Math.round(p.fatigue)}
          </dd>
        </div>
        <div>
          <dt>{t("roster.patch2")}</dt>
          <dd className={delta > 0 ? "good" : delta < 0 ? "bad" : ""}>
            {signed(delta)}
          </dd>
        </div>
      </dl>
      <small className="fm-note">{t("roster.estatisticasGeradasPeloJogoAPartir")}</small>
      <dl className="fm-attributes">
        {ATTRS.map((a, i) => (
          <div key={a}>
            <dt>{td(a)}</dt>
            <dd>{p.attributes[i]}</dd>
          </div>
        ))}
      </dl>
      {!academy && (
        <>
          <h3>{t("roster.encaixe")}</h3>
          <p>{t("roster.quimicaDoQuinteto100Como", { chemistry: Math.round(s.chemistry), value: p.isStarter ? t("roster.titularMin") : t("roster.reservaMin"), role: td(ROLE[p.role]), value2: partner ? (" " + t("roster.quimicaMoral4ParaQuemEntra", { value: p.isStarter ? t("roster.saiEntra", { nick: p.nick, nick2: partner.nick }) : t("roster.entraSai", { nick: p.nick, nick2: partner.nick }), chemistry: Math.round(s.chemistry), chemistry2: Math.round(swap.chemistry) })) : (" " + t("roster.semReservaParaEntrar")) })}</p>
          <h3>{t("roster.contrato")}</h3>
          <p>{t("roster.kPorMesMesesRestantesMulta", { salaryK: moneyK(p.salaryK), contractMonths: p.contractMonths, buyoutK: moneyK(p.buyoutK), loan: p.loan && (" " + t("roster.emprestadoSemanasParaDevolver", { weeksLeft: p.loan.weeksLeft })) })}</p>
          {arrival && <SinceArrival arrival={arrival} />}
        </>
      )}
      <div className="fm-sheet-actions">
        {academy ? (
          <>
            <button className="action" disabled={promoted === s} onClick={() => set(promoted)}>
              {full ? t("roster.elencoCheio", { count: club.players.length, maxRoster: F.MAX_ROSTER }) : t("roster.promoverKMes24Meses", { salaryK: moneyK(p.salaryK) })}
            </button>
            {!full && promoted === s && F.deskLock(s) && <small className="fm-note">{deskLine(s)}</small>}
          </>
        ) : (
          <button disabled={!partner} onClick={() => set(swap)}>
            {p.isStarter ? partner ? t("roster.moverAoBanco") : t("roster.semReservaParaEntrar2") : t("roster.escalar")}
          </button>
        )}
        {!academy && !p.loan && <Deal p={p} s={s} set={set} />}
        {!academy && (
          <a href="#carreira/mercado">{t("roster.verMercadoVendaETroca")}</a>
        )}
      </div>
    </dialog>
  );
}

/** O que o reforço rendeu até aqui, com o que custou. Menos de oito séries ainda não dá veredito. */
function SinceArrival({ arrival }: { arrival: F.Arrival }) {
  const { t } = useI18n();
  const { total, won, ratingSum } = arrival.since;
  return (
    <>
      <h3>{t("mesa.since")}</h3>
      <p>
        <b>{total ? `${t("mesa.since.record", { won, total })} · ${t("mesa.since.rating", { rating: decimal(ratingSum / total, 2) })}` : t("mesa.verdict.noDebut")}</b>
        <br />
        {t("mesa.since.cost", { value: moneyK(arrival.costK), salary: moneyK(arrival.salaryK) })}.{" "}
        {arrival.verdict ? t(VERDICT[arrival.verdict]) : total > 0 && t("mesa.verdict.wait", { n: Math.max(1, F.VERDICT_SERIES - total) })}
      </p>
    </>
  );
}

/** Renovar abre a mesa com ele; colocar à venda custa moral e traz propostas. */
function Deal({ p, s, set }: { p: RealPlayer; s: F.FmCareerState; set: (s: F.FmCareerState) => void }) {
  const { t } = useI18n();
  const talk = F.tableFor(s, p.id),
    blocker = talk ? null : F.tableBlocker(s, "RENOVACAO", p.id),
    [low, high] = F.salaryRange(s, p),
    listed = F.isListed(s, p.id),
    closed = F.listBlocker(s, p),
    clubs = F.listingClubs(s, p).length,
    worth = F.saleValueK(s, p),
    [cheap, fair] = F.LISTED_PRICE,
    morale = `−${Math.abs(F.listingMorale(p))}`;
  return (
    <>
      {F.opensLater(blocker) ? <LaterButton s={s} set={set} id={p.id} /> : (
        <button className="action" disabled={!!blocker} onClick={() => sit({ s, set }, p.id, "RENOVACAO")}>
          {t(talk ? "mesa.sitAgain" : "roster.renovarContrato")}
        </button>
      )}
      <small className="fm-note">{blocker ? blockText(s, blocker, p.id) : !talk && t("roster.renovarFaixa", { low: moneyK(low), high: moneyK(high) })}</small>
      {listed ? (
        <>
          <button onClick={() => set(F.unlistPlayer(s, p.id))}>{t("roster.vitrineSair")}</button>
          <small className="fm-note">{t("roster.vitrineAberta")}</small>
        </>
      ) : closed ? (
        <>
          <button disabled>{t("roster.vitrine")}</button>
          {/* Mercado fechado: o motivo já está logo acima, no contrato. */}
          {!(closed === "CLOSED" && F.opensLater(blocker)) && (
            <small className="fm-note">{closed === "FROZEN" ? t("fm.reason.frozen") : closed === "CLOSED" ? deskLine(s) : t("roster.vitrineSemValor", { weeks: F.RESALE_LOCK })}</small>
          )}
        </>
      ) : F.canList(s, p) && (
        <details>
          <summary>{t("roster.vitrine")}</summary>
          <p>{t(clubs ? "roster.vitrineCusto" : "roster.vitrineVazia", { value: morale, clubs, low: moneyK(Math.round(worth * cheap)), high: moneyK(Math.round(worth * fair)) })}</p>
          <button onClick={() => set(F.listPlayer(s, p.id))}>{t("roster.vitrine")}</button>
        </details>
      )}
    </>
  );
}
