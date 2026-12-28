import { useI18n, t, td, formatNumber } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { syncUtClubQuickSell, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { runAuthoritativeAction } from "./serverAction";
import { Bar } from "../ui";
import { cardClubs, roleName, ROLES, signed, type Run } from "./adapters";
import { CardPoints, CoachList } from "./MatchRead";
import OwnCard from "./OwnCard";
import Portrait from "../PlayerJerseyPortrait";
const PAGE = 20;
/** O que liga duas cartas: país, clube, idioma e tempo de casa. */
function linksOf(squad: U.UtCard[], games: Record<string, number> = {}) {
  return squad.flatMap((a, i) =>
    squad.slice(i + 1).flatMap((b) => {
      const shared = U.languagesOf(a).filter((l) =>
          U.languagesOf(b).includes(l),
        ),
        played = games[U.pairKey(a.playerId, b.playerId)] ?? 0,
        why = [
          a.nationality === b.nationality && t("ut.pais", { nationality: a.nationality }),
          a.realClubId === b.realClubId &&
            a.realClubId !== "free-agent" &&
            a.realClubName,
          shared.length > 0 && t("ut.falam", { languages: shared.map((l) => td(l)).join(", ") }),
          played > 0 && t("ut.partidasJuntos", { played }),
        ].filter((x) => typeof x === "string");
      return why.length
        ? [
            {
              id: a.id + b.id,
              pair: `${a.nick} + ${b.nick}`,
              why,
              strong: why.length > 1,
            },
          ]
        : [];
    }),
  );
}
export default function SquadPanel({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (snap: ServerClubSnapshot) => void }) {
  const { t } = useI18n();
  const [week] = useState(() => U.weekOf(Date.now())),
    [shown, more] = useState(PAGE),
    squad = U.withFire(U.getActiveSquad(s), week),
    chem = U.getSquadChemistry(s),
    closer = U.getNextSynergy(s),
    lineup = U.getLineupChemistry(s),
    cards = U.computeUtChemistry(squad),
    links = linksOf(squad, s.pairGames),
    ids = new Set(squad.map((c) => c.id)),
    bench = U.withFire(s.clubCards.filter((c) => !ids.has(c.id)), week);
  return (
    <>
      <a className="weeklyLink" href="#ut/totw">
        <div>
          <small>{t("ut.emChamasOvr", { fireBoost: U.FIRE_BOOST })}</small>
          <strong>{t("ut.selecaoDaSemana2")}</strong>
        </div>
        <div className="stars">
          {U.teamOfTheWeek(week).map((p) => (
            <Portrait
              ut
              key={p.playerId}
              nick={p.nick}
              displayClubId={cardClubs.get(p.playerId) ?? ""}
            />
          ))}
        </div>
      </a>
      <h2 className="division">{t("career.quinteto")}{" "}<small>{t("ut.5Titulares", { count: squad.length })}</small>
      </h2>
      <div className="cards firstFive">
        {squad.map((c) => (
          <OwnCard key={c.id} c={c}>
            <div className="cardChem">
              <span>{t("ut.quimica6", { perPlayer: cards.perPlayer[c.id] ?? 0 })}</span>
              <progress
                aria-label={t("ut.quimicaDe", { nick: c.nick })}
                value={cards.perPlayer[c.id] ?? 0}
                max={6}
              />
            </div>
          </OwnCard>
        ))}
      </div>
      <div className="flex utv2-quick" role="group" aria-label={t("ut.squad.quick")}>
        <button
          className="action"
          disabled={!!s.liveMatch}
          onClick={() => run(U.autoBuildSquad(s, "QUIMICA"))}
        >
          {t("ut.squad.bestChem")}
        </button>
        <button
          disabled={!!s.liveMatch}
          onClick={() => run(U.autoBuildSquad(s))}
        >
          {t("ut.squad.strongest")}
        </button>
        <a href="#ut/online">{t("ut.hist.play")}</a>
        <a href="#ut/packs">{t("ut.openPacks")}</a>
        <a href="#ut/mercado">{t("ut.squad.market")}</a>
      </div>
      {squad.length < 5 && (
        <p className="bad">{t("ut.faltaGenteEscaleUmJogadorPor")}</p>
      )}
      <CoachList s={s} run={run} />
      <section>
        <h2 className="division">{t("ut.quimicaDeLineupCs2")}{" "}<strong className="orange">{lineup.total}/100</strong>
        </h2>
        <div className="split">
          <div>
            <Bar
              label={t("ut.idiomaRegiao")}
              value={lineup.languageScore}
              max={40}
              text={lineup.languageScore + "/40"}
            />
            <Bar
              label={t("ut.funcoesSemSobreposicao")}
              value={lineup.roleBalanceScore}
              max={35}
              text={lineup.roleBalanceScore + "/35"}
            />
            <Bar
              label={t("ut.poolDeMapas")}
              value={lineup.mapPoolScore}
              max={25}
              text={lineup.mapPoolScore + "/25"}
            />
            <p>
              {ROLES.map((role) => (
                <b
                  key={role}
                  className={
                    squad.filter((c) => c.role === role).length === 1
                      ? "good"
                      : "bad"
                  }
                >
                  {roleName(role)} {td("×")}{squad.filter((c) => c.role === role).length}{" "}
                </b>
              ))}
            </p>
            {lineup.roleWarnings.map((w) => (
              <p key={w.message} className="bad">
                {td(w.message)}
              </p>
            ))}
          </div>
          <div>
            <h3>{t("ut.mapasEmComum")}</h3>
            <p>
              {lineup.sharedMaps
                .map(
                  (m) => m.mapId.replace("de_", "") + " (" + m.players + "/5)",
                )
                .join(" · ") || t("ut.nenhumMapaForteParaTresOu")}
            </p>
            {Object.entries({
              "Trade Kill": lineup.tradeKillBonus,
              "Flash Assist": lineup.flashAssistBonus,
              Clutch: lineup.clutchBonus,
            }).map(([name, v]) => (
              <div key={name} className="row line">
                {name}
                <b className="good">{t("ut.squad.pp", { n: formatNumber(v, { maximumFractionDigits: 2 }) })}</b>
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className="split">
        <section>
          <h2>{t("ut.entrosamento", { total: chem.total, maxCsChemistry: U.MAX_CS_CHEMISTRY })}{" "}<small className="orange">{t("ut.card.grown", { points: signed(U.evenPoints(chem.boost)) })}</small>
          </h2>
          <Bar
            label={t("ut.idiomaDasCalls")}
            value={chem.languageScore}
            max={12}
            text={`${chem.languageScore}/12`}
          />
          <Bar
            label={t("demo.funcoes")}
            value={chem.roleScore}
            max={11}
            text={`${chem.roleScore}/11`}
          />
          <Bar
            label={t("ut.entrosamento2")}
            value={chem.synergyScore}
            max={10}
            text={`${chem.synergyScore}/10`}
          />
          {squad.length === 5 && (
            <p>{closer ? t("ut.receipt.closer", { games: closer.games, score: closer.score }) : t("ut.receipt.close")}</p>
          )}
          <p>
            {chem.teamLanguage ? t("ut.oTimeSeComunicaEm", { teamLanguage: td(chem.teamLanguage) }) : t("ut.ninguemFalaOMesmoIdioma")}
          </p>
          {chem.bonuses.map((n) => (
            <p key={n.code + n.message} className="good">
              +{n.points} {td(n.message)}
            </p>
          ))}
          {chem.penalties.map((n) => (
            <p key={n.code + n.message} className="bad">
              {n.points} {td(n.message)}
            </p>
          ))}
        </section>
        <section>
          <h2>{t("ut.elosDoQuinteto")}{" "}<small>{links.length}</small>
          </h2>
          {!links.length && (
            <p>{t("ut.nenhumEloProcureCompatriotasOuColegas")}</p>
          )}
          {links.map((l) => (
            <div
              className={"row line " + (l.strong ? "strongLink" : "")}
              key={l.id}
            >
              <b>{l.pair}</b>
              <small>{l.why.join(" / ")}</small>
            </div>
          ))}
          <p>{t("ut.quimicaDeCartaUsadaNosDmes", { total: cards.total, maxChemistry: U.MAX_CHEMISTRY })}</p>
        </section>
      </div>
      <h2>{t("ut.reservas")}{" "}<small>{bench.length}</small>
      </h2>
      <div className="cards">
        {bench.slice(0, shown).map((c) => (
          <div key={c.id} className="sticked">
            <OwnCard c={c} />
            <button onClick={() => run(U.setSquadCard(s, c.role, c.id))}>
              {t("ut.escalar", { role: roleName(c.role) })}
              <CardPoints s={s} c={c} />
            </button>
            {!c.untradeable && (
              <button onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.quickSellCards(s, [c.id]), server: () => syncUtClubQuickSell([c.id]) })}>{t("ut.venderPor", { quickSellCoins: formatNumber(c.quickSellCoins) })}</button>
            )}
          </div>
        ))}
      </div>
      {bench.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>
      )}
    </>
  );
}
