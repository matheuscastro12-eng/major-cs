import { runAuthoritativeAction } from "./serverAction";
import { hydrateUtStateFromServer, isUtAuthenticated, syncUtClubClaimSquadBattlesReward, syncUtClubRecordSquadBattle, syncUtClubRefreshFeaturedSquads, syncUtClubSetSquadBattleDifficulty } from "../../engine/ut/clubSync";
// Squad Battles: a liga da semana uma vez só, e as duas listas de rivais que pontuam nela.
import { td, tk, useI18n } from "../../i18n";
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { VetoSides } from "../../engine/mapVeto";
import * as U from "../../engine/ut/utEngine";
import type { MapId } from "../../types";
import HouseVeto from "../HouseVeto";
import { go } from "../motion/screen";
import Portrait from "../PlayerJerseyPortrait";
import { Bar } from "../ui";
import { mapName, num, signed } from "./adapters";
import { MatchButtons, type MatchProps } from "./CompetitivePanel";
import MatchRead from "./MatchRead";
import { Countdown, Phrase, RewardDetail, SquadStrip, Stats, ViewTabs } from "./UtParts";

type BattleProps = MatchProps & { set: Dispatch<SetStateAction<U.UtState | null>> };

function LeagueStanding({ s, run, onSync }: Pick<BattleProps, "s" | "run" | "onSync">) {
  const { t } = useI18n(),
    st = U.squadBattlesStanding(s);
  return (
    <section className="utv2-league broadcast">
      <h2>
        {t("ut.league.head", { tier: td(st.tier.label) })}{" "}
        <small>
          <Phrase text={t("ut.clock.closes")} parts={{ time: <Countdown to={st.resetsAt} /> }} />
        </small>
      </h2>
      <Bar
        label={
          st.next
            ? t("ut.league.place", { n: num(st.points), pos: st.position })
            : t("ut.league.leader", { n: num(st.points) })
        }
        value={st.points - st.floor}
        max={Math.max(1, (st.ceiling ?? st.points) - st.floor)}
        text={
          st.next ? t("ut.league.toNext", { n: num(st.toNext), tier: td(st.next.label) }) : t("ut.topo")
        }
      />
      <ol className="utv2-tiers" aria-label={t("ut.league.tiers")}>
        {[...U.SQUAD_BATTLES_REWARDS].reverse().map((tier) => (
          <li
            key={tier.label}
            aria-current={tier.label === st.tier.label ? "step" : undefined}
            title={t("ut.league.upToReward", { n: tier.maxPosition, reward: td(U.describeReward(tier.reward)) })}
          >
            <i aria-hidden="true" />{td(tier.label)}<small>{t("ut.league.upTo", { n: tier.maxPosition })}</small>
          </li>
        ))}
      </ol>
      <div className="utv2-compare">
        <div>
          <h3>{t("ut.league.rewardOf", { tier: td(st.tier.label) })}</h3>
          <RewardDetail reward={st.tier.reward} />
        </div>
        {st.next && (
          <div className="utv2-compare-next">
            <h3>{t("ut.league.inTier", { tier: td(st.next.label) })}</h3>
            <RewardDetail reward={st.next.reward} />
          </div>
        )}
      </div>
      <button
        disabled={st.claimed || !st.points}
        onClick={() => {
          if (
            window.confirm(t("ut.league.confirm", { tier: td(st.tier.label) }))
          )
            void runAuthoritativeAction(s, run, onSync, { local: () => U.claimSquadBattlesReward(s), server: () => syncUtClubClaimSquadBattlesReward() });
        }}
      >
        {t(st.claimed ? "ut.league.claimed" : "ut.league.close")}
      </button>
      <p>{t("ut.league.note")}</p>
    </section>
  );
}

