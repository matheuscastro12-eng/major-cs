import { useI18n, td, tk } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { keys, Meter, type Props } from "./Depth";
import { MAP_IDS } from "../../data/maps";
import { dayFull } from "./fmText";
import { mapName } from "./fmWeek";
import FmWorkPlan from "./FmWorkPlan";
const roles = {
  ASSISTENTE_TATICO: tk("staff.coachAssistente"),
  ANALISTA_DEMO: tk("staff.analista"),
  PSICOLOGO: tk("staff.psicologo"),
  OLHEIRO_CHEFE: tk("staff.olheiroChefe"),
};
const stats = (a: ReturnType<typeof F.getStaffAttributes>) => (
  <div className="dline">
    {keys(a).map((k) => (
      <small key={k}>
        {td(k)} <b>{a[k]}</b>
      </small>
    ))}
  </div>
);
export default function StaffSchedulePanel({ s, set, focusBlock = null }: Props & { focusBlock?: number | null }) {
  const { t } = useI18n();
  const w = F.getWeeklySchedule(s),
    rivals = s.clubs.filter((c) => F.canScrimAgainst(s, c.id).ok),
    team = F.getUserClub(s),
    { day } = F.getDiary(s),
    done = F.getDiary(s).weekTraining,
    mask = done?.weekAbs === F.absWeek(s) ? done.doneMask : 0,
    ran = (i: number) => (mask & (1 << i)) !== 0,
    // A agenda roda sozinha, um bloco por dia: aqui só se vê qual vem a seguir.
    next = F.canRunSchedule(s) ? w.blocks.findIndex((_, i) => i >= day && !ran(i)) : -1;
  return (
    <div className="depth">
      <h1>{t("career.comissaoEAgenda")}</h1>
      <FmWorkPlan s={s} set={set} />
      <section>
        <div className="drow">
          <h2>{t("staff.semana", { week: s.week, value: w.active ? t("staff.automatica") : t("staff.manual") })}</h2>
          <button
            disabled={w.active && mask > 0}
            onClick={() =>
              set(
                w.active
                  ? F.disableWeeklySchedule(s)
                  : F.setWeeklySchedule(s, w.blocks),
              )
            }
          >{w.active ? t("staff.agenda", { value: t("staff.desativar") }) : t("fm.staff.use")}</button>
        </div>
        {next >= 0 && (
          <p>{t("fm.staff.next", { day: dayFull(next), label: td(F.TRAINING_BLOCKS[w.blocks[next].kind].label) })}</p>
        )}
        {mask > 0 && <p>{t("fm.staff.locked")}</p>}
        {w.active && mask === 0 && !F.canRunSchedule(s) && (
          <p>{t("staff.treinoDaSemanaJaRealizado")}</p>
        )}
        {w.blocks.map((b, i) => (
          <div className="drow" key={i} data-decide={i === focusBlock || undefined}>
            <b>{[t("staff.seg"), t("staff.ter"), t("staff.qua"), t("staff.qui"), t("staff.sex")][i]}</b>
            <select
              aria-label={t("staff.bloco", { value: (i + 1) })}
              value={b.kind}
              disabled={ran(i)}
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
                  {td(F.TRAINING_BLOCKS[k].label)}
                </option>
              ))}
            </select>
            {(b.kind === "SCRIM" || b.kind === "UTILITARIO") && (
              <select
                aria-label={t("tactics.mapa")}
                value={b.mapId ?? s.selectedMapId}
                disabled={ran(i)}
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
                aria-label={t("staff.adversario")}
                value={b.opponentId ?? ""}
                disabled={ran(i)}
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
                <option disabled value="">{t("staff.escolherRival")}</option>
                {rivals.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <small>{ran(i) ? t("fm.staff.done") : td(F.TRAINING_BLOCKS[b.kind].effect)}</small>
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
          <h2>{t("staff.condicaoDoElenco")}</h2>
          {team.players.map((p) => {
            const c = F.getPlayerCondition(s, p);
            return (
              <div key={p.id}>
                <div className="drow">
                  <b>{p.nick}</b>
                  <strong
                    className={c.status !== "OK" || c.jetlag >= 40 ? "bad" : ""}
                  >
                    {td(c.status)} {c.jetlag >= 40 && t("staff.jetlagAlto")}
                  </strong>
                </div>
                <Meter
                  label={t("roster.fadiga")}
                  value={c.fatigue}
                  danger={c.fatigue >= 70}
                />
                <Meter
                  label={t("staff.burnout")}
                  value={c.burnoutRisk}
                  danger={c.burnoutRisk >= 60}
                />
                <Meter
                  label={t("staff.jetlag")}
                  value={c.jetlag}
                  danger={c.jetlag >= 40}
                />
              </div>
            );
          })}
        </section>
        <section>
          <h2>{t("staff.comissaoKEmCaixa", { balanceK: team.balanceK })}</h2>
          {stats(F.getStaffAttributes(s))}
          {keys(roles).map((k) => {
            const m = s.staff.find((x) => x.role === k);
            return (
              <div key={k} className="drow">
                {td(roles[k])}
                {m ? (
                  <>
                    <b>{t("staff.kMes", { name: m.name, salaryK: m.salaryK })}</b>
                    <button onClick={() => set(F.fireStaffMember(s, k))}>{t("staff.demitir")}</button>
                  </>
                ) : (
                  t("staff.vagaAberta")
                )}
              </div>
            );
          })}
          <h2>{t("staff.mercadoDeStaff")}</h2>
          {F.getStaffMarket(s).candidates.map((c) => (
            <div key={c.id}>
              <div className="drow">
                <b>{c.name}</b>{t("staff.kMes2", { roles: td(roles[c.role]), salaryK: c.salaryK })}<button
                  disabled={F.hireStaffCandidate(s, c.id) === s}
                  onClick={() => set(F.hireStaffCandidate(s, c.id))}
                >
                  {s.staff.some((m) => m.role === c.role) ? t("staff.cargoOcupado") : t("demo.contratar")}{" "}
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
