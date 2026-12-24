import { td, t as i18nT, formatDecimal } from "../../i18n";
import { useState } from "react";
import type { MapId } from "../../types";
import * as U from "../../engine/ut/utEngine";
import type { VetoSides } from "../../engine/mapVeto";
import HouseVeto from "../HouseVeto";
import { Bar } from "../ui";
import { cardClubs, mapName, num, pct, type Run } from "./adapters";
import { CardPortrait } from "./Foil";
import { Countdown, SquadStrip, Stats, Tag } from "./UtParts";

function Numbers({ p }: { p: U.TotwFeature }) {
  return (
    <Stats
      items={[
        ["Rating", formatDecimal(p.rating, 2)],
        ["ADR", formatDecimal(p.adr, 1)],
        ["K/D", formatDecimal(p.kd, 2)],
        ["Impacto", formatDecimal(p.impact, 2)],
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
    [veto, openVeto] = useState<VetoSides | null>(null),
    week = U.weekOf(now),
    battle = U.totwBattle(week),
    { starters, bench } = U.totwShowcase(week),
    players = new Map(U.teamOfTheWeek(week).map((p) => [p.playerId, p])),
    paid = !!s.totwPaid?.includes(week),
    ready = !!U.toOnlineClub(s),
    owned = new Set(s.clubCards.map((c) => c.playerId)),
    mine = starters.filter((p) => owned.has(p.playerId)).length;
  function challenge(mapId: MapId) {
    const liveMatch = U.createSquadBattleMatch(s, battle.id, mapId);
    if (!liveMatch) return;
    set({ ...s, liveMatch });
    window.location.assign("#ut/partida");
  }
  return (
    <>
      {veto && <HouseVeto {...veto} close={() => openVeto(null)} onReady={challenge} />}
      <div className="weekly">
        <h2>
          {i18nT("ut.selecaoDaSemana")}{" "}
          <small>
            {week}{td(", troca em")} <Countdown to={U.nextWeekReset(now)} />
          </small>
        </h2>
        <p>
          {td("Quem está em chamas ganha +")}{U.FIRE_BOOST} {td("de overall em qualquer edição da carta, até a virada de segunda-feira.")}
        </p>
        <div className="flex utv2-quick">
          <button
            className="action"
            disabled={paid || !ready || !!s.liveMatch}
            onClick={() => openVeto(U.getBattleVetoSides(s, battle.id))}
          >
            {paid
              ? td("Desafio já jogado nesta semana")
              : s.liveMatch
                ? i18nT("ut.termineAPartidaAberta")
                : ready
                  ? td("Desafiar TOTW")
                  : i18nT("ut.completeOQuinteto")}
          </button>
          <a href="#ut/packs/promocao">{td("Ir para Packs TOTW")}</a>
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
                    ? i18nT("ut.noSeuClube")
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
          {td("Banco da semana")} <small>{td("Um reserva por função")}</small>
        </h2>
        <div className="utv2-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{i18nT("roster.jogador")}</th>
                <th scope="col">{i18nT("solo.funcao")}</th>
                <th scope="col">{td("OVR")}</th>
                <th scope="col">{i18nT("ut.rating")}</th>
                <th scope="col">{i18nT("roster.adr")}</th>
                <th scope="col">{td("K/D")}</th>
                <th scope="col">{td("Impacto")}</th>
                <th scope="col">{td("Melhor mapa")}</th>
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
                  <td>{formatDecimal(p.rating, 2)}</td>
                  <td>{formatDecimal(p.adr, 1)}</td>
                  <td>{formatDecimal(p.kd, 2)}</td>
                  <td>{formatDecimal(p.impact, 2)}</td>
                  <td>{mapName(p.bestMap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {td("Números da semana dentro do jogo, sorteados a partir do histórico de cada um. O banco não ganha o bônus de chamas.")}
        </p>
      </section>
      <div className="split">
        <section>
          <h2>{i18nT("ut.desafioDaSemana")}</h2>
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
            {td("Os cinco juntos numa partida 3D. Estilo:")}{" "}
            {U.squadStyle(battle.squad).toLowerCase()}{td(". Paga uma vez por semana.")}
          </p>
          <button
            disabled={paid || !ready || !!s.liveMatch}
            onClick={() => openVeto(U.getBattleVetoSides(s, battle.id))}
          >
            {paid ? td("Já jogado") : i18nT("ut.enfrentarASelecao")}
          </button>
        </section>
        <section>
          <h2>{U.TOTW_PACK.name}</h2>
          <p>
            {U.TOTW_PACK.cards} {td("cartas por")} {num(U.TOTW_PACK.price)} {td("moedas,")}{" "}
            {pct(1 - (1 - U.totwPackOdds().totw) ** U.TOTW_PACK.cards)} {td("de sair ao menos um titular da Seleção.")}
          </p>
          <Bar
            label={td("Titulares no seu clube")}
            value={mine}
            max={5}
            text={`${mine}/5`}
          />
          <a className="action" href="#ut/packs/promocao">
            {td("Ver Packs TOTW")}
          </a>
        </section>
      </div>
    </>
  );
}