/** Quatro elencos com nome e história, na dificuldade que a pessoa escolher. */
function Featured(props: MatchProps) {
  const { t } = useI18n(),
    { s, run } = props,
    [difficulty, setDifficulty] =
      useState<U.FeaturedDifficulty>("PROFISSIONAL"),
    [map, setMap] = useState<MapId>("de_mirage"),
    info = U.FEATURED_DIFFICULTIES.find((d) => d.id === difficulty)!;
  return (
    <>
      <div className="row utv2-toolbar">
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
            {MAP_IDS.map((id) => (
              <option key={id} value={id}>
                {mapName(id)}
              </option>
            ))}
          </select>
          <small>
            {t("ut.featured.win", {
              coins: num(U.featuredPay(info.multiplier).coins),
              points: num(U.featuredPay(info.multiplier).points),
            })}
          </small>
        </div>
        <button onClick={() => void runAuthoritativeAction(s, run, props.onSync, { local: () => U.refreshFeaturedSquads(s), server: () => syncUtClubRefreshFeaturedSquads() })}>
          {t("ut.atualizarElencos")}
        </button>
      </div>
      <div className="grid challenges">
        {U.getFeaturedSquads(s).map((a) => {
          const cards = U.featuredCards(a);
          return (
            <section key={a.id}>
              <div className="row">
                <b className="utv2-crest" style={{ borderColor: a.color }}>
                  {a.tag}
                </b>
                <div>
                  <strong>{td(a.name)}</strong>
                  <small>
                    {t("ut.featured.plays", { n: info.level })}
                  </small>
                </div>
              </div>
              <p>{td(a.description)}</p>
              <SquadStrip cards={cards} />
              {a.played ? (
                <b className={a.played.won ? "good" : "bad"}>
                  {t("ut.featured.result", { result: t(a.played.won ? "ut.vitoria" : "ut.derrota"), n: num(a.played.points) })}
                </b>
              ) : (
                <>
                  <MatchRead s={s} run={run} rival={U.featuredRival(a, info.level)} map={map} />
                  <MatchButtons
                    key={a.id + map + difficulty}
                    {...props}
                    map={map}
                    create={() => U.createFeaturedMatch(s, a.id, difficulty, map)}
                    play={(meta) => {
                      const localRes = U.playSquadBattleMatch(s, a.id, difficulty, meta);
                      if (localRes.ok && localRes.record && isUtAuthenticated()) {
                        void syncUtClubRecordSquadBattle({
                          battleId: a.id,
                          difficulty,
                          scoreUser: localRes.record.scoreUser,
                          scoreOpponent: localRes.record.scoreOpponent,
                          mapId: localRes.record.mapId,
                          isFeatured: true,
                        }).then((srv) => {
                          if (srv.ok) {
                            props.onSync?.(srv.club);
                            props.set?.((cur) => (cur ? hydrateUtStateFromServer(cur, srv.club) : cur));
                          }
                        });
                      }
                      return localRes;
                    }}
                  />
                </>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** Quatro clubes calibrados pelo quinteto de hoje. */
function Rotation({ s, set, run, onSync }: Omit<BattleProps, "record">) {
  const { t } = useI18n(),
    ready = !!U.toOnlineClub(s),
    played = s.squadBattles.filter((b) => b.result).length,
    [veto, openVeto] = useState<{ id: string; sides: VetoSides } | null>(null);
  return (
    <>
      {veto && (
        <HouseVeto
          {...veto.sides}
          close={() => openVeto(null)}
          onReady={(mapId) => {
            const liveMatch = U.createSquadBattleMatch(s, veto.id, mapId);
            if (liveMatch) go("#ut/partida", () => set({ ...s, liveMatch }));
          }}
        />
      )}
      <div className="row utv2-toolbar">
        <div className="flex" role="group" aria-label={t("ut.sb.allLabel")}>
          <small>{t("ut.sb.allAt")}</small>
          {U.SQUAD_BATTLE_LEVELS.map((d) => (
            <button
              key={d.difficulty}
              disabled={!!s.liveMatch}
              onClick={() =>
                void runAuthoritativeAction(s, run, onSync, { local: () => U.setSquadBattleDifficulty(s, null, d.difficulty), server: () => syncUtClubSetSquadBattleDifficulty(null, d.difficulty) })
              }
            >
              {td(d.label)}
            </button>
          ))}
        </div>
        <div className="flex">
          <small>
            {t("ut.sb.rotation", { n: s.battleRotation, k: played })}
          </small>
          <button
            disabled={!!s.liveMatch}
            onClick={() =>
              run({
                state: U.refreshSquadBattles(s),
                ok: true,
                message: `Rotação ${s.battleRotation + 1}: quatro adversários novos.`,
              })
            }
          >
            {t("ut.atualizarAdversarios")}
          </button>
        </div>
      </div>
      <div className="grid utv2-battles">
        {s.squadBattles.map((b) => {
          const star = b.squad.reduce((a, c) => (c.overall > a.overall ? c : a));
          return (
            <section key={b.id} data-result={b.result ?? undefined}>
              <div className="row">
                <b
                  className="utv2-crest"
                  style={{ borderColor: b.primaryColor }}
                >
                  {b.clubTag}
                </b>
                <div>
                  <strong>{b.clubName}</strong>
                </div>
              </div>
              <Stats
                items={[
                  [tk("ut.ovrLabel"), b.avgOverall],
                  [tk("career.quimica"), `${b.chemistry}/33`],
                ]}
              />
              <div className="utv2-star">
                <Portrait
                  ut
                  size="lg"
                  nick={star.nick}
                  displayClubId={star.realClubId}
                />
                <div>
                  <small>{t("ut.sb.star")}</small>
                  <b>
                    {star.nick} {star.overall}
                  </b>
                </div>
              </div>
              <div className="difficulty" role="group" aria-label={t("ut.dificuldade")}>
                {U.SQUAD_BATTLE_LEVELS.map(d => (
                  <button key={d.difficulty} disabled={!!b.result || !!s.liveMatch}
                    aria-pressed={d.difficulty === b.difficulty}
                    onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.setSquadBattleDifficulty(s, b.id, d.difficulty), server: () => syncUtClubSetSquadBattleDifficulty(b.id, d.difficulty) })}>
                    {t("ut.sb.gap", { label: td(d.label), gap: signed(d.gap) })}
                    <small>{t("ut.pts2", { points: num(U.squadBattleLeaguePoints(d.difficulty)) })}</small>
                    <span>{t("ut.coins", { n: num(d.coins) })}</span>
                  </button>
                ))}
              </div>
              {!b.result && <MatchRead s={s} run={run} rival={U.battleRival(b)} />}
              <p>
                <Phrase
                  text={t("ut.sb.pays")}
                  parts={{ coins: <b>{num(b.rewardCoins)}</b>, points: <b>{num(U.squadBattleLeaguePoints(b.difficulty))}</b> }}
                />
              </p>
              <button
                className="action"
                disabled={!!b.result || !!s.liveMatch || !ready}
                onClick={() => {
                  const sides = U.getBattleVetoSides(s, b.id);
                  if (sides) openVeto({ id: b.id, sides });
                }}
              >
                {b.result
                  ? b.result === "V"
                    ? t("ut.vencida")
                    : t("ut.perdida")
                  : ready
                    ? t("landing.jogar")
                    : t("ut.completeOQuinteto")}
              </button>
            </section>
          );
        })}
      </div>
      <p>{t("ut.sb.note")}</p>
    </>
  );
}

/** O pódio da liga e quem está por perto do clube. */
function Ranking({ s }: { s: U.UtState }) {
  const { t } = useI18n(),
    ranking = U.squadBattlesRanking(s),
    mine = ranking.findIndex((x) => x.isUser),
    rows = ranking.filter((_, i) => i < 3 || Math.abs(i - mine) <= 3);
  return (
    <section>
      <h2>{t("ut.rankingSemanal")}</h2>
      {rows.map((x) => (
        <div
          key={x.position}
          className={"row line " + (x.isUser ? "good" : "")}
        >
          <b>
            #{x.position} {x.clubName}
          </b>
          {t("ut.pts2", { points: num(x.points) })}
        </div>
      ))}
    </section>
  );
}

export default function BattlesPanel({ s, set, run, record, onSync, start }: BattleProps & { /** #ut/battles/nivel: quem jogou contra um deles volta para a lista deles. */ start: string }) {
  const { t } = useI18n(),
    [list, see] = useState<"destaque" | "nivel">(start === "nivel" ? "nivel" : "destaque");
  return (
    <>
      <LeagueStanding s={s} run={run} onSync={onSync} />
      <ViewTabs
        label={t("ut.squadBattles")}
        value={list}
        onChange={see}
        items={[
          { id: "destaque", label: tk("ut.sb.themed"), count: U.getFeaturedSquads(s).filter((x) => !x.played).length },
          { id: "nivel", label: tk("ut.sb.level"), count: s.squadBattles.filter((b) => !b.result).length },
        ]}
      />
      {list === "destaque" ? <Featured s={s} set={set} run={run} record={record} onSync={onSync} /> : <Rotation s={s} set={set} run={run} onSync={onSync} />}
      <Ranking s={s} />
    </>
  );
}
