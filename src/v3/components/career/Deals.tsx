import { useI18n, tk, td } from "../../i18n";
import { moneyK } from "./fmWeek";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { Props } from "./Depth";
import { keys } from "./fmText";
import { focusText } from "./scoutText";
import { sit } from "./deal/sit";
const labels = {
  majorBonusK: tk("deals.majorK"),
  prizeSharePct: tk("deals.premios"),
  releaseClauseK: tk("deals.multaK"),
  benchSalaryCutPct: tk("deals.corteNoBanco"),
};
type Clauses = typeof F.NO_CLAUSES;
function Terms({
  initial,
  submit,
  action,
}: {
  initial: Clauses;
  submit: (c: Clauses) => boolean;
  action: string;
}) {
  const { t } = useI18n();
  const [error, warn] = useState(false);
  return (
    <form
      className="dline"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget),
          c = { ...initial };
        for (const k of keys(labels)) c[k] = Number(data.get(k));
        warn(!submit(c));
      }}
    >
      {keys(labels).map((k) => (
        <label key={k}>
          {td(labels[k])}
          <input
            required
            name={k}
            type="number"
            min={0}
            max={k === "releaseClauseK" ? undefined : F.CLAUSE_LIMITS[k]}
            defaultValue={initial[k]}
          />
        </label>
      ))}
      <button>{action}</button>
      {error && (
        <small role="alert">{t("deals.semAcordoConfiraCaixaVagasE")}</small>
      )}
    </form>
  );
}
export function Deals({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const d = F.getDepth(s),
    wars = d.biddingWars.filter((w) => w.status === "ABERTA"),
    club = F.getUserClub(s),
    // Com um campeonato no meio, disputa e empréstimo esperam. O motivo já está no alto da página.
    shut = !!F.deskLock(s);
  return (
    <div className="depth">
      <section>
        {d.trials.length + wars.length > 0 && <h2>{t("deals.trialsDisputas", { count: d.trials.length, count2: wars.length })}</h2>}
        {d.trials.map((trial2) => {
          const seller = s.clubs.find((x) => x.id === trial2.fromClubId),
            p = (seller?.players ?? s.freeAgents).find(
              (x) => x.id === trial2.playerId,
            );
          return (
            <div key={trial2.id} data-decide={trial2.id === focusId || undefined}>
              <div className="drow">
                <b>{trial2.playerNick}</b>{t("deals.semRestantes", { weeksLeft: trial2.weeksLeft })}<button
                  onClick={() =>
                    set(F.resolvePlayerTrial(s, trial2.id, { action: "DISPENSAR" }))
                  }
                >{t("deals.encerrar")}</button>
              </div>
              {trial2.status === "CONCLUIDO" && p && (
                <button type="button" className="action" disabled={!F.tableFor(s, p.id) && !!F.tableBlocker(s, F.tableKindOf(s, p), p.id)} onClick={() => sit({ s, set }, p.id)}>{t(F.tableFor(s, p.id) ? "mesa.sitAgain" : "mesa.sit")}</button>
              )}
            </div>
          );
        })}
        {wars.map((w) => {
          const min = F.minimumCoverK(s, w),
            bidK = Math.max(min, w.userBidK + 1);
          return (
            <div key={w.id} data-decide={w.id === focusId || undefined}>
              <div className="drow">
                <b>
                  {w.playerNick} · {moneyK(w.userBidK)}
                </b>{t("deals.maiorKMinimoK", { rivals: w.rivals
                  .filter((r) => r.active)
                  .map((r) => r.clubName)
                  .join(", "), topRivalBidK: moneyK(F.topRivalBidK(w)), min: moneyK(min) })}<button
                  disabled={shut || bidK > club.balanceK}
                  onClick={() =>
                    set(
                      F.respondBiddingWar(s, w.id, { action: "COBRIR", bidK }),
                    )
                  }
                >{t("deals.cobrirK", { bidK: moneyK(bidK) })}</button>
                <button
                  disabled={shut}
                  onClick={() =>
                    set(F.respondBiddingWar(s, w.id, { action: "DESISTIR" }))
                  }
                >{t("deals.desistir")}</button>
              </div>
              {!shut && <Terms
                key={w.round}
                initial={w.clauses}
                action={t("deals.melhorarClausulas")}
                submit={(clauses) => {
                  const next = F.respondBiddingWar(s, w.id, {
                    action: "MELHORAR_CLAUSULAS",
                    clauses,
                  });
                  if (next !== s) set(next);
                  return next !== s;
                }}
              />}
            </div>
          );
        })}
        <details>
          <summary>{t("deals.emprestimosDaBaseAtivos", { count: d.academyLoans.length })}</summary>
          {s.academy.length ? <p className="fm-note">{t("deals.loanOdds")}</p> : t("deals.nenhumProspectoRevelado")}
          {s.academy.map((a) => {
            const l = F.getAcademyLoan(s, a.id),
              busy = d.academyFocus?.prospectId === a.id,
              clubs = F.loanDestinations(s, a.id);
            return (
              <div className="drow" key={a.id}>
                <b>{a.nick}</b>
                {l ? (
                  <>{t("deals.sem", { clubName: l.clubName, weeksLeft: l.weeksLeft })}<button
                      disabled={F.recallAcademyProspect(s, a.id) === s}
                      onClick={() => set(F.recallAcademyProspect(s, a.id))}
                    >{t("deals.chamarDeVolta")}</button>
                  </>
                ) : busy ? (
                  <span>{focusText(d.academyFocus!)}</span>
                ) : (
                  <form
                    className="dline"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      set(
                        F.loanAcademyProspect(
                          s,
                          a.id,
                          String(data.get("club")),
                          Number(data.get("weeks")),
                        ),
                      );
                    }}
                  >
                    <select name="club" aria-label={t("deals.destino")}>
                      {clubs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {Math.round(F.loanOdds(a, c) * 100)}%
                        </option>
                      ))}
                    </select>
                    <input
                      name="weeks"
                      type="number"
                      aria-label={t("deals.semanas")}
                      required
                      min={4}
                      max={26}
                      defaultValue={8}
                    />{t("deals.sem2")}<button disabled={shut || !clubs.length}>{t("deals.emprestar")}</button>
                  </form>
                )}
              </div>
            );
          })}
        </details>
      </section>
    </div>
  );
}
