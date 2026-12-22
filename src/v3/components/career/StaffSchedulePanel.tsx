import * as F from "../../engine/career/fmCareer";
import { keys, Meter, type Props } from "./Depth";
import { MAP_IDS } from "../../data/maps";
import { mapName } from "./fmWeek";
const roles = {
  ASSISTENTE_TATICO: "Coach assistente",
  ANALISTA_DEMO: "Analista",
  PSICOLOGO: "Psicólogo",
  OLHEIRO_CHEFE: "Olheiro chefe",
};
const stats = (a: ReturnType<typeof F.getStaffAttributes>) => (
  <div className="dline">
    {keys(a).map((k) => (
      <small key={k}>
        {k} <b>{a[k]}</b>
      </small>
    ))}
  </div>
);
export default function StaffSchedulePanel({ s, set }: Props) {
  const w = F.getWeeklySchedule(s),
    rivals = s.clubs.filter((c) => F.canScrimAgainst(s, c.id).ok),
    team = F.getUserClub(s);
  return (
    <div className="depth">
      <h1>Comissão e agenda</h1>
      <section>
        <div className="drow">
          <h2>
            Semana {s.week} · {w.active ? "Automática" : "Manual"}
          </h2>
          <button
            onClick={() =>
              set(
                w.active
                  ? F.disableWeeklySchedule(s)
                  : F.setWeeklySchedule(s, w.blocks),
              )
            }
          >
            {w.active ? "Desativar" : "Ativar"} agenda
          </button>
          <button
            className="action"
            disabled={!F.canRunSchedule(s)}
            onClick={() => set(F.runWeeklySchedule(s))}
          >
            Executar semana
          </button>
        </div>
        {w.active && !F.canRunSchedule(s) && (
          <p>Treino da semana já realizado.</p>
        )}
        {w.blocks.map((b, i) => (
          <div className="drow" key={i}>
            <b>{["Seg", "Ter", "Qua", "Qui", "Sex"][i]}</b>
            <select
              aria-label={"Bloco " + (i + 1)}
              value={b.kind}
              onChange={(e) =>
                set(
                  F.setTrainingBlock(s, i, {
                    kind: e.target.value as typeof b.kind,
                  }),
                )
              }
            >
              {keys(F.TRAINING_BLOCKS).map((k) => (
                <option key={k} value={k}>
                  {F.TRAINING_BLOCKS[k].label}
                </option>
              ))}
            </select>
            {(b.kind === "SCRIM" || b.kind === "UTILITARIO") && (
              <select
                aria-label="Mapa"
                value={b.mapId ?? s.selectedMapId}
                onChange={(e) =>
                  set(
                    F.setTrainingBlock(s, i, {
                      ...b,
                      mapId: e.target.value as typeof s.selectedMapId,
                    }),
                  )
                }
              >
                {MAP_IDS.map((m) => (
                  <option key={m} value={m}>
                    {mapName(m)}
                  </option>
                ))}
              </select>
            )}
            {b.kind === "SCRIM" && (
              <select
                aria-label="Adversário"
                value={b.opponentId ?? ""}
                onChange={(e) =>
                  set(
                    F.scheduleScrim(
                      s,
                      i,
                      e.target.value,
                      b.mapId ?? s.selectedMapId,
                    ),
                  )
                }
              >
                <option disabled value="">
                  Escolher rival
                </option>
                {rivals.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <small>{F.TRAINING_BLOCKS[b.kind].effect}</small>
          </div>
        ))}
        {F.getDepth(s)
          .scrims.slice(0, 3)
          .map((x) => (
            <small key={x.id}>
              {x.opponentName} · {mapName(x.mapId)} · {x.roundsUser}–
              {x.roundsOpponent}
            </small>
          ))}
      </section>
      <div className="dgrid">
        <section>
          <h2>Condição do elenco</h2>
          {team.players.map((p) => {
            const c = F.getPlayerCondition(s, p);
            return (
              <div key={p.id}>
                <div className="drow">
                  <b>{p.nick}</b>
                  <strong
                    className={c.status !== "OK" || c.jetlag >= 40 ? "bad" : ""}
                  >
                    {c.status} {c.jetlag >= 40 && "· Jetlag alto"}
                  </strong>
                </div>
                <Meter
                  label="Fadiga"
                  value={c.fatigue}
                  danger={c.fatigue >= 70}
                />
                <Meter
                  label="Burnout"
                  value={c.burnoutRisk}
                  danger={c.burnoutRisk >= 60}
                />
                <Meter
                  label="Jetlag"
                  value={c.jetlag}
                  danger={c.jetlag >= 40}
                />
              </div>
            );
          })}
        </section>
        <section>
          <h2>Comissão · ${team.balanceK}k em caixa</h2>
          {stats(F.getStaffAttributes(s))}
          {keys(roles).map((k) => {
            const m = s.staff.find((x) => x.role === k);
            return (
              <div key={k} className="drow">
                {roles[k]}
                {m ? (
                  <>
                    <b>
                      {m.name} · ${m.salaryK}k/mês
                    </b>
                    <button onClick={() => set(F.fireStaffMember(s, k))}>
                      Demitir
                    </button>
                  </>
                ) : (
                  "Vaga aberta"
                )}
              </div>
            );
          })}
          <h2>Mercado de staff</h2>
          {F.getStaffMarket(s).candidates.map((c) => (
            <div key={c.id}>
              <div className="drow">
                <b>{c.name}</b>
                {roles[c.role]} · ${c.salaryK}k/mês
                <button
                  disabled={F.hireStaffCandidate(s, c.id) === s}
                  onClick={() => set(F.hireStaffCandidate(s, c.id))}
                >
                  {s.staff.some((m) => m.role === c.role)
                    ? "Cargo ocupado"
                    : "Contratar"}{" "}
                  · ${c.signingFeeK}k
                </button>
              </div>
              {stats(c.attributes)}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
