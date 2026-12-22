import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import type { Run } from "./adapters";
import Foil from "./Foil";
export default function SbcPanel({ s, run }: { s: U.UtState; run: Run }) {
  const [challenge, choose] = useState(U.SBC_CHALLENGES[0]),
    [ids, pick] = useState<string[]>([]);
  const v = U.evaluateSbcSubmission(s, challenge.id, ids)!;
  const starters = s.clubCards
    .filter((c) => v.activeSquadIds.includes(c.id))
    .map((c) => c.nick)
    .join(", ");
  function submit() {
    if (
      starters &&
      !window.confirm(
        "Entregar em definitivo os titulares " +
          starters +
          " e deixar as vagas abertas?",
      )
    )
      return;
    const result = U.completeSbc(s, challenge.id, ids, {
      confirmActiveSquad: !!starters,
    });
    run(result);
    if (result.ok) pick([]);
  }
  return (
    <>
      <div className="flex">
        {U.SBC_CHALLENGES.map((c) => (
          <button
            key={c.id}
            className={challenge === c ? "on" : ""}
            onClick={() => choose(c)}
          >
            {c.name}
          </button>
        ))}
      </div>
      <div className="split">
        <section>
          <h2>{challenge.name}</h2>
          {challenge.description}
          <p className="orange">{U.describeReward(challenge.reward)}</p>
          <p>{ids.length} cartas serão consumidas em definitivo.</p>
          {starters && (
            <p className="bad">Titulares que deixarão o elenco · {starters}</p>
          )}
          <button
            className="action"
            disabled={!v.valid || !!s.liveMatch}
            onClick={submit}
          >
            Concluir DME
          </button>{" "}
          <button onClick={() => pick([])}>Limpar</button>
        </section>
        <section>
          <h2>Requisitos</h2>
          {v.checks.map((c) => (
            <div
              key={c.label}
              className={"row line " + (c.met ? "good" : "bad")}
            >
              <b>
                {c.met ? "✓" : "×"} {c.label}
              </b>
              {c.current}/{c.target}
            </div>
          ))}
          {v.reasons
            .filter((r) => !v.checks.some((c) => r.startsWith(c.label)))
            .map((r) => (
              <p key={r}>{r}</p>
            ))}
        </section>
      </div>
      <div className="cards">
        {s.clubCards.map((c) => (
          <button
            key={c.id}
            aria-pressed={ids.includes(c.id)}
            className={ids.includes(c.id) ? "on" : ""}
            onClick={() =>
              pick(
                ids.includes(c.id)
                  ? ids.filter((id) => id !== c.id)
                  : [...ids, c.id],
              )
            }
          >
            <Foil c={c} />
            {Object.values(s.activeSquad).includes(c.id)
              ? "Titular"
              : "Reserva"}{" "}
            {ids.includes(c.id) && "✓"}
          </button>
        ))}
      </div>
    </>
  );
}
