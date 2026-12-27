import { useI18n, td, tk } from "../../i18n";
import { signed } from "./fmText";
import { BASE } from "./fmRoutes";
import { decimal, moneyK } from "./fmWeek";
import BoardAdvance from "./BoardAdvance";
import { TrustNotes } from "./TrustNotes";
import { YearTerms } from "./YearTerms";
import { Pressure } from "./Pressure";
import PastClubs from "./job/PastClubs";
import * as F from "../../engine/career/fmCareer";
import type { FmLedgerCategory } from "../../engine/career/types";
import { Bar } from "../ui";
import { PartnerMark } from "../Marks";
const money = (k: number) => (k < 0 ? "−" : "") + moneyK(Math.abs(k));
const CATEGORY: Record<FmLedgerCategory, string> = {
  PATROCINIO: tk("board.patrocinio"),
  PREMIACAO: tk("board.premiacao"),
  STICKERS: tk("board.stickersDoMajor"),
  FOLHA: tk("board.folha"),
  COMISSAO: tk("board.comissao"),
  TRANSFERENCIA: tk("board.transferencias"),
  BOOTCAMP: tk("board.bootcamp"),
  OLHEIRO: tk("career.olheiros"),
  META: tk("board.bonusDeMeta"),
  TORCIDA: tk("board.lojaEBilheteria"),
  SEDE: tk("board.sede"),
};
const HEALTH = {
  FOLGADA: tk("board.folgada"),
  EQUILIBRADA: tk("board.equilibrada"),
  APERTADA: tk("board.apertada"),
  CRITICA: tk("board.critica"),
};
/** Pontos que separam o clube de quem ocupa hoje a posição pedida. */
const pointsAway = (s: F.FmCareerState, rank: number) =>
  Math.max(0, (s.clubs.find((c) => c.vrsRank === rank)?.vrsPoints ?? 0) - F.getUserClub(s).vrsPoints);

