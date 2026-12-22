import Playbook from "./Playbook";
import { useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type {
  FmEconomy,
  FmMapTag,
  FmPace,
  FmSidePlan,
} from "../../engine/career/types";
import { currentVetoAction } from "../../engine/career";
import { ACTIVE_DUTY_MAPS, MAP_IDS, MAP_UNIT_POSITIONS } from "../../data/maps";
import { RADAR_POINTS } from "../../data/radarPoints";
import type { MapId, Side } from "../../types";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { floorOf, hasFloors, onFloor } from "./radarFloors";
import type { Floor } from "./radarFloors";
import { TacticalRadar } from "./TacticalRadar";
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
const label = (map: MapId, id: string) =>
  MAP_UNIT_POSITIONS[map].calloutLabels.find(([l]) => l === id)?.[1] ??
  id.replace(/([a-z])([A-Z])/g, "$1 $2");

const without = <T,>(d: Record<string, T>, key: string) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => k !== key));

type Pane = "board" | "pool" | "train";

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
      <Playbook s={s} set={set} map={map} view={view} />
      <div className="fm-panes" role="tablist" aria-label="Painéis da tática">
        {(
          [
            ["board", "Prancheta"],
            ["pool", "Pool e veto"],
            ["train", "Treino"],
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
              show("train");
              document
                .getElementById("fm-training")
                ?.scrollIntoView({ block: "nearest" });
            }}
          />
          <Veto s={s} set={set} w={w} />
          <Training s={s} set={set} map={trainMap} setMap={setTrainMap} />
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
    [floor, setFloor] = useState<Floor>("upper"),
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
    pins = starters.flatMap((p, i) => {
      const spot = plan.assignments[p.id];
      return spot
        ? [
            {
              id: p.id,
              n: i + 1,
              nick: p.nick,
              role: ROLE_LABEL[p.role],
              spot,
            },
          ]
        : [];
    }),
    elsewhere = pins.filter((p) => !onFloor(map, p.spot, floor)).length;
  /** Escolher na legenda leva ao piso do jogador. */
  function choose(id: string | null) {
    pick(id);
    const spot = id && plan.assignments[id];
    if (spot) setFloor(floorOf(map, spot, floor));
  }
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
    setFloor(floorOf(map, spot, floor));
    pick(null);
  }
  return (
    <section className="fm-board" aria-label="Prancheta tática">
      <div className="fm-map-tabs" role="group" aria-label="Mapa da prancheta">
        {ACTIVE_DUTY_MAPS.map((m) => (
          <button
            key={m.id}
            aria-pressed={map === m.id}
            onClick={() => {
              view(m.id);
              pick(null);
              setFloor("upper");
              setBroken(false);
            }}
            title={m.displayName}
          >
            <Icon name={m.id} size={20} />
            <small>{m.code}</small>
            {m.id === matchMap && (
              <span
                className="fm-match-dot"
                role="img"
                aria-label="Mapa da partida"
              >
                Próximo
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="fm-board-head">
        <h2>{info.displayName}</h2>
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
      {hasFloors(map) && (
        <div className="fm-floors">
          <div className="fm-side" role="group" aria-label="Piso do radar">
            {(
              [
                ["upper", "Superior"],
                ["lower", "Inferior"],
              ] as const
            ).map(([k, t]) => (
              <button
                key={k}
                aria-pressed={floor === k}
                onClick={() => {
                  setFloor(k);
                  setBroken(false);
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {elsewhere > 0 && (
            <small>
              {elsewhere} {elsewhere === 1 ? "atleta" : "atletas"} no piso{" "}
              {floor === "upper" ? "inferior" : "superior"}
            </small>
          )}
        </div>
      )}
      <div className="fm-radar" data-side={side}>
        {broken ? (
          <div className="fm-radar-fail">
            <p>Radar indisponível. Use a lista de posições abaixo.</p>
            <button onClick={() => setBroken(false)}>Tentar novamente</button>
          </div>
        ) : (
          <TacticalRadar
            map={map}
            name={info.displayName}
            side={side}
            floor={floor}
            pins={pins}
            active={active}
            routes={exec}
            labelOf={(id) => label(map, id)}
            onPick={choose}
            onMove={move}
            onFail={() => setBroken(true)}
          />
        )}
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
            <li key={p.id}>
              <button
                className="fm-legend"
                aria-pressed={active === p.id}
                aria-label={`Selecionar ${p.nick} no radar`}
                onClick={() => choose(active === p.id ? null : p.id)}
              >
                <span className="fm-pin-num-list" data-side={side}>
                  {i + 1}
                </span>
                <b>{p.nick}</b>
              </button>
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
                  <th scope="row" data-next={w.mapId === id || undefined}>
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
                        {diff > 0 ? "+" : diff < 0 ? "−" : ""}
                        {Math.abs(diff)} p.p. vs {o!.tag}
                      </small>
                    )}
                  </td>
                  <td className="fm-num">
                    {v}–{d}
                  </td>
                  <td>
                    <select
                      aria-label={`Diretriz para ${mapName(id)}${!tag && suggested[id] ? ", sugestão do assistente" : ""}`}
                      value={shown}
                      data-tag={shown}
                      data-suggested={(!tag && !!suggested[id]) || undefined}
                      onChange={(e) =>
                        set(F.setFmMapTag(s, id, e.target.value as FmMapTag))
                      }
                    >
                      {TAGS.map(([k, t]) => (
                        <option key={k} value={k}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button
                      className="fm-textlink"
                      aria-label={`Preparar treino em ${mapName(id)}`}
                      onClick={() => onTrain(id)}
                    >
                      Treinar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small className="fm-note">
        Borda tracejada é sugestão do assistente. A diretriz orienta o veto;
        nenhum ban é feito sozinho. Um Pick e um Permaban por vez.
      </small>
    </section>
  );
}

/** Projeção pura do treino: roda numa cópia e devolve [rótulo, diferença, é bom?]. */
function trainingEffects(
  s: F.FmCareerState,
  focus: (typeof TRAINING)[number][0],
  map: MapId,
): [string, number, boolean][] {
  const next = F.setWeeklyTraining(s, focus, map),
    a = F.getUserClub(s),
    b = F.getUserClub(next),
    mean = (c: typeof a, key: "fatigue" | "morale") => {
      const five = c.players.filter((p) => p.isStarter);
      return five.reduce((n, p) => n + p[key], 0) / Math.max(1, five.length);
    },
    p = s.weeklyPlan.proficiency,
    q = next.weeklyPlan.proficiency,
    rows: [string, number, boolean][] = [
      [mapName(map), b.mapWinrates[map] - a.mapWinrates[map], true],
      ["Utilitária", q.utility - p.utility, true],
      ["Retake", q.retake - p.retake, true],
      ["Anti-eco", q.antiEco - p.antiEco, true],
      ["Moral", Math.round(mean(b, "morale") - mean(a, "morale")), true],
      ["Fadiga", Math.round(mean(b, "fatigue") - mean(a, "fatigue")), false],
    ];
  return rows
    .filter(([, v]) => v !== 0)
    .map(([k, v, more]) => [k, v, v > 0 === more]);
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
    prof = s.weeklyPlan.proficiency,
    [focus, setFocus] = useState<(typeof TRAINING)[number][0]>("MAPA"),
    effects = can ? trainingEffects(s, focus, map) : [];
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
            aria-pressed={can ? focus === k : s.weeklyPlan.focus === k}
            disabled={!can}
            onClick={() => setFocus(k)}
          >
            {t}
          </button>
        ))}
      </div>
      {can && (
        <div className="fm-train-confirm">
          <span className="fm-effects" aria-live="polite">
            {effects.map(([k, v, up]) => (
              <span key={k} data-tone={up ? "up" : "down"}>
                {k} {v > 0 ? "+" : "−"}
                {Math.abs(v)}
              </span>
            ))}
          </span>
          <button
            className="fm-outline"
            onClick={() => set(F.setWeeklyTraining(s, focus, map))}
          >
            Confirmar treino
          </button>
        </div>
      )}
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
