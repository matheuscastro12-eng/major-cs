import { useI18n, td, formatNumber } from "../../i18n";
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
  const { t } = useI18n();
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
        message: t("ut.confiraAsCincoPosicoesDoElenco"),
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
          message: t("ut.falhaAoSimularConfiraOMapa"),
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
      >{t("ut.jogar3d")}</button>
      <button disabled={busy || !!s.liveMatch} onClick={quick}>
        {busy ? t("ut.simulando") : t("ut.simularRapido")}
      </button>
    </div>
  );
}

export default function CompetitivePanel(props: MatchProps) {
  const { t } = useI18n();
  const { s, run } = props;
  const [mode, choose] = useState("RIVALS");
  const w = U.getRivalsWeek(s),
    r = U.rivalsFixture(s),
    m = s.weekendMajor,
    f = U.weekendMajorFixture(s),
    d = s.draft,
    next = U.draftFixture(s);
  return (
    <>
      <div className="flex">
        {([["RIVALS", t("ut.divisionRivals")], ["WEEKEND", t("ut.majorDeFimDeSemana")], ["DRAFT", t("ut.utDraft")]] as const).map(([x, label]) => (
          <button
            className={mode === x ? "on" : ""}
            key={x}
            onClick={() => choose(x)}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "RIVALS" ? (
        <div className="split">
          <section>
            <h2>{t("ut.divisionRivals2", { division: s.division === "ELITE" ? td("Elite") : t("ut.divisaoN", { division: s.division.replace("DIV_", "") }) })}</h2>
            <Bar
              label={t("ut.vitoriasDaSemana")}
              value={w.wins}
              max={12}
              text={t("ut.recorde", { wins: w.wins, losses: w.losses })}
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
            <h2>{t("ut.premiosSemanais")}</h2>
            {U.RIVALS_WEEKLY_MILESTONES.map((n) => (
              <p className={w.wins >= n ? "good" : ""} key={n}>{t("ut.vitorias", { value: n, reward: td(U.describeReward(U.rivalsWeeklyReward(w.division, n))), includes: w.claimed.includes(n) && "✓" })}</p>
            ))}
            <button
              disabled={
                !U.RIVALS_WEEKLY_MILESTONES.some(
                  (n) => w.wins >= n && !w.claimed.includes(n),
                )
              }
              onClick={() => run(U.claimRivalsWeeklyReward(s))}
            >{t("ut.resgatarPremioSemanal")}</button>
          </section>
        </div>
      ) : mode === "WEEKEND" ? (
        <div className="split">
          <section>
            <h2>{t("ut.weekendMajor", { label: td(U.weekendMajorTier(m?.wins ?? 0).label) })}</h2>
            <Bar
              label={t("hltv.partidas")}
              max={U.WEEKEND_MAJOR_MATCHES}
              value={m?.results.length ?? 0}
              text={(m?.results.length ?? 0) + "/" + U.WEEKEND_MAJOR_MATCHES}
            />
            <p>
              {t("ut.recorde", { wins: m?.wins ?? 0, losses: m?.losses ?? 0 })}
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
              <button onClick={() => run(U.claimWeekendMajorReward(s))}>{t("ut.resgatarPremioDoMajor")}</button>
            ) : (
              <button onClick={() => run(U.startWeekendMajor(s))}>{t("ut.iniciarSerieDe15Partidas")}</button>
            )}
            <h3>{t("ut.trofeus", { count: s.weekendMajorTrophies?.length ?? 0 })}</h3>
            {s.weekendMajorTrophies?.map((tier) => (
              <p key={tier.id}>
                {td(tier.label)} · {tier.week}
              </p>
            ))}
          </section>
          <section>
            <h2>{t("ut.classificacao")}</h2>
            {U.WEEKEND_MAJOR_TIERS.map((tier) => (
              <p
                key={tier.tier}
                className={tier.minWins <= (m?.wins ?? 0) ? "good" : ""}
              >
                {td(tier.label)} · {tier.minWins} V<br />
                {td(U.describeReward(tier.reward))} {tier.trophy && (" " + t("ut.trofeu"))}
              </p>
            ))}
          </section>
        </div>
      ) : (
        <>
          <section>
            <h2>{t("ut.utDraft")}</h2>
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
              <button onClick={() => run(U.startUtDraft(s))}>{t("ut.entrarMoedas", { draftEntryCoins: formatNumber(U.DRAFT_ENTRY_COINS) })}</button>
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
              <button onClick={() => run(U.claimDraftReward(s))}>{t("ut.resgatar", { reward: td(U.describeReward(U.DRAFT_REWARDS[d.wins])) })}</button>
            ) : (
              <p>{t("ut.escolhaUmPorFuncaoUmTecnico")}</p>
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
