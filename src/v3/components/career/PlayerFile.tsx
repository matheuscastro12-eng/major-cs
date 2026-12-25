// A ficha de um jogador do clube: o que rende, como encaixa, o contrato e o que dá para fazer com ele.
import * as F from "../../engine/career/fmCareer";
import { ageText } from "../../data/realTeams";
import type { RealPlayer } from "../../data/realTeams";
import { td, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { RoleBadgeIcon } from "../CsIcons";
import Portrait from "../PlayerJerseyPortrait";
import { StayWord } from "./arrival/Remembered";
import { blockText } from "./deal/dealText";
import { sit } from "./deal/sit";
import { LaterButton } from "./Desk";
import { deskLine } from "./fmText";
import { decimal, moneyK } from "./fmWeek";
import { ROLE } from "./roles";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };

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

export default function PlayerFile({ s, set, id }: Props & { id: string }) {
  const { t } = useI18n();
  const club = F.getUserClub(s),
    mine = club.players.find((x) => x.id === id),
    p = mine ?? s.academy.find((x) => x.id === id);
  if (!p) return <p role="status" className="fm-note">{t("roster.jogadorNaoEncontradoNoElenco")}</p>;
  const academy = !mine,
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
  return (
    <div className="fm-player-file">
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
          <h2 tabIndex={-1} data-fm-focus>{p.nick}</h2>
          {p.name && <p>{p.name}</p>}
          <small>{t("roster.anos2", { nationality: p.nationality, age: ageText(p), value: academy ? t("roster.academia") : club.tag })}</small>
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
          <StayWord s={s} id={p.id} />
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
    </div>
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
function Deal({ p, s, set }: Props & { p: RealPlayer }) {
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
