import { useState } from "react";
import type { Props } from "../RoadToMajorV3";
import { MAP_IDS } from "../data/maps";
import * as E from "../engine/simulation";
import { Icon, ClubCrest } from "./CsIcons";
export default function HubScreen({ s, set }: Props) {
  const [filter, F] = useState("Todos"),
    [rank, R] = useState(false);
  const a = s.userClub,
    b = E.getNextOpponent(s),
    v = s.veto,
    e = s.economy,
    o = s.incomingOffer;
  const map =
    s.liveMatch?.mapId ??
    (v.pickedMaps.includes(s.selectedMapId)
      ? s.selectedMapId
      : (v.pickedMaps[0] ??
        (v.available.includes(s.selectedMapId)
          ? s.selectedMapId
          : v.available[0])));
  const prob = E.computeMapAdvantage(a, b, map).winProbability;
  const wins = s.history.filter((x) => x.result === "V").length;
  return (
    <main>
      <section className="row circuit">
        {["VRS", "RMR", "MAJOR"].map((t) => (
          <strong key={t} className={s.stage === t ? "orange" : ""}>
            <Icon name={t} size={34} />
            {t}
          </strong>
        ))}
        <small>
          SEM {s.week} {s.stageWins}V / {s.stageLosses}D
        </small>
        <button onClick={() => R(!rank)}>VRS Top 6 {rank ? "−" : "+"}</button>
        {rank && (
          <section className="ranking">
            {[a, ...s.rivalClubs]
              .sort((a, b) => a.vrsRank - b.vrsRank)
              .slice(0, 6)
              .map((c) => (
                <div className="row" key={c.id}>
                  <ClubCrest club={c} />#{c.vrsRank} {c.name}
                  <b>{c.vrsPoints}</b>
                </div>
              ))}
          </section>
        )}
        {["Caixa", "Folha", "Patrocínio", "Premiação"].map((t, i) => (
          <div key={t}>
            <small>
              <Icon name={i === 3 ? "MAJOR" : t} /> {t}
            </small>
            <strong>
              $
              {
                [
                  e.balanceK,
                  e.monthlyPayrollK,
                  e.sponsorIncomeK,
                  e.prizePoolWonK,
                ][i]
              }
              k
            </strong>
          </div>
        ))}
      </section>
      <div className="desk">
        <section className="match">
          <h2>
            Pré-jogo // {s.stage} <small>01 / {E.mapDisplayName(map)}</small>
          </h2>
          <div className="row duel">
            {[a, b].map((c, i) => (
              <div key={c.id} className={i ? "CT" : "TR"}>
                <ClubCrest club={c} size={105} />
                <div>
                  <small>
                    #{c.vrsRank} VRS / {c.region}
                  </small>
                  <strong>{c.name}</strong>
                  {c.form.map((f, i) => (
                    <b className={f} key={i}>
                      {f}
                    </b>
                  ))}
                </div>
              </div>
            ))}
            <strong>VS</strong>
          </div>
          <div className="row">
            <b className="TR">{prob}%</b>
            <small>PROBABILIDADE DE VITÓRIA</small>
            <b className="CT">{100 - prob}%</b>
          </div>
          <div className="odds">
            <div style={{ width: prob + "%" }} />
          </div>
          <h2>
            Veto de mapas{" "}
            <small>
              {v.completed
                ? "Selecione o mapa"
                : "Sua vez • " + E.currentVetoAction(v)}
            </small>
            <span>
              {(["BO1", "BO3"] as const).map((t) => (
                <button
                  disabled={!!s.liveMatch}
                  className={v.format === t ? "on" : ""}
                  key={t}
                  onClick={() => set(E.switchVetoFormat(s, t))}
                >
                  {t}
                </button>
              ))}
            </span>
          </h2>
          {MAP_IDS.map((id) => {
            const step = v.steps.find((x) => x.mapId === id);
            return (
              <button
                key={id}
                className={"map " + (map === id ? "selected" : "")}
                disabled={
                  !!s.liveMatch ||
                  step?.action === "BAN" ||
                  (!v.completed && !!step)
                }
                onClick={() =>
                  set(
                    v.completed
                      ? { ...s, selectedMapId: id }
                      : E.stepVeto(s, id),
                  )
                }
              >
                <Icon name={id} size={22} />
                <b>{E.mapDisplayName(id)}</b>
                <span className="TR">{a.mapWinrates[id]}%</span>
                <meter max={100} value={a.mapWinrates[id]} />
                <meter max={100} value={b.mapWinrates[id]} />
                <span className="CT">{b.mapWinrates[id]}%</span>
                <small className={step?.by}>
                  {step
                    ? step.action + " " + (step.by === "SYS" ? "" : step.by)
                    : E.currentVetoAction(v)}
                </small>
              </button>
            );
          })}
          <button
            className="cta wide"
            onClick={() => {
              if (!s.liveMatch)
                set({
                  ...s,
                  selectedMapId: map,
                  liveMatch: E.createLiveMatch(s, map, { startRound: 1 }),
                });
              location.hash = "partida";
            }}
          >
            {s.liveMatch ? "RETOMAR" : "INICIAR"} TRANSMISSÃO 3D →
          </button>
        </section>
        <aside>
          <section>
            <h2>
              Central do clube{" "}
              <small>
                <i /> FEED
              </small>
            </h2>
            <div className="row filters">
              {["Todos", "Mercado", "Olheiro", "Circuito", "Equipe"].map(
                (x) => (
                  <button
                    className={filter === x ? "on" : ""}
                    onClick={() => F(x)}
                    key={x}
                  >
                    {x !== "Todos" && (
                      <Icon name={x === "Circuito" ? "RMR" : x} />
                    )}{" "}
                    {x}
                  </button>
                ),
              )}
            </div>
            {o && ["Todos", "Mercado"].includes(filter) && (
              <article>
                <small>OFERTA RECEBIDA / {o.deadlineHours}H</small>
                <div className="row">
                  <strong>
                    {o.fromClub} → {o.playerNick} ${o.amountK}k
                  </strong>
                  <span>
                    <button
                      className="cta"
                      onClick={() => set(E.respondIncomingOffer(s, true))}
                    >
                      Aceitar
                    </button>
                    <button
                      onClick={() => set(E.respondIncomingOffer(s, false))}
                    >
                      Recusar
                    </button>
                  </span>
                </div>
              </article>
            )}
            <div className="news">
              {s.news
                .filter((n) => n.category === filter || filter === "Todos")
                .map((n) => (
                  <div key={n.id}>
                    <small>
                      <Icon
                        name={n.category === "Circuito" ? "RMR" : n.category}
                      />{" "}
                      {n.category} / {n.time}
                    </small>
                    <b>{n.title}</b>
                    {n.body}
                  </div>
                ))}
            </div>
          </section>
          <section>
            <h2>
              Treino semanal <small>FADIGA / MORAL</small>
            </h2>
            <div className="row train">
              {(["AIM", "TATICA", "UTILITARIO", "DESCANSO"] as const).map(
                (x, i) => (
                  <button
                    key={x}
                    disabled={!E.canTrainThisWeek(s)}
                    className={s.trainingFocus === x ? "on" : ""}
                    onClick={() => set(E.runWeeklyTraining(s, x))}
                  >
                    <Icon name={["AWP", "Tática", "he", "Descanso"][i]} />{" "}
                    {["Aim", "Tática", "Utilitário", "Descanso"][i]}
                    <small>
                      {["+12 / −1", "+8 / +2", "+9 / 0", "−25 / +6"][i]}
                    </small>
                  </button>
                ),
              )}
            </div>
          </section>
        </aside>
      </div>
      <footer>
        Temporada {wins}V / {s.history.length - wins}D Química{" "}
        {E.computeChemistry(s.roster).overall}% <a href="#elenco">Elenco →</a>
        <a href="#partida">Partida →</a>
      </footer>
    </main>
  );
}
