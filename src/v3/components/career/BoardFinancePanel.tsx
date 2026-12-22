import { Pressure } from "./Pressure";
import * as F from "../../engine/career/fmCareer";
import type { FmLedgerCategory, SponsorGoal } from "../../engine/career/types";
import { Bar } from "../ui";
const money = (k: number) =>
  (k < 0 ? "−" : "") +
  "$" +
  Math.abs(Math.round(k)).toLocaleString("pt-BR") +
  "k";
const CATEGORY: Record<FmLedgerCategory, string> = {
  PATROCINIO: "Patrocínio",
  PREMIACAO: "Premiação",
  STICKERS: "Stickers do Major",
  FOLHA: "Folha",
  COMISSAO: "Comissão",
  TRANSFERENCIA: "Transferências",
  BOOTCAMP: "Bootcamp",
  OLHEIRO: "Olheiros",
  META: "Bônus de meta",
  TORCIDA: "Loja e bilheteria",
};
const HEALTH = {
  FOLGADA: "Folgada",
  EQUILIBRADA: "Equilibrada",
  APERTADA: "Apertada",
  CRITICA: "Crítica",
};
/** Em ranking, menos é melhor: a barra enche conforme o clube chega à posição pedida. */
const goalPct = (g: SponsorGoal) =>
  g.kind === "TOP_VRS"
    ? g.progress
      ? Math.min(100, (100 * g.target) / g.progress)
      : 0
    : Math.min(100, (100 * g.progress) / g.target);

export default function BoardFinancePanel({ s }: { s: F.FmCareerState }) {
  const board = F.getBoardReport(s),
    money6 = F.buildFinanceReport(s),
    now = F.absWeek(s),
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
      <h1>Diretoria e finanças</h1>
      <Pressure s={s} />
      {board.ultimatum && (
        <section className="warning" role="alert">
          <h2>Ultimato da diretoria</h2>
          <Bar
            label={`Vença ${board.ultimatum.winsNeeded} em ${board.ultimatum.weeksLeft} semanas`}
            value={board.ultimatum.wins}
            max={board.ultimatum.winsNeeded}
            text={`${board.ultimatum.wins}/${board.ultimatum.winsNeeded}`}
            tone="bad"
          />
          <p>
            Até lá, compra, troca, empréstimo e agente livre estão bloqueados.
          </p>
        </section>
      )}
      <div className="split trust">
        <section>
          <h2>
            Confiança <small>Risco: {board.riskLabel}</small>
          </h2>
          <Bar
            label="Confiança da diretoria"
            value={board.confidence}
            tone={board.confidence < 40 ? "bad" : "good"}
          />
          <Bar
            label="Pressão da organização"
            value={board.orgPressure}
            tone={board.orgPressure > 60 ? "bad" : undefined}
          />
          <p>
            {s.board.expectation}. Hoje: #{board.currentRank} no VRS. Esperado
            para esta altura: #{board.expectedRank}.
          </p>
        </section>
        <section>
          <h2>Metas dos patrocinadores</h2>
          {board.goals.length === 0 && (
            <p>As metas chegam no começo do split.</p>
          )}
          {board.goals.slice(0, 6).map((g) => (
            <div key={g.id}>
              <Bar
                label={`${g.sponsor}: ${g.label}`}
                value={goalPct(g)}
                text={
                  g.kind === "RATING_MEDIO"
                    ? `${g.progress.toFixed(2)}/${g.target.toFixed(2)}`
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
              <small>
                {g.status === "ATIVA"
                  ? `Prazo: ${Math.max(0, g.deadlineAbsWeek - now)} semanas`
                  : g.status === "CUMPRIDA"
                    ? "Cumprida"
                    : "Não cumprida"}{" "}
                / bônus {money(g.rewardK)}
              </small>
            </div>
          ))}
        </section>
      </div>
      <div className="split">
        <section className="ledger">
          <h2>
            Caixa <em>{money(money6.balanceK)}</em>{" "}
            <small>{HEALTH[money6.health]}</small>
          </h2>
          {(
            [
              ["Patrocínio", month.sponsorK],
              ["Loja e bilheteria", month.fansK],
              ["Folha dos jogadores", -month.payrollK],
              ["Comissão", -month.staffK],
              ["Saldo do mês", month.netK],
            ] as const
          ).map(([label, k]) => (
            <div className="row line" key={label}>
              <span>{label}</span>
              <b className={k < 0 ? "bad" : "good"}>{money(k)}</b>
            </div>
          ))}
          <p>
            {money6.runwayMonths === null
              ? "Nesse ritmo o caixa não zera."
              : `Nesse ritmo o caixa zera em ${money6.runwayMonths} meses.`}{" "}
            Premiação média: {money(money6.averagePrizeK)} por mês, fora da
            projeção.
          </p>
        </section>
        <section className="forecast">
          <h2>
            Projeção de 6 meses <small>Caixa estimado</small>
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
                <small>Mês {p.month}</small>
                <b>{money(p.balanceK)}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="split">
        <section>
          <h2>Temporada por categoria</h2>
          {Object.entries(money6.season).map(([k, v]) => (
            <div className="row line" key={k}>
              <span>{CATEGORY[k as FmLedgerCategory]}</span>
              <b className={v < 0 ? "bad" : "good"}>{money(v)}</b>
            </div>
          ))}
          {!Object.keys(money6.season).length && <p>Nada lançado ainda.</p>}
        </section>
        <section>
          <h2>Últimos lançamentos</h2>
          {s.finances.ledger.slice(0, 10).map((l) => (
            <div className="row line" key={l.id}>
              <span>
                {l.label} <small>semana {l.week}</small>
              </span>
              <b className={l.amountK < 0 ? "bad" : "good"}>
                {money(l.amountK)}
              </b>
            </div>
          ))}
          <p>Stickers de Major no total: {money(s.majorStickers.totalK)}</p>
          {s.majorStickers.history.map((h) => (
            <p key={h.season + h.majorName}>
              {h.majorName}: {money(h.paidK)}
            </p>
          ))}
        </section>
      </div>
    </>
  );
}
