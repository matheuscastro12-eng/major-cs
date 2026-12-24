import { td, t as i18nT, useI18n, formatDecimal } from "../../i18n";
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
          <th>{i18nT("roster.jogador")}</th>
          <th>{td("K/D")}</th>
          <th>{i18nT("hltv.clutches")}</th>
          <th>{i18nT("ut.rating")}</th>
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
        {r.won ? t("ut.vitoria") : t("ut.derrota")} {r.scoreYou} {td("×")} {r.scoreOpponent}{" "}
        <small>
          {r.opponent.clubName} / {mapName(r.mapId)}
        </small>
      </h2>
      <p>
        {r.ranked ? t("ut.eloMoedasPontos", { elo: r.elo, signed: signed(r.eloDelta), coins: r.coins, signed2: signed(r.points) }) : t("ut.treinoNaoValeEloNemMoedas")}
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
      <div className="grid utv2-lobbies" role="group" aria-label={td("Mesas")}>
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
              {td("Aposta")} {num(t.stake)}{td(", vitória devolve")} {num(t.payout)}
            </span>
          </button>
        ))}
      </div>
      <div className="split">
        <section>
          <h2>
            {rival.name} <small>{num(rival.avgOverall)} {td("OVR")}</small>
          </h2>
          <SquadStrip cards={rival.squad} />
          <p>
            {U.squadStyle(rival.squad)}{td(". Quem escolhe o adversário é a mesa, e ele só muda depois da partida.")}
          </p>
          <h3>{td("Regras")}</h3>
          <ul>
            <li>{td("BO1, com o quinteto e a química atuais.")}</li>
            <li>
              {td("Vocês banem mapas alternados, você primeiro. Joga-se o que sobrar.")}
            </li>
            <li>{td("A casa bane o mapa mais treinado do seu quinteto.")}</li>
            <li>
              {td("Só moedas do jogo. Não conta ELO nem pontos de divisão, conta missões e EVO.")}
            </li>
          </ul>
        </section>
        <section>
          <h2>
            {i18nT("tactics.veto")}{" "}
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
                        ? td("Você baniu")
                        : td("Casa baniu")
                      : veto.mapId === mapId
                        ? i18nT("tactics.mapaDaPartida")
                        : i18nT("tactics.banir")}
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
                ? i18nT("ut.jogando")
                : !ready
                  ? i18nT("ut.completeOQuinteto")
                  : s.utCoins < table.stake
                    ? `Faltam ${num(table.stake - s.utCoins)}`
                    : veto.mapId
                      ? `Apostar ${num(table.stake)} e jogar`
                      : td("Termine o veto")}
            </button>
            <button disabled={!bans.length || busy} onClick={() => ban([])}>
              {td("Refazer veto")}
            </button>
          </div>
          <p role="status">{note}</p>
        </section>
      </div>
      {last?.record && (
        <section className="mine" role="status">
          <h2>
            {last.record.result === "V" ? i18nT("ut.vitoria") : i18nT("ut.derrota")}{" "}
            {last.record.scoreUser} {td("×")} {last.record.scoreOpponent}{" "}
            <small>
              {last.record.opponentName}, {mapName(last.record.mapId)}
            </small>
          </h2>
          <p>
            <b>{signed(last.record.coins)} {td("moedas")}</b>
          </p>
          <PlayerLines players={last.players} />
        </section>
      )}
      <section>
        <h2>
          {td("Mesas na temporada")} <small>{season.seasonId}</small>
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
                  {claimed ? i18nT("ut.resgatado2") : i18nT("ut.resgatar2")}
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
  const { t } = useI18n();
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
          ["Confrontos", `${totals.wins} V · ${totals.losses} D`],
          ["Aproveitamento", totals.games ? `${totals.winRate}%` : "—"],
          ["Sequência", `${totals.streak} (maior ${totals.bestStreak})`],
          ["Saldo recente", `${signed(totals.net)} moedas`],
        ]}
      />
      <ViewTabs
        label={i18nT("app.arena")}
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
          ? i18nT("ut.procurandoOServidorDaArena")
          : online
            ? i18nT("ut.arenaOnlineSeuQuintetoDefendeO")
            : link.mode === "SEM_CONTA"
              ? i18nT("ut.servidorNoArEntreParaAtacar")
              : td("Treino local contra os clubes da casa, sem ELO nem moedas.")}{" "}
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
            {club ? t("ut.entrarNaArena") : t("ut.completeOQuinteto")}
          </button>
        )}
        {link.mode === "LOCAL" && (
          <button onClick={reconnect}>{td("Conectar à Arena online")}</button>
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
      <h2>
        {i18nT("ut.adversariosDoSeuNivel")}{" "}
        <Tag>
          {online
            ? td("Vitória paga 2.200 moedas e ELO")
            : td("Grátis, sem prêmio")}
        </Tag>
      </h2>
      {!club && <p>{i18nT("ut.escaleUmJogadorPorFuncaoPara")}</p>}
      <div className="grid opponents">
        {list.map((o) => (
          <section key={o.id}>
            <small>{t("ut.nivelElo", { level: o.level, elo: o.elo, isCommunity: o.isCommunity && (" " + t("ut.clubeDaCasa")) })}</small>
            <h2>
              {o.clubName} <small>{o.clubTag}</small>
            </h2>
            <SquadStrip cards={o.squad.map(cardFromId).filter(c => !!c)} />
            <p>
              {num(o.avgOverall)} {td("OVR / química")} {o.csChemistry}
            </p>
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
          <section>
            <h2>{td("Últimos confrontos")}</h2>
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
          <h2>{i18nT("ut.rankingDaArena")}</h2>
          {link.ranking && !link.ranking.rows.length && (
            <p>{i18nT("ut.aindaSemClubesNoRankingA")}</p>
          )}
          {!link.ranking && (
            <>
              <p>
                {td("Ranking local dos clubes da casa. O ELO só muda em ataques online.")}
              </p>
              <ol>
                {U.houseArenaRanking(s).map((r) => (
                  <li key={r.id} className={r.isUser ? "mine" : ""}>
                    <b>#{r.position}</b>
                    <span className="who">
                      <b>{r.clubName}</b>
                      <small>{td("Nível")} {r.level}</small>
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
