// Treino de função: escolher a que ele vai aprender vendo antes prazo, chance, custo e resultado, e acompanhar até o fim.
import { useState } from "react";
import type { ReactNode } from "react";
import type { RealPlayer } from "../../data/realTeams";
import { PLAYER_ROLES } from "../../data/realTeams";
import * as F from "../../engine/career/fmCareer";
import { formatNumber, t as say, td, useI18n } from "../../i18n";
import type { PlayerRole } from "../../types";
import { once, usePress } from "./deal/press";
import { dayShort, nickOf, signed } from "./fmText";
import { decimal, weekOf } from "./fmWeek";
import { ATTRS, ROLE } from "./roles";
import "./playerFile.css";

type Props = { s: F.FmCareerState; set: (s: F.FmCareerState) => void; p: RealPlayer };

const roleName = (role: PlayerRole) => td(ROLE[role]);
const blocksOf = (s: F.FmCareerState) => F.weekBlocks(s).map((d) => d.block);
/** "Entry: faltam 4 sem.", com a agenda desta semana. */
const leftText = (s: F.FmCareerState, plan: F.RolePlan) =>
  say("funcao.left", { role: roleName(plan.to), weeks: F.roleWeeksLeft(s, plan.playerId, plan.to, plan.weeks, blocksOf(s)) });

/** A função que ele está aprendendo, embaixo da de hoje. */
export function InTraining({ s, id }: { s: F.FmCareerState; id: string }) {
  useI18n();
  const plan = F.rolePlanOf(s, id);
  return plan ? <small className="fm-role-next">{leftText(s, plan)}</small> : null;
}

/** Evoluir e mudar de função disputam a mesma semana dele. Com um dos dois andando, o outro já diz por que espera. */
export function OnePlan({ s, p }: Pick<Props, "s" | "p">) {
  const { t } = useI18n();
  return p.loan || F.growPlanOf(s, p.id) || F.rolePlanOf(s, p.id) ? null : <p className="fm-one-plan">{t("funcao.one")}</p>;
}

/** Na ficha do jogador. */
export function RolePlan(props: Props) {
  const { t } = useI18n(),
    plan = F.rolePlanOf(props.s, props.p.id);
  return (
    <section className="fm-grow">
      <h3>{t("funcao.title")} {plan && <small>{leftText(props.s, plan)}</small>}</h3>
      <OnePlan {...props} />
      <RoleForm {...props} />
    </section>
  );
}

/** `children` entra no treino em andamento, antes do botão de parar. */
export function RoleForm({ s, set, p, children }: Props & { children?: ReactNode }) {
  const plan = F.rolePlanOf(s, p.id);
  return plan ? <Running s={s} set={set} p={p} plan={plan}>{children}</Running> : <Choose s={s} set={set} p={p} />;
}

/** Os dias da agenda desta semana que adiantam o treino. */
function Days({ s, id, to }: { s: F.FmCareerState; id: string; to: PlayerRole }) {
  const { t } = useI18n(),
    days = F.weekBlocks(s).filter((d) => F.roleDay(d.block, id, to));
  return days.length ? <> {t("funcao.days", { blocks: days.map((d) => dayShort(d.day)).join(", ") })}</> : null;
}

/** O que muda nele quando o treino dá certo. */
function Gains({ from, to }: { from: RealPlayer; to: RealPlayer }) {
  const rows: [string, number, number][] = [["OVR", from.overall, to.overall], ...ATTRS.map((a, i): [string, number, number] => [td(a), from.attributes[i], to.attributes[i]])];
  return (
    <dl className="fm-grow-gains">
      {rows.filter(([name, a, b]) => name === "OVR" || a !== b).map(([name, a, b]) => (
        <div key={name}><dt>{name}</dt><dd>{a} → <b data-bad={b < a || undefined}>{b}</b></dd></div>
      ))}
    </dl>
  );
}

/** O que vem no fim, dos dois jeitos. Quem é titular leva a química e as jogadas do time junto. */
function Ends({ p, gap }: { p: RealPlayer; gap: PlayerRole | null }) {
  const { t } = useI18n(),
    { done, failed } = F.ROLE_END,
    shift = (name: string, by: number) => <span key={name}>{name} <b data-bad={by < 0 || undefined}>{signed(by)}</b></span>;
  return (
    <dl className="fm-role-ends">
      <div data-tone="good">
        <dt>{t("funcao.ifOk")}</dt>
        <dd>
          {gap && <strong>{t("funcao.gap", { role: roleName(gap) })}</strong>}
          {p.isStarter && [shift(t("career.quimica"), done.chemistry), shift(t("funcao.book"), done.book)]}
          {shift(t("career.moral"), done.morale)}
          {shift(t("story.ui.relation"), done.bond)}
        </dd>
      </div>
      <div data-tone="bad">
        <dt>{t("funcao.ifNot")}</dt>
        <dd><span>{t("funcao.stays", { role: roleName(p.role) })}</span>{shift(t("career.moral"), failed.morale)}</dd>
      </div>
    </dl>
  );
}

