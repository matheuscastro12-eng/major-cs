import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import { cardFromId } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";

import { Bar } from "../ui";
import { loadMapMeta, mapName, num, signed } from "./adapters";
import type { Run } from "./adapters";
import { MatchHistory } from "./RivalsPanel";
import { RewardDetail, SquadStrip, Stats, Tag, ViewTabs } from "./UtParts";
import { useArena } from "./useArena";
import type { MapId } from "../../types";

function PlayerLines({ players }: { players: U.ArenaPlayerLine[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Jogador</th>
          <th>K/D</th>
          <th>Clutches</th>
          <th>Rating</th>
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
            <td>{p.rating.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AttackReport({ r }: { r: U.ArenaAttackResult }) {
  return (
    <section className="mine" role="status">
      <h2>
        {r.won ? "Vitória" : "Derrota"} {r.scoreYou} × {r.scoreOpponent}{" "}
        <small>
          {r.opponent.clubName} / {mapName(r.mapId)}
        </small>
      </h2>
      <p>
        {r.ranked
          ? `ELO ${r.elo} (${signed(r.eloDelta)}), +${r.coins} moedas, ${signed(r.points)} pontos.`
          : "Treino: não vale ELO nem moedas."}
      </p>
      <PlayerLines players={r.players} />
    </section>
  );
}
/** Aposta contra a casa: escolha a mesa, vete os mapas, confirme. */
function Tables({ s, run, record }: { s: U.UtState; run: Run; record: (m: ProfileMatch) => void }) {
  const [id, choose] = useState<U.ArenaTableId>("MESA"),
    [bans, ban] = useState<MapId[]>([]),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [last, show] = useState<U.ArenaTableResult | null>(null),
    table = U.ARENA_TABLES.find((t) => t.id === id)!,
    season = U.getArenaTables(s),
    rival = U.arenaTableRival(s, id),
    veto = U.arenaVeto(s, bans),
    ready = !!U.toOnlineClub(s),
    games = season.wins + season.losses;
  async function bet() {
    if (!veto.mapId) return;
    wait(true);
    tell("");
    try {
      const result = U.playArenaTable(
        s,
        id,
        bans,
        await loadMapMeta(veto.mapId),
      );
      run(result);
      if (!result.ok) return;
      show(result);
      ban([]);
      const profile = U.toProfileMatch(result.state, result.record!.id);
      if (profile) record(profile);
    } catch {
      tell("O mapa não carregou. Nada foi apostado.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="grid utv2-lobbies" role="group" aria-label="Mesas">
        {U.ARENA_TABLES.map((t) => (
          <button
            key={t.id}
            className={t.id === id ? "on" : ""}
            aria-pressed={t.id === id}
            disabled={busy}
            onClick={() => {
              choose(t.id);
              ban([]);
            }}
          >
            <b>{t.name}</b>
            <small>{t.description}</small>
            <span>
              Aposta {num(t.stake)}, vitória devolve {num(t.payout)}
            </span>
          </button>
        ))}
      </div>
      <div className="split">
        <section>
          <h2>
            {rival.name} <small>{rival.avgOverall} OVR</small>
          </h2>
          <SquadStrip cards={rival.squad} />
          <p>
            {U.squadStyle(rival.squad)}. Quem escolhe o adversário é a mesa, e
            ele só muda depois da partida.
          </p>
          <h3>Regras</h3>
          <ul>
            <li>BO1, com o quinteto e a química atuais.</li>
            <li>
              Vocês banem mapas alternados, você primeiro. Joga-se o que sobrar.
            </li>
            <li>A casa bane o mapa mais treinado do seu quinteto.</li>
            <li>
              Só moedas do jogo. Não conta ELO nem pontos de divisão, conta
              missões e EVO.
            </li>
          </ul>
        </section>
        <section>
          <h2>
            Veto{" "}
            <small>
              {veto.mapId
                ? `Decidido: ${mapName(veto.mapId)}`
                : `${veto.available.length} mapas em jogo`}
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
                        ? "Você baniu"
                        : "Casa baniu"
                      : veto.mapId === mapId
                        ? "Mapa da partida"
                        : "Banir"}
                  </small>
                </button>
              );
            })}
          </div>
          <div className="flex">
            <button
              className="action"
              disabled={
                busy ||
                !ready ||
                !veto.mapId ||
                !!s.liveMatch ||
                s.utCoins < table.stake
              }
              onClick={() => void bet()}
            >
              {busy
                ? "Jogando…"
                : !ready
                  ? "Complete o quinteto"
                  : s.utCoins < table.stake
                    ? `Faltam ${num(table.stake - s.utCoins)}`
                    : veto.mapId
                      ? `Apostar ${num(table.stake)} e jogar`
                      : "Termine o veto"}
            </button>
            <button disabled={!bans.length || busy} onClick={() => ban([])}>
              Refazer veto
            </button>
          </div>
          <p role="status">{note}</p>
        </section>
      </div>
      {last?.record && (
        <section className="mine" role="status">
          <h2>
            {last.record.result === "V" ? "Vitória" : "Derrota"}{" "}
            {last.record.scoreUser} × {last.record.scoreOpponent}{" "}
            <small>
              {last.record.opponentName}, {mapName(last.record.mapId)}
            </small>
          </h2>
          <p>
            <b>{signed(last.record.coins)} moedas</b>
          </p>
          <PlayerLines players={last.players} />
        </section>
      )}
      <section>
        <h2>
          Mesas na temporada <small>{season.seasonId}</small>
        </h2>
        <Stats
          items={[
            ["Campanha", `${season.wins} V · ${season.losses} D`],
            [
              "Aproveitamento",
              games ? `${Math.round((season.wins / games) * 100)}%` : "—",
            ],
            ["Sequência", `${season.streak} (maior ${season.bestStreak})`],
            ["Saldo", `${signed(season.net)} moedas`],
          ]}
        />
        <div className="grid">
          {U.ARENA_TABLE_REWARDS.map((r) => {
            const claimed = season.claimed.includes(r.wins);
            return (
              <div key={r.wins} className="utv2-goal">
                <Bar
                  label={`${r.wins} vitórias em mesa`}
                  value={season.wins}
                  max={r.wins}
                  text={`${Math.min(season.wins, r.wins)}/${r.wins}`}
                  tone={season.wins >= r.wins ? "good" : undefined}
                />
                <RewardDetail reward={r.reward} />
                <button
                  disabled={claimed || season.wins < r.wins}
                  onClick={() => run(U.claimArenaTableReward(s, r.wins))}
                >
                  {claimed ? "Resgatado" : "Resgatar"}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

export default function ArenaPanel({
  s,
  set,
  run,
  record,
}: {
  s: U.UtState;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  run: Run;
  record: (m: ProfileMatch) => void;
}) {
  const { link, setLink, reconnect, register } = useArena(s, set, record),
    [map, pick] = useState(MAP_IDS[0]),
    [busy, wait] = useState(""),
    [note, tell] = useState(""),
    [report, show] = useState<U.ArenaAttackResult | null>(null),
    [view, see] = useState<"arena" | "mesas" | "ranking">("arena"),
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
        run(applied);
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
        const result = U.trainOffline(s, o.id, await loadMapMeta(map));
        if (!result)
          return tell("Complete o quinteto, com um jogador por função.");
        run(U.applyArenaAttack(s, result));
        show(result);
      }
    } catch {
      tell("O mapa não carregou. Verifique a conexão e tente de novo.");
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
          <small>FACEIT · Arena PvP</small>
          <strong>{elo} ELO</strong>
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
            label={`Nível ${level.level}`}
            value={elo - level.floor}
            max={(level.ceiling ?? elo + 1) - level.floor}
            text={level.toNext === null ? "Topo" : `faltam ${level.toNext}`}
          />
        </div>
      </section>
      <Stats
        items={[
          ["Confrontos", `${totals.wins} V · ${totals.losses} D`],
          ["Aproveitamento", totals.games ? `${totals.winRate}%` : "—"],
          ["Sequência", `${totals.streak} (maior ${totals.bestStreak})`],
          ["Saldo recente", `${signed(totals.net)} moedas`],
        ]}
      />
      <ViewTabs
        label="Arena"
        value={view}
        onChange={see}
        items={[
          { id: "arena", label: online ? "Atacar clubes" : "Treino grátis" },
          { id: "mesas", label: "Mesas de aposta" },
          { id: "ranking", label: "Ranking e defesas" },
        ]}
      />
      {view === "mesas" && <Tables s={s} run={run} record={record} />}
      {view === "arena" && (
        <>
      <p role="status">
        {link.mode === "CONECTANDO"
          ? "Procurando o servidor da Arena…"
          : online
            ? "Arena online. Seu quinteto defende o clube enquanto você está fora."
            : link.mode === "SEM_CONTA"
              ? "Servidor no ar. Entre para atacar clubes de outras pessoas e subir no ranking."
              : "Treino local contra os clubes da casa, sem ELO nem moedas."}{" "}
        {note || link.note}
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
            {club ? "Entrar na Arena" : "Complete o quinteto"}
          </button>
        )}
        {link.mode === "LOCAL" && (
          <button onClick={reconnect}>Conectar à Arena online</button>
        )}
        {link.mode === "OFFLINE" && (
          <button onClick={reconnect}>Tentar conectar de novo</button>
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
                    r.ok ? "Quinteto atual publicado como defesa." : r.message,
                  ),
                )
                .finally(() => wait(""));
            }}
          >
            Usar quinteto atual na defesa
          </button>
        )}
        {!online && link.mode !== "CONECTANDO" && (
          <label>
            Mapa do treino{" "}
            <select
              value={map}
              onChange={(e) => pick(e.target.value as typeof map)}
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
        Adversários do seu nível{" "}
        <Tag>
          {online
            ? "Vitória paga 2.200 moedas e ELO"
            : "Grátis, sem prêmio"}
        </Tag>
      </h2>
      {!club && <p>Escale um jogador por função para atacar.</p>}
      <div className="grid opponents">
        {list.map((o) => (
          <section key={o.id}>
            <small>
              Nível {o.level} / {o.elo} ELO{o.isCommunity && " / clube da casa"}
            </small>
            <h2>
              {o.clubName} <small>{o.clubTag}</small>
            </h2>
            <SquadStrip cards={o.squad.map(cardFromId).filter(c => !!c)} />
            <p>
              {o.avgOverall} OVR / química {o.csChemistry}
            </p>
            <button
              className="action"
              disabled={!club || !!busy}
              onClick={() => void attack(o)}
            >
              {busy === o.id
                ? "Jogando…"
                : online
                  ? "Atacar"
                  : "Treinar contra"}
            </button>
          </section>
        ))}
      </div>
          <section>
            <h2>Últimos confrontos</h2>
            <MatchHistory
              records={s.history.filter((h) => h.mode === "ARENA").slice(0, 8)}
              empty="Seus ataques, treinos e mesas aparecem aqui."
            />
          </section>
        </>
      )}
      {view === "ranking" && (
      <div className="split">
        <section>
          <h2>Defesas</h2>
          {!link.defenses.length && (
            <p>
              {online
                ? "Ninguém atacou o seu quinteto ainda."
                : "O histórico de defesas vem do servidor da Arena."}
            </p>
          )}
          {link.defenses.slice(0, 12).map((d) => (
            <div className="row line" key={d.seq}>
              <span>
                <span className={d.held ? "V" : "D"}>{d.held ? "V" : "D"}</span>{" "}
                {d.attackerName} ({d.attackerElo})
              </span>
              <b>
                {d.scoreYou} × {d.scoreOpponent} / {signed(d.eloDelta)} ELO / +
                {d.coins}
              </b>
            </div>
          ))}
        </section>
        <section className="ranked">
          <h2>Ranking da Arena</h2>
          {link.ranking && !link.ranking.rows.length && (
            <p>Ainda sem clubes no ranking. A primeira vaga pode ser sua.</p>
          )}
          {!link.ranking && (
            <>
              <p>
                Ranking local dos clubes da casa. O ELO só muda
                em ataques online.
              </p>
              <ol>
                {U.houseArenaRanking(s).map((r) => (
                  <li key={r.id} className={r.isUser ? "mine" : ""}>
                    <b>#{r.position}</b>
                    <span className="who">
                      <b>{r.clubName}</b>
                      <small>Nível {r.level}</small>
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
                  <small>
                    Nível {r.level} / {r.wins}V {r.losses}D
                  </small>
                </span>
                <b>{r.elo}</b>
              </li>
            ))}
          </ol>
          {link.ranking?.you &&
            !link.ranking.rows.some((r) => r.id === link.ranking?.you?.id) && (
              <p className="orange">
                Você está em #{link.ranking.you.position}, com{" "}
                {link.ranking.you.elo} de ELO.
              </p>
            )}
        </section>
      </div>
      )}
    </>
  );
}
