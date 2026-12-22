import { useI18n, tk, td } from "../../i18n";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { RealPlayer, RealClub } from "../../data/realTeams";
import { keys, type Props } from "./Depth";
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
  salary,
  bid,
}: {
  initial: Clauses;
  submit: (c: Clauses, salary: number, bid: number) => boolean;
  action: string;
  salary?: number;
  bid?: number;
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
        warn(!submit(c, Number(data.get("salary")), Number(data.get("bid"))));
      }}
    >
      {salary !== undefined && (
        <label>{t("deals.mensalK24Meses")}<input
            type="number"
            required
            name="salary"
            min={1}
            defaultValue={salary}
          />
        </label>
      )}
      {bid !== undefined && (
        <label>{t("deals.lanceK")}<input type="number" required name="bid" min={1} defaultValue={bid} />
        </label>
      )}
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
export function Offer({
  s,
  set,
  p,
  seller,
  trial,
}: Props & { p: RealPlayer; seller?: RealClub; trial?: string }) {
  const { t } = useI18n();
  const mine = p.clubId === s.userClubId,
    war = seller && !trial;
  if (war && !F.isValuedPlayer(p)) return null;
  return (
    <details className="depth">
      <summary>{t("deals.comClausulas", { value: war ? t("deals.abrirDisputa") : trial ? t("deals.assinar") : mine ? t("deals.renovar") : t("deals.proporContrato"), seller: seller && t("deals.pedidoK", { transferAskK: F.transferAskK(seller, p) }) })}</summary>
      <Terms
        initial={F.getPlayerClauses(s, p.id)}
        salary={war ? undefined : F.renewalAskK(p, 24)}
        bid={seller ? F.transferAskK(seller, p) : undefined}
        action={war ? t("deals.abrirDisputa") : t("deals.enviarProposta")}
        submit={(clauses, salaryK, bid) => {
          const offer = { clauses, salaryK, months: 24 },
            next = trial
              ? F.resolvePlayerTrial(s, trial, {
                  action: "ASSINAR",
                  ...offer,
                  transferK: bid,
                })
              : war
                ? F.openBiddingWar(s, p.id, bid, clauses)
                : F.submitContractOffer(s, p.id, offer);
          if (next !== s) set(next);
          return next !== s;
        }}
      />
    </details>
  );
}
export function Deals({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const d = F.getDepth(s),
    wars = d.biddingWars.filter((w) => w.status === "ABERTA"),
    club = F.getUserClub(s);
  return (
    <div className="depth">
      <section>
        <h2>{t("deals.trialsDisputas", { count: d.trials.length, count2: wars.length })}</h2>
        {!d.trials.length && !wars.length && (
          <small>{t("deals.convideUmAlvoParaDuasSemanas")}</small>
        )}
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
                <Offer s={s} set={set} p={p} seller={seller} trial={trial2.id} />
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
                  {w.playerNick} · ${w.userBidK}k
                </b>{t("deals.maiorKMinimoK", { rivals: w.rivals
                  .filter((r) => r.active)
                  .map((r) => r.clubName)
                  .join(", "), topRivalBidK: F.topRivalBidK(w), min })}<button
                  disabled={bidK > club.balanceK}
                  onClick={() =>
                    set(
                      F.respondBiddingWar(s, w.id, { action: "COBRIR", bidK }),
                    )
                  }
                >{t("deals.cobrirK", { bidK })}</button>
                <button
                  onClick={() =>
                    set(F.respondBiddingWar(s, w.id, { action: "DESISTIR" }))
                  }
                >{t("deals.desistir")}</button>
              </div>
              <Terms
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
              />
            </div>
          );
        })}
        <details>
          <summary>{t("deals.renovacoesDoElenco")}</summary>
          {club.players.map((p) => (
            <div className="drow" key={p.id}>
              <b>{p.nick}</b>{t("deals.meses", { contractMonths: p.contractMonths })}<Offer s={s} set={set} p={p} />
            </div>
          ))}
        </details>
        <details>
          <summary>{t("deals.emprestimosDaBaseAtivos", { count: d.academyLoans.length })}</summary>
          {!s.academy.length && t("deals.nenhumProspectoRevelado")}
          {s.academy.map((a) => {
            const l = F.getAcademyLoan(s, a.id),
              clubs = F.loanDestinations(s, a.id);
            return (
              <div className="drow" key={a.id}>
                <b>{a.nick}</b>
                {l ? (
                  <>{t("deals.sem", { clubName: l.clubName, weeksLeft: l.weeksLeft })}<button
                      onClick={() => set(F.recallAcademyProspect(s, a.id))}
                    >{t("deals.chamarDeVolta")}</button>
                  </>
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
                          {c.name}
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
                    />{t("deals.sem2")}<button disabled={!clubs.length}>{t("deals.emprestar")}</button>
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
