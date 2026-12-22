import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import { cardClubs, mapName, num, pct, type Run } from "./adapters";
import { CardPortrait } from "./Foil";
import { Countdown, SquadStrip, Stats, Tag } from "./UtParts";

function Numbers({ p }: { p: U.TotwFeature }) {
  return (
    <Stats
      items={[
        ["Rating", p.rating.toFixed(2)],
        ["ADR", p.adr.toFixed(1)],
        ["K/D", p.kd.toFixed(2)],
        ["Impacto", p.impact.toFixed(2)],
      ]}
    />
  );
}

export default function TotwPanel({
  s,
  set,
  run,
}: {
  s: U.UtState;
  set: (s: U.UtState) => void;
  run: Run;
}) {
  const [now] = useState(() => Date.now()),
    week = U.weekOf(now),
    battle = U.totwBattle(week),
    { starters, bench } = U.totwShowcase(week),
    players = new Map(U.teamOfTheWeek(week).map((p) => [p.playerId, p])),
    paid = !!s.totwPaid?.includes(week),
    ready = !!U.toOnlineClub(s),
    owned = new Set(s.clubCards.map((c) => c.playerId)),
    mine = starters.filter((p) => owned.has(p.playerId)).length;
  function challenge() {
    const liveMatch = U.createSquadBattleMatch(s, battle.id);
    if (!liveMatch) return;
    set({ ...s, liveMatch });
    window.location.assign("#ut/partida");
  }
  return (
    <>
      <div className="weekly">
        <h2>
          Seleção da Semana{" "}
          <small>
            {week}, troca em <Countdown to={U.nextWeekReset(now)} />
          </small>
        </h2>
        <p>
          Quem está em chamas ganha +{U.FIRE_BOOST} de overall em qualquer
          edição da carta, até a virada de segunda-feira.
        </p>
        <div className="flex utv2-quick">
          <button
            className="action"
            disabled={paid || !ready || !!s.liveMatch}
            onClick={challenge}
          >
            {paid
              ? "Desafio já jogado nesta semana"
              : s.liveMatch
                ? "Termine a partida aberta"
                : ready
                  ? "Desafiar TOTW"
                  : "Complete o quinteto"}
          </button>
          <a href="#ut/packs/promocao">Ir para Packs TOTW</a>
        </div>
        <div className="cards firstFive">
          {starters.map((p) => {
            const player = players.get(p.playerId)!,
              has = owned.has(p.playerId),
              price = U.totwPrice(player);
            return (
              <article key={p.playerId} className="foil fire">
                <CardPortrait
                  nick={p.nick}
                  club={cardClubs.get(p.playerId) ?? ""}
                  metric={p.overall}
                  role={p.role}
                />
                <Tag tone="hot">{p.badge}</Tag>
                <p>
                  <b>{p.headline}</b>
                </p>
                <Numbers p={p} />
                <p>
                  {player.reason} {p.clubName}.
                </p>
                <button
                  disabled={has || s.utCoins < price}
                  onClick={() => run(U.signTotwPlayer(s, p.playerId, week))}
                >
                  {has
                    ? "No seu clube"
                    : s.utCoins < price
                      ? `Faltam ${num(price - s.utCoins)}`
                      : `Contratar por ${num(price)}`}
                </button>
              </article>
            );
          })}
        </div>
      </div>
      <section>
        <h2>
          Banco da semana <small>Um reserva por função</small>
        </h2>
        <div className="utv2-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Jogador</th>
                <th scope="col">Função</th>
                <th scope="col">OVR</th>
                <th scope="col">Rating</th>
                <th scope="col">ADR</th>
                <th scope="col">K/D</th>
                <th scope="col">Impacto</th>
                <th scope="col">Melhor mapa</th>
              </tr>
            </thead>
            <tbody>
              {bench.map((p) => (
                <tr key={p.playerId}>
                  <th scope="row">
                    {p.nick} <small>{p.clubName}</small>
                  </th>
                  <td>{p.role}</td>
                  <td>{p.overall}</td>
                  <td>{p.rating.toFixed(2)}</td>
                  <td>{p.adr.toFixed(1)}</td>
                  <td>{p.kd.toFixed(2)}</td>
                  <td>{p.impact.toFixed(2)}</td>
                  <td>{mapName(p.bestMap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Números da semana dentro do jogo, sorteados a partir do histórico
          de cada um. O banco não ganha o bônus de chamas.
        </p>
      </section>
      <div className="split">
        <section>
          <h2>Desafio da semana</h2>
          <SquadStrip cards={battle.squad} />
          <Stats
            items={[
              ["OVR", battle.avgOverall],
              ["Química", battle.chemistry],
              ["Prêmio", `${num(battle.rewardCoins)} moedas`],
              ["Divisão", `+${battle.rewardPoints} pontos`],
            ]}
          />
          <p>
            Os cinco juntos numa partida 3D. Estilo:{" "}
            {U.squadStyle(battle.squad).toLowerCase()}. Paga uma vez por semana.
          </p>
          <button
            disabled={paid || !ready || !!s.liveMatch}
            onClick={challenge}
          >
            {paid ? "Já jogado" : "Enfrentar a Seleção"}
          </button>
        </section>
        <section>
          <h2>{U.TOTW_PACK.name}</h2>
          <p>
            {U.TOTW_PACK.cards} cartas por {num(U.TOTW_PACK.price)} moedas,{" "}
            {pct(1 - (1 - U.totwPackOdds().totw) ** U.TOTW_PACK.cards)} de sair
            ao menos um titular da Seleção.
          </p>
          <Bar
            label="Titulares no seu clube"
            value={mine}
            max={5}
            text={`${mine}/5`}
          />
          <a className="action" href="#ut/packs/promocao">
            Ver Packs TOTW
          </a>
        </section>
      </div>
    </>
  );
}
