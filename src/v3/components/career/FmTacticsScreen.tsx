import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type {
  FmEconomy,
  FmMapTag,
  FmPace,
  FmSidePlan,
} from "../../engine/career/types";
import { currentVetoAction } from "../../engine/career";
import {
  ACTIVE_DUTY_MAPS,
  MAP_IDS,
  MAP_TACTICAL_PLANS,
  MAP_UNIT_POSITIONS,
} from "../../data/maps";
import { RADAR_POINTS } from "../../data/radarPoints";
import type { MapId, Side } from "../../types";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { mapName, moneyK } from "./fmWeek";
import type { FmWeek } from "./fmWeek";

const PACE: [FmPace, string, string][] = [
  ["PADRAO", "Padrão", "Tempos normais de execução e rotação."],
  ["AGRESSIVO", "Agressivo", "Antecipa a entrada TR ou a rotação CT."],
  ["LENTO", "Lento", "Segura a execução TR ou espera confirmação CT."],
  ["ANTI_STRAT", "Anti-Strat", "Joga em cima do relatório de demo do rival."],
];
const ECONOMY: [FmEconomy, string, string][] = [
  ["AGRESSIVA", "Agressiva", "Força compra nos rounds de recurso limitado."],
  ["EQUILIBRADA", "Equilibrada", "Mantém a rotina de compra do time."],
  ["CONSERVADORA", "Conservadora", "Poupa para compra cheia."],
];
const TAGS: [FmMapTag, string][] = [
  ["PICK", "Pick"],
  ["CONFORTO", "Conforto"],
  ["PERMABAN", "Permaban"],
  ["NEUTRO", "—"],
];
const TRAINING = [
  ["MAPA", "Mapa"],
  ["UTILITARIO", "Utilitária"],
  ["RETAKE", "Retake"],
  ["ANTI_ECO", "Anti-eco"],
  ["DESCANSO", "Descanso"],
] as const;
const ROLE_LABEL: Record<string, string> = {
  IGL: "IGL",
  AWP: "AWP",
  ENTRY: "Entry",
  LURKER: "Lurker",
  ANCHOR: "Support",
};
const radarUrl = (id: MapId) =>
  `${import.meta.env.BASE_URL}maps3d/${id}_radar.png`;
const pt = (map: MapId, id: string) => {
  const p = RADAR_POINTS[map][id];
  return p ? { x: p[0] * 1000, y: p[1] * 1000 } : null;
};
const label = (map: MapId, id: string) =>
  MAP_UNIT_POSITIONS[map].calloutLabels.find(([l]) => l === id)?.[1] ??
  id.replace(/([a-z])([A-Z])/g, "$1 $2");

const without = <T,>(d: Record<string, T>, key: string) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => k !== key));

type Pane = "board" | "pool" | "veto";

