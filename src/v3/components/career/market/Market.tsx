import { useId, useMemo, useState } from "react";
import { td, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { ageText, PLAYER_ROLES } from "../../../data/realTeams";
import type { RegionId } from "../../../data/realTeams";
import { countryName } from "../../../i18n/country";
import { RoleBadgeIcon } from "../../CsIcons";
import ClubLink from "../../ClubLink";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { useKept, useMore } from "../../portal/lists";
import { blockText, ppRange, willText } from "../deal/dealText";
import { LineShortcut } from "../deal/LineShortcut";
import { lineSay } from "../deal/lineText";
import { sit } from "../deal/sit";
import { Deals } from "../Deals";
import { DeskNames, DeskStrip, LaterButton } from "../Desk";
import { fmHref } from "../fmRoutes";
import { clubOf, dayFull, deskLine } from "../fmText";
import { decimal, moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import { focusText, orderText } from "../scoutText";
import { feedText, moneyRange, needText, whyText } from "./marketText";
import { HOUSE, narrowed, OPEN, seek, SORT, sortBy } from "./seek";
import type { Look, SortKey } from "./seek";
import "./market.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };
const REGIONS: RegionId[] = ["BR/SA", "EU", "CIS", "NA", "ASIA"];
const PAGE = 12;
const WINDOW = { ABERTA: "mkt.window.ABERTA", RETA_FINAL: "mkt.window.RETA_FINAL", TRAVADA: "mkt.window.TRAVADA" } as const satisfies Record<F.MarketPhase, TranslationKey>;
const mid = (r: readonly [number, number]) => (r[0] + r[1]) / 2;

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
      <LineShortcut s={s} />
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
export function Waiting({ s, set, contracts }: Props & { contracts: string[] }) {
  const { t } = useI18n();
  const talks = F.openTables(s).filter((x) => x.heldSince === undefined),
    line = F.openLineDeal(s),
    sale = F.pendingSale(s),
    fresh = sale && !talks.some((x) => x.decisionId === sale.id) ? sale : null,
    seller = fresh && F.getUserClub(s).players.find((p) => p.id === fresh.ref.playerId);
  if (!talks.length && !line && !seller && !contracts.length) return null;
  return (
    <div className="mkt-block">
      <h2>{t("mkt.open")}</h2>
      {(talks.length > 0 || line || seller) && (
        <ul className="mkt-talks">
          {line && (
            <li>
              <span className="mkt-line-crest"><Logo id={line.clubId} clubs={s.clubs} /></span>
              <span>
                <a href={fmHref("mercado", line.id)}>{t(line.side === "VENDA" ? "line.titleOurs" : "line.title", { club: line.clubName })}</a>
                <small>{line.stage === "JOGADORES" ? t("line.count", { n: line.seats.filter((x) => x.status === "TOPOU").length, total: line.seats.length }) : lineSay(line)}{line.heldSince === undefined && ` · ${t("mesa.due", { day: dayFull(line.dueDay) })}`}</small>
              </span>
            </li>
          )}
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
  const { t, locale } = useI18n(),
    id = useId();
  // Quem saiu da análise à procura de uma função já chega com ela marcada. O resto do que se escolheu fica até a próxima visita.
  const hunt = F.huntsOf(s)[0]?.role ?? "",
    kept = `mercado/${s.userClubId}/${hunt}`,
    [look, keep] = useKept<Look>(kept, { ...OPEN, role: hunt }),
    [pages, more] = useMore(`${kept}/mais`, JSON.stringify(look)),
    needs = useMemo(() => F.squadNeeds(s), [s]),
    // O nome do país muda com o idioma.
    { list, nations } = useMemo(() => seek(s, look), [s, look, locale]), // eslint-disable-line react-hooks/exhaustive-deps
    held = F.marketTargets(s).find((x) => HOUSE.includes(x.blocker))?.blocker,
    change = (next: Partial<Look>) => keep({ ...look, ...next }),
    searching = !!look.query.trim(),
    down = look.dir === -1,
    head = (key: SortKey) => (
      <th scope="col" data-cell={key} aria-sort={look.sort !== key ? undefined : down ? "descending" : "ascending"}>
        <button type="button" aria-label={t("roster.ordenarPor", { long: t(SORT[key].label) })} onClick={() => keep(sortBy(look, key))}>{t(SORT[key].label)}</button>
      </th>
    );
  return (
    <>
      <div className="mkt-block">
        <h2>{t("mkt.needs")}</h2>
        {needs.length ? (
          <ul className="mkt-needs">
            {needs.map((n) => (
              <li key={`${n.code}${n.role}`}>
                <button type="button" aria-pressed={!!n.role && n.role === look.role} disabled={!n.role} onClick={() => change({ role: n.role && n.role !== look.role ? n.role : "" })}>
                  <b>{n.role ? td(ROLE[n.role]) : t("career.elenco")}</b>
                  <span>{needText(n)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="fm-note">{t("mkt.needs.none")}</p>}
      </div>
      <div className="mkt-block">
        <h2>{t("mkt.list")} <small role="status">{t(list.length === 1 ? "mkt.count.one" : "mkt.count", { count: list.length })}</small></h2>
        <div className="mkt-look">
          <div className="mkt-pick" role="group" aria-labelledby={`${id}-funcao`}>
            <span id={`${id}-funcao`}>{t("solo.funcao")}</span>
            <div className="mkt-roles">
              {["" as const, ...PLAYER_ROLES].map((r) => (
                <button type="button" key={r} aria-pressed={r === look.role} onClick={() => change({ role: r })}>
                  {r && <RoleBadgeIcon role={r} />} {r ? td(ROLE[r]) : t("mkt.role.any")}
                </button>
              ))}
            </div>
          </div>
          <label className="mkt-pick">
            <span>{t("solo.pais")}</span>
            <select value={look.nation} onChange={(e) => change({ nation: e.target.value })}>
              <option value="">{t("mkt.nation.any")}</option>
              {nations.map((r) => (
                <optgroup key={r.region} label={r.region}>
                  {r.list.map((n) => <option key={n.code} value={n.code}>{n.name} ({n.count})</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="mkt-pick">
            <label htmlFor={`${id}-ordem`}>{t("mkt.sort")}</label>
            <div className="mkt-order">
              <select id={`${id}-ordem`} value={look.sort} onChange={(e) => change({ sort: e.target.value as SortKey, dir: SORT[e.target.value as SortKey].first })}>
                {(Object.keys(SORT) as SortKey[]).map((k) => <option key={k} value={k}>{t(SORT[k].label)}</option>)}
              </select>
              <button type="button" disabled={look.sort === "score"} aria-label={t(down ? "mkt.sort.down" : "mkt.sort.up")} title={t(down ? "mkt.sort.down" : "mkt.sort.up")} onClick={() => keep(sortBy(look, look.sort))}>
                <span aria-hidden="true">{down ? "↓" : "↑"}</span>
              </button>
            </div>
          </div>
        </div>
        <div className="mkt-filters">
          {/* Procurar pelo nome olha o circuito inteiro: função e país saem, e as caixas não valem. */}
          <input type="search" aria-label={t("depth.buscarJogador")} placeholder={t("market.nickClubeOuLivre")} value={look.query} onChange={(e) => change({ query: e.target.value, ...(!searching && { role: "", nation: "" }) })} />
          {([["affordable", "mkt.fits"], ["willing", "mkt.wants"], ["loose", "mkt.loose"]] as const).map(([key, label]) => (
            <label key={key}><input type="checkbox" checked={look[key]} disabled={searching} onChange={(e) => change({ [key]: e.target.checked })} /> {t(label)}</label>
          ))}
          {narrowed(look) && <button type="button" className="fm-textlink" onClick={() => change({ ...OPEN, sort: look.sort, dir: look.dir })}>{t("ut.market.clear")}</button>}
        </div>
        {held && <p className="fm-note" role="status">{blockText(s, held, "")}</p>}
        {list.length ? (
          <table className="mkt-table">
            <thead>
              <tr>
                <th scope="col">{t("mkt.col.player")}</th>
                {head("level")}
                {head("age")}
                {head("field")}
                {head("price")}
                {head("salary")}
                {head("will")}
                <th scope="col">{t("mkt.col.why")}</th>
                <th scope="col"><span className="fm-sr">{t("mesa.sit")}</span></th>
              </tr>
            </thead>
            <tbody>{list.slice(0, pages * PAGE).map((x) => <Row key={x.player.id} s={s} set={set} x={x} held={held} />)}</tbody>
          </table>
        ) : <p className="fm-note" role="status">{t(searching ? "market.ninguemComEsseNomeTenteO" : "mkt.none")}</p>}
        {list.length > pages * PAGE && <button type="button" className="fm-choice" onClick={more}>{t("market.mostrarMais")}</button>}
      </div>
    </>
  );
}

function Row({ s, set, x: { player: p, club, view, priceK, salaryK, will, interests, blocker }, held }: Props & { x: F.MarketTarget; held?: F.TableBlocker | null }) {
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
            <small>{td(ROLE[p.role])}<span className="mkt-years"> · {t("chegada.idade", { age: ageText(p) })}</span> · <abbr title={countryName(p.nationality)}>{p.nationality}</abbr></small>
            <small>{club ? <ClubLink id={club.id} clubs={s.clubs}>{club.name}</ClubLink> : t("market.agenteLivre")}</small>
          </span>
        </div>
      </th>
      <td data-cell="level" data-label={t("mkt.col.level")}>{F.formatScoutedRange(view.overall)}</td>
      <td data-cell="age" data-label={t("mkt.age")}>{ageText(p)}</td>
      <td data-cell="field" data-label={t("mesa.close.field")} data-tone={low > 0 ? "up" : high < 0 ? "down" : undefined}>{ppRange(low, high)}</td>
      <td data-cell="price" data-label={t("mkt.col.fee")}>{priceK ? moneyRange(priceK) : t("mesa.noFee")}</td>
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
        ) : (
          <>
            <button type="button" className="fm-choice" disabled={!talk && !!blocker} onClick={() => sit({ s, set }, p.id)}>{t(talk ? "mesa.sitAgain" : "mesa.sit")}</button>
            {/* O que vale para todos já está escrito em cima da tabela. */}
            {!talk && blocker && blocker !== held && <small>{blockText(s, blocker, p.id)}</small>}
          </>
        )}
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
