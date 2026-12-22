import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { CardPortrait } from "./Foil";
import { cardClubs, type Run } from "./adapters";
export default function TotwPanel({
  s,
  set,
  run,
}: {
  s: U.UtState;
  set: (s: U.UtState) => void;
  run: Run;
}) {
  const [week] = useState(() => U.weekOf(Date.now())),
    battle = U.totwBattle(week),
    paid = !!s.totwPaid?.includes(week),
    ready = !!U.toOnlineClub(s);
  return (
    <>
      <div className="weekly">
        <small>Ultimate Team / TOTW</small>
        <h2>
          Seleção da Semana <small>{week}</small>
        </h2>
        <p>
          Quem está em chamas ganha +{U.FIRE_BOOST} de overall em qualquer
          edição da carta, até a virada de segunda-feira.
        </p>
        <div className="cards firstFive">
          {U.teamOfTheWeek(week).map((p) => {
            const owned = s.clubCards.some((c) => c.playerId === p.playerId),
              price = U.totwPrice(p),
              club = cardClubs.get(p.playerId) ?? "";
            return (
              <div key={p.playerId} className="foil fire">
                <CardPortrait
                  nick={p.nick}
                  club={club}
                  metric={p.weeklyRating.toFixed(2)}
                  role={p.role}
                  weekly
                />
                {p.clubName}
                <p>{p.reason}</p>
                <button
                  disabled={owned || s.utCoins < price}
                  onClick={() => run(U.signTotwPlayer(s, p.playerId, week))}
                >
                  {owned
                    ? "No seu clube"
                    : s.utCoins < price
                      ? `Faltam ${(price - s.utCoins).toLocaleString("pt-BR")}`
                      : `Contratar por ${price.toLocaleString("pt-BR")}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <section>
        <h2>Desafio da semana</h2>
        <p>
          Enfrente os cinco juntos numa partida 3D. {battle.avgOverall} OVR,
          química {battle.chemistry}. Paga{" "}
          {battle.rewardCoins.toLocaleString("pt-BR")} moedas e{" "}
          {battle.rewardPoints} pontos, uma vez por semana.
        </p>
        <button
          className="action"
          disabled={paid || !ready || !!s.liveMatch}
          onClick={() => {
            const liveMatch = U.createSquadBattleMatch(s, battle.id);
            if (!liveMatch) return;
            set({ ...s, liveMatch });
            location.hash = "ut/partida";
          }}
        >
          {paid
            ? "Já jogado nesta semana"
            : s.liveMatch
              ? "Termine a partida aberta"
              : ready
                ? "Enfrentar a Seleção"
                : "Complete o quinteto"}
        </button>
      </section>
    </>
  );
}