export default function FmTacticsScreen({
  s,
  set,
  w,
  initialMap,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  initialMap: string;
}) {
  const [map, view] = useState<MapId>(
    (MAP_IDS as string[]).includes(initialMap)
      ? (initialMap as MapId)
      : w.mapId,
  );
  const [pane, show] = useState<Pane>("board"),
    [trainMap, setTrainMap] = useState<MapId>(w.mapId);
  return (
    <div className="fm-tactics-page">
      <div className="fm-page-head">
        <h1>Tática &amp; Map Pool</h1>
        {w.opponent && (
          <small>
            Próximo: {w.club.tag} vs {w.opponent.tag} · {mapName(w.mapId)}{" "}
            {w.mapConfirmed ? "confirmada" : "prevista"}
          </small>
        )}
      </div>
      <div className="fm-panes" role="tablist" aria-label="Painéis da tática">
        {(
          [
            ["board", "Prancheta"],
            ["pool", "Map Pool"],
            ["veto", "Veto"],
          ] as const
        ).map(([k, t]) => (
          <button
            key={k}
            role="tab"
            aria-selected={pane === k}
            onClick={() => show(k)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="fm-tactics" data-pane={pane}>
        <Board s={s} set={set} map={map} view={view} matchMap={w.mapId} />
        <div className="fm-tactics-side">
          <MapPool
            s={s}
            set={set}
            w={w}
            map={map}
            view={view}
            onTrain={(id) => {
              setTrainMap(id);
              document
                .getElementById("fm-training")
                ?.scrollIntoView({ block: "nearest" });
            }}
          />
          <Training s={s} set={set} map={trainMap} setMap={setTrainMap} />
          <Veto s={s} set={set} w={w} />
        </div>
      </div>
    </div>
  );
}

function Board({
  s,
  set,
  map,
  view,
  matchMap,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  map: MapId;
  view: (m: MapId) => void;
  matchMap: MapId;
}) {
  const [side, setSide] = useState<Side>("CT"),
    [drafts, setDrafts] = useState<Record<string, FmSidePlan>>({}),
    [undo, setUndo] = useState<{
      key: string;
      plan: FmSidePlan;
      text: string;
    } | null>(null),
    [active, pick] = useState<string | null>(null),
    [exec, setExec] = useState(false),
    [broken, setBroken] = useState(false),
    [said, say] = useState("");
  const key = `${map}:${side}`,
    saved = F.resolveFmSidePlan(s, map, side),
    plan = drafts[key] ?? saved,
    dirty =
      !!drafts[key] && JSON.stringify(drafts[key]) !== JSON.stringify(saved),
    starters = F.orderedStarters(s),
    info = ACTIVE_DUTY_MAPS.find((m) => m.id === map)!,
    spots = Object.keys(RADAR_POINTS[map]),
    tactical = MAP_TACTICAL_PLANS[map][0],
    tint = side === "CT" ? "var(--ct)" : "var(--tr)";
  function edit(next: FmSidePlan, text = "") {
    if (text) setUndo({ key, plan, text });
    setDrafts((d) => ({ ...d, [key]: next }));
  }
  function move(playerId: string, spot: string) {
    const p = starters.find((x) => x.id === playerId);
    if (!p || plan.assignments[playerId] === spot) return;
    const text = `${p.nick} · ${label(map, plan.assignments[playerId])} → ${label(map, spot)}`;
    edit(
      { ...plan, assignments: { ...plan.assignments, [playerId]: spot } },
      text,
    );
    say(text);
    pick(null);
  }
  const shared = new Map<string, number>();
  return (
    <section className="fm-board" aria-label="Prancheta tática">
      <div className="fm-map-tabs" role="group" aria-label="Mapa da prancheta">
        {ACTIVE_DUTY_MAPS.map((m) => (
          <button
            key={m.id}
            aria-pressed={map === m.id}
            onClick={() => view(m.id)}
            title={m.displayName}
          >
            <Icon name={m.id} size={20} />
            <small>{m.code}</small>
            {m.id === matchMap && (
              <span className="fm-match-dot" aria-label="Mapa da partida" />
            )}
          </button>
        ))}
      </div>
      <div className="fm-board-head">
        <h2>
          {info.displayName}
          {map === matchMap && <small>Mapa da partida</small>}
        </h2>
        <div className="fm-side" role="group" aria-label="Lado em edição">
          {(["CT", "TR"] as const).map((k) => (
            <button
              key={k}
              data-side={k}
              aria-pressed={side === k}
              onClick={() => (setSide(k), pick(null))}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
      <p className="fm-note">
        {info.description} Tendência{" "}
        {info.ctBias >= 0 ? `CT +${info.ctBias}` : `TR +${-info.ctBias}`} p.p.
      </p>
      <div className="fm-radar" data-side={side}>
        {broken ? (
          <div className="fm-radar-fail">
            <p>Radar indisponível. Use a lista de posições abaixo.</p>
            <button onClick={() => setBroken(false)}>Tentar novamente</button>
          </div>
        ) : (
          <img src={radarUrl(map)} alt="" onError={() => setBroken(true)} />
        )}
        <svg
          viewBox="0 0 1000 1000"
          role="group"
          aria-label={`Radar da ${info.displayName}, lado ${side}`}
        >
          {MAP_UNIT_POSITIONS[map].calloutLabels.map(([id, text, dx, dy]) => {
            const p = pt(map, id);
            return (
              p && (
                <text
                  key={id}
                  className="fm-callout"
                  x={p.x + dx}
                  y={p.y + dy}
                  textAnchor="middle"
                >
                  {text}
                </text>
              )
            );
          })}
          {exec &&
            (side === "TR"
              ? tactical.routes.map((r, i) => (
                  <polyline
                    key={i}
                    className="fm-route"
                    points={r
                      .map((id) => pt(map, id))
                      .filter(Boolean)
                      .map((p) => `${p!.x},${p!.y}`)
                      .join(" ")}
                  />
                ))
              : (tactical.ctRotations ?? []).map(([a, b], i) => {
                  const p = pt(map, a),
                    q = pt(map, b);
                  return p && q ? (
                    <line
                      key={i}
                      className="fm-route ct"
                      x1={p.x}
                      y1={p.y}
                      x2={q.x}
                      y2={q.y}
                    />
                  ) : null;
                }))}
          {active &&
            spots.map((id) => {
              const p = pt(map, id)!;
              return (
                <circle
                  key={id}
                  className="fm-spot"
                  cx={p.x}
                  cy={p.y}
                  r={22}
                  role="button"
                  tabIndex={0}
                  aria-label={`Mover para ${label(map, id)}`}
                  onClick={() => move(active, id)}
                  onKeyDown={(e) =>
                    (e.key === "Enter" || e.key === " ") && move(active, id)
                  }
                />
              );
            })}
          {starters.map((p, i) => {
            const spot = plan.assignments[p.id],
              at = spot ? pt(map, spot) : null;
            if (!at) return null;
            const n = shared.get(spot) ?? 0;
            shared.set(spot, n + 1);
            // Mesma posição: o ponto fica, só a etiqueta desce.
            const ly = at.y - 34 + n * 44;
            return (
              <g
                key={p.id}
                className="fm-pin"
                data-role={p.role}
                aria-pressed={active === p.id}
                role="button"
                tabIndex={0}
                aria-label={`${p.nick}, ${ROLE_LABEL[p.role]}, em ${label(map, spot)}. Selecionar para mover.`}
                onClick={() => pick(active === p.id ? null : p.id)}
                onKeyDown={(e) =>
                  (e.key === "Enter" || e.key === " ") &&
                  pick(active === p.id ? null : p.id)
                }
              >
                <circle
                  cx={at.x}
                  cy={at.y}
                  r={active === p.id ? 20 : 15}
                  fill={tint}
                />
                <text
                  className="fm-pin-num"
                  x={at.x}
                  y={at.y + 6}
                  textAnchor="middle"
                >
                  {i + 1}
                </text>
                <text
                  className="fm-pin-label"
                  x={Math.min(900, Math.max(100, at.x))}
                  y={Math.max(30, ly)}
                  textAnchor="middle"
                >
                  {p.nick} · {ROLE_LABEL[p.role]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="fm-hint" aria-live="polite">
        {active
          ? `Escolha o novo ponto de ${starters.find((p) => p.id === active)?.nick} no radar ou na lista.`
          : said ||
            "Toque num jogador para mover a posição de início de round."}
      </p>
      <div className="fm-board-tools">
        <button aria-pressed={exec} onClick={() => setExec(!exec)}>
          {side === "TR" ? "Ver execução" : "Ver rotações"}
        </button>
        {undo && undo.key === key && (
          <button
            onClick={() => {
              setDrafts((d) => ({ ...d, [key]: undo.plan }));
              setUndo(null);
              say("Alteração desfeita.");
            }}
          >
            Desfazer
          </button>
        )}
      </div>
      <details className="fm-positions" open>
        <summary>Posições</summary>
        <ol>
          {starters.map((p, i) => (
            <li key={p.id} data-role={p.role}>
              <span className="fm-pin-num-list">{i + 1}</span>
              <b>{p.nick}</b>
              <span className="fm-role" data-role={p.role}>
                {ROLE_LABEL[p.role]}
              </span>
              <select
                aria-label={`Posição de ${p.nick}`}
                value={plan.assignments[p.id]}
                onChange={(e) => move(p.id, e.target.value)}
              >
                {spots.map((id) => (
                  <option key={id} value={id}>
                    {label(map, id)}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ol>
      </details>
      <div className="fm-orders">
        <fieldset>
          <legend>Ritmo de jogo</legend>
          {PACE.map(([k, t, d]) => (
            <button
              key={k}
              aria-pressed={plan.pace === k}
              title={d}
              onClick={() => edit({ ...plan, pace: k })}
            >
              {t}
            </button>
          ))}
          <small>{PACE.find(([k]) => k === plan.pace)?.[2]}</small>
        </fieldset>
        <fieldset>
          <legend>Postura econômica</legend>
          {ECONOMY.map(([k, t, d]) => (
            <button
              key={k}
              aria-pressed={plan.economy === k}
              title={d}
              onClick={() => edit({ ...plan, economy: k })}
            >
              {t}
            </button>
          ))}
          <small>{ECONOMY.find(([k]) => k === plan.economy)?.[2]}</small>
        </fieldset>
        <p className="fm-note">
          O plano fica salvo no save por mapa e lado. Posições, ritmo e economia
          entram no motor da partida 3D na próxima integração; hoje o que muda o
          jogo é treino, domínio, demo, contra-tática e veto.
        </p>
        <div className="flex">
          <button
            className="action"
            disabled={!dirty}
            onClick={() => {
              set(F.setFmSidePlan(s, map, side, plan));
              setDrafts((d) => without(d, key));
              say(`Plano da ${info.displayName} ${side} salvo.`);
            }}
          >
            Salvar plano
          </button>
          <button
            onClick={() => {
              set(F.resetFmSidePlan(s, map, side));
              setDrafts((d) => without(d, key));
              say(`${info.displayName} ${side} voltou ao padrão.`);
            }}
          >
            Restaurar padrão
          </button>
          {dirty && <small>Alterações não salvas</small>}
        </div>
      </div>
    </section>
  );
}

function MapPool({
  s,
  set,
  w,
  map,
  view,
  onTrain,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  map: MapId;
  view: (m: MapId) => void;
  onTrain: (m: MapId) => void;
}) {
  const c = w.club,
    o = w.opponent,
    tags = F.getFmTactics(s).tags,
    suggested = F.suggestFmMapTags(s),
    season = s.matchHistory.filter((m) => m.season === s.season);
  return (
    <section className="fm-map-pool" aria-label="Map Pool do clube">
      <h2>
        Map Pool{" "}
        <small>
          {season.length
            ? `${season.length} jogos na temporada`
            : "Sem partidas nesta temporada"}
        </small>
      </h2>
      <div className="fm-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Mapa</th>
              <th scope="col">Domínio</th>
              <th scope="col">
                <abbr title="Vitórias e derrotas na temporada">V–D</abbr>
              </th>
              <th scope="col">Diretriz</th>
              <th scope="col">
                <span className="fm-sr">Treino</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {MAP_IDS.map((id) => {
              const v = season.filter(
                  (m) => m.mapId === id && m.result === "V",
                ).length,
                d = season.filter(
                  (m) => m.mapId === id && m.result === "D",
                ).length,
                tag = tags[id],
                shown = tag ?? suggested[id] ?? "NEUTRO",
                diff = o ? c.mapWinrates[id] - o.mapWinrates[id] : null;
              return (
                <tr
                  key={id}
                  aria-selected={map === id}
                  data-banned={
                    s.veto.steps.some(
                      (x) => x.mapId === id && x.action === "BAN",
                    ) || undefined
                  }
                >
                  <th scope="row">
                    <button
                      className="fm-linkish"
                      onClick={() => view(id)}
                      aria-label={`Estudar ${mapName(id)} na prancheta`}
                    >
                      <Icon name={id} /> {mapName(id)}
                    </button>
                  </th>
                  <td>
                    <span className="fm-meter">
                      <progress
                        max={100}
                        value={c.mapWinrates[id]}
                        aria-label={`Domínio na ${mapName(id)}`}
                      />
                      <b>{c.mapWinrates[id]}%</b>
                    </span>
                    {diff !== null && (
                      <small
                        className={diff > 0 ? "good" : diff < 0 ? "bad" : ""}
                      >
                        {o!.tag} {o!.mapWinrates[id]}% ({diff > 0 ? "+" : ""}
                        {diff})
                      </small>
                    )}
                  </td>
                  <td className="fm-num">
                    {v}–{d}
                  </td>
                  <td>
                    <select
                      aria-label={`Diretriz para ${mapName(id)}`}
                      value={shown}
                      data-tag={shown}
                      data-suggested={!tag || undefined}
                      onChange={(e) =>
                        set(F.setFmMapTag(s, id, e.target.value as FmMapTag))
                      }
                    >
                      {TAGS.map(([k, t]) => (
                        <option key={k} value={k}>
                          {t}
                          {!tag && suggested[id] === k ? " (sugestão)" : ""}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button
                      className="fm-plus"
                      aria-label={`Preparar treino em ${mapName(id)}`}
                      onClick={() => onTrain(id)}
                    >
                      +
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small className="fm-note">
        Diretriz orienta o veto; nenhum ban é feito sozinho. Um Pick e um
        Permaban por vez.
      </small>
    </section>
  );
}

function Training({
  s,
  set,
  map,
  setMap,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  map: MapId;
  setMap: (m: MapId) => void;
}) {
  const c = F.getUserClub(s),
    can = F.canTrainThisWeek(s),
    camp = s.europeBootcamp,
    prof = s.weeklyPlan.proficiency;
  return (
    <section
      className="fm-training"
      id="fm-training"
      aria-label="Treino da semana"
    >
      <h2>
        Treino{" "}
        <small>
          {can ? "1 sessão disponível" : "Sessão concluída nesta semana"}
        </small>
      </h2>
      <div className="flex">
        <label>
          Mapa
          <select value={map} onChange={(e) => setMap(e.target.value as MapId)}>
            {MAP_IDS.map((id) => (
              <option key={id} value={id}>
                {mapName(id)} · {c.mapWinrates[id]}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="fm-train-row" role="group" aria-label="Foco do treino">
        {TRAINING.map(([k, t]) => (
          <button
            key={k}
            aria-pressed={s.weeklyPlan.focus === k && !can}
            disabled={!can}
            onClick={() => set(F.setWeeklyTraining(s, k, map))}
            title={
              k === "MAPA"
                ? `Treinar ${mapName(map)}`
                : k === "DESCANSO"
                  ? "Recupera fadiga"
                  : undefined
            }
          >
            {t}
          </button>
        ))}
      </div>
      <small className="fm-note">
        Proficiência: utilitária {prof.utility} · retake {prof.retake} ·
        anti-eco {prof.antiEco}. Descanso tira fadiga; os demais cansam o
        quinteto.
      </small>
      <button
        className="fm-bootcamp"
        disabled={
          camp.activeWeeks > 0 ||
          camp.cooldownWeeks > 0 ||
          c.balanceK < camp.costK
        }
        onClick={() => set(F.startEuropeBootcamp(s))}
      >
        {camp.activeWeeks > 0
          ? `Bootcamp em andamento: ${camp.activeWeeks} sem.`
          : camp.cooldownWeeks > 0
            ? `Próximo bootcamp em ${camp.cooldownWeeks} sem.`
            : c.balanceK < camp.costK
              ? `Bootcamp na Europa: faltam ${moneyK(camp.costK - c.balanceK)}`
              : `Bootcamp na Europa · ${moneyK(camp.costK)} · 2 semanas (sobra ${moneyK(c.balanceK - camp.costK)})`}
      </button>
    </section>
  );
}

function Veto({
  s,
  set,
  w,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
}) {
  const v = s.veto,
    o = w.opponent,
    action = currentVetoAction(v),
    locked = !!s.liveMatch || w.played;
  if (!o)
    return (
      <section className="fm-veto">
        <h2>Veto</h2>
        <p>
          Sem confronto nesta semana. Use a sessão para treino e análise
          própria.
        </p>
      </section>
    );
  return (
    <section className="fm-veto" aria-label="Veto do próximo jogo">
      <h2>
        <span className="fm-vs">
          <Logo id={w.club.id} clubs={s.clubs} /> vs{" "}
          <Logo id={o.id} clubs={s.clubs} />
        </span>
        <small>
          {locked
            ? "Somente consulta"
            : action
              ? `Sua vez de ${action === "BAN" ? "banir" : "escolher"}`
              : "Veto concluído"}
        </small>
      </h2>
      <div className="fm-format" role="group" aria-label="Formato">
        {(["BO1", "BO3"] as const).map((k) => (
          <button
            key={k}
            aria-pressed={v.format === k}
            disabled={locked}
            onClick={() => {
              if (v.format === k) return;
              if (
                v.steps.length &&
                !confirm("Trocar o formato reinicia o veto. Continuar?")
              )
                return;
              set(F.switchFmVetoFormat(s, k));
            }}
          >
            {k}
          </button>
        ))}
      </div>
      <div className="fm-veto-maps">
        {MAP_IDS.map((id) => {
          const step = v.steps.find((x) => x.mapId === id),
            open = v.available.includes(id);
          return (
            <button
              key={id}
              data-step={step?.action}
              disabled={locked || v.completed || !open}
              aria-label={`${step ? `${mapName(id)}: ${step.action} por ${step.by === "TR" ? w.club.tag : step.by === "CT" ? o.tag : "sobra"}` : `${action === "PICK" ? "Escolher" : "Banir"} ${mapName(id)}`}`}
              onClick={() => set(F.stepFmVeto(s, id))}
            >
              <Icon name={id} size={20} />
              <span>{mapName(id)}</span>
              <small>
                {step
                  ? `${step.action === "BAN" ? "Ban" : step.action === "PICK" ? "Pick" : "Decider"} · ${step.by === "TR" ? w.club.tag : step.by === "CT" ? o.tag : "—"}`
                  : `${w.club.mapWinrates[id]}% / ${o.mapWinrates[id]}%`}
              </small>
            </button>
          );
        })}
      </div>
      {v.completed && (
        <p>
          {v.format === "BO3"
            ? `Mapas: ${v.pickedMaps.map(mapName).join(" → ")}. Mapa jogável: ${mapName(v.pickedMaps[0])} (a simulação joga o primeiro).`
            : `Mapa da partida: ${mapName(v.pickedMaps[0])}.`}
        </p>
      )}
    </section>
  );
}
