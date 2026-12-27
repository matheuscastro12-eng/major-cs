import { useI18n, t, td, tk } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
import { once } from "./deal/press";
import { keys } from "./fmText";
import { decimal, moneyK } from "./fmWeek";
import { tenths } from "./prepText";
const roles = {
  ASSISTENTE_TATICO: tk("staff.coachAssistente"),
  ANALISTA_DEMO: tk("staff.analista"),
  PSICOLOGO: tk("staff.psicologo"),
  OLHEIRO_CHEFE: tk("staff.olheiroChefe"),
};
const ATTR = {
  tatica: "staff.attr.tatica", analise: "staff.attr.analise", psicologia: "staff.attr.psicologia", scouting: "staff.attr.scouting",
} as const;
const stats = (a: ReturnType<typeof F.getStaffAttributes>) => (
  <div className="dline">
    {keys(ATTR).map((k) => (
      <small key={k}>
        {t(ATTR[k])} <b>{a[k]}</b>
      </small>
    ))}
  </div>
);
/** O número que cada cargo move, para ver o que o próximo nível dá. */
const METER: Record<F.StaffRole, (s: F.FmCareerState) => string> = {
  ASSISTENTE_TATICO: (s) => `${decimal(F.trainingOdds(s) * 100, 1)}%`,
  ANALISTA_DEMO: (s) => tenths(F.analystEdge(s)),
  PSICOLOGO: (s) => tenths(-F.weeklyCare(s)),
  OLHEIRO_CHEFE: (s) => `+${F.weeklyScoutGain(s, "JOGADOR")}%`,
};
/** Mandar embora em dois passos: primeiro a conta, depois o botão. */
function Dismiss({ s, label, salaryK, costK = 0, onGo }: { s: F.FmCareerState; label: string; salaryK: number; costK?: number; onGo: () => void }) {
  const { t } = useI18n();
  const left = F.getUserClub(s).balanceK - costK,
    cost = moneyK(costK);
  return (
    <details>
      <summary>{label}</summary>
      <p>{costK ? t("staff.demitirCusto", { cost, salary: moneyK(salaryK) }) : t("staff.demitirSemCusto", { salary: moneyK(salaryK) })}</p>
      {costK > 0 && left < 0 && <p className="bad">{t("staff.demitirVermelho", { balance: moneyK(left), value: F.DEBT_MONTH })}</p>}
      <button onClick={onGo}>{costK ? t("staff.demitirPor", { cost }) : label}</button>
    </details>
  );
}
/** Quem trabalha com o time: a condição do elenco, os cargos, o mercado e os ex-jogadores. */
export default function StaffSchedulePanel({ s, set }: Props) {
  const { t } = useI18n(),
    team = F.getUserClub(s);
  return (
    <div className="depth">
      <h1>{t("career.comissaoEAgenda")}</h1>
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
              top = level >= F.MAX_STAFF_LEVEL,
              short = Math.ceil(cost - team.balanceK),
              raise = F.withNextLevel(s, k).staff.find((x) => x.role === k)!.salaryK - (m?.salaryK ?? 0);
            return (
              <div key={k} className="crew">
                <div>
                  <small>{td(roles[k])}{m && ` · ${t("demo.kPorMes", { salaryK: moneyK(m.salaryK) })}`}</small>
                  <b>{m ? m.name : t("staff.vagaAberta")}</b>
                  <span className="crew-level" role="img" aria-label={t("staff.level", { level, max: F.MAX_STAFF_LEVEL })}>
                    {Array.from({ length: F.MAX_STAFF_LEVEL }, (_, i) => <i key={i} data-on={i < level || undefined} />)}
                  </span>
                </div>
                <p>{td(F.STAFF_CATALOG[k].effect)}</p>
                <small className="fm-note">{t(`staff.meter.${k}`)}: {METER[k](s)}{!top && ` → ${METER[k](F.withNextLevel(s, k))}`}</small>
                <div className="dline">
                  {/* Contratado, o botão vira Subir de nível no mesmo lugar: o segundo clique do gesto pagaria outra vez. */}
                  <button disabled={top || short > 0} aria-describedby={top ? undefined : `staff-${k}`} {...once(() => set(F.hireOrUpgradeStaff(s, k)))}>
                    {top ? t("demo.nivelMaximo") : short > 0 ? t("demo.faltamK", { cost: moneyK(short) }) : m ? t("demo.subirDeNivel") : t("demo.contratar")}
                  </button>
                  {!top && <span id={`staff-${k}`}>{t("staff.custo", { cost: moneyK(cost), salary: moneyK(raise) })}</span>}
                </div>
                {m && <Dismiss s={s} label={t("staff.demitir")} salaryK={m.salaryK} costK={F.staffSeveranceK(s, k)} onGo={() => set(F.fireStaffMember(s, k))} />}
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
                <span>{t("staff.level", { level: c.level, max: F.MAX_STAFF_LEVEL })} · {t("demo.kPorMes", { salaryK: moneyK(c.salaryK) })}</span>
              </div>
              {stats(c.attributes)}
              <button disabled={F.hireStaffCandidate(s, c.id) === s} {...once(() => set(F.hireStaffCandidate(s, c.id)))}>
                {s.staff.some((m) => m.role === c.role) ? t("staff.cargoOcupado") : team.balanceK < c.signingFeeK ? t("demo.faltamK", { cost: moneyK(Math.ceil(c.signingFeeK - team.balanceK)) }) : t("demo.contratarPorK", { cost: moneyK(c.signingFeeK) })}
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
                        <span>{t("demo.kPorMes", { salaryK: moneyK(m.salaryK) })}</span>
                      </div>
                      {hired ? (
                        <Dismiss s={s} label={t("demo.encerrarContrato")} salaryK={m.salaryK} onGo={() => set(F.dismissLegacyStaff(s, m.id))} />
                      ) : (
                        <button disabled={team.balanceK < cost} {...once(() => set(F.hireLegacyStaff(s, m.id)))}>
                          {team.balanceK < cost ? t("demo.faltamK", { cost: moneyK(Math.ceil(cost - team.balanceK)) }) : t("demo.contratarPorK", { cost: moneyK(cost) })}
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
