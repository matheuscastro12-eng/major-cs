import { useState, useRef, useEffect } from "react";
import * as U from "../../engine/ut/utEngine";
import type { ProfileMatch } from "../../engine/profile";
import { loadMapMeta, type Run } from "./adapters";
import { Bar } from "../ui";
import Foil from "./Foil";

export type MatchProps = {
  s: U.UtState;
  run: Run;
  record: (m: ProfileMatch) => void;
};
export function MatchButtons({
  s,
  run,
  record,
  map,
  create,
  play,
}: MatchProps & {
  map: Parameters<typeof loadMapMeta>[0];
  create: () => ReturnType<typeof U.createRivalsMatch>;
  play: (meta: Awaited<ReturnType<typeof loadMapMeta>>) => U.UtMatchResult;
}) {
  const [busy, setBusy] = useState(false);
  const current = useRef<U.UtState | null>(s);
  useEffect(() => {
    current.current = s;
    return () => {
      current.current = null;
    };
  }, [s]);
  function live() {
    const match = create();
    if (!match)
      return run({
        state: s,
        ok: false,
        message: "Confira as cinco posições do elenco.",
      });
    run({ state: { ...s, liveMatch: match }, ok: true, message: "" });
    location.hash = "ut/partida";
  }
  async function quick() {
    setBusy(true);
    try {
      const meta = await loadMapMeta(map);
      if (current.current !== s) return;
      const result = play(meta);
      run(result);
      const profile =
        result.record && U.toProfileMatch(result.state, result.record.id);
      if (profile) record(profile);
    } catch {
      if (current.current === s)
        run({
          state: s,
          ok: false,
          message: "Falha ao simular. Confira o mapa e tente novamente.",
        });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex">
      <button
        className="action"
        disabled={busy || !!s.liveMatch}
        onClick={live}
      >
        Jogar 3D
      </button>
      <button disabled={busy || !!s.liveMatch} onClick={quick}>
        {busy ? "Simulando…" : "Simular rápido"}
      </button>
    </div>
  );
}

export default function CompetitivePanel(props: MatchProps) {
  const { s, run } = props;
  const [mode, choose] = useState("Division Rivals");
  const w = U.getRivalsWeek(s),
    r = U.rivalsFixture(s),
    m = s.weekendMajor,
    f = U.weekendMajorFixture(s),
    d = s.draft,
    next = U.draftFixture(s);
  return (
    <>
      <div className="flex">
        {["Division Rivals", "Major de Fim de Semana", "UT Draft"].map((x) => (
          <button
            className={mode === x ? "on" : ""}
            key={x}
            onClick={() => choose(x)}
          >
            {x}
          </button>
        ))}
      </div>
      {mode === "Division Rivals" ? (
        <div className="split">
          <section>
            <h2>Division Rivals · {s.division.replace("DIV_", "Divisão ")}</h2>
            <Bar
              label="Vitórias da semana"
              value={w.wins}
              max={12}
              text={w.wins + " V · " + w.losses + " D"}
            />
            <p>
              {s.clubTag} × {r.rival.name} · {r.mapId}
            </p>
            <MatchButtons
              {...props}
              map={r.mapId}
              create={() => U.createRivalsMatch(s)}
              play={(meta) => U.playRivalsMatch(s, meta)}
            />
          </section>
          <section>
            <h2>Prêmios semanais</h2>
            {U.RIVALS_WEEKLY_MILESTONES.map((n) => (
              <p className={w.wins >= n ? "good" : ""} key={n}>
                {n} vitórias ·{" "}
                {U.describeReward(U.rivalsWeeklyReward(w.division, n))}{" "}
                {w.claimed.includes(n) && "✓"}
              </p>
            ))}
            <button
              disabled={
                !U.RIVALS_WEEKLY_MILESTONES.some(
                  (n) => w.wins >= n && !w.claimed.includes(n),
                )
              }
              onClick={() => run(U.claimRivalsWeeklyReward(s))}
            >
              Resgatar prêmio semanal
            </button>
          </section>
        </div>
      ) : mode === "Major de Fim de Semana" ? (
        <div className="split">
          <section>
            <h2>Weekend Major · {U.weekendMajorTier(m?.wins ?? 0).label}</h2>
            <Bar
              label="Partidas"
              max={U.WEEKEND_MAJOR_MATCHES}
              value={m?.results.length ?? 0}
              text={(m?.results.length ?? 0) + "/" + U.WEEKEND_MAJOR_MATCHES}
            />
            <p>
              {m?.wins ?? 0} V · {m?.losses ?? 0} D
            </p>
            {f ? (
              <>
                <p>
                  {f.rival.name} · {f.mapId}
                </p>
                <MatchButtons
                  {...props}
                  map={f.mapId}
                  create={() => U.createWeekendMajorMatch(s)}
                  play={(meta) => U.playWeekendMajorMatch(s, meta)}
                />
              </>
            ) : m && !m.claimed && m.results.length > 0 ? (
              <button onClick={() => run(U.claimWeekendMajorReward(s))}>
                Resgatar prêmio do Major
              </button>
            ) : (
              <button onClick={() => run(U.startWeekendMajor(s))}>
                Iniciar série de 15 partidas
              </button>
            )}
            <h3>Troféus · {s.weekendMajorTrophies?.length ?? 0}</h3>
            {s.weekendMajorTrophies?.map((t) => (
              <p key={t.id}>
                {t.label} · {t.week}
              </p>
            ))}
          </section>
          <section>
            <h2>Classificação</h2>
            {U.WEEKEND_MAJOR_TIERS.map((t) => (
              <p
                key={t.tier}
                className={t.minWins <= (m?.wins ?? 0) ? "good" : ""}
              >
                {t.label} · {t.minWins} V<br />
                {U.describeReward(t.reward)} {t.trophy && " + Troféu"}
              </p>
            ))}
          </section>
        </div>
      ) : (
        <>
          <section>
            <h2>UT Draft</h2>
            <div className="flex">
              {U.DRAFT_ROUNDS.map((round, i) => {
                const result = d?.results[i];
                return (
                  <b
                    key={round}
                    className={
                      result
                        ? result.won
                          ? "good"
                          : "bad"
                        : next?.round === round
                          ? "orange"
                          : ""
                    }
                  >
                    {round}{" "}
                    {result && result.scoreUser + " × " + result.scoreOpponent}
                  </b>
                );
              })}
            </div>
            {!d || d.claimed ? (
              <button onClick={() => run(U.startUtDraft(s))}>
                Entrar · {U.DRAFT_ENTRY_COINS.toLocaleString("pt-BR")} moedas
              </button>
            ) : next ? (
              <>
                <p>
                  {next.rival.name} · {next.mapId}
                </p>
                <MatchButtons
                  {...props}
                  map={next.mapId}
                  create={() => U.createDraftMatch(s)}
                  play={(meta) => U.playDraftMatch(s, meta)}
                />
              </>
            ) : d.status === "ENCERRADO" ? (
              <button onClick={() => run(U.claimDraftReward(s))}>
                Resgatar · {U.describeReward(U.DRAFT_REWARDS[d.wins])}
              </button>
            ) : (
              <p>
                Escolha um por função, um técnico e um mapa. A última escolha
                fecha o time.
              </p>
            )}
          </section>
          {d?.status === "MONTANDO"
            ? (Object.keys(d.offers) as (keyof typeof d.offers)[]).map(
                (role) => (
                  <section key={role}>
                    <h3>{role}</h3>
                    <div className="cards">
                      {d.offers[role].map((c) => (
                        <button
                          key={c.id}
                          aria-pressed={d.picks[role] === c.id}
                          className={d.picks[role] === c.id ? "on" : ""}
                          onClick={() => run(U.pickDraftSlot(s, role, c.id))}
                        >
                          <Foil c={c} />
                        </button>
                      ))}
                    </div>
                  </section>
                ),
              )
            : d && (
                <div className="cards">
                  {U.getDraftSquad(d).map((c) => (
                    <Foil key={c.id} c={c} />
                  ))}
                </div>
              )}
          {d?.status === "MONTANDO" &&
            (["COACH", "MAPA"] as const).map((slot) => (
              <section key={slot}>
                <h3>{slot}</h3>
                <div className="flex">
                  {(slot === "COACH" ? d.coachOffers : d.mapOffers).map(
                    (id) => (
                      <button
                        key={id}
                        className={
                          id === d.coachId || id === d.mapId ? "on" : ""
                        }
                        onClick={() => run(U.pickDraftSlot(s, slot, id))}
                      >
                        {U.findCoach(id)?.nick ?? id}
                      </button>
                    ),
                  )}
                </div>
              </section>
            ))}
        </>
      )}
    </>
  );
}