export default function BoardFinancePanel({ s, set }: { s: F.FmCareerState; set: (s: F.FmCareerState) => void }) {
  const { t } = useI18n();
  const board = F.getBoardReport(s),
    money6 = F.buildFinanceReport(s),
    balances = money6.projection.map((p) => p.balanceK),
    floor = Math.min(...balances),
    range = Math.max(1, Math.max(...balances) - floor),
    y = (amount: number) =>
      balances.every((v) => v === floor)
        ? 64
        : 104 - (88 * (amount - floor)) / range,
    points = balances
      .map((amount, i) => `${i * 100 + 50},${y(amount)}`)
      .join(" "),
    month = money6.monthly;
  return (
    <>
      <h1>{t("board.diretoriaEFinancas")}</h1>
      {board.ultimatum && (
        <section className="warning" role="alert">
          <h2>{t("board.ultimatoDaDiretoria")}</h2>
          <Bar
            label={t(board.ultimatum.weeksLeft > 1 ? "board.vencaEmSemanas" : "board.vencaNestaSemana", { winsNeeded: board.ultimatum.winsNeeded, weeksLeft: board.ultimatum.weeksLeft })}
            value={board.ultimatum.wins}
            max={board.ultimatum.winsNeeded}
            text={`${board.ultimatum.wins}/${board.ultimatum.winsNeeded}`}
            tone="bad"
          />
          <p>{t("board.ateLaCompraTrocaEmprestimoE")}</p>
          <p>{s.boardroom.ultimatum?.job ? t("board.seDemite") : t("board.seVencer", F.ULTIMATUM_COST)}</p>
        </section>
      )}
      <div className="split trust">
        <section>
            <h2>{t("board.confianca")}{" "}<small>{td(board.riskLabel)}</small>
            </h2>
            <Bar
              label={t("career.confiancaDaDiretoria")}
              value={board.confidence}
              tone={board.confidence < 40 ? "bad" : "good"}
            />
            {!board.ultimatum && <p className="fm-note">{t("board.ultimatoLimite", { limit: F.ULTIMATUM_BELOW })}</p>}
            <Bar
              label={t("board.pressaoDaOrganizacao")}
              value={board.orgPressure}
              tone={board.orgPressure > 60 ? "bad" : undefined}
            />
            <p className="fm-note">{t("board.pressaoServe", { limit: F.PRESSURE_LIMIT, now: signed(F.orgMoraleShift(s)) })}</p>
            <p>{t("board.hojeNoVrsEsperadoParaEsta", { expectation: td(s.board.expectation), currentRank: board.currentRank, expectedRank: board.expectedRank })}</p>
            <YearTerms s={s} />
            <TrustNotes s={s} />
        </section>
        <div className="fm-credit">
          <section>
          <h2>{t("board.metasDosPatrocinadores")}</h2>
          {board.goals.length === 0 && (
            <p>{t("board.asMetasChegamNoComecoDo")}</p>
          )}
          {F.getSponsorGoalViews(s).slice(0, 6).map((g) => (
            <div key={g.id}>
              <div className="goal-brand">
                <PartnerMark name={g.sponsor} />
                <Bar
                  label={`${g.sponsor}: ${td(g.label)}`}
                  value={g.progressPct}
                  text={
                    g.kind === "RATING_MEDIO"
                      ? `${decimal(g.progress, 2)}/${decimal(g.target, 2)}`
                      : g.kind === "TOP_VRS"
                        ? `#${g.progress}/#${g.target}`
                        : `${g.progress}/${g.target}`
                  }
                  tone={
                    g.status === "FALHOU"
                      ? "bad"
                      : g.status === "CUMPRIDA"
                        ? "good"
                        : undefined
                  }
                />
              </div>
              <small>
                {g.status === "ATIVA"
                  ? `${g.weeksLeft > 1 ? t("board.prazoSemanas", { value: g.weeksLeft }) : t("board.prazoAgora")}. ${td(g.stakes)}`
                  : g.advance
                    ? t(g.status === "CUMPRIDA" ? "advance.kept" : "advance.returned", { money: money(g.advance.k) })
                    : t("board.bonus", { value: g.status === "CUMPRIDA" ? t("board.cumprida") : t("board.naoCumprida"), money: money(g.rewardK) })}
              </small>
              {g.kind === "TOP_VRS" && g.status === "ATIVA" && g.progress > g.target && <><br /><small>{t(pointsAway(s, g.target) === 1 ? "board.faltaPonto" : "board.faltamPontos", { points: pointsAway(s, g.target), rank: g.target })}</small></>}
            </div>
          ))}
          </section>
          <BoardAdvance s={s} set={set} />
        </div>
      </div>
      <div className="split">
        <section className="ledger">
          <h2>{t("career.caixa")}{" "}<em>{money(money6.balanceK)}</em>{" "}
            <small>{td(HEALTH[money6.health])}</small>
          </h2>
          {(
            [
              [t("board.patrocinio"), month.sponsorK],
              [t("board.lojaEBilheteria"), month.fansK],
              [t("board.folhaDosJogadores"), -month.payrollK],
              [t("board.comissao"), -month.staffK],
              ...(month.baseK ? [[t("board.sede"), -month.baseK] as const] : []),
              [t("board.saldoDoMes"), month.netK],
            ] as const
          ).map(([label, k]) => (
            <div className="row line" key={label}>
              <span>{td(label)}</span>
              <b className={k < 0 ? "bad" : "good"}>{money(k)}</b>
            </div>
          ))}
          <p>{t("board.patrocinioAno", { money: money(F.marketSponsorK(board.currentRank)) })}</p>
          <p><a href={BASE}>{t("sede.see")}</a></p>
          <p>{t("board.premiacaoMediaPorMesForaDa", { value: money6.runwayMonths === null ? t("board.nesseRitmoOCaixaNaoZera") : t("board.nesseRitmoOCaixaZeraEm", { runwayMonths: money6.runwayMonths }), money: money(money6.averagePrizeK) })}</p>
        </section>
        <section className="forecast">
          <h2>{t("board.projecaoDe6Meses")}{" "}<small>{t("board.caixaEstimado")}</small>
          </h2>
          <svg
            viewBox="0 0 600 128"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon points={`50,128 ${points} 550,128`} fill="var(--wash)" />
            <polyline
              points={points}
              stroke="var(--orange)"
              strokeWidth="3"
              fill="none"
            />
            {balances.map((amount, i) => (
              <circle
                key={i}
                cx={i * 100 + 50}
                cy={y(amount)}
                r="6"
                fill={amount < 0 ? "var(--red)" : "var(--orange)"}
                stroke="var(--panel)"
                strokeWidth="2"
              />
            ))}
          </svg>
          <div className="columns">
            {money6.projection.map((p) => (
              <div key={p.month} className={p.balanceK < 0 ? "bad" : ""}>
                <small>{t("board.mes", { month: p.month })}</small>
                <b>{money(p.balanceK)}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="split">
        <section>
          <h2>{t("board.temporadaPorCategoria")}</h2>
          {Object.entries(money6.season).map(([k, v]) => (
            <div className="row line" key={k}>
              <span>{td(CATEGORY[k as FmLedgerCategory])}</span>
              <b className={v < 0 ? "bad" : "good"}>{money(v)}</b>
            </div>
          ))}
          {!Object.keys(money6.season).length && <p>{t("board.nadaLancadoAinda")}</p>}
        </section>
        <section>
          <h2>{t("board.ultimosLancamentos")}</h2>
          {s.finances.ledger.slice(0, 10).map((l) => (
            <div className="row line" key={l.id}>
              <span>
                {td(l.label)} <small>{t("board.semana", { week: l.week })}</small>
              </span>
              <b className={l.amountK < 0 ? "bad" : "good"}>
                {money(l.amountK)}
              </b>
            </div>
          ))}
          <p>{t("board.stickersDeMajorNoTotal", { money: money(s.majorStickers.totalK) })}</p>
          {s.majorStickers.history.map((h) => (
            <p key={`${h.season}:${h.majorName}:${h.stage}`}>
              {td(`Stickers ${h.majorName}: ${F.STAGE_NAME[h.stage]}`)} · {money(h.paidK)}
            </p>
          ))}
        </section>
      </div>
      <Pressure s={s} />
      <PastClubs s={s} />
    </>
  );
}
