import { useI18n, td, tk } from "../../i18n";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { RealPlayer } from "../../data/realTeams";
import Portrait from "../PlayerJerseyPortrait";
import "./depth.css";
export type Props = {
  s: F.FmCareerState;
  set: (next: F.FmCareerState) => void;
};
export const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T)[];
export function Meter({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: number;
  danger?: boolean;
}) {
  return (
    <span className={"dm " + (danger ? "bad" : "")}>
      <span>{td(label)}</span>
      <progress aria-label={td(label)} max={100} value={value} />
      <b>{Math.round(value)}%</b>
    </span>
  );
}
const names = [
  tk("roster.mira"),
  tk("roster.reflexo"),
  tk("depth.posicao"),
  tk("depth.utilitario"),
  tk("roster.clutch"),
  tk("roster.comunicacao"),
  tk("roster.lideranca"),
  tk("roster.consistencia"),
  tk("roster.mental"),
];
export function Report({ s, set, p }: { p: RealPlayer } & Props) {
  const { t } = useI18n();
  const v = F.getScoutedPlayerView(s, p),
    scouts = F.getDepth(s).scouts,
    mission = scouts.find((m) => m.playerId === p.id);
  return (
    <div className="depth">
      <Meter label={t("depth.conhecimento")} value={v.knowledge} />
      <div className="dline">
        {["LAN", t("depth.tilt"), t("depth.disciplina"), t("depth.teto")].map((n, i) => (
          <small key={n}>
            {n}{" "}
            <b>
              {[
                v.traits.lanClutch,
                v.traits.tiltResilience,
                v.traits.workEthic,
                v.traits.hiddenPotential,
              ][i] ?? "?"}
            </b>
          </small>
        ))}
      </div>
      <details>
        <summary>{t("depth.atributosOvrPot", { formatScoutedRange: F.formatScoutedRange(v.overall), formatScoutedRange2: F.formatScoutedRange(v.potential) })}</summary>
        <div className="dline">
          {v.attributes.map((a, i) => (
            <small key={i}>
              {td(names[i])} <b>{F.formatScoutedRange(a)}</b>
            </small>
          ))}
        </div>
      </details>
      {mission ? (
        <button onClick={() => set(F.cancelScout(s, mission.id))}>{t("depth.cancelarObservacao")}</button>
      ) : (
        v.knowledge < 100 && (
          <button
            disabled={
              scouts.length >= F.scoutCapacity(s) ||
              F.getUserClub(s).balanceK < F.PLAYER_SCOUT_COST_K
            }
            onClick={() => set(F.assignScoutToPlayer(s, p.id))}
          >{t("depth.observarJogadorK", { playerScoutCostK: F.PLAYER_SCOUT_COST_K })}</button>
        )
      )}
    </div>
  );
}
export function ScoutingPanel({ s, set }: Props) {
  const { t } = useI18n();
  const [q, search] = useState(""),
    [limit, more] = useState(18),
    [c, pick] = useState<keyof typeof F.SCOUT_CIRCUITS>("FPL"),
    spec = F.SCOUT_CIRCUITS[c],
    depth = F.getDepth(s),
    { scouts } = depth,
    observed = { ...s, depth },
    all = [
      ...s.freeAgents,
      ...s.clubs.filter((x) => x.id !== s.userClubId).flatMap((x) => x.players),
    ],
    list = all
      .filter((p) => p.nick.toLowerCase().includes(q.toLowerCase()))
      .sort(
        (a, b) =>
          F.getPlayerKnowledge(observed, b) - F.getPlayerKnowledge(observed, a),
      );
  return (
    <div className="depth">
      <h1>{t("career.olheiros")}</h1>
      <section>
        <h2>{t("depth.missoes", { count: scouts.length, scoutCapacity: F.scoutCapacity(s) })}</h2>
        <div className="dline">
          <select
            aria-label={t("depth.circuito")}
            value={c}
            onChange={(e) => pick(e.target.value as typeof c)}
          >
            {keys(F.SCOUT_CIRCUITS).map((k) => (
              <option key={k} value={k}>
                {td(F.SCOUT_CIRCUITS[k].label)}
              </option>
            ))}
          </select>
          <button
            disabled={
              scouts.length >= F.scoutCapacity(s) ||
              scouts.some((m) => m.circuit === c) ||
              F.getUserClub(s).balanceK < spec.costK
            }
            onClick={() => set(F.startCircuitScouting(s, c))}
          >{t("depth.enviarSemK", { weeks: spec.weeks, costK: spec.costK })}</button>
        </div>
        {scouts.map((m) => (
          <div className="drow" key={m.id}>
            {m.circuit ? td(F.SCOUT_CIRCUITS[m.circuit].label) : all.find((p) => p.id === m.playerId)?.nick}{" "}
            · {m.weeksLeft === null ? t("depth.ate100") : t("depth.nSem", { weeks: m.weeksLeft })}
            <button onClick={() => set(F.cancelScout(s, m.id))}>{t("depth.cancelar")}</button>
          </div>
        ))}
      </section>
      <div className="drow">
        <h2>{t("depth.relatorios", { count: list.length })}</h2>
        <input
          placeholder={t("depth.buscarJogador")}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="dgrid">
        {list.slice(0, limit).map((p) => (
          <section key={p.id}>
            <div className="dline">
              <Portrait nick={p.nick} displayClubId={p.clubId} size="sm" />
              <b>{p.nick}</b>{t("depth.anos", { role: p.role, age: p.age, tag: s.clubs.find((x) => x.id === p.clubId)?.tag ?? t("depth.livre") })}</div>
            <Report s={s} set={set} p={p} />
          </section>
        ))}
      </div>
      {list.length > limit && (
        <button onClick={() => more(limit + 18)}>{t("depth.maisRelatorios")}</button>
      )}
    </div>
  );
}
export function LockerRoomPanel({ s, set, focusId = "" }: Props & { focusId?: string }) {
  const { t } = useI18n();
  const r = F.getLockerRoomSnapshot(s),
    team = F.getUserClub(s).players,
    player = (id: string) => team.find((p) => p.id === id),
    nick = (id: string) => player(id)?.nick,
    [id, choose] = useState(team.some((p) => p.id === focusId) ? focusId : team[0]?.id),
    [kind, pick] = useState<keyof typeof F.PROMISE_CATALOG>("TITULAR_FIXO"),
    active = r.promises.filter((p) => p.status === "ATIVA"),
    closed = r.promises.filter((p) => p.status === "CUMPRIDA" || p.status === "QUEBRADA").slice(0, 6),
    broken = F.brokenPromises(s, id);
  return (
    <div className="depth">
      <h1>{t("depth.vestiario", { mood: td(r.mood) })}</h1>
      <div className="dgrid">
        <section>
          <h2>{t("depth.hierarquia", { languageLabel: td(F.LANGUAGE_LABEL[r.teamLanguage]) })}</h2>
          {r.members.map((m) => (
            <div className="drow" key={m.playerId} data-decide={m.playerId === focusId || undefined}>
              <Portrait nick={m.nick} displayClubId={s.userClubId} size="sm" />
              <div>
                <b>{m.nick}</b> · {player(m.playerId)?.role}
                <br />{t("depth.moral", { rank: td(m.rank), morale: m.morale })}</div>
              <Meter
                label={td(F.LANGUAGE_LABEL[m.nativeLanguage])}
                value={m.languageAdaptation}
              />
            </div>
          ))}
          <h2>{t("depth.gruposSociais")}</h2>
          {!r.groups.length && t("depth.semGruposFormados")}
          {r.groups.map((g) => (
            <p key={g.id}>
              <b>{td(g.label)}</b> · {g.memberIds.map(nick).join(", ")} ·{" "}
              {g.affinity}%
            </p>
          ))}
        </section>
        <section>
          <h2>{t("depth.promessasEmCurso", { count: active.length })}</h2>
          <div className="dline">
            <select
              aria-label={t("roster.jogador")}
              value={id}
              onChange={(e) => choose(e.target.value)}
            >
              {team.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nick}
                </option>
              ))}
            </select>
            <select
              aria-label={t("depth.compromisso")}
              value={kind}
              onChange={(e) => pick(e.target.value as typeof kind)}
            >
              {keys(F.PROMISE_CATALOG).map((k) => (
                <option key={k} value={k}>
                  {td(F.PROMISE_CATALOG[k].label)}
                </option>
              ))}
            </select>
            <button
              disabled={F.makePlayerPromise(s, id, kind) === s}
              onClick={() => set(F.makePlayerPromise(s, id, kind))}
            >{t("depth.prometerSem", { weeks: F.PROMISE_CATALOG[kind].weeks })}</button>
          </div>
          {broken > 0 && <p className="bad">{t("depth.lowTrust", { nick: nick(id) ?? "", count: broken })}</p>}
          {active.map((p) => (
            <div key={p.id}>
              <b>{p.playerNick}</b> · {td(F.describePromise(p))}
              <Meter
                label={t("depth.nSem", { weeks: p.deadlineAbsWeek - F.absWeek(s) + 1 })}
                value={F.promiseProgressPct(p)}
              />
            </div>
          ))}
          {closed.length > 0 && (
            <ul className="promise-log" aria-label={t("depth.promiseLog")}>
              {closed.map((p) => (
                <li key={p.id} data-kept={p.status === "CUMPRIDA" || undefined}>
                  <b>{p.playerNick}</b> <span>{td(F.PROMISE_CATALOG[p.kind].label)}</span> <em>{t(p.status === "CUMPRIDA" ? "depth.promiseKept" : "depth.promiseBroken")}</em>
                </li>
              ))}
            </ul>
          )}
          <h2>{t("depth.duplasBonusEmPP")}</h2>
          {r.pairs.map((p) => (
            <div className="drow" key={p.aId + p.bId}>
              <b>
                {nick(p.aId)} × {nick(p.bId)}
              </b>
              <span>
                {td(p.label)} · {p.affinity}%
              </span>
              <small>{t("depth.tradeFlash", { tradeKillBonus: p.tradeKillBonus, flashAssistBonus: p.flashAssistBonus })}</small>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
