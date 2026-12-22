import { useI18n, td } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import { MatchButtons, type MatchProps } from "./CompetitivePanel";
import { MAP_TACTICAL_PLANS } from "../../data/maps";
import type { MapId } from "../../types";

export default function SeasonBattlesPanel(props: MatchProps) {
  const { t } = useI18n();
  const { s, run } = props;
  const [difficulty, setDifficulty] =
      useState<U.FeaturedDifficulty>("PROFISSIONAL"),
    [map, setMap] = useState<MapId>("de_mirage"),
    [battles, show] = useState(false);
  const p = U.getSeasonPass(s),
    level = U.seasonPassLevel(p),
    w = U.getSquadBattlesWeek(s),
    ranking = U.squadBattlesRanking(s);
  return (
    <>
      <div className="flex">
        <button className={!battles ? "on" : ""} onClick={() => show(false)}>{t("ut.passeGratuito")}</button>
        <button className={battles ? "on" : ""} onClick={() => show(true)}>{t("ut.squadBattles")}</button>
      </div>
      {!battles ? (
        <>
          <section>
            <h2>{t("ut.nivel2", { seasonId: p.seasonId, level, seasonPassLevels: U.SEASON_PASS_LEVELS })}</h2>
            <Bar
              label={t("ut.xpDaTemporada")}
              value={p.xp}
              max={U.SEASON_PASS_LEVELS * U.XP_PER_LEVEL}
              text={p.xp + " XP"}
            />
          </section>
          <div className="split">
            {(["DIARIA", "SEMANAL"] as const).map((period) => (
              <section key={period}>
                <h2>
                  {period === "DIARIA" ? t("ut.missoesDiarias") : t("ut.missoesSemanais")}
                </h2>
                {U.getMissions(s)
                  .filter((m) => m.period === period)
                  .map((m) => (
                    <Bar
                      key={m.id}
                      label={t("ut.xp", { label: td(m.label), xp: m.xp })}
                      value={m.current}
                      text={m.current + "/" + m.target}
                      max={m.target}
                      tone={m.done ? "good" : undefined}
                    />
                  ))}
              </section>
            ))}
          </div>
          <div className="grid challenges">
            {U.SEASON_PASS_TIERS.map((tier) => (
              <section key={tier.level}>
                <h3>{t("hub.nivelXp", { level: tier.level, xp: tier.xp })}</h3>
                <p>{td(U.describeReward(tier.reward))}</p>
                <button
                  disabled={p.claimed.includes(tier.level) || level < tier.level}
                  onClick={() => run(U.claimSeasonPassTier(s, tier.level))}
                >
                  {p.claimed.includes(tier.level) ? t("ut.resgatado") : level < tier.level ? t("ut.bloqueado") : t("ut.resgatar2")}
                </button>
              </section>
            ))}
          </div>
        </>
      ) : (
        <>
          <section>
            <h2>{t("ut.squadBattlesPts", { points: w.points, position: ranking.find((x) => x.isUser)?.position })}</h2>
            <div className="flex">
              <select
                aria-label={t("ut.dificuldade")}
                value={difficulty}
                onChange={(e) =>
                  setDifficulty(e.target.value as U.FeaturedDifficulty)
                }
              >
                {U.FEATURED_DIFFICULTIES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {td(d.label)} ×{d.multiplier}
                  </option>
                ))}
              </select>
              <select
                aria-label={t("tactics.mapa")}
                value={map}
                onChange={(e) => setMap(e.target.value as MapId)}
              >
                {Object.keys(MAP_TACTICAL_PLANS).map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
              <button onClick={() => run(U.refreshFeaturedSquads(s))}>{t("ut.atualizarElencos")}</button>
              <button
                disabled={w.claimed || !w.points}
                onClick={() => run(U.claimSquadBattlesReward(s))}
              >
                {w.claimed ? t("ut.resgatado2") : t("ut.resgatarPremioSemanal")}
              </button>
            </div>
          </section>
          <div className="grid challenges">
            {U.getFeaturedSquads(s).map((a) => (
              <section key={a.id}>
                <h2
                  style={{
                    borderLeft: "4px solid " + a.color,
                    paddingLeft: 10,
                  }}
                >
                  {td(a.name)}
                </h2>
                {td(a.description)}
                <p>
                  {U.featuredCards(a)
                    .map((c) => c.nick)
                    .join(" · ")}
                </p>
                {a.played ? (
                  <b>{t("ut.pts", { value: a.played.won ? t("ut.vitoria") : t("ut.derrota"), points: a.played.points })}</b>
                ) : (
                  <MatchButtons
                    key={a.id + map + difficulty}
                    {...props}
                    map={map}
                    create={() =>
                      U.createFeaturedMatch(s, a.id, difficulty, map)
                    }
                    play={(meta) =>
                      U.playSquadBattleMatch(s, a.id, difficulty, meta)
                    }
                  />
                )}
              </section>
            ))}
          </div>
          <section>
            <h2>{t("ut.rankingSemanal")}</h2>
            {ranking.map((x) => (
              <div
                key={x.position}
                className={"row line " + (x.isUser ? "good" : "")}
              >
                <b>
                  #{x.position} {x.clubName}
                </b>{t("ut.pts2", { points: x.points })}</div>
            ))}
          </section>
        </>
      )}
    </>
  );
}
