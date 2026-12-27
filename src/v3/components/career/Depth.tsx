import { useI18n, td, tk } from "../../i18n";
import { keys, signed } from "./fmText";
import { moneyK } from "./fmWeek";
import { useState } from "react";
import { chemHref } from "./chem/chemText";
import "./chem/chem.css";
import * as F from "../../engine/career/fmCareer";
import { ageText } from "../../data/realTeams";
import type { RealPlayer } from "../../data/realTeams";
import Portrait from "../PlayerJerseyPortrait";
import { ROLE } from "./roles";
import { scoutShut } from "./scoutText";
import { toneOf } from "./deal/dealText";
import { MoraleWeek } from "./MoraleWeek";
import { Effect } from "./deal/Effect";
import { once } from "./deal/press";
import { Ledger, People } from "./story/People";
import { pledgeText } from "./story/storyText";
import "./depth.css";
export type Props = {
  s: F.FmCareerState;
  set: (next: F.FmCareerState) => void;
};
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
    mission = scouts.find((m) => m.playerId === p.id),
    shut = scoutShut(s, F.PLAYER_SCOUT_COST_K),
    // Na ordem em que o olheiro descobre.
    traits = [
      ["workEthic", t("depth.disciplina")],
      ["tiltResilience", t("depth.tilt")],
      ["lanClutch", "LAN"],
      ["hiddenPotential", t("depth.teto")],
    ] as const,
    next = traits.find(([k]) => v.traits[k] === null);
  return (
    <div className="depth">
      <Meter label={t("depth.conhecimento")} value={v.knowledge} />
      <dl className="dtraits">
        {traits.map(([k, label]) => {
          const value = v.traits[k];
          return (
            <div key={k}>
              <dt>{label} <b>{value ?? "?"}</b></dt>
              <dd>{value === null ? t("depth.trait.unknown") : k !== "hiddenPotential" && <strong>{td(F.traitLabel(k, value))}</strong>} {t(`depth.trait.${k}`)}</dd>
            </div>
          );
        })}
      </dl>
      {next && (
        <p className="fm-note">
          {t("depth.tudoEm", { gain: F.weeklyScoutGain(s, "JOGADOR"), weeks: F.weeksToKnow(s, p) })}{" "}
          {t("depth.proximoTraco", { trait: next[1], at: F.TRAIT_AT[next[0]] })}
        </p>
      )}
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
        <button {...once(() => set(F.cancelScout(s, mission.id)))}>{t("depth.cancelarObservacao")}</button>
      ) : (
        v.knowledge < 100 && (
          <>
            <button disabled={!!shut} {...once(() => set(F.assignScoutToPlayer(s, p.id)))}>{t("depth.observarJogadorK", { playerScoutCostK: moneyK(F.PLAYER_SCOUT_COST_K) })}</button>
            {shut && <small className="fm-note">{shut}</small>}
          </>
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
    shut = scouts.some((m) => m.circuit === c) ? t("depth.circuitBusy") : scoutShut(s, spec.costK),
    all = [
      ...s.freeAgents,
      ...s.clubs.filter((x) => x.id !== s.userClubId).flatMap((x) => x.players),
    ],
    list = all
      .filter((p) => p.nick.toLowerCase().includes(q.toLowerCase()))
      .sort(
        (a, b) =>
          F.getPlayerKnowledge(observed, b) - F.getPlayerKnowledge(observed, a),
      ),
    missionText = (m: (typeof scouts)[number]) => {
      const p = all.find((x) => x.id === m.playerId);
      if (m.circuit) return `${td(F.SCOUT_CIRCUITS[m.circuit].label)} · ${t("depth.nSem", { weeks: m.weeksLeft ?? 0 })}`;
      return p && `${p.nick} · ${F.getPlayerKnowledge(observed, p)}% · ${t("depth.tudoEm", { gain: F.weeklyScoutGain(s, "JOGADOR"), weeks: F.weeksToKnow(s, p) })}`;
    };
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
            disabled={!!shut}
            {...once(() => set(F.startCircuitScouting(s, c)))}
          >{t("depth.enviarSemK", { weeks: spec.weeks, costK: moneyK(spec.costK) })}</button>
        </div>
        {shut && <p className="fm-note">{shut}</p>}
        <p className="fm-note">{t("depth.circuitoTraz", { names: F.circuitSeen(s), gain: F.weeklyScoutGain(s, "CIRCUITO") })}</p>
        {scouts.map((m) => (
          <div className="drow" key={m.id}>
            {missionText(m)}
            <button onClick={() => set(F.cancelScout(s, m.id))}>{t("depth.cancelar")}</button>
          </div>
        ))}
      </section>
      <div className="drow">
        <h2>{t("depth.relatorios", { count: list.length })}</h2>
        <input
          aria-label={t("depth.buscarJogador")}
          placeholder={t("depth.buscarJogador")}
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="dgrid">
        {list.slice(0, limit).map((p) => (
          <section key={p.id}>
            <div className="dline scouted">
              <Portrait nick={p.nick} displayClubId={p.clubId} size="sm" />
              <span>
                <b>{p.nick}</b>
                {t("depth.anos", { role: td(ROLE[p.role]), age: ageText(p), tag: s.clubs.find((x) => x.id === p.clubId)?.tag ?? t("depth.livre") })}
              </span>
            </div>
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
/** O que a promessa dá na hora, o que conta como cumprir e o que custa quebrar. */
function PromiseStakes({ s, id, kind }: { s: F.FmCareerState; id: string; kind: F.PlayerPromiseKind }) {
  const { t } = useI18n(),
    stakes = F.promiseStakes(s, id, kind);
  if (!stakes) return null;
  const { promise: p, hope, group } = stakes,
    { CUMPRIDA: kept, QUEBRADA: broken } = F.PROMISE_TOLL,
    morale = (n: number) => t("mesa.close.morale", { value: signed(n) }),
    toll = (bond: number, chemistry: number) => t("depth.promToll", { bond: signed(bond), chemistry: signed(chemistry) }),
    // O aumento diz de quanto para quanto; as outras, o que precisa acontecer e em quanto tempo.
    asks = kind === "AUMENTO_SALARIAL" ? td(F.describePromise(p)) : pledgeText(kind, p.playerNick, p.weeks, p.target),
    [from, to] = [-group.morale, -group.worst];
  return (
    <ul className="deal-effects" id="promise-stakes">
      <Effect label={t("depth.promNow")} value={morale(hope)} tone={toneOf(hope)} />
      <Effect
        label={t("depth.promIfKept")}
        value={morale(kept.morale)}
        tone="up"
        note={<>{asks}<br />{toll(kept.bond, kept.chemistry)}</>}
      />
      <Effect
        label={t("depth.promIfBroken")}
        value={morale(broken.morale)}
        tone="down"
        note={<>{toll(broken.bond, group.chemistry)}<br />{from === to ? t("depth.promGroup", { from }) : t("depth.promGroupRange", { from, to })}</>}
      />
    </ul>
  );
}
/** A química resumida, com a porta para a página dela. */
function ChemDoor({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(), pairs = F.readPairs(s), nick = (id: string) => F.getUserClub(s).players.find((p) => p.id === id)?.nick ?? "", name = (p: F.PairRead) => `${nick(p.aId)} × ${nick(p.bId)}`;
  return (
    <div className="ch-door">
      <strong>{Math.round(s.chemistry)}</strong>
      <p><b>{t("chem.title")}</b>{pairs.length > 1 && t("chem.door", { best: name(pairs[0]), worst: name(pairs[pairs.length - 1]) })}</p>
      <a className="fm-cta" href={chemHref}>{t("chem.open")}</a>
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
    [kind, pick] = useState<(typeof F.OPEN_PROMISES)[number]>("TITULAR_FIXO"),
    active = r.promises.filter((p) => p.status === "ATIVA"),
    closed = r.promises.filter((p) => p.status === "CUMPRIDA" || p.status === "QUEBRADA").slice(0, 6),
    broken = F.brokenPromises(s, id),
    made = F.makePlayerPromise(s, id, kind),
    refused = F.promiseBlocker(s, id, kind);
  return (
    <div className="depth">
      <h1>{t("depth.vestiario", { mood: td(r.mood) })}</h1>
      <ChemDoor s={s} />
      <div className="st-room">
        <People s={s} focusId={focusId} />
        <Ledger s={s} />
      </div>
      <div className="dgrid">
        <section>
          <h2>{t("morale.title")}</h2>
          <MoraleWeek s={s} />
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
              {F.OPEN_PROMISES.map((k) => (
                <option key={k} value={k}>
                  {td(F.PROMISE_CATALOG[k].label)}
                </option>
              ))}
            </select>
            <button
              disabled={made === s}
              aria-describedby={refused ? "promise-refused" : "promise-stakes"}
              onClick={() => set(made)}
            >{t("depth.prometerSem", { weeks: F.PROMISE_CATALOG[kind].weeks })}</button>
          </div>
          {refused && <p className="fm-note" id="promise-refused">{t(`depth.promBlock.${refused}`, { nick: nick(id) ?? "" })}</p>}
          <PromiseStakes s={s} id={id} kind={kind} />
          {broken > 0 && <p className="bad">{t("depth.lowTrust", { nick: nick(id) ?? "", count: broken })}</p>}
          {closed.length > 0 && (
            <ul className="promise-log" aria-label={t("depth.promiseLog")}>
              {closed.map((p) => (
                <li key={p.id} data-kept={p.status === "CUMPRIDA" || undefined}>
                  <b>{p.playerNick}</b> <span>{td(F.PROMISE_CATALOG[p.kind].label)}</span> <em>{t(p.status === "CUMPRIDA" ? "depth.promiseKept" : "depth.promiseBroken")}</em>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
