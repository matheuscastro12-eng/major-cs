import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { ACTIVE_DUTY_MAPS, MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import { cardFromId } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";
import Portrait from "../PlayerJerseyPortrait";
import { Bar } from "../ui";
import { loadMapMeta } from "./adapters";
import type { Run } from "./adapters";
import { useArena } from "./useArena";
const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
const signed = (n: number) => (n > 0 ? "+" : "") + n;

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
          {r.players.map((p) => (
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
    </section>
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
      <p role="status">
        {link.mode === "CONECTANDO"
          ? "Procurando o servidor da Arena…"
          : online
            ? "Arena online. Seu quinteto defende o clube enquanto você está fora."
            : link.mode === "SEM_CONTA"
              ? "Servidor no ar. Entre para atacar clubes de outras pessoas e subir no ranking."
              : "Treine contra os clubes da casa, sem ELO nem moedas."}{" "}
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
      <h2>Adversários do seu nível</h2>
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
            <div className="flex mini">
              {o.squad.map((id) => {
                const c = cardFromId(id);
                return (
                  c && (
                    <Portrait
                      ut
                      key={id}
                      size="sm"
                      nick={c.nick}
                      displayClubId={c.realClubId}
                    />
                  )
                );
              })}
            </div>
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
          {!link.ranking?.rows.length && (
            <p>
              {link.ranking
                ? "Ainda sem clubes no ranking. A primeira vaga pode ser sua."
                : "O ranking aparece quando o servidor responder."}
            </p>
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
    </>
  );
}
