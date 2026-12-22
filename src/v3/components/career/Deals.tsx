import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { RealPlayer, RealClub } from "../../data/realTeams";
import { keys, type Props } from "./Depth";
const labels = {
  majorBonusK: "Major ($k)",
  prizeSharePct: "Prêmios (%)",
  releaseClauseK: "Multa ($k)",
  benchSalaryCutPct: "Corte no banco (%)",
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
        <label>
          Mensal ($k) · 24 meses
          <input
            type="number"
            required
            name="salary"
            min={1}
            defaultValue={salary}
          />
        </label>
      )}
      {bid !== undefined && (
        <label>
          Lance ($k)
          <input type="number" required name="bid" min={1} defaultValue={bid} />
        </label>
      )}
      {keys(labels).map((k) => (
        <label key={k}>
          {labels[k]}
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
        <small role="alert">
          Sem acordo. Confira caixa, vagas e valor da proposta.
        </small>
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
  const mine = p.clubId === s.userClubId,
    war = seller && !trial;
  if (war && !F.isValuedPlayer(p)) return null;
  return (
    <details className="depth">
      <summary>
        {war
          ? "Abrir disputa"
          : trial
            ? "Assinar"
            : mine
              ? "Renovar"
              : "Propor contrato"}{" "}
        com cláusulas {seller && "· pedido $" + F.transferAskK(seller, p) + "k"}
      </summary>
      <Terms
        initial={F.getPlayerClauses(s, p.id)}
        salary={war ? undefined : F.renewalAskK(p, 24)}
        bid={seller ? F.transferAskK(seller, p) : undefined}
        action={war ? "Abrir disputa" : "Enviar proposta"}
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
export function Deals({ s, set }: Props) {
  const d = F.getDepth(s),
    wars = d.biddingWars.filter((w) => w.status === "ABERTA"),
    club = F.getUserClub(s);
  return (
    <div className="depth">
      <section>
        <h2>
          Trials · {d.trials.length} / Disputas · {wars.length}
        </h2>
        {!d.trials.length && !wars.length && (
          <small>
            Convide um alvo para duas semanas de teste ou dispute jogadores
            valorizados na lista abaixo.
          </small>
        )}
        {d.trials.map((t) => {
          const seller = s.clubs.find((x) => x.id === t.fromClubId),
            p = (seller?.players ?? s.freeAgents).find(
              (x) => x.id === t.playerId,
            );
          return (
            <div key={t.id}>
              <div className="drow">
                <b>{t.playerNick}</b>
                {t.weeksLeft} sem restantes
                <button
                  onClick={() =>
                    set(F.resolvePlayerTrial(s, t.id, { action: "DISPENSAR" }))
                  }
                >
                  Encerrar
                </button>
              </div>
              {t.status === "CONCLUIDO" && p && (
                <Offer s={s} set={set} p={p} seller={seller} trial={t.id} />
              )}
            </div>
          );
        })}
        {wars.map((w) => {
          const min = F.minimumCoverK(s, w),
            bidK = Math.max(min, w.userBidK + 1);
          return (
            <div key={w.id}>
              <div className="drow">
                <b>
                  {w.playerNick} · ${w.userBidK}k
                </b>
                {w.rivals
                  .filter((r) => r.active)
                  .map((r) => r.clubName)
                  .join(", ")}{" "}
                · maior ${F.topRivalBidK(w)}k · mínimo ${min}k
                <button
                  disabled={bidK > club.balanceK}
                  onClick={() =>
                    set(
                      F.respondBiddingWar(s, w.id, { action: "COBRIR", bidK }),
                    )
                  }
                >
                  Cobrir ${bidK}k
                </button>
                <button
                  onClick={() =>
                    set(F.respondBiddingWar(s, w.id, { action: "DESISTIR" }))
                  }
                >
                  Desistir
                </button>
              </div>
              <Terms
                key={w.round}
                initial={w.clauses}
                action="Melhorar cláusulas"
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
          <summary>Renovações do elenco</summary>
          {club.players.map((p) => (
            <div className="drow" key={p.id}>
              <b>{p.nick}</b>
              {p.contractMonths} meses
              <Offer s={s} set={set} p={p} />
            </div>
          ))}
        </details>
        <details>
          <summary>
            Empréstimos da base · {d.academyLoans.length} ativos
          </summary>
          {!s.academy.length && "Nenhum prospecto revelado."}
          {s.academy.map((a) => {
            const l = F.getAcademyLoan(s, a.id),
              clubs = F.loanDestinations(s, a.id);
            return (
              <div className="drow" key={a.id}>
                <b>{a.nick}</b>
                {l ? (
                  <>
                    {l.clubName} · {l.weeksLeft} sem
                    <button
                      onClick={() => set(F.recallAcademyProspect(s, a.id))}
                    >
                      Chamar de volta
                    </button>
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
                    <select name="club" aria-label="Destino">
                      {clubs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <input
                      name="weeks"
                      type="number"
                      aria-label="Semanas"
                      required
                      min={4}
                      max={26}
                      defaultValue={8}
                    />
                    sem<button disabled={!clubs.length}>Emprestar</button>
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
