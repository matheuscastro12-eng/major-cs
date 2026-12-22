import { useI18n, td } from "../../i18n";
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
  const { t } = useI18n();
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
      <p role="status">
        {link.mode === "CONECTANDO" ? t("ut.procurandoOServidorDaArena") : online ? t("ut.arenaOnlineSeuQuintetoDefendeO") : link.mode === "SEM_CONTA" ? t("ut.servidorNoArEntreParaAtacar") : t("ut.treineContraOsClubesDaCasa")}{" "}
        {td(note) || td(link.note)}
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
      <h2>{t("ut.adversariosDoSeuNivel")}</h2>
      {!club && <p>{t("ut.escaleUmJogadorPorFuncaoPara")}</p>}
      <div className="grid opponents">
        {list.map((o) => (
          <section key={o.id}>
            <small>{t("ut.nivelElo", { level: o.level, elo: o.elo, isCommunity: o.isCommunity && (" " + t("ut.clubeDaCasa")) })}</small>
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
            <p>{t("ut.ovrQuimica", { avgOverall: o.avgOverall, csChemistry: o.csChemistry })}</p>
            <button
              className="action"
              disabled={!club || !!busy}
              onClick={() => void attack(o)}
            >
              {busy === o.id ? t("ut.jogando") : online ? t("ut.atacar") : t("ut.treinarContra")}
            </button>
          </section>
        ))}
      </div>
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
                <span className={d.held ? "V" : "D"}>{d.held ? "V" : "D"}</span>{" "}
                {d.attackerName} ({d.attackerElo})
              </span>
              <b>{t("ut.elo2", { scoreYou: d.scoreYou, scoreOpponent: d.scoreOpponent, signed: signed(d.eloDelta), coins: d.coins })}</b>
            </div>
          ))}
        </section>
        <section className="ranked">
          <h2>{t("ut.rankingDaArena")}</h2>
          {!link.ranking?.rows.length && (
            <p>
              {link.ranking ? t("ut.aindaSemClubesNoRankingA") : t("ut.oRankingApareceQuandoOServidor")}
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
    </>
  );
}
