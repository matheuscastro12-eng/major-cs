import { useMemo, useState } from "react";
import { td, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { ageText, PLAYER_ROLES } from "../../../data/realTeams";
import type { RegionId } from "../../../data/realTeams";
import Portrait from "../../PlayerJerseyPortrait";
import { blockText, ppRange, willText } from "../deal/dealText";
import { sit } from "../deal/sit";
import { Deals } from "../Deals";
import { DeskNames, DeskStrip, LaterButton } from "../Desk";
import { fmHref } from "../fmRoutes";
import { clubOf, dayFull, deskLine } from "../fmText";
import { decimal, moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import { focusText, orderText } from "../scoutText";
import { feedText, moneyRange, needText, whyText } from "./marketText";
import "./market.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };
const REGIONS: RegionId[] = ["BR/SA", "EU", "CIS", "NA", "ASIA"];
const PAGE = 12;
const WINDOW = { ABERTA: "mkt.window.ABERTA", RETA_FINAL: "mkt.window.RETA_FINAL", TRAVADA: "mkt.window.TRAVADA" } as const satisfies Record<F.MarketPhase, TranslationKey>;
/** Travas da casa, iguais para todo mundo: a lista fica na tela e diz o que resolver antes. */
const HOUSE: readonly (F.TableBlocker | null)[] = ["PARTIDA", "CONGELADO", "MESAS_CHEIAS"];
const mid = (r: readonly [number, number] | null) => (r ? (r[0] + r[1]) / 2 : 0);
const SORT = {
  score: { label: "mkt.sort.score", by: (x) => -x.score },
  price: { label: "mkt.sort.price", by: (x) => mid(x.priceK) },
  level: { label: "mkt.sort.level", by: (x) => -mid(x.view.overall) },
  will: { label: "mkt.sort.will", by: (x) => -x.will.score },
  age: { label: "mkt.sort.age", by: (x) => x.player.age },
} as const satisfies Record<string, { label: TranslationKey; by: (x: F.MarketTarget) => number }>;
type SortKey = keyof typeof SORT;

/** O mercado em ordem de decisão: se está aberto e o dinheiro, o que espera resposta, o que falta no time e quem resolve. */
export default function Market({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const user = F.getUserClub(s),
    { phase, weeks } = F.getMarketWindow(s.week),
    frozen = F.isMarketFrozen(s),
    lock = F.deskLock(s),
    waits = F.whoWaits(s),
    // Aberto o mercado, o contrato segurado vira prazo e sobe para a lista de cima.
    later = lock ? waits : { ...waits, contracts: [] };
  return (
    <div className="mkt">
      <div className="mkt-head">
        <h1>{t("career.mercado")}</h1>
        {frozen ? (
          <p data-phase="TRAVADA">{t("market.aDiretoriaDeuUmUltimatoContratacoes")} <a href={fmHref("diretoria")}>{t("market.verOUltimato")}</a></p>
        ) : (
          <div className="mkt-desk">
            <p>{deskLine(s)}</p>
            <DeskStrip s={s} />
            {lock && F.needsCover(s) && <p>{t("desk.cover", { weeks: F.COVER_WEEKS })}</p>}
            <small data-phase={phase}>{t(phase === "RETA_FINAL" && weeks === 1 ? "mkt.window.RETA_FINAL_1" : WINDOW[phase], { weeks })}</small>
          </div>
        )}
        <dl>
          <div><dt>{t("career.caixa")}</dt><dd>{moneyK(user.balanceK)}</dd></div>
          <div><dt>{t("mesa.close.payroll")}</dt><dd>{moneyK(s.finances.monthlyPayrollK)}</dd><dd>{t("mkt.ofSponsor", { value: moneyK(user.monthlySponsorK) })}</dd></div>
          <div><dt>{t("career.elenco")}</dt><dd>{user.players.length}/{F.MAX_ROSTER}</dd></div>
        </dl>
      </div>
      <Waiting s={s} set={set} contracts={lock ? [] : waits.contracts} />
      {F.hasNames(later) && (
        <div className="mkt-block">
          <h2>{t("desk.waiting")}</h2>
          <DeskNames s={s} set={set} letter={later} />
        </div>
      )}
      <Finder s={s} set={set} />
      <div className="mkt-pair">
        <Feed s={s} set={set} />
        <Arrivals s={s} />
      </div>
      <More s={s} set={set} focusId={focusId} />
    </div>
  );
}

/** Testes, brigas de preço e a base. Fica fechado até haver o que responder, e só é montado para quem abre: são dezenas de retratos. */
function More({ s, set, focusId }: Props & { focusId: string }) {
  const { t } = useI18n(),
    { trials, biddingWars } = F.getDepth(s),
    due = trials.some((x) => x.status === "CONCLUIDO" || x.id === focusId) || biddingWars.some((x) => x.status === "ABERTA"),
    [opened, open] = useState(false);
  return (
    <details className="mkt-more" open={due || undefined} onToggle={(e) => { if (e.currentTarget.open) open(true); }}>
      <summary>{t("mkt.more")}</summary>
      {(due || opened) && (
        <>
          {F.deskLock(s) && <p className="fm-note">{deskLine(s)}</p>}
          <Deals s={s} set={set} focusId={focusId} />
          <Academy s={s} set={set} />
        </>
      )}
    </details>
  );
}

/** Conversas abertas, propostas pelos nossos e contratos no fim: o que tem prazo vem antes de procurar mais gente. O que um campeonato parou fica com quem espera. */
function Waiting({ s, set, contracts }: Props & { contracts: string[] }) {
  const { t } = useI18n();
  const talks = F.openTables(s).filter((x) => x.heldSince === undefined),
    sale = F.pendingSale(s),
    fresh = sale && !talks.some((x) => x.decisionId === sale.id) ? sale : null,
    seller = fresh && F.getUserClub(s).players.find((p) => p.id === fresh.ref.playerId);
  if (!talks.length && !seller && !contracts.length) return null;
  return (
    <div className="mkt-block">
      <h2>{t("mkt.open")}</h2>
      {(talks.length > 0 || seller) && (
        <ul className="mkt-talks">
          {talks.map((x) => (
            <li key={x.id}>
              <Portrait nick={x.playerNick} playerId={x.playerId} displayClubId={F.findPlayer(s, x.playerId)?.player.clubId ?? s.userClubId} clubs={s.clubs} size="sm" />
              <span>
                <a href={fmHref("mercado", x.id)}>{x.playerNick}</a>
                <small>{x.status === "ACORDO" ? t("mesa.step.sign") : x.stage === "CLUBE" ? x.clubName : t("mesa.step.player")} · {t("mesa.due", { day: dayFull(x.dueDay) })}</small>
              </span>
              <span className="mkt-pips" role="img" aria-label={t("mesa.patience", { n: x.patience, total: F.TABLE_ROUNDS })}>
                {Array.from({ length: F.TABLE_ROUNDS }, (_, i) => <span key={i} data-on={i < x.patience || undefined} />)}
              </span>
            </li>
          ))}
          {fresh && seller && (
            <li>
              <Portrait nick={seller.nick} playerId={seller.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
              <span>
                <a href={fmHref("inbox", fresh.ref.messageId)}>{t("fm.offer.subject", { buyer: clubOf(s, fresh.ref.buyerId)?.name ?? "—", nick: seller.nick })}</a>
                <small>{moneyK(fresh.ref.priceK)} · {t("mesa.due", { day: dayFull(fresh.dueDay ?? fresh.openedDay) })}</small>
              </span>
            </li>
          )}
        </ul>
      )}
      {contracts.length > 0 && <DeskNames s={s} set={set} letter={{ event: null, talks: [], tables: [], contracts }} />}
    </div>
  );
}

function Finder({ s, set }: Props) {
  const { t } = useI18n();
  const [query, search] = useState(""),
    // Quem saiu da análise à procura de uma função já chega com ela marcada.
    [role, only] = useState<string>(() => F.huntsOf(s)[0]?.role ?? ""),
    [affordable, afford] = useState(true),
    [willing, reach] = useState(true),
    [loose, release] = useState(false),
    [order, sortBy] = useState<SortKey>("score"),
    [shown, more] = useState(PAGE),
    needs = useMemo(() => F.squadNeeds(s), [s]),
    targets = useMemo(() => F.marketTargets(s), [s]),
    text = query.trim().toLowerCase(),
    held = targets.find((x) => HOUSE.includes(x.blocker))?.blocker,
    // Quem procura pelo nome quer achar, mesmo que não caiba no caixa ou não queira vir.
    list = targets
      .filter((x) => (text ? `${x.player.nick} ${x.club?.name ?? t("market.agenteLivre")}`.toLowerCase().includes(text)
        : (!affordable || x.fits) && (!willing || !x.blocker || F.opensLater(x.blocker) || HOUSE.includes(x.blocker)) && (!loose || !x.club || !!F.shelfOf(s, x.player))) && (!role || x.player.role === role))
      .sort((a, b) => SORT[order].by(a) - SORT[order].by(b));
  const pick = (next: string) => {
    only(next === role ? "" : next);
    more(PAGE);
  };
  return (
    <>
      <div className="mkt-block">
        <h2>{t("mkt.needs")}</h2>
        {needs.length ? (
          <ul className="mkt-needs">
            {needs.map((n) => (
              <li key={`${n.code}${n.role}`}>
                <button type="button" aria-pressed={!!n.role && n.role === role} disabled={!n.role} onClick={() => pick(n.role ?? "")}>
                  <b>{n.role ? td(ROLE[n.role]) : t("career.elenco")}</b>
                  <span>{needText(n)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="fm-note">{t("mkt.needs.none")}</p>}
      </div>
      <div className="mkt-block">
        <h2>{t("mkt.list")} <small>{t("mkt.count", { count: list.length })}</small></h2>
        <div className="mkt-filters">
          <input type="search" aria-label={t("depth.buscarJogador")} placeholder={t("market.nickClubeOuLivre")} value={query} onChange={(e) => { search(e.target.value); more(PAGE); }} />
          <select aria-label={t("solo.funcao")} value={role} onChange={(e) => { only(e.target.value); more(PAGE); }}>
            <option value="">{t("market.todasAsFuncoes")}</option>
            {PLAYER_ROLES.map((r) => <option key={r} value={r}>{td(ROLE[r])}</option>)}
          </select>
          <select aria-label={t("mkt.sort")} value={order} onChange={(e) => sortBy(e.target.value as SortKey)}>
            {(Object.keys(SORT) as SortKey[]).map((k) => <option key={k} value={k}>{t(SORT[k].label)}</option>)}
          </select>
          <label><input type="checkbox" checked={affordable} onChange={(e) => afford(e.target.checked)} /> {t("mkt.fits")}</label>
          <label><input type="checkbox" checked={willing} onChange={(e) => reach(e.target.checked)} /> {t("mkt.wants")}</label>
          <label><input type="checkbox" checked={loose} onChange={(e) => { release(e.target.checked); more(PAGE); }} /> {t("mkt.loose")}</label>
        </div>
        {held && <p className="fm-note" role="status">{blockText(s, held, "")}</p>}
        {list.length ? (
          <table className="mkt-table">
            <thead>
              <tr>
                <th scope="col">{t("mkt.col.player")}</th>
                <th scope="col">{t("mkt.col.level")}</th>
                <th scope="col">{t("mesa.close.field")}</th>
                <th scope="col">{t("mkt.col.fee")}</th>
                <th scope="col">{t("mkt.col.salary")}</th>
                <th scope="col">{t("mkt.col.will")}</th>
                <th scope="col">{t("mkt.col.why")}</th>
                <th scope="col"><span className="fm-sr">{t("mesa.sit")}</span></th>
              </tr>
            </thead>
            <tbody>{list.slice(0, shown).map((x) => <Row key={x.player.id} s={s} set={set} x={x} />)}</tbody>
          </table>
        ) : <p className="fm-note" role="status">{t(text ? "market.ninguemComEsseNomeTenteO" : "mkt.none")}</p>}
        {list.length > shown && <button type="button" className="fm-choice" onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>}
      </div>
    </>
  );
}

function Row({ s, set, x: { player: p, club, view, priceK, salaryK, will, interests, blocker } }: Props & { x: F.MarketTarget }) {
  const { t } = useI18n();
  const [low, high] = F.arrivalRange(s, p, mid(salaryK)),
    talk = F.tableFor(s, p.id),
    keen = will.reasons.find((r) => r.delta > 0);
  return (
    <tr>
      <th scope="row">
        <div className="mkt-who">
          <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} size="sm" />
          <span>
            <a href={fmHref("mercado", p.id)}>{p.nick}</a>
            <small>{t("solo.anos", { role: td(ROLE[p.role]), age: ageText(p) })} · {club?.name ?? t("market.agenteLivre")}</small>
          </span>
        </div>
      </th>
      <td data-cell="level" data-label={t("mkt.col.level")}>{F.formatScoutedRange(view.overall)}</td>
      <td data-cell="field" data-label={t("mesa.close.field")} data-tone={low > 0 ? "up" : high < 0 ? "down" : undefined}>{ppRange(low, high)}</td>
      <td data-cell="fee" data-label={t("mkt.col.fee")}>{priceK ? moneyRange(priceK) : t("mesa.noFee")}</td>
      <td data-cell="salary" data-label={t("mkt.col.salary")}>{moneyRange(salaryK)}</td>
      <td data-cell="will" data-label={t("mkt.col.will")} data-tone={will.score >= 60 ? "up" : will.score < 40 ? "down" : undefined}>{will.score}</td>
      <td data-cell="why">{interests[0] ? whyText(interests[0]) : keen ? willText(keen) : "—"}</td>
      <td data-cell="act">
        {!talk && F.opensLater(blocker) ? (
          <>
            <LaterButton s={s} set={set} id={p.id} short />
            {/* Com o nosso mercado fechado, o motivo é o mesmo para todos e já está no alto. */}
            {blocker !== "MESA_FECHADA" && <small>{td(F.deskLock(s, p.clubId)?.name ?? t("calendar.major"))}</small>}
          </>
        ) : <button type="button" className="fm-choice" disabled={!talk && !!blocker} onClick={() => sit({ s, set }, p.id)}>{t(talk ? "mesa.sitAgain" : "mesa.sit")}</button>}
      </td>
    </tr>
  );
}

/** Rumores que ainda dá para atravessar e o que já fechou no circuito. */
function Feed({ s, set }: Props) {
  const { t } = useI18n();
  const now = F.absWeek(s),
    feed = F.marketFeed(s, now).slice(0, 8);
  return (
    <div className="mkt-block">
      <h2>{t("mkt.feed")}</h2>
      {feed.length ? (
        <ul className="mkt-feed">
          {feed.map((m) => {
            const found = m.status === "RUMOR" ? F.findPlayer(s, m.playerId) : null,
              blocker = found && !F.tableFor(s, m.playerId) ? F.tableBlocker(s, F.tableKindOf(s, found.player), m.playerId) : null;
            return (
              <li key={m.id} data-status={m.status}>
                <Portrait nick={m.playerNick} playerId={m.playerId} displayClubId={m.status === "RUMOR" ? m.fromClubId : m.status === "NOSSO" ? s.userClubId : m.toClubId} clubs={s.clubs} size="sm" />
                <span>{feedText(m)}</span>
                {F.opensLater(blocker) ? <LaterButton s={s} set={set} id={m.playerId} short />
                  : found && !blocker && <button type="button" className="fm-choice" onClick={() => sit({ s, set }, m.playerId)}>{t("mkt.cross")}</button>}
              </li>
            );
          })}
        </ul>
      ) : <p className="fm-note">{t("mkt.feed.none")}</p>}
    </div>
  );
}

/** Quem veio e o que rendeu: a conta de cada contratação. */
function Arrivals({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const here = new Set(F.getUserClub(s).players.map((p) => p.id)),
    list = F.getDepth(s).arrivals.filter((a) => here.has(a.playerId)).slice(0, 5);
  if (!list.length) return null;
  return (
    <div className="mkt-block">
      <h2>{t("mkt.arrivals")}</h2>
      <ul className="mkt-feed">
        {list.map((a) => (
          <li key={a.id}>
            <Portrait nick={a.playerNick} playerId={a.playerId} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
            <span>
              <a href={fmHref("elenco", a.playerId)}>{a.playerNick}</a>
              <small>
                {a.since.total ? `${t("mesa.since.record", { won: a.since.won, total: a.since.total })} · ${t("mesa.since.rating", { rating: decimal(a.since.ratingSum / a.since.total, 2) })}` : t("mesa.verdict.noDebut")}
                {" · "}{moneyK(a.costK)}
              </small>
            </span>
            {a.verdict && <b data-tone={a.verdict === "VALEU" ? "up" : a.verdict === "PESOU" ? "down" : undefined}>{t(`mesa.verdict.${a.verdict}`)}</b>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Academy({ s, set }: Props) {
  const { t } = useI18n();
  const { balanceK: cash, players } = F.getUserClub(s),
    full = players.length >= F.MAX_ROSTER,
    focus = F.getDepth(s).academyFocus,
    /** Um trabalho por vez: com um em curso, os outros nomes não oferecem nada. */
    canFocus = (id: string) => !focus && !F.getAcademyLoan(s, id);
  return (
    <section>
      <h2>{t("market.academiaSub19")}{" "}<small>{t("market.missaoDeOlheiroK", { scoutingCostK: moneyK(F.SCOUTING_COST_K) })}</small>
      </h2>
      <p className="fm-note">{t("market.missaoTraz", F.missionPlan(s))}</p>
      <div className="flex">
        {REGIONS.map((r) => {
          const mission = s.scoutingMissions.find((m) => m.region === r),
            next = F.launchScoutingMission(s, r);
          return (
            <button key={r} disabled={next === s} onClick={() => set(next)}>
              {r}{" "}
              {mission ? t("market.voltaEmSem", { weeksLeft: mission.weeksLeft }) : next !== s ? t("market.enviarOlheiro") : cash < F.SCOUTING_COST_K ? t("market.semCaixa") : s.scoutingMissions.length ? t("market.olheirosOcupados") : t("market.jaMapeada")}
            </button>
          );
        })}
      </div>
      {!s.academy.length && <p>{t("market.nenhumProspectoReveladoAinda")}</p>}
      <div className="grid">
        {s.academy.map((a) => (
          <div className="flex playerHead" key={a.id}>
            <Portrait nick={a.nick} displayClubId={s.userClubId} />
            <div>
              <strong>{a.nick}</strong>
              <small>{t("market.anosOvrPotencial", { role: td(ROLE[a.role]), age: a.age, overall: a.overall, potential: a.potential })}</small>
              {focus?.prospectId === a.id ? <small>{focusText(focus)}</small> : canFocus(a.id) && <small>{orderText(s, { do: "FOCUS", prospectId: a.id }, true)}</small>}
              <div className="flex">
                {canFocus(a.id) && (
                  <button
                    disabled={!!F.orderBlocker(s, { do: "FOCUS", prospectId: a.id })}
                    onClick={() => set(F.giveScoutOrder(s, { do: "FOCUS", prospectId: a.id }))}
                  >
                    {t("scout.focus")}
                  </button>
                )}
                <button
                  disabled={F.promoteAcademyProspect(s, a.id) === s}
                  onClick={() => set(F.promoteAcademyProspect(s, a.id))}
                >
                  {full ? t("market.elencoCheio") : t("roster.promover")}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
