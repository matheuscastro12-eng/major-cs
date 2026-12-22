import { useI18n, td } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import type { Run } from "./adapters";
import Foil from "./Foil";
export default function SbcPanel({ s, run }: { s: U.UtState; run: Run }) {
  const { t } = useI18n();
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
        t("ut.entregarEmDefinitivoOsTitularesE", { starters }),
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
            {td(c.name)}
          </button>
        ))}
      </div>
      <div className="split">
        <section>
          <h2>{td(challenge.name)}</h2>
          {td(challenge.description)}
          <p className="orange">{td(U.describeReward(challenge.reward))}</p>
          <p>{t("ut.cartasSeraoConsumidasEmDefinitivo", { count: ids.length })}</p>
          {starters && (
            <p className="bad">{t("ut.titularesQueDeixaraoOElenco", { starters })}</p>
          )}
          <button
            className="action"
            disabled={!v.valid || !!s.liveMatch}
            onClick={submit}
          >{t("ut.concluirDme")}</button>{" "}
          <button onClick={() => pick([])}>{t("ut.limpar")}</button>
        </section>
        <section>
          <h2>{t("ut.requisitos")}</h2>
          {v.checks.map((c) => (
            <div
              key={c.label}
              className={"row line " + (c.met ? "good" : "bad")}
            >
              <b>
                {c.met ? "✓" : "×"} {td(c.label)}
              </b>
              {c.current}/{c.target}
            </div>
          ))}
          {v.reasons
            .filter((r) => !v.checks.some((c) => r.startsWith(c.label)))
            .map((r) => (
              <p key={r}>{td(r)}</p>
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
            {Object.values(s.activeSquad).includes(c.id) ? t("solo.titular") : t("solo.reserva")}{" "}
            {ids.includes(c.id) && "✓"}
          </button>
        ))}
      </div>
    </>
  );
}
