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
      <span>{label}</span>
      <progress aria-label={label} max={100} value={value} />
      <b>{Math.round(value)}%</b>
    </span>
  );
}
const names = [
  "Mira",
  "Reflexo",
  "Posição",
  "Utilitário",
  "Clutch",
  "Comunicação",
  "Liderança",
  "Consistência",
  "Mental",
];
export function Report({ s, set, p }: { p: RealPlayer } & Props) {
  const v = F.getScoutedPlayerView(s, p),
    scouts = F.getDepth(s).scouts,
    mission = scouts.find((m) => m.playerId === p.id);
  return (
    <div className="depth">
      <Meter label="Conhecimento" value={v.knowledge} />
      <div className="dline">
        {["LAN", "Tilt", "Disciplina", "Teto"].map((n, i) => (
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
        <summary>
          Atributos · OVR {F.formatScoutedRange(v.overall)} / POT{" "}
          {F.formatScoutedRange(v.potential)}
        </summary>
        <div className="dline">
          {v.attributes.map((a, i) => (
            <small key={i}>
              {names[i]} <b>{F.formatScoutedRange(a)}</b>
            </small>
          ))}
        </div>
      </details>
      {mission ? (
        <button onClick={() => set(F.cancelScout(s, mission.id))}>
          Cancelar observação
        </button>
      ) : (
        v.knowledge < 100 && (
          <button
            disabled={
              scouts.length >= F.scoutCapacity(s) ||
              F.getUserClub(s).balanceK < F.PLAYER_SCOUT_COST_K
            }
            onClick={() => set(F.assignScoutToPlayer(s, p.id))}
          >
            Observar jogador · ${F.PLAYER_SCOUT_COST_K}k
          </button>
        )
      )}
    </div>
  );
}
export function ScoutingPanel({ s, set }: Props) {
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
      <h1>Olheiros</h1>
      <section>
        <h2>
          Missões · {scouts.length}/{F.scoutCapacity(s)}
        </h2>
        <div className="dline">
          <select
            aria-label="Circuito"
            value={c}
            onChange={(e) => pick(e.target.value as typeof c)}
          >
            {keys(F.SCOUT_CIRCUITS).map((k) => (
              <option key={k} value={k}>
                {F.SCOUT_CIRCUITS[k].label}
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
          >
            Enviar · {spec.weeks} sem · ${spec.costK}k
          </button>
        </div>
        {scouts.map((m) => (
          <div className="drow" key={m.id}>
            {m.circuit
              ? F.SCOUT_CIRCUITS[m.circuit].label
              : all.find((p) => p.id === m.playerId)?.nick}{" "}
            · {m.weeksLeft === null ? "Até 100%" : m.weeksLeft + " sem"}
            <button onClick={() => set(F.cancelScout(s, m.id))}>
              Cancelar
            </button>
          </div>
        ))}
      </section>
      <div className="drow">
        <h2>Relatórios · {list.length}</h2>
        <input
          placeholder="Buscar jogador"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="dgrid">
        {list.slice(0, limit).map((p) => (
          <section key={p.id}>
            <div className="dline">
              <Portrait nick={p.nick} displayClubId={p.clubId} size="sm" />
              <b>{p.nick}</b>
              {p.role} · {p.age} anos ·{" "}
              {s.clubs.find((x) => x.id === p.clubId)?.tag ?? "Livre"}
            </div>
            <Report s={s} set={set} p={p} />
          </section>
        ))}
      </div>
      {list.length > limit && (
        <button onClick={() => more(limit + 18)}>Mais relatórios</button>
      )}
    </div>
  );
}
export function LockerRoomPanel({ s, set }: Props) {
  const r = F.getLockerRoomSnapshot(s),
    team = F.getUserClub(s).players,
    player = (id: string) => team.find((p) => p.id === id),
    nick = (id: string) => player(id)?.nick,
    [id, choose] = useState(team[0]?.id),
    [kind, pick] = useState<keyof typeof F.PROMISE_CATALOG>("TITULAR_FIXO"),
    active = r.promises.filter((p) => p.status === "ATIVA");
  return (
    <div className="depth">
      <h1>Vestiário · {r.mood}</h1>
      <div className="dgrid">
        <section>
          <h2>Hierarquia · {F.LANGUAGE_LABEL[r.teamLanguage]}</h2>
          {r.members.map((m) => (
            <div className="drow" key={m.playerId}>
              <Portrait nick={m.nick} displayClubId={s.userClubId} size="sm" />
              <div>
                <b>{m.nick}</b> · {player(m.playerId)?.role}
                <br />
                {m.rank} · Moral {m.morale}
              </div>
              <Meter
                label={F.LANGUAGE_LABEL[m.nativeLanguage]}
                value={m.languageAdaptation}
              />
            </div>
          ))}
          <h2>Grupos sociais</h2>
          {!r.groups.length && "Sem grupos formados"}
          {r.groups.map((g) => (
            <p key={g.id}>
              <b>{g.label}</b> · {g.memberIds.map(nick).join(", ")} ·{" "}
              {g.affinity}%
            </p>
          ))}
        </section>
        <section>
          <h2>Promessas · {active.length} em curso</h2>
          <div className="dline">
            <select
              aria-label="Jogador"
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
              aria-label="Compromisso"
              value={kind}
              onChange={(e) => pick(e.target.value as typeof kind)}
            >
              {keys(F.PROMISE_CATALOG).map((k) => (
                <option key={k} value={k}>
                  {F.PROMISE_CATALOG[k].label}
                </option>
              ))}
            </select>
            <button
              disabled={F.makePlayerPromise(s, id, kind) === s}
              onClick={() => set(F.makePlayerPromise(s, id, kind))}
            >
              Prometer · {F.PROMISE_CATALOG[kind].weeks} sem
            </button>
          </div>
          {active.map((p) => (
            <div key={p.id}>
              <b>{p.playerNick}</b> · {F.describePromise(p)}
              <Meter
                label={p.deadlineAbsWeek - F.absWeek(s) + 1 + " sem"}
                value={F.promiseProgressPct(p)}
              />
            </div>
          ))}
          <h2>Duplas · bônus em p.p.</h2>
          {r.pairs.map((p) => (
            <div className="drow" key={p.aId + p.bId}>
              <b>
                {nick(p.aId)} × {nick(p.bId)}
              </b>
              <span>
                {p.label} · {p.affinity}%
              </span>
              <small>
                Trade {p.tradeKillBonus} / Flash {p.flashAssistBonus}
              </small>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
