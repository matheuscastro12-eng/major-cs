import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubSignTotw, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { td, tk, useI18n, formatDecimal } from "../../i18n";
import { useState } from "react";
import type { MapId } from "../../types";
import * as U from "../../engine/ut/utEngine";
import { createUtCard } from "../../engine/ut/cards";
import type { VetoSides } from "../../engine/mapVeto";
import HouseVeto from "../HouseVeto";
import { go } from "../motion/screen";
import { Bar } from "../ui";
import { cardClubs, mapName, num, pct, roleName, type Run } from "./adapters";
import { CardPortrait } from "./Foil";
import MatchRead, { CardPoints } from "./MatchRead";
import { Countdown, Phrase, SquadStrip, Stats, Tag } from "./UtParts";

function Numbers({ p }: { p: U.TotwFeature }) {
  return (
    <Stats
      items={[
        [tk("ut.rating"), formatDecimal(p.rating, 2)],
        [tk("roster.adr"), formatDecimal(p.adr, 1)],
        ["K/D", formatDecimal(p.kd, 2)],
        [tk("ut.impact"), formatDecimal(p.impact, 2)],
      ]}
    />
  );
}

export default function TotwPanel({
  s,
  set,
  run,
  onSync,
}: {
  s: U.UtState;
  set: (s: U.UtState) => void;
  run: Run;
  onSync?: (club: ServerClubSnapshot) => void;
}) {
  const { t } = useI18n(),
    [now] = useState(() => Date.now()),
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
    go("#ut/partida", () => set({ ...s, liveMatch }));
  }
  return (
    <>
      {veto && <HouseVeto {...veto} close={() => openVeto(null)} onReady={challenge} />}
      <div className="weekly">
        <h2>
          {t("ut.selecaoDaSemana")}{" "}
          <small>
            <Phrase text={t("ut.totw.changes")} parts={{ week, time: <Countdown to={U.nextWeekReset(now)} /> }} />
          </small>
        </h2>
        <p>{t("ut.quemEstaEmChamasGanhaDe", { fireBoost: U.FIRE_BOOST })}</p>
        <div className="flex utv2-quick">
          <button
            className="action"
            disabled={paid || !ready || !!s.liveMatch}
            onClick={() => openVeto(U.getBattleVetoSides(s, battle.id))}
          >
            {paid
              ? t("ut.totw.done")
              : s.liveMatch
                ? t("ut.termineAPartidaAberta")
                : ready
                  ? t("ut.totw.challenge")
                  : t("ut.completeOQuinteto")}
          </button>
          <a href="#ut/packs/promocao">{t("ut.totw.toPacks")}</a>
        </div>
        <div className="cards firstFive">
          {starters.map((p) => {
            const player = players.get(p.playerId)!,
              has = owned.has(p.playerId),
              price = U.totwPrice(player);
            return (
              <article key={p.playerId} className="foil MVP fire">
                <CardPortrait
                  nick={p.nick}
                  club={cardClubs.get(p.playerId) ?? ""}
                  metric={p.overall}
                  role={p.role}
                />
                <Tag tone="hot">{td(p.badge)}</Tag>
                <p>
                  <b>{td(p.headline)}</b>
                </p>
                <Numbers p={p} />
                <p>
                  {td(player.reason)} {p.clubName}.
                </p>
                {!has && <CardPoints s={s} c={createUtCard(U.getUtTemplate(`base-${p.playerId}`)!, 1, "totw")} />}
                <button
                  disabled={has || s.utCoins < price}
                  onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.signTotwPlayer(s, p.playerId, week), server: () => syncUtClubSignTotw(p.playerId, week) })}
                >
                  {has
                    ? t("ut.noSeuClube")
                    : s.utCoins < price
                      ? t("ut.faltam", { price: num(price - s.utCoins) })
                      : t("ut.contratarPor", { price: num(price) })}
                </button>
              </article>
            );
          })}
        </div>
      </div>
      <section>
        <h2>
          {t("data.ut.bancoDaSemana")} <small>{t("ut.totw.benchNote")}</small>
        </h2>
        <div className="utv2-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("roster.jogador")}</th>
                <th scope="col">{t("solo.funcao")}</th>
                <th scope="col">{t("ut.ovrLabel")}</th>
                <th scope="col">{t("ut.rating")}</th>
                <th scope="col">{t("roster.adr")}</th>
                <th scope="col">K/D</th>
                <th scope="col">{t("ut.impact")}</th>
                <th scope="col">{t("ut.totw.bestMap")}</th>
              </tr>
            </thead>
            <tbody>
              {bench.map((p) => (
                <tr key={p.playerId}>
                  <th scope="row">
                    {p.nick} <small>{p.clubName}</small>
                  </th>
                  <td>{roleName(p.role)}</td>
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
        <p>{t("ut.totw.numbers")}</p>
      </section>
      <div className="split">
        <section>
          <h2>{t("ut.desafioDaSemana")}</h2>
          <SquadStrip cards={battle.squad} />
          <Stats
            items={[
              [tk("ut.ovrLabel"), battle.avgOverall],
              [tk("career.quimica"), battle.chemistry],
              [tk("ut.prize"), t("ut.coins", { n: num(battle.rewardCoins) })],
              [tk("ut.divisao"), t("ut.points", { n: `+${battle.rewardPoints}` })],
            ]}
          />
          <p>{t("ut.totw.five")}</p>
          {!paid && <MatchRead s={s} run={run} rival={U.battleRival(battle)} wide />}
          <button
            disabled={paid || !ready || !!s.liveMatch}
            onClick={() => openVeto(U.getBattleVetoSides(s, battle.id))}
          >
            {paid ? t("ut.totw.played") : t("ut.enfrentarASelecao")}
          </button>
        </section>
        <section>
          <h2>{td(U.TOTW_PACK.name)}</h2>
          <p>{t("ut.totw.packOdds", { n: U.TOTW_PACK.cards, price: num(U.TOTW_PACK.price), pct: pct(1 - (1 - U.totwPackOdds(s, now).totw) ** U.TOTW_PACK.cards) })}</p>
          <Bar
            label={t("ut.totw.owned")}
            value={mine}
            max={5}
            text={`${mine}/5`}
          />
          <a className="action" href="#ut/packs/promocao">
            {t("ut.totw.seePacks")}
          </a>
        </section>
      </div>
    </>
  );
}
