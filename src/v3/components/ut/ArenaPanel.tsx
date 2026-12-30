import { td, tk, useI18n, formatDecimal, formatPercent } from "../../i18n";
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import { attackCoins } from "../../engine/ut/arena";
import { cardFromId } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";

import { go } from "../motion/screen";
import { Bar } from "../ui";
import { PlayButton } from "./CompetitivePanel";
import { loadMapMeta, mapName, num, signed } from "./adapters";
import type { Run } from "./adapters";
import MatchRead, { BenchCount } from "./MatchRead";
import { MatchHistory } from "./RivalsPanel";
import { Message, RewardDetail, SquadStrip, Stats, Tag, ViewTabs } from "./UtParts";
import { useArena } from "./useArena";
import { useStill } from "./useStill";
import type { MapId } from "../../types";

function PlayerLines({ players }: { players: U.ArenaPlayerLine[] }) {
  const { t } = useI18n();
  return (
    <table>
      <thead>
        <tr>
          <th>{t("roster.jogador")}</th>
          <th>K/D</th>
          <th>{t("hltv.clutches")}</th>
          <th>{t("ut.rating")}</th>
        </tr>
      </thead>
      <tbody>
        {players.map((p) => (
          <tr key={p.cardId}>
            <td>{p.nick}</td>
            <td>
              {p.kills}/{p.deaths}
            </td>
            <td>{p.clutches}</td>
            <td>{formatDecimal(p.rating, 2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AttackReport({ r }: { r: U.ArenaAttackResult }) {
  const { t } = useI18n();
  return (
    <section className="mine" role="status">
      <h2>
        {r.won ? t("ut.vitoria") : t("ut.derrota")} {r.scoreYou} × {r.scoreOpponent}{" "}
        <small>
          {r.opponent.clubName} / {mapName(r.mapId)}
        </small>
      </h2>
      <p>
        {r.ranked ? t("ut.eloMoedasPontos", { elo: r.elo, signed: signed(r.eloDelta), coins: r.coins, signed2: signed(r.points) }) : t("ut.treinoNaoValeEloNemMoedas")}
      </p>
      {r.bench && (
        <p className="ut-bench-line">
          <span>{t("ut.receipt.chance")} {formatPercent(r.bench.chance)}</span>
          <BenchCount bench={r.bench} />
        </p>
      )}
      <PlayerLines players={r.players} />
    </section>
  );
}
/** Aposta contra a casa: escolha a mesa, vete os mapas, confirme. */
function Tables({ s, run, record }: { s: U.UtState; run: Run; record: (m: ProfileMatch) => void }) {
  const { t } = useI18n(),
    [id, choose] = useState<U.ArenaTableId>("MESA"),
    [bans, ban] = useState<MapId[]>([]),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [last, show] = useState<U.ArenaTableResult | null>(null),
    still = useStill(s),
    table = U.ARENA_TABLES.find((x) => x.id === id)!,
    season = U.getArenaTables(s),
    rival = U.arenaTableRival(s, id),
    veto = U.arenaVeto(s, bans),
    ready = !!U.toOnlineClub(s),
    shut = busy || !ready || !veto.mapId || !!s.liveMatch || s.utCoins < table.stake,
    games = season.wins + season.losses;
  function sit() {
    const r = U.openArenaTable(s, id, bans);
    if (!r.ok) return run(r);
    go("#ut/partida", () => run(r));
  }
  async function bet() {
    if (!veto.mapId) return;
    wait(true);
    tell("");
    try {
      const meta = await loadMapMeta(veto.mapId);
      if (!still()) return;
      const result = U.playArenaTable(s, id, bans, meta);
      run(result);
      if (!result.ok) return;
      show(result);
      ban([]);
      const profile = U.toProfileMatch(result.state, result.record!.id);
      if (profile) record(profile);
    } catch {
      tell(t("ut.table.mapFail"));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="grid utv2-lobbies" role="group" aria-label={t("ut.table.list")}>
        {U.ARENA_TABLES.map((x) => (
          <button
            key={x.id}
            className={x.id === id ? "on" : ""}
            aria-pressed={x.id === id}
            disabled={busy}
            onClick={() => {
              choose(x.id);
              ban([]);
            }}
          >
            <b>{td(x.name)}</b>
            <small>{td(x.description)}</small>
            <span>{t("ut.table.odds", { stake: num(x.stake), payout: num(x.payout) })}</span>
          </button>
        ))}
      </div>
      <div className="split">
        <section>
          <h2>
            {rival.name} <small>{t("ut.ovrN", { n: num(rival.avgOverall) })}</small>
          </h2>
          <SquadStrip cards={rival.squad} />
          <MatchRead s={s} run={run} rival={rival} map={veto.mapId ?? undefined} wide />
          <p>{t("ut.table.even", { chance: formatPercent(table.stake / table.payout) })} {t("ut.table.style")}</p>
          <h3>{t("ut.table.rules")}</h3>
          <ul>
            <li>{t("ut.table.rule1")}</li>
            <li>{t("ut.table.rule2")}</li>
            <li>{t("ut.table.rule3")}</li>
            <li>{t("ut.table.rule4")}</li>
          </ul>
        </section>
        <section>
          <h2>
            {t("tactics.veto")}{" "}
            <small>
              {veto.mapId
                ? t("ut.table.decided", { map: mapName(veto.mapId) })
                : t("ut.table.mapsLeft", { n: veto.available.length })}
            </small>
          </h2>
          <div className="utv2-veto">
            {MAP_IDS.map((mapId) => {
              const banned = veto.bans.find((b) => b.mapId === mapId);
              return (
                <button
                  key={mapId}
                  data-by={banned?.by}
                  data-picked={veto.mapId === mapId}
                  disabled={!!banned || !!veto.mapId || busy}
                  onClick={() => ban([...bans, mapId])}
                >
                  <b>{mapName(mapId)}</b>
                  <small>
                    {banned
                      ? banned.by === "VOCE"
                        ? t("ut.table.youBan")
                        : t("ut.table.houseBan")
                      : veto.mapId === mapId
                        ? t("tactics.mapaDaPartida")
                        : t("tactics.banir")}
                  </small>
                </button>
              );
            })}
          </div>
          <div className="flex">
            <button className="action" disabled={shut} onClick={sit}>
              {!ready
                ? t("ut.completeOQuinteto")
                : s.utCoins < table.stake
                  ? t("ut.faltam", { price: num(table.stake - s.utCoins) })
                  : veto.mapId
                    ? t("ut.table.bet", { n: num(table.stake) })
                    : t("ut.table.finishVeto")}
            </button>
            <button aria-busy={busy || undefined} disabled={shut} onClick={() => void bet()}>
              {busy ? t("ut.simulando") : t("ut.simularRapido")}
            </button>
            <button disabled={!bans.length || busy} onClick={() => ban([])}>
              {t("ut.table.redo")}
            </button>
          </div>
          <p role="status">{note}</p>
        </section>
      </div>
      {last?.record && (
        <section className="mine" role="status">
          <h2>
            {last.record.result === "V" ? t("ut.vitoria") : t("ut.derrota")}{" "}
            {last.record.scoreUser} × {last.record.scoreOpponent}{" "}
            <small>
              {last.record.opponentName}, {mapName(last.record.mapId)}
            </small>
          </h2>
          <p>
            <b>{t("ut.coins", { n: signed(last.record.coins) })}</b>
          </p>
          <PlayerLines players={last.players} />
        </section>
      )}
      <section>
        <h2>
          {t("ut.table.season")} <small>{season.seasonId}</small>
        </h2>
        <Stats
          items={[
            [tk("ut.run"), t("ut.recorde", { wins: season.wins, losses: season.losses })],
            [tk("ut.winRate"), games ? formatPercent(season.wins / games) : "—"],
            [tk("ut.streak"), t("ut.streakBest", { n: season.streak, best: season.bestStreak })],
            [tk("ut.net"), t("ut.coins", { n: signed(season.net) })],
          ]}
        />
        <div className="grid">
          {U.ARENA_TABLE_REWARDS.map((r) => {
            const claimed = season.claimed.includes(r.wins);
            return (
              <div key={r.wins} className="utv2-goal">
                <Bar
                  label={t("ut.table.wins", { n: r.wins })}
                  value={season.wins}
                  max={r.wins}
                  text={`${Math.min(season.wins, r.wins)}/${r.wins}`}
                  tone={season.wins >= r.wins ? "good" : undefined}
                />
                <RewardDetail s={s} reward={r.reward} />
                <button
                  disabled={claimed || season.wins < r.wins}
                  onClick={() => run(U.claimArenaTableReward(s, r.wins))}
                >
                  {claimed ? t("ut.resgatado2") : t("ut.resgatar2")}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

/** O mapa do último treino: quem volta da partida continua nele. */
let trained: MapId = MAP_IDS[0];

export default function ArenaPanel({
  s,
  set,
  run,
  record,
  start,
}: {
  s: U.UtState;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  run: Run;
  record: (m: ProfileMatch) => void;
  /** #ut/arena/mesas: quem jogou numa mesa volta para ela. */
  start: string;
}) {
  const { t } = useI18n();
  const { link, setLink, reconnect, register } = useArena(s, set, record),
    [map, pick] = useState(trained),
    [busy, wait] = useState(""),
    [note, tell] = useState(""),
    [report, show] = useState<U.ArenaAttackResult | null>(null),
    [view, see] = useState<"arena" | "mesas" | "ranking">(start === "mesas" ? "mesas" : "arena"),
    still = useStill(s),
    totals = U.arenaRecord(s),
    elo = s.arena?.elo ?? U.ARENA_START_ELO,
    level = U.faceitProgress(elo),
    online = link.mode === "ONLINE",
    club = U.toOnlineClub(s),
    list = online
      ? link.opponents
      : link.mode === "CONECTANDO"
        ? []
        : U.nearestCommunity(elo, 6);
  async function attack(o: U.ArenaOpponent) {
    if (!club) return;
    wait(o.id);
    tell("");
    try {
      if (online && link.client) {
        const answer = await link.client.attack(o.id, club);
        if (!answer.ok) return tell(answer.message);
        const { result } = answer.data,
          applied = U.applyArenaAttack(s, result);
        if (still()) run(applied);
        // O servidor já contou esta partida: ela entra no clube de agora, sem apagar o que mudou durante a espera.
        else set((now) => now && U.applyArenaAttack(now, result).state);
        show(result);
        const mine = U.toProfileMatch(applied.state, result.matchId);
        if (applied.ok && mine) record(mine);
        const [fresh, table] = await Promise.all([
          link.client.opponents(),
          link.client.ranking(),
        ]);
        setLink((l) => ({
          ...l,
          opponents: fresh.ok ? fresh.data.opponents : l.opponents,
          ranking: table.ok ? table.data : l.ranking,
        }));
      } else {
        const meta = await loadMapMeta(map);
        if (!still()) return;
        const result = U.trainOffline(s, o.id, meta);
        if (!result)
          return tell(t("ut.completeOQuintetoComUmJogador"));
        run(U.applyArenaAttack(s, result));
        show(result);
      }
    } catch {
      tell(t("ut.oMapaNaoCarregouVerifiqueA"));
    } finally {
      wait("");
    }
  }
  return (
    <>
      <section className="faceit">
        <div className="levelBadge" data-level={level.level}>
          {level.level}
        </div>
        <div>
          <small>{t("ut.faceitArenaPvp")}</small>
          <strong>{t("ut.elo", { elo })}</strong>
        </div>
        <div className="levelScale">
          <div aria-hidden="true">
            {Array.from({ length: 10 }, (_, i) => (
              <span
                key={i}
                className={
                  i + 1 === level.level
                    ? "current"
                    : i + 1 < level.level
                      ? "past"
                      : ""
                }
              >
                {i + 1}
              </span>
            ))}
          </div>
          <Bar
            label={t("ut.nivel", { level: level.level })}
            value={elo - level.floor}
            max={(level.ceiling ?? elo + 1) - level.floor}
            text={level.toNext === null ? t("ut.topo") : t("ut.faltamParaNivel", { elo: level.toNext })}
          />
        </div>
      </section>
      <Stats
        items={[
          [tk("ut.arena.duels"), t("ut.recorde", { wins: totals.wins, losses: totals.losses })],
          [tk("ut.winRate"), totals.games ? formatPercent(totals.winRate / 100) : "—"],
          [tk("ut.streak"), t("ut.streakBest", { n: totals.streak, best: totals.bestStreak })],
          [tk("ut.arena.netRecent"), t("ut.coins", { n: signed(totals.net) })],
        ]}
      />
      <ViewTabs
        label={t("app.arena")}
        value={view}
        onChange={see}
        items={[
          { id: "arena", label: online ? tk("ut.arena.attackTab") : tk("ut.arena.freeTab") },
          { id: "mesas", label: tk("ut.arena.tablesTab") },
          { id: "ranking", label: tk("ut.arena.rankingTab") },
        ]}
      />
      {view === "mesas" && <Tables s={s} run={run} record={record} />}
      {view === "arena" && (
        <>
      <p role="status">
        {link.mode === "CONECTANDO"
          ? t("ut.procurandoOServidorDaArena")
          : online
            ? t("ut.arenaOnlineSeuQuintetoDefendeO")
            : link.mode === "SEM_CONTA"
              ? t("ut.servidorNoArEntreParaAtacar")
              : t("ut.treinoEntrosa")}{" "}
        <Message text={note || link.note} />
      </p>
      <div className="flex">
        {link.mode === "SEM_CONTA" && (
          <button
            className="action"
            disabled={!club || !!busy}
            onClick={() => {
              wait("conta");
              void register()
                .then(tell)
                .finally(() => wait(""));
            }}
          >
            {club ? t("ut.entrarNaArena") : t("ut.completeOQuinteto")}
          </button>
        )}
        {link.mode === "LOCAL" && (
          <button onClick={reconnect}>{t("ut.arena.connect")}</button>
        )}
        {link.mode === "OFFLINE" && (
          <button onClick={reconnect}>{t("ut.tentarConectarDeNovo")}</button>
        )}
        {online && club && (
          <button
            disabled={!!busy}
            onClick={() => {
              wait("defesa");
              void link
                .client!.publishDefense(club)
                .then((r) =>
                  tell(
                    r.ok ? t("ut.quintetoAtualPublicadoComoDefesa") : r.message,
                  ),
                )
                .finally(() => wait(""));
            }}
          >{t("ut.usarQuintetoAtualNaDefesa")}</button>
        )}
        {!online && link.mode !== "CONECTANDO" && (
          <label>{t("ut.mapaDoTreino")}{" "}<select
              value={map}
              onChange={(e) => pick((trained = e.target.value as MapId))}
            >
              {MAP_IDS.map((id) => (
                <option key={id} value={id}>
                  {mapName(id)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {report && <AttackReport r={report} />}
      <h2>
        {t("ut.adversariosDoSeuNivel")}{" "}
        <Tag>
          {online
            ? t("ut.arena.winPays", { n: num(attackCoins(true, 13)) })
            : t("ut.arena.freeTag")}
        </Tag>
      </h2>
      {!club && <p>{t("ut.escaleUmJogadorPorFuncaoPara")}</p>}
      <div className="grid opponents">
        {list.map((o) => {
          const house = online ? null : U.houseRival(o.id);
          return (
          <section key={o.id}>
            <small>{t("ut.nivelElo", { level: o.level, elo: o.elo, isCommunity: o.isCommunity && (" " + t("ut.clubeDaCasa")) })}</small>
            <h2>
              {o.clubName} <small>{o.clubTag}</small>
            </h2>
            <SquadStrip cards={o.squad.map(cardFromId).filter(c => !!c)} />
            <p>{t("ut.ovrQuimica", { avgOverall: num(o.avgOverall), csChemistry: o.csChemistry })}</p>
            {house && <MatchRead s={s} run={run} rival={house} map={map} />}
            {online ? (
              <button
                className="action"
                aria-busy={busy === o.id || undefined}
                disabled={!club || !!busy}
                onClick={() => void attack(o)}
              >
                {busy === o.id ? t("ut.jogando") : t("ut.atacar")}
              </button>
            ) : (
              <div className="flex">
                <PlayButton
                  s={s}
                  run={run}
                  disabled={!club || !!busy}
                  label={t("ut.treinarContra")}
                  create={() => U.createTrainingMatch(s, o.id, map)}
                />
                <button
                  aria-busy={busy === o.id || undefined}
                  disabled={!club || !!busy || !!s.liveMatch}
                  onClick={() => void attack(o)}
                >
                  {busy === o.id ? t("ut.simulando") : t("ut.simularRapido")}
                </button>
              </div>
            )}
          </section>
          );
        })}
      </div>
          <section>
            <h2>{t("ut.arena.last")}</h2>
            <MatchHistory
              records={s.history.filter((h) => h.mode === "ARENA").slice(0, 8)}
              empty={t("ut.arena.lastEmpty")}
            />
          </section>
        </>
      )}
      {view === "ranking" && (
      <div className="split">
        <section>
          <h2>{t("ut.defesas")}</h2>
          {!link.defenses.length && (
            <p>
              {online ? t("ut.ninguemAtacouOSeuQuintetoAinda") : t("ut.oHistoricoDeDefesasVemDo")}
            </p>
          )}
          {link.defenses.slice(0, 12).map((d) => (
            <div className="row line" key={d.seq}>
              <span>
                <span className={d.held ? "V" : "D"}>{td(d.held ? "V" : "D")}</span>{" "}
                {d.attackerName} ({d.attackerElo})
              </span>
              <b>{t("ut.elo2", { scoreYou: d.scoreYou, scoreOpponent: d.scoreOpponent, signed: signed(d.eloDelta), coins: d.coins })}</b>
            </div>
          ))}
        </section>
        <section className="ranked">
          <h2>{t("ut.rankingDaArena")}</h2>
          {link.ranking && !link.ranking.rows.length && (
            <p>{t("ut.aindaSemClubesNoRankingA")}</p>
          )}
          {!link.ranking && (
            <>
              <p>{t("ut.arena.local")}</p>
              <ol>
                {U.houseArenaRanking(s).map((r) => (
                  <li key={r.id} className={r.isUser ? "mine" : ""}>
                    <b>#{r.position}</b>
                    <span className="who">
                      <b>{r.clubName}</b>
                      <small>{t("ut.nivel", { level: r.level })}</small>
                    </span>
                    <b>{r.elo}</b>
                  </li>
                ))}
              </ol>
            </>
          )}
          <ol>
            {link.ranking?.rows.map((r) => (
              <li
                key={r.id}
                className={r.id === link.ranking?.you?.id ? "mine" : ""}
              >
                <b>#{r.position}</b>
                <span className="who">
                  <b>{r.clubName}</b>
                  <small>{t("ut.nivelVD", { level: r.level, wins: r.wins, losses: r.losses })}</small>
                </span>
                <b>{r.elo}</b>
              </li>
            ))}
          </ol>
          {link.ranking?.you &&
            !link.ranking.rows.some((r) => r.id === link.ranking?.you?.id) && (
              <p className="orange">{t("ut.voceEstaEmComDeElo", { position: link.ranking.you.position, elo: link.ranking.you.elo })}</p>
            )}
        </section>
      </div>
      )}
    </>
  );
}
