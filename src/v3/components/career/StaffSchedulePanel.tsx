import { useMemo, useState } from "react";
import { useI18n, t, td, tk } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
import { MAP_IDS } from "../../data/maps";
import { dayShort, gainText, keys } from "./fmText";
import { decimal, mapName, moneyK } from "./fmWeek";
import FmWorkPlan from "./FmWorkPlan";
import NumberShift from "../motion/NumberShift";
import RestWord from "./RestWord";
import { pp, weekPoints } from "./prepText";
import { FocusWeeks, WeekDrills, WeekWorth, WhoGrows } from "./WeekWorth";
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
/** O que um dia mudou, ou mudaria: o que rendeu na frente e a fadiga no fim. */
const Gains = ({ list }: { list: F.BlockGain[] }) =>
  list.length > 0 && (
    <span className="gains">
      {(list.length > 4 ? [...list.slice(0, 3), list[list.length - 1]] : list).map(gainText).map(({ name, value, bad }) => (
        <span key={name} data-bad={bad || undefined}>
          {name} <b>{value}</b>
        </span>
      ))}
    </span>
  );
const KINDS = keys(F.TRAINING_BLOCKS);
/** Chance de subir um ponto nesta semana com estes treinos, em porcentagem inteira. */
const odds = (s: F.FmCareerState, p: Parameters<typeof F.growthOdds>[1], blocks: F.TrainingBlock[]) => `${decimal(F.growthOdds(s, p, blocks).chance * 100, 0)}%`;
/** O número que cada cargo move, para ver o que o próximo nível dá. */
const METER: Record<F.StaffRole, (s: F.FmCareerState) => string> = {
  ASSISTENTE_TATICO: (s) => `${decimal(F.trainingOdds(s) * 100, 1)}%`,
  ANALISTA_DEMO: (s) => pp(F.analystEdge(s)),
  PSICOLOGO: (s) => `−${decimal(F.weeklyCare(s), 1)}`,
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
    gains = F.trainingGains(s),
    duty = F.restDuty(s),
    owed = duty && !duty.next ? duty.swap : [],
    preview = useMemo(() => F.getWeeklySchedule(s).blocks.map((_, i) => F.previewGains(s, i as F.FmWorkday)), [s]),
    worth = F.weekWorth(s),
    answer = worth?.theirs.ask && F.TOPIC_BLOCK[worth.theirs.ask],
    // Os treinos da semana com este no dia i: é o que decide quem sobe.
    weekWith = (i: number, block: F.TrainingBlock) => F.weekBlocks(s).map((d) => (d.day === i ? block : d.block)),
    pointsOf = (i: number) => worth?.days.find((d) => d.day === i)?.points ?? 0,
    // Na sessão individual interessa quem treina: quanto ela puxa, com e sem.
    solo = (i: number, b: F.TrainingBlock) => {
      const p = b.playerId && team.players.find((x) => x.id === b.playerId);
      return p && t("training.focusShare", {
        nick: p.nick, odds: odds(s, p, weekWith(i, b)), without: odds(s, p, weekWith(i, { ...b, playerId: undefined })), others: decimal(F.FOCUS_SHARE.others, 1),
      });
    },
    put = (i: number, block: F.TrainingBlock) => set(F.setTrainingBlock(s, i, block));
  // O que a semana inteira valeria com cada treino no dia que a pessoa está olhando.
  const [look, setLook] = useState(-1),
    totals = useMemo(() => (look < 0 || !F.weekWorth(s) ? [] : KINDS.map((kind) => F.weekWorth(F.setTrainingBlock(s, look, { kind }))!.points)), [s, look]);
  return (
    <div className="depth">
      <h1>{t("career.comissaoEAgenda")}</h1>
      <FmWorkPlan s={s} set={set} />
      <section className="agenda">
        <h2>{t("staff.semana", { week: s.week })}{" "}<small>{t("training.repeats")}</small></h2>
        {next < 0 && <p>{t("training.done")}</p>}
        {worth && <WeekWorth s={s} set={set} w={worth} />}
        <FocusWeeks s={s} set={set} map={s.selectedMapId} />
        <RestWord s={s} />
        <ol>
          {w.blocks.map((b, i) => (
            <li
              key={i}
              data-done={ran(i) || undefined}
              data-now={i === next || undefined}
              aria-current={i === next ? "step" : undefined}
              data-decide={i === focusBlock || owed.includes(i) || undefined}
              onPointerEnter={() => setLook(ran(i) ? -1 : i)}
              onFocus={() => setLook(ran(i) ? -1 : i)}
            >
              <b>{dayShort(i)}</b>
              <select
                aria-label={t("staff.bloco", { value: i + 1 })}
                value={b.kind}
                disabled={ran(i)}
                onChange={(e) => put(i, { kind: e.target.value as typeof b.kind })}
              >
                {KINDS.map((k, n) => (
                  <option key={k} value={k}>
                    {td(F.TRAINING_BLOCKS[k].label)}
                    {look === i && k !== b.kind && totals.length > 0 && ` · ${t("training.option", { value: weekPoints(totals[n]) })}`}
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
                        {t("training.focusOn", { nick: p.nick, odds: odds(s, p, weekWith(i, { ...b, playerId: p.id })) })}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <span>
                {ran(i) ? t("fm.staff.done") : solo(i, b) || td(F.TRAINING_BLOCKS[b.kind].effect)}
                {b.kind === answer && <em>{t("training.week.asked")}</em>}
                <Gains list={ran(i) ? (gains[i as F.FmWorkday] ?? []) : preview[i]} />
              </span>
              {worth && (
                <strong data-bad={pointsOf(i) < -0.05 || undefined}>
                  <NumberShift value={pointsOf(i)} digits={1} format={weekPoints} bare />
                </strong>
              )}
            </li>
          ))}
        </ol>
        <div className="week-cols">
          <WeekDrills s={s} />
          <WhoGrows s={s} />
        </div>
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
                <small className="fm-note">{t(`staff.meter.${k}`)}: {METER[k](s)}{!top && ` → ${METER[k](F.withNextLevel(s, k))}`}</small>
                <div className="dline">
                  <button disabled={top || team.balanceK < cost} onClick={() => set(F.hireOrUpgradeStaff(s, k))}>
                    {top ? t("demo.nivelMaximo") : team.balanceK < cost ? t("demo.faltamK", { cost: moneyK(Math.ceil(cost - team.balanceK)) }) : t("demo.porK", { value: m ? t("demo.subirDeNivel") : t("demo.contratar"), cost: moneyK(cost) })}
                  </button>
                  {m && <span>{t("demo.kPorMes", { salaryK: moneyK(m.salaryK) })}</span>}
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
                <span>{t("demo.kPorMes", { salaryK: moneyK(c.salaryK) })}</span>
              </div>
              {stats(c.attributes)}
              <button disabled={F.hireStaffCandidate(s, c.id) === s} onClick={() => set(F.hireStaffCandidate(s, c.id))}>
                {s.staff.some((m) => m.role === c.role) ? t("staff.cargoOcupado") : t("demo.contratarPorK", { cost: moneyK(c.signingFeeK) })}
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
                        <button disabled={team.balanceK < cost} onClick={() => set(F.hireLegacyStaff(s, m.id))}>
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
