import { useI18n, t, td, tk } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { keys, Meter, type Props } from "./Depth";
import { MAP_IDS } from "../../data/maps";
import { dayFull, dayShort } from "./fmText";
import { mapName, moneyK } from "./fmWeek";
import FmWorkPlan from "./FmWorkPlan";
const roles = {
  ASSISTENTE_TATICO: tk("staff.coachAssistente"),
  ANALISTA_DEMO: tk("staff.analista"),
  PSICOLOGO: tk("staff.psicologo"),
  OLHEIRO_CHEFE: tk("staff.olheiroChefe"),
};
const ATTR = {
  tatica: "staff.attr.tatica", analise: "staff.attr.analise", psicologia: "staff.attr.psicologia", scouting: "staff.attr.scouting", disciplina: "staff.attr.disciplina",
} as const;
const stats = (a: ReturnType<typeof F.getStaffAttributes>) => (
  <div className="dline">
    {keys(a).map((k) => (
      <small key={k}>
        {t(ATTR[k])} <b>{a[k]}</b>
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
    mask = F.trainedDays(s),
    ran = (i: number) => (mask & (1 << i)) !== 0,
    // A agenda roda sozinha, um bloco por dia: aqui só se vê qual vem a seguir.
    next = F.canRunSchedule(s) ? w.blocks.findIndex((_, i) => i >= day && !ran(i)) : -1,
    scrims = F.getDepth(s).scrims.slice(0, 3),
    put = (i: number, block: F.TrainingBlock) => set(F.setTrainingBlock(s, i, block));
  return (
    <div className="depth">
      <h1>{t("career.comissaoEAgenda")}</h1>
      <FmWorkPlan s={s} set={set} />
      <section className="agenda">
        <h2>{t("staff.semana", { week: s.week })}{" "}<small>{t("training.repeats")}</small></h2>
        <p>
          {next >= 0 ? t("fm.staff.next", { day: dayFull(next), label: td(F.TRAINING_BLOCKS[w.blocks[next].kind].label) }) : t("training.done")}
        </p>
        <ol>
          {w.blocks.map((b, i) => (
            <li key={i} data-done={ran(i) || undefined} data-now={i === next || undefined} data-decide={i === focusBlock || undefined}>
              <b>{dayShort(i)}</b>
              <select
                aria-label={t("staff.bloco", { value: i + 1 })}
                value={b.kind}
                disabled={ran(i)}
                onChange={(e) => put(i, { kind: e.target.value as typeof b.kind })}
              >
                {keys(F.TRAINING_BLOCKS).map((k) => (
                  <option key={k} value={k}>
                    {td(F.TRAINING_BLOCKS[k].label)}
                  </option>
                ))}
              </select>
              <div>
                {(b.kind === "SCRIM" || b.kind === "UTILITARIO") && (
                  <select
                    aria-label={t("tactics.mapa")}
                    value={b.mapId ?? s.selectedMapId}
                    disabled={ran(i)}
                    onChange={(e) => put(i, { ...b, mapId: e.target.value as typeof s.selectedMapId })}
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
                    onChange={(e) => put(i, { kind: "SCRIM", mapId: b.mapId, ...(e.target.value && { opponentId: e.target.value }) })}
                  >
                    <option value="">{t("training.internal")}</option>
                    {rivals.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                {(b.kind === "AIM_DM" || b.kind === "UTILITARIO") && (
                  <select
                    aria-label={t("roster.jogador")}
                    value={b.playerId ?? ""}
                    disabled={ran(i)}
                    onChange={(e) => put(i, { kind: b.kind, mapId: b.mapId, ...(e.target.value && { playerId: e.target.value }) })}
                  >
                    <option value="">{t("training.everyone")}</option>
                    {team.players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {t("training.focusOn", { nick: p.nick })}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <span>{ran(i) ? t("fm.staff.done") : td(F.TRAINING_BLOCKS[b.kind].effect)}</span>
            </li>
          ))}
        </ol>
        {scrims.length > 0 && (
          <p>
            {scrims.map((x) => `${x.opponentName} · ${mapName(x.mapId)} · ${x.roundsUser}–${x.roundsOpponent}`).join(" / ")}
          </p>
        )}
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
          <h2>{t("staff.comissaoKEmCaixa", { balance: moneyK(team.balanceK) })}</h2>
          {keys(roles).map((k) => {
            const m = s.staff.find((x) => x.role === k),
              level = m?.level ?? 0,
              cost = F.staffCostK(level + 1),
              top = level >= F.MAX_STAFF_LEVEL;
            return (
              <div key={k} className="crew">
                <div>
                  <small>{td(roles[k])}</small>
                  <b>{m ? m.name : t("staff.vagaAberta")}</b>
                  <span className="crew-level" role="img" aria-label={t("staff.level", { level, max: F.MAX_STAFF_LEVEL })}>
                    {Array.from({ length: F.MAX_STAFF_LEVEL }, (_, i) => <i key={i} data-on={i < level || undefined} />)}
                  </span>
                </div>
                <p>{td(F.STAFF_CATALOG[k].effect)}</p>
                <div className="dline">
                  <button disabled={top || team.balanceK < cost} onClick={() => set(F.hireOrUpgradeStaff(s, k))}>
                    {top ? t("demo.nivelMaximo") : team.balanceK < cost ? t("demo.faltamK", { cost: Math.ceil(cost - team.balanceK) }) : t("demo.porK", { value: m ? t("demo.subirDeNivel") : t("demo.contratar"), cost })}
                  </button>
                  {m && <button onClick={() => set(F.fireStaffMember(s, k))}>{t("staff.demitir")}</button>}
                  {m && <span>{t("demo.kPorMes", { salaryK: m.salaryK })}</span>}
                </div>
              </div>
            );
          })}
        </section>
      </div>
      <section>
        <h2>{t("staff.mercadoDeStaff")}</h2>
        <div className="crew-market">
          {F.getStaffMarket(s).candidates.map((c) => (
            <div key={c.id} className="crew">
              <div>
                <small>{td(roles[c.role])}</small>
                <b>{c.name}</b>
                <span>{t("demo.kPorMes", { salaryK: c.salaryK })}</span>
              </div>
              {stats(c.attributes)}
              <button disabled={F.hireStaffCandidate(s, c.id) === s} onClick={() => set(F.hireStaffCandidate(s, c.id))}>
                {s.staff.some((m) => m.role === c.role) ? t("staff.cargoOcupado") : t("demo.contratarPorK", { cost: c.signingFeeK })}
              </button>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h2>{t("demo.exJogadoresNaComissao")}</h2>
        <div className="dgrid">
          {keys(F.LEGACY_CATALOG).map((role) => {
            const hired = s.legacy.hired.find((m) => m.role === role);
            return (
              <div key={role}>
                <h3>{td(F.LEGACY_CATALOG[role].label)}</h3>
                <p>{td(F.LEGACY_CATALOG[role].effect)}</p>
                {(hired ? [hired] : s.legacy.pool.filter((m) => m.role === role)).map((m) => {
                  const cost = F.legacyHireCostK(m);
                  return (
                    <div className="crew" key={m.id}>
                      <div>
                        <small>{t("demo.exNivel", { nationality: m.nationality, formerClub: m.formerClub, level: m.level, alumni: m.alumni && (" " + t("demo.prataDaCasa")) })}</small>
                        <b>{m.nick}</b>
                        <span>{t("demo.kPorMes", { salaryK: m.salaryK })}</span>
                      </div>
                      {hired ? (
                        <button onClick={() => set(F.dismissLegacyStaff(s, m.id))}>{t("demo.encerrarContrato")}</button>
                      ) : (
                        <button disabled={team.balanceK < cost} onClick={() => set(F.hireLegacyStaff(s, m.id))}>
                          {team.balanceK < cost ? t("demo.faltamK", { cost: Math.ceil(cost - team.balanceK) }) : t("demo.contratarPorK", { cost })}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
