import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import { MatchButtons, type MatchProps } from "./CompetitivePanel";
import { MAP_TACTICAL_PLANS } from "../../data/maps";
import type { MapId } from "../../types";

export default function SeasonBattlesPanel(props: MatchProps) {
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
        <button className={!battles ? "on" : ""} onClick={() => show(false)}>
          Passe gratuito
        </button>
        <button className={battles ? "on" : ""} onClick={() => show(true)}>
          Squad Battles
        </button>
      </div>
      {!battles ? (
        <>
          <section>
            <h2>
              {p.seasonId} · Nível {level}/{U.SEASON_PASS_LEVELS}
            </h2>
            <Bar
              label="XP da temporada"
              value={p.xp}
              max={U.SEASON_PASS_LEVELS * U.XP_PER_LEVEL}
              text={p.xp + " XP"}
            />
          </section>
          <div className="split">
            {(["DIARIA", "SEMANAL"] as const).map((period) => (
              <section key={period}>
                <h2>
                  {period === "DIARIA" ? "Missões diárias" : "Missões semanais"}
                </h2>
                {U.getMissions(s)
                  .filter((m) => m.period === period)
                  .map((m) => (
                    <Bar
                      key={m.id}
                      label={m.label + " · +" + m.xp + " XP"}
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
            {U.SEASON_PASS_TIERS.map((t) => (
              <section key={t.level}>
                <h3>
                  Nível {t.level} · {t.xp} XP
                </h3>
                <p>{U.describeReward(t.reward)}</p>
                <button
                  disabled={p.claimed.includes(t.level) || level < t.level}
                  onClick={() => run(U.claimSeasonPassTier(s, t.level))}
                >
                  {p.claimed.includes(t.level)
                    ? "✓ Resgatado"
                    : level < t.level
                      ? "Bloqueado"
                      : "Resgatar"}
                </button>
              </section>
            ))}
          </div>
        </>
      ) : (
        <>
          <section>
            <h2>
              Squad Battles · {w.points} pts · #
              {ranking.find((x) => x.isUser)?.position}
            </h2>
            <div className="flex">
              <select
                aria-label="Dificuldade"
                value={difficulty}
                onChange={(e) =>
                  setDifficulty(e.target.value as U.FeaturedDifficulty)
                }
              >
                {U.FEATURED_DIFFICULTIES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} ×{d.multiplier}
                  </option>
                ))}
              </select>
              <select
                aria-label="Mapa"
                value={map}
                onChange={(e) => setMap(e.target.value as MapId)}
              >
                {Object.keys(MAP_TACTICAL_PLANS).map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </select>
              <button onClick={() => run(U.refreshFeaturedSquads(s))}>
                Atualizar elencos
              </button>
              <button
                disabled={w.claimed || !w.points}
                onClick={() => run(U.claimSquadBattlesReward(s))}
              >
                {w.claimed ? "Resgatado" : "Resgatar prêmio semanal"}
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
                  {a.name}
                </h2>
                {a.description}
                <p>
                  {U.featuredCards(a)
                    .map((c) => c.nick)
                    .join(" · ")}
                </p>
                {a.played ? (
                  <b>
                    {a.played.won ? "Vitória" : "Derrota"} · +{a.played.points}{" "}
                    pts
                  </b>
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
            <h2>Ranking semanal</h2>
            {ranking.map((x) => (
              <div
                key={x.position}
                className={"row line " + (x.isUser ? "good" : "")}
              >
                <b>
                  #{x.position} {x.clubName}
                </b>
                {x.points} pts
              </div>
            ))}
          </section>
        </>
      )}
    </>
  );
}
