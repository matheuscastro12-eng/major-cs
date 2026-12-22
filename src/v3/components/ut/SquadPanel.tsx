import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import { cardClubs, type Run } from "./adapters";
import Foil from "./Foil";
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
          a.nationality === b.nationality && "país " + a.nationality,
          a.realClubId === b.realClubId &&
            a.realClubId !== "free-agent" &&
            a.realClubName,
          shared.length > 0 && "falam " + shared.join(" e "),
          played > 0 && `${played} partidas juntos`,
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
export default function SquadPanel({ s, run }: { s: U.UtState; run: Run }) {
  const [week] = useState(() => U.weekOf(Date.now())),
    [shown, more] = useState(PAGE),
    squad = U.withFire(U.getActiveSquad(s), week),
    chem = U.getSquadChemistry(s),
    lineup = U.getLineupChemistry(s),
    cards = U.computeUtChemistry(squad),
    links = linksOf(squad, s.pairGames),
    ids = new Set(squad.map((c) => c.id)),
    bench = s.clubCards.filter((c) => !ids.has(c.id));
  return (
    <>
      <a className="weeklyLink" href="#ut/totw">
        <div>
          <small>Em chamas · +{U.FIRE_BOOST} OVR</small>
          <strong>Seleção da Semana ↗</strong>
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
      <h2 className="division">
        Quinteto <small>{squad.length} / 5 titulares</small>
      </h2>
      <div className="cards firstFive">
        {squad.map((c) => (
          <Foil key={c.id} c={c}>
            <div className="cardChem">
              <span>Química {cards.perPlayer[c.id] ?? 0}/6</span>
              <progress
                aria-label={"Química de " + c.nick}
                value={cards.perPlayer[c.id] ?? 0}
                max={6}
              />
            </div>
          </Foil>
        ))}
      </div>
      <div className="flex utv2-quick" role="group" aria-label="Ações rápidas">
        <button
          className="action"
          disabled={!!s.liveMatch}
          onClick={() => run(U.autoBuildSquad(s, "QUIMICA"))}
        >
          Montar melhor química
        </button>
        <button
          disabled={!!s.liveMatch}
          onClick={() => run(U.autoBuildSquad(s))}
        >
          Montar time mais forte
        </button>
        <a href="#ut/online">Jogar Rivals</a>
        <a href="#ut/packs">Abrir packs</a>
        <a href="#ut/mercado">Procurar no mercado</a>
      </div>
      {squad.length < 5 && (
        <p className="bad">Falta gente: escale um jogador por função.</p>
      )}
      <section>
        <h2 className="division">
          Química de lineup CS2{" "}
          <strong className="orange">{lineup.total}/100</strong>
        </h2>
        <div className="split">
          <div>
            <Bar
              label="Idioma / região"
              value={lineup.languageScore}
              max={40}
              text={lineup.languageScore + "/40"}
            />
            <Bar
              label="Funções sem sobreposição"
              value={lineup.roleBalanceScore}
              max={35}
              text={lineup.roleBalanceScore + "/35"}
            />
            <Bar
              label="Pool de mapas"
              value={lineup.mapPoolScore}
              max={25}
              text={lineup.mapPoolScore + "/25"}
            />
            <p>
              {["IGL", "AWP", "ENTRY", "LURKER", "ANCHOR"].map((role) => (
                <b
                  key={role}
                  className={
                    squad.filter((c) => c.role === role).length === 1
                      ? "good"
                      : "bad"
                  }
                >
                  {role} ×{squad.filter((c) => c.role === role).length}{" "}
                </b>
              ))}
            </p>
            {lineup.roleWarnings.map((w) => (
              <p key={w.message} className="bad">
                {w.message}
              </p>
            ))}
          </div>
          <div>
            <h3>Mapas em comum</h3>
            <p>
              {lineup.sharedMaps
                .map(
                  (m) => m.mapId.replace("de_", "") + " (" + m.players + "/5)",
                )
                .join(" · ") ||
                "Nenhum mapa forte para três ou mais titulares."}
            </p>
            {Object.entries({
              "Trade Kill": lineup.tradeKillBonus,
              "Flash Assist": lineup.flashAssistBonus,
              Clutch: lineup.clutchBonus,
            }).map(([name, v]) => (
              <div key={name} className="row line">
                {name}
                <b className="good">+{Number(v.toFixed(2))} p.p.</b>
              </div>
            ))}
          </div>
        </div>
      </section>
      <div className="split">
        <section>
          <h2>
            Entrosamento {chem.total}/{U.MAX_CS_CHEMISTRY}{" "}
            <small className="orange">+{chem.boost} OVR para cada um</small>
          </h2>
          <Bar
            label="Idioma das calls"
            value={chem.languageScore}
            max={12}
            text={`${chem.languageScore}/12`}
          />
          <Bar
            label="Funções"
            value={chem.roleScore}
            max={11}
            text={`${chem.roleScore}/11`}
          />
          <Bar
            label="Entrosamento"
            value={chem.synergyScore}
            max={10}
            text={`${chem.synergyScore}/10`}
          />
          <p>
            {chem.teamLanguage
              ? `O time se comunica em ${chem.teamLanguage}.`
              : "Ninguém fala o mesmo idioma."}
          </p>
          {chem.bonuses.map((n) => (
            <p key={n.code + n.message} className="good">
              +{n.points} {n.message}
            </p>
          ))}
          {chem.penalties.map((n) => (
            <p key={n.code + n.message} className="bad">
              {n.points} {n.message}
            </p>
          ))}
          <label>
            Coach
            <select
              value={s.coachId ?? ""}
              onChange={(e) => run(U.setCoach(s, e.target.value || null))}
            >
              <option value="">Sem coach</option>
              {U.UT_COACHES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nick} ({c.languages.join(", ")})
                </option>
              ))}
            </select>
          </label>
        </section>
        <section>
          <h2>
            Elos do quinteto <small>{links.length}</small>
          </h2>
          {!links.length && (
            <p>Nenhum elo. Procure compatriotas ou colegas de clube.</p>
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
          <p>
            Química de carta, usada nos DMEs: {cards.total}/{U.MAX_CHEMISTRY}.
          </p>
        </section>
      </div>
      <h2>
        Reservas <small>{bench.length}</small>
      </h2>
      <div className="cards">
        {bench.slice(0, shown).map((c) => (
          <div key={c.id} className="sticked">
            <Foil c={c} />
            <button onClick={() => run(U.setSquadCard(s, c.role, c.id))}>
              Escalar {c.role}
            </button>
            {!c.untradeable && (
              <button onClick={() => run(U.quickSellCards(s, [c.id]))}>
                Vender por {c.quickSellCoins.toLocaleString("pt-BR")}
              </button>
            )}
          </div>
        ))}
      </div>
      {bench.length > shown && (
        <button onClick={() => more(shown + PAGE)}>Mostrar mais</button>
      )}
    </>
  );
}