/** Parar em dois passos: a perda fica à vista antes do primeiro botão, e só o segundo para. */
export function Stop({ s, set, p, to, sure = false }: Props & { to: PlayerRole; sure?: boolean }) {
  const { t } = useI18n(),
    [asking, ask] = useState(sure),
    // A pergunta nasce em cima do botão que a abriu: o segundo clique de um duplo não para o treino.
    press = usePress(String(asking)),
    cost = t("funcao.stopCost", { morale: -F.ROLE_END.stopped.morale });
  if (!asking)
    return (
      <>
        <p className="fm-note">{cost}</p>
        <button {...once(() => ask(true))}>{t("funcao.stop")}</button>
      </>
    );
  return (
    <>
      <p role="alert" className="fm-role-sure"><b>{t("funcao.stopSure", { role: roleName(to) })}</b> {cost}</p>
      <div className="fm-role-pair">
        <button autoFocus {...once(() => ask(false))}>{t("funcao.keep")}</button>
        <button data-bad {...press(() => set(F.stopRolePlan(s, p.id)))}>{t("funcao.stopYes")}</button>
      </div>
    </>
  );
}

function Running({ s, set, p, plan, children }: Props & { plan: F.RolePlan; children?: ReactNode }) {
  const { t } = useI18n(),
    done = Math.min(1, plan.done / plan.weeks);
  return (
    <>
      <div className="fm-grow-bar" role="progressbar" aria-label={t("funcao.title")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
        <i style={{ transform: `scaleX(${done})` }} />
      </div>
      <p>{t("funcao.now", { from: roleName(plan.from), dip: decimal(F.roleDip(s, p.id), 1) })}</p>
      <dl className="fm-role-figs">
        <div><dt>{t("funcao.chance")}</dt><dd>{100 - plan.risk}%</dd></div>
      </dl>
      <Gains from={p} to={F.roleResult(p, plan.to)} />
      <p className="fm-note">{t("funcao.terms", { fatigue: F.ROLE_FATIGUE })}<Days s={s} id={p.id} to={plan.to} /></p>
      {children}
      <Stop s={s} set={set} p={p} to={plan.to} />
    </>
  );
}

function Choose({ s, set, p }: Props) {
  const { t } = useI18n(),
    options = PLAYER_ROLES.filter((role) => role !== p.role),
    // Sem escolha, abre na que mais combina com ele.
    best = options.reduce((a, b) => (F.roleAffinity(p, b) > F.roleAffinity(p, a) ? b : a)),
    [picked, pick] = useState<PlayerRole>(best),
    to = picked === p.role ? best : picked,
    offer = F.roleOffer(s, p, to),
    blocker = F.roleBlocker(s, p.id, to),
    last = F.lastRoleMove(s, p.id),
    others = [...F.growPlans(s), ...F.rolePlans(s)],
    toll = F.ROLE_TOLL[offer.stance],
    [now, then] = offer.strength.map((v) => Math.round(v * 10) / 10);
  return (
    <>
      {last && (
        <p>{t(last.ok ? "funcao.since" : "funcao.failed", { from: roleName(last.from), to: roleName(last.to), week: weekOf(last.absWeek) })}</p>
      )}
      <div className="fm-grow-topics fm-role-topics" role="group" aria-label={t("funcao.title")}>
        {options.map((role) => (
          <button key={role} aria-pressed={role === to} onClick={() => pick(role)}>{roleName(role)}</button>
        ))}
      </div>
      <p className="fm-role-says" data-stance={offer.stance}><b>{t(`funcao.stance.${offer.stance}`, { nick: p.nick })}</b> {offer.why && t(`funcao.why.${offer.why}`)}</p>
      <dl className="fm-role-figs">
        <div><dt>{t("funcao.affinity")}</dt><dd>{offer.affinity} <small>{t(`funcao.fit.${offer.fit}`)}</small></dd></div>
        <div><dt>{t("funcao.time")}</dt><dd>{t("roster.nSemanas", { weeks: F.roleWeeksLeft(s, p.id, to, offer.weeks, blocksOf(s)) })}</dd></div>
        <div><dt>{t("funcao.chance")}</dt><dd>{100 - offer.risk}%</dd></div>
        <div><dt>{t("funcao.dip")}</dt><dd>{signed(-offer.dip)} <small>{t("funcao.unit")}</small></dd></div>
        {toll.morale !== 0 && <div><dt>{t("funcao.toll")}</dt><dd>{signed(toll.morale)}</dd></div>}
        {toll.bond !== 0 && <div><dt>{t("funcao.tollBond")}</dt><dd>{signed(toll.bond)}</dd></div>}
        {p.isStarter && <div><dt>{t("funcao.strength")}</dt><dd>{decimal(now, 1)} → <b data-bad={then < now || undefined}>{decimal(then, 1)}</b></dd></div>}
      </dl>
      <Gains from={p} to={offer.result} />
      <Ends p={p} gap={offer.gap} />
      <p className="fm-note">
        {t("funcao.terms", { fatigue: F.ROLE_FATIGUE })}<Days s={s} id={p.id} to={to} /> {blocker !== "REST" && t("funcao.rest", { weeks: F.ROLE_REST })}
      </p>
      <button className="action" disabled={!!blocker} {...once(() => set(F.startRolePlan(s, p.id, to)))}>{t("funcao.start", { role: roleName(to) })}</button>
      {blocker === "BUSY" && (
        <p className="fm-note">
          {t("evo.busy", { nick: others.map((x) => nickOf(s, x.playerId)).join(", ") })} {F.growSlots(s) < 2 && t("evo.second", { level: formatNumber(F.SECOND_PLAN_LEVEL) })}
        </p>
      )}
      {(blocker === "PROMISE" || blocker === "REST" || blocker === "GROWING" || blocker === "REFUSES") && (
        <p className="fm-note">{t(`funcao.block.${blocker}`, { weeks: F.roleWait(s, p.id) })}</p>
      )}
    </>
  );
}
