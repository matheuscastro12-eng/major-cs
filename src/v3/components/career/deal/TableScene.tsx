import { useState } from "react";
import { formatMoneyRangeK, td, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { ageText } from "../../../data/realTeams";
import * as F from "../../../engine/career/fmCareer";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { LaterButton } from "../Desk";
import { fmHref, goTo } from "../fmRoutes";
import { clubOf, dayFull, dayShort, outcomeText } from "../fmText";
import { ROLE } from "../roles";
import { cash as moneyK } from "../spotText";
import { SaleClosing, Signing } from "./Closing";
import type { Receipt } from "./Closing";
import {
  blockText, heatCause, heatText, isClubSide, leakText, memoryText, ODDS, offerText, PLAY, problemText, stepOf, TEMPER, temperHint, theirLine, turnText, voiceOf, willText, wishText,
} from "./dealText";
import type { Play, Terms, Voice } from "./dealText";
import Interest from "./Interest";
import Levers from "./Levers";
import { usePress } from "./press";
import Ruler from "./Ruler";
import { sit } from "./sit";
import { Farewell, Welcome } from "./Welcome";
import "./deal.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };

const STEPS: Record<F.TableKind, readonly TranslationKey[]> = {
  COMPRA: ["mesa.step.club", "mesa.step.player", "mesa.step.sign"],
  EMPRESTIMO: ["mesa.step.club", "mesa.step.sign"],
  LIVRE: ["mesa.step.player", "mesa.step.sign"],
  RENOVACAO: ["mesa.step.talk", "mesa.step.sign"],
  VENDA: ["mesa.step.buyer", "mesa.step.sign"],
};
const TITLE: Record<F.TableKind, TranslationKey> = {
  COMPRA: "mesa.title.COMPRA", EMPRESTIMO: "mesa.title.EMPRESTIMO", LIVRE: "mesa.title.LIVRE", RENOVACAO: "mesa.title.RENOVACAO", VENDA: "mesa.title.VENDA",
};
const RANGE = { clube: "mesa.range.clube", jogador: "mesa.range.jogador", comprador: "mesa.range.comprador" } as const satisfies Record<Voice, TranslationKey>;
const RISK = { BLEFE: "mesa.risk.BLEFE", PRESSAO: "mesa.risk.PRESSAO", SAIDA: "mesa.risk.SAIDA" } as const satisfies Record<Play, TranslationKey>;

/** O rascunho da rodada. Resposta nova na mesa: ele recomeça do pedido deles. */
interface Draft { key: string; terms: Terms; asking: Play | null }

/** A mesa inteira: quem está do outro lado, a régua do dinheiro, as alavancas, as jogadas de risco e a assinatura. */
export default function TableScene({ id, ...props }: Props & { id: string }) {
  const { t } = useI18n();
  const view = F.getTableView(props.s, id);
  return view ? <Table key={id} {...props} view={view} /> : <p className="fm-note" role="status">{t("mesa.block.SEM_JOGADOR")}</p>;
}

function Table({ s, set, view }: Props & { view: F.TableView }) {
  const { t } = useI18n();
  const { table, player, base } = view,
    { kind, status } = table,
    key = `${table.stage}:${table.turns.length}`,
    [held, hold] = useState<Draft>({ key, terms: base, asking: null }),
    draft = held.key === key ? held : { key, terms: base, asking: null },
    // Assinada com a tela aberta: a chegada ganha apresentação. Reaberta depois, é só o registro.
    [first] = useState(status),
    [receipt, keep] = useState<Receipt | null>(null),
    fresh = first !== "ASSINADA",
    steps = STEPS[kind],
    second = kind === "COMPRA" && table.stage === "JOGADOR",
    at = status === "ASSINADA" ? steps.length : status === "ACORDO" ? steps.length - 1 : Number(second),
    live = status === "ABERTA" || status === "ACORDO",
    lock = live ? F.tableLock(s, table) : null,
    today = F.absDay(s),
    look = status === "ABERTA" ? F.forecastTerms(s, table.id, draft.terms) : null,
    same = !!table.counter && !F.changedLevers(table.counter, draft.terms).length;
  return (
    <div className="deal" data-status={status}>
      <div className="deal-head">
        <a className="fm-goto" href={fmHref("mercado")}>← {t("career.mercado")}</a>
        <h1>{t(TITLE[kind], { nick: table.playerNick })}</h1>
        <ol className="deal-steps" aria-label={t("mesa.steps")}>
          {steps.map((step, i) => (
            <li key={step} data-done={i < at || undefined} aria-current={live && i === at ? "step" : undefined}>
              {t(step)}
              {i === 0 && second && table.club.cashK > 0 && <b>{moneyK(table.club.cashK)}</b>}
            </li>
          ))}
        </ol>
        {live && (
          <p className="deal-due" data-today={(!lock && table.dueDay === today) || undefined}>
            {lock ? t("desk.daysLeft", { days: table.dueDay - (table.heldSince ?? today) }) : table.dueDay === today ? t("mesa.dueToday") : t("mesa.due", { day: dayFull(table.dueDay) })}
          </p>
        )}
      </div>
      {lock && <p className="deal-paused" role="status">{blockText(s, F.majorLock(s, player) ? "TRAVA" : F.talkLock(s, kind, s.userClubId) ? "MESA_FECHADA" : "CLUBE_EM_CAMPO", table.playerId)}</p>}
      {status === "ASSINADA" ? (
        kind === "VENDA" ? <Farewell s={s} table={table} player={player} fresh={fresh} /> : <Welcome s={s} table={table} player={player} fresh={fresh} receipt={receipt} />
      ) : (
        <>
          <Seats s={s} view={view} forecast={look && !same ? look.heat : null} />
          {/* Com um campeonato no meio dá para ler a mesa inteira, e nada nela responde. */}
          <fieldset className="deal-hold" disabled={!!lock}>
            {status === "ACORDO" ? (
              kind === "VENDA" ? <SaleClosing s={s} set={set} table={table} player={player} /> : <Signing s={s} set={set} table={table} player={player} onSign={keep} />
            ) : look ? (
              <Bargain s={s} set={set} view={view} look={look} same={same} draft={draft} onDraft={(next) => hold({ ...draft, asking: null, ...next })} />
            ) : (
              <Ended s={s} set={set} view={view} />
            )}
          </fieldset>
        </>
      )}
    </div>
  );
}

/** Os dois lados e o que acabou de ser dito. */
function Seats({ s, view, forecast }: { s: F.FmCareerState; view: F.TableView; forecast: F.TableForecast["heat"] | null }) {
  const { t } = useI18n();
  const { table, player, will } = view,
    user = F.getUserClub(s),
    voice = voiceOf(table, table.stage),
    other = clubOf(s, table.clubId),
    last = table.turns.findLast((x) => x.by === "ELES"),
    here = table.turns.filter((x) => x.stage === table.stage),
    heats = here.filter((x) => x.by === "ELES" && x.heat !== undefined),
    heat = heats.at(-1)?.heat ?? null,
    agreed = table.kind === "COMPRA" && table.stage === "JOGADOR" && !here.length,
    speaker = voice === "jogador" ? table.playerNick : table.clubName;
  return (
    <div className="deal-stage" data-voice={voice}>
      <div className="deal-us">
        <span className="fm-crest"><Logo id={user.id} clubs={s.clubs} /></span>
        <b>{user.name}</b>
        <dl>
          <div><dt>{t("career.caixa")}</dt><dd>{moneyK(user.balanceK)}</dd></div>
          <div><dt>{t("career.elenco")}</dt><dd>{user.players.length}/{F.MAX_ROSTER}</dd></div>
        </dl>
      </div>
      <div className="deal-talk">
        <div aria-live="polite">
          <p className="deal-who" key={voice}>
            {agreed ? t("mesa.clubSaidYes", { club: table.clubName, nick: table.playerNick }) : speaker}
          </p>
          <p className="deal-line" key={table.turns.length} tabIndex={-1} data-fm-focus>
            {theirLine(s, table, will.score, agreed ? undefined : last)}
          </p>
        </div>
        <Interest
          heat={heat}
          before={heats.at(-2)?.heat ?? null}
          cause={heatCause(s, table)}
          none={t(table.kind === "VENDA" ? "mesa.interest.noAsk" : "mesa.interest.none")}
          forecast={forecast}
          patience={table.status === "ABERTA" ? table.patience : null}
        />
      </div>
      <div className="deal-them" key={voice}>
        <Portrait nick={player.nick} playerId={player.id} originalClubId={player.clubId} displayClubId={player.clubId} size="lg" clubs={s.clubs} />
        <div className="deal-name">
          {voice !== "jogador" && other && <span className="fm-crest"><Logo id={other.id} clubs={s.clubs} /></span>}
          <b>{speaker}</b>
          <span>
            {voice === "jogador" ? t("solo.anos", { role: td(ROLE[player.role]), age: ageText(player) }) : other ? `VRS #${other.vrsRank} · ${player.nick}` : player.nick}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Rodada aberta: a régua, as alavancas, o que se sabe deles e as jogadas. */
function Bargain({ s, set, view, look, same, draft: { terms, asking }, onDraft }: Props & {
  view: F.TableView;
  /** O que o rascunho deve causar. */
  look: F.TableForecast;
  /** O rascunho é o pedido deles, sem mudar nada. */
  same: boolean;
  draft: Draft;
  onDraft: (next: Partial<Draft>) => void;
}) {
  const { t } = useI18n();
  const { table, base, player, range, odds } = view,
    press = usePress(`${table.stage}:${table.turns.length}:${asking}`),
    edit = (patch: Record<string, string | number | null>) => onDraft({ terms: { ...terms, ...patch } as Terms }),
    sale = table.kind === "VENDA",
    club = isClubSide(terms),
    price = isClubSide(terms) ? terms.cashK : terms.salaryK,
    problem = F.termsProblem(s, table, terms),
    packOf = (x: Terms) => F.forecastTerms(s, table.id, x)!.packK,
    ask = table.counter ? packOf(table.counter) : null,
    // O pedido com troca, parcela ou luvas vale mais que o número que eles disseram: a régua avisa que somou tudo.
    summed = !!table.counter && ask !== (isClubSide(table.counter) ? table.counter.cashK : table.counter.salaryK),
    trail = table.turns.filter((x) => x.stage === table.stage && (club ? x.club : x.player)).map((x) => ({ k: packOf((club ? x.club : x.player)!), theirs: x.by === "ELES" })),
    pct = (what: Play) => Math.round((odds[what] ?? 0) * 100),
    [worst, best] = look.heat,
    risk = same || problem ? null : table.patience <= 1 ? t("mesa.risk.last") : worst === 0 ? t("mesa.risk.insult") : null,
    cost = club
      ? [t(sale ? "mesa.cost.in" : "mesa.cost.now", { value: moneyK(look.nowK) }), look.installmentK > 0 && t(sale ? "mesa.cost.laterIn" : "mesa.cost.later", { value: moneyK(look.installmentK) })]
      : [t("mesa.cost.month", { value: moneyK(price) }), t("mesa.cost.total", { value: moneyK(look.contractK) })];
  const play = (what: Play) => {
    if (what === "BLEFE") return set(F.playBluff(s, table.id));
    if (what === "PRESSAO") return set(F.playPressure(s, table.id));
    if (sale) return set(F.leaveSaleTable(s, table.id));
    set(F.leaveTable(s, table.id));
    if (!table.round && !(table.kind === "COMPRA" && table.stage === "JOGADOR")) goTo(fmHref("mercado"));
  };
  // Com o clube já de acordo, sair é desistir: ninguém liga de volta.
  const walked = table.kind === "COMPRA" && table.stage === "JOGADOR",
    chance = (what: Play) => {
      if (what === "SAIDA") return sale || walked || !table.round ? null : t(ODDS.SAIDA, { pct: pct(what) });
      return odds[what] !== null ? t(ODDS[what], { pct: pct(what) }) : t(!table.round ? "mesa.play.after" : table.used.includes(what) ? "mesa.play.used" : "mesa.play.never");
    };
  return (
    <>
      <div className="deal-money">
        <Ruler
          key={table.stage}
          range={range}
          ask={ask}
          askLabel={ask !== null && t(sale ? (summed ? "mesa.ruler.bidAll" : "mesa.ruler.bid") : summed ? "mesa.ruler.askAll" : "mesa.ruler.ask", { value: moneyK(ask) })}
          trail={trail}
          rest={look.packK - price}
          price={price}
          min={club ? 0 : 0.5}
          step={club ? stepOf(range[1]) : range[1] < 20 ? 0.5 : 1}
          label={t(club ? "mesa.lever.cashK" : "mesa.lever.salaryK")}
          packLabel={t(sale ? "mesa.ruler.oursSale" : "mesa.ruler.ours", { value: moneyK(look.packK) })}
          onPrice={(k) => edit(club ? { cashK: k } : { salaryK: k })}
        />
        <p className="deal-range">
          <b>{t(range[0] === range[1] ? "mesa.range.one" : RANGE[voiceOf(table, table.stage)], { low: moneyK(range[0]), high: moneyK(range[1]) })}</b>
          {!sale && <span>{t("mesa.range.scout", { pct: Math.round(F.getPlayerKnowledge(s, player)) })}</span>}
        </p>
      </div>
      <div className="deal-cols">
        <div className="deal-main">
          <Levers s={s} view={view} terms={terms} worth={look.worth} onEdit={edit} onReset={() => onDraft({ terms: base })} />
          <Talk s={s} table={table} />
        </div>
        <Across s={s} view={view} />
      </div>
      <div className="deal-foot" data-fm-answers data-asking={asking ?? undefined}>
        {asking ? (
          <>
            <p className="deal-forecast" role="status">
              <b>{t(PLAY[asking])}{chance(asking) && `: ${chance(asking)}`}</b>
              <span>
                {asking === "SAIDA" && sale ? <Refusal s={s} view={view} />
                  : asking === "SAIDA" && walked ? t("mesa.risk.agreed", { club: table.clubName })
                    : asking === "SAIDA" && !table.round ? t("mesa.risk.early")
                      : t(asking === "BLEFE" && sale ? "mesa.risk.BLEFE_VENDA" : RISK[asking], { offer: offerText(s, club ? table.club : table.player) })}
                {asking === "BLEFE" && F.hasRealAlternative(s, table) && ` ${t("mesa.risk.true")}`}
              </span>
            </p>
            <button type="button" className="fm-choice" autoFocus onClick={() => onDraft({})}>{t("mesa.thinkAgain")}</button>
            <button type="button" className="fm-choice" data-main {...press(() => play(asking))}>{t(asking === "SAIDA" && sale ? "fm.offer.decline" : PLAY[asking])}</button>
          </>
        ) : (
          <>
            <p className="deal-forecast" data-bad={!!problem || undefined}>
              <b>
                {problem ? problemText(s, problem) : same ? t(sale ? "mesa.send.acceptSale" : "mesa.send.accept")
                  : worst === best ? t("mesa.send.one", { a: heatText(best) }) : t("mesa.send.range", { a: heatText(worst), b: heatText(best) })}
              </b>
              <span>{cost.filter(Boolean).join(" · ")}</span>
              {risk && <em>{risk}</em>}
            </p>
            <div className="deal-plays">
              {(["BLEFE", "PRESSAO", "SAIDA"] as const).map((what) => (
                <button key={what} type="button" className="fm-choice" disabled={odds[what] === null} onClick={() => onDraft({ asking: what })}>
                  <span>{t(what === "SAIDA" && sale ? "fm.offer.decline" : PLAY[what])}</span>
                  {chance(what) && <small>{chance(what)}</small>}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="fm-choice deal-send"
              data-main
              data-accept={same || undefined}
              disabled={!!problem}
              {...press(() => set(F.sendTerms(s, table.id, terms)))}
            >
              <span>{same ? t("mesa.accept", { value: moneyK(price) }) : t("mesa.send")}</span>
              {!same && <small>{t("mesa.round", { n: Math.min(F.TABLE_ROUNDS, table.round + 1), total: F.TABLE_ROUNDS })}</small>}
            </button>
          </>
        )}
      </div>
    </>
  );
}

/** Recusar a venda: o que ele queria e o que a resposta faz com a moral. */
function Refusal({ s, view: { table, player } }: { s: F.FmCareerState; view: F.TableView }) {
  const { t } = useI18n();
  const buyer = clubOf(s, table.clubId);
  if (!buyer) return null;
  const mood = F.saleMood(s, player, buyer);
  return <>{wishText(player.nick, mood)} {mood.refusedMorale !== 0 && t("mesa.wish.refused", { value: `${mood.refusedMorale > 0 ? "+" : "−"}${Math.abs(mood.refusedMorale)}` })}</>;
}

/** O que se sabe de quem está do outro lado e a conversa até aqui. */
function Across({ s, view }: { s: F.FmCareerState; view: F.TableView }) {
  const { t } = useI18n();
  const { table, player, temperKnown, rival, will } = view,
    voice = voiceOf(table, table.stage),
    memory = F.dealMemoryOf(s, table.stage === "CLUBE" ? table.clubId : table.playerId),
    buyer = table.kind === "VENDA" ? clubOf(s, table.clubId) : undefined,
    leak = leakText(s, table),
    weeks = rival ? rival.dueAbsWeek - F.absWeek(s) : 0;
  return (
    <div className="deal-side">
      <h2>{t("mesa.across")}</h2>
      <ul className="deal-facts">
        <li>
          <b>{temperKnown ? t(TEMPER[table.temper]) : t("mesa.temper.unknown")}</b>
          <span>{temperKnown ? temperHint(voice, table.temper) : t("mesa.temper.later")}</span>
        </li>
        {leak && (
          <li data-tone={table.leak && "down"}>
            <b>{leak.title}</b>
            <span>{leak.text}</span>
            {leak.articleId && <a className="fm-goto" href={fmHref("hltv", "noticia", leak.articleId)}>{t("mesa.leaked.read")}</a>}
          </li>
        )}
        {rival && (
          <li data-tone="down">
            <b>{t("mesa.rival", { club: rival.toName, price: moneyK(rival.priceK) })}</b>
            <span>{weeks <= 1 ? t("mesa.rival.monday") : t("mesa.rival.weeks", { weeks })}</span>
          </li>
        )}
        {memory && (
          <li data-tone={memory.score > 0 ? "up" : "down"}>
            <b>{t("mesa.lastTime")}</b>
            <span>{memoryText(memory)}</span>
          </li>
        )}
        {buyer && (
          <li>
            <b>{table.playerNick}</b>
            <span>{wishText(player.nick, F.saleMood(s, player, buyer))}</span>
          </li>
        )}
      </ul>
      {table.kind !== "VENDA" && (
        <div className="deal-will">
          <h3>
            {t(table.kind === "RENOVACAO" ? "mesa.willStay" : "mesa.willCome")} <b>{will.score}</b>
          </h3>
          <progress max={100} value={will.score} aria-hidden="true" />
          <ul>
            {will.reasons.slice(0, 3).map((r) => (
              <li key={r.code} data-tone={r.delta > 0 ? "up" : "down"}>
                <b>{r.delta > 0 ? "+" : "−"}{Math.abs(r.delta)}</b> {willText(r)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** A linha do tempo das propostas. */
function Talk({ s, table }: { s: F.FmCareerState; table: F.NegotiationTable }) {
  const { t } = useI18n();
  const user = F.getUserClub(s);
  if (!table.turns.length) return null;
  return (
    <details className="deal-talks" open>
      <summary>{t("mesa.talks")}</summary>
      <ol>
        {table.turns.map((turn, i) => (
          <li key={i} data-by={turn.by}>
            <small>{dayShort(turn.at)}</small>
            <b>{turn.by === "NOS" ? user.tag : voiceOf(table, turn.stage) === "jogador" ? table.playerNick : (clubOf(s, table.clubId)?.tag ?? table.clubName)}</b>
            <span>{turnText(s, table, turn)}</span>
            {turn.by === "NOS" && turn.code === "OFERTA" && turn.heat !== undefined && <em data-heat={turn.heat}>{heatText(turn.heat)}</em>}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** A conversa acabou sem assinatura: por quê, quando dá para voltar e quem mais serve. */
function Ended({ s, set, view }: Props & { view: F.TableView }) {
  const { t } = useI18n();
  const { table, player } = view,
    days = F.tableCoolDays(s, player.id),
    // Na venda, quem fechou foi a proposta: o motivo é o dela.
    offer = table.decisionId ? F.findDecision(s, table.decisionId) : undefined,
    stays = F.getUserClub(s).players.some((p) => p.id === player.id),
    sold = [offer?.outcome && outcomeText(s, offer), stays && t("mesa.over.sale", { nick: player.nick })].filter(Boolean).join(" "),
    kind = table.kind === "VENDA" ? null : table.kind === "EMPRESTIMO" ? "EMPRESTIMO" as const : F.tableKindOf(s, player),
    blocker = kind && F.tableBlocker(s, kind, player.id),
    others = table.kind === "VENDA" || table.kind === "RENOVACAO" ? []
      : F.marketTargets(s).filter((x) => x.player.role === player.role && x.player.id !== player.id && !x.blocker).slice(0, 3);
  return (
    <div className="deal-cols deal-over">
      <div>
        <h2>{t("mesa.over")}</h2>
        <p>{days ? t("mesa.over.days", { days }) : blocker ? blockText(s, blocker, player.id) : table.kind === "VENDA" ? sold : t("mesa.over.now")}</p>
        <div className="fm-choices">
          {F.opensLater(blocker) && <LaterButton s={s} set={set} id={player.id} main />}
          {kind && !days && !blocker && (
            <button type="button" className="fm-choice" data-main onClick={() => sit({ s, set }, player.id, kind)}>{t("mesa.sitAgain")}</button>
          )}
          <a className="fm-goto" href={fmHref("mercado")}>{t("mesa.backToMarket")}</a>
        </div>
        {others.length > 0 && (
          <>
            <h3>{t("mesa.alsoFits", { role: td(ROLE[player.role]) })}</h3>
            <ul className="deal-others">
              {others.map((x) => (
                <li key={x.player.id}>
                  <Portrait nick={x.player.nick} playerId={x.player.id} displayClubId={x.player.clubId} size="sm" clubs={s.clubs} />
                  <span>
                    <b>{x.player.nick}</b>
                    <small>{x.club?.name ?? t("market.agenteLivre")} · {x.priceK ? formatMoneyRangeK(...x.priceK) : t("mesa.noFee")}</small>
                  </span>
                  <button type="button" className="fm-choice" onClick={() => sit({ s, set }, x.player.id)}>{t("mesa.sit")}</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="deal-side">
        <Talk s={s} table={table} />
      </div>
    </div>
  );
}
