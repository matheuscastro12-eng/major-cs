import { useI18n, td, formatNumber } from "../../i18n";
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
  const { t } = useI18n();
  const [week] = useState(() => U.weekOf(Date.now())),
    battle = U.totwBattle(week),
    paid = !!s.totwPaid?.includes(week),
    ready = !!U.toOnlineClub(s);
  return (
    <>
      <div className="weekly">
        <small>{t("ut.ultimateTeamTotw")}</small>
        <h2>{t("ut.selecaoDaSemana")}{" "}<small>{week}</small>
        </h2>
        <p>{t("ut.quemEstaEmChamasGanhaDe", { fireBoost: U.FIRE_BOOST })}</p>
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
                <p>{td(p.reason)}</p>
                <button
                  disabled={owned || s.utCoins < price}
                  onClick={() => run(U.signTotwPlayer(s, p.playerId, week))}
                >
                  {owned ? t("ut.noSeuClube") : s.utCoins < price ? t("ut.faltam", { price: formatNumber(price - s.utCoins) }) : t("ut.contratarPor", { price: formatNumber(price) })}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <section>
        <h2>{t("ut.desafioDaSemana")}</h2>
        <p>{t("ut.enfrenteOsCincoJuntosNumaPartida", { avgOverall: battle.avgOverall, chemistry: battle.chemistry, rewardCoins: formatNumber(battle.rewardCoins), rewardPoints: battle.rewardPoints })}</p>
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
          {paid ? t("ut.jaJogadoNestaSemana") : s.liveMatch ? t("ut.termineAPartidaAberta") : ready ? t("ut.enfrentarASelecao") : t("ut.completeOQuinteto")}
        </button>
      </section>
    </>
  );
}
