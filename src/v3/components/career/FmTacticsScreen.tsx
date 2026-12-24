import { useI18n, t, td, tk } from "../../i18n";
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
import { ACTIVE_DUTY_MAPS, MAP_IDS, calloutName } from "../../data/maps";
import { RADAR_POINTS } from "../../data/radarPoints";
import type { MapId, Side } from "../../types";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { floorOf, hasFloors, onFloor } from "./radarFloors";
import type { Floor } from "./radarFloors";
import { TacticalRadar } from "./TacticalRadar";
import RestWord from "./RestWord";
import TrainingWeek from "./TrainingWeek";
import { mapsOf } from "./bracket";
import { signed } from "./fmText";
import { mapName, moneyK } from "./fmWeek";
import type { FmWeek } from "./fmWeek";

const PACE: [FmPace, string, string][] = [
  ["PADRAO", tk("tactics.padrao"), tk("tactics.temposNormaisDeExecucaoERotacao")],
  ["AGRESSIVO", tk("tactics.agressivo"), tk("tactics.antecipaAEntradaTrOuA")],
  ["LENTO", tk("tactics.lento"), tk("tactics.seguraAExecucaoTrOuEspera")],
  ["ANTI_STRAT", tk("tactics.antiStrat"), tk("tactics.jogaEmCimaDoRelatorioDe")],
];
const ECONOMY: [FmEconomy, string, string][] = [
  ["AGRESSIVA", tk("tactics.agressiva"), tk("tactics.forcaCompraNosRoundsDeRecurso")],
  ["EQUILIBRADA", tk("board.equilibrada"), tk("tactics.mantemARotinaDeCompraDo")],
  ["CONSERVADORA", tk("tactics.conservadora"), tk("tactics.poupaParaCompraCheia")],
];
const TAGS: [FmMapTag, string][] = [
  ["PICK", tk("tactics.pick")],
  ["CONFORTO", tk("tactics.conforto")],
  ["PERMABAN", tk("tactics.permaban")],
  ["NEUTRO", "—"],
];
const TRAINING = [
  ["MAPA", tk("tactics.mapa")],
  ["UTILITARIO", tk("roster.utilitaria")],
  ["RETAKE", tk("tactics.retake")],
  ["ANTI_ECO", tk("tactics.antiEco")],
  ["DESCANSO", tk("tactics.descanso")],
] as const;
const ROLE_LABEL: Record<string, string> = {
  IGL: "IGL",
  AWP: "AWP",
  ENTRY: tk("roster.entry"),
  LURKER: tk("roster.lurker"),
  ANCHOR: tk("roster.support"),
};

const without = <T,>(d: Record<string, T>, key: string) =>
  Object.fromEntries(Object.entries(d).filter(([k]) => k !== key));

type Pane = "board" | "pool" | "train";

export default function FmTacticsScreen({
  s,
  set,
  w,
  initialMap,
  initialPane = "",
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  initialMap: string;
  /** "veto" ou "treino" no quarto segmento do endereço. */
  initialPane?: string;
}) {
  const { t } = useI18n();
  const [map, view] = useState<MapId>(
    (MAP_IDS as string[]).includes(initialMap)
      ? (initialMap as MapId)
      : w.mapId,
  );
  const [pane, show] = useState<Pane>(
      initialPane === "veto" ? "pool" : initialPane === "treino" ? "train" : "board",
    ),
    [trainMap, setTrainMap] = useState<MapId>(initialMap ? map : w.mapId);
  return (
    <div className="fm-tactics-page">
      <div className="fm-page-head">
        <h1>{t("career.taticaMapPool")}</h1>
        {w.opponent && (
          <small>{t("tactics.proximoVs", { tag: w.club.tag, tag2: w.opponent.tag, mapId: mapName(w.mapId), value: w.mapConfirmed ? t("tactics.confirmada") : t("inbox.prevista") })}</small>
        )}
      </div>
      <Playbook s={s} set={set} map={map} view={view} />
      <div className="fm-panes" role="tablist" aria-label={t("tactics.paineisDaTatica")}>
        {(
          [
            ["board", t("roster.prancheta")],
            ["pool", t("tactics.poolEVeto")],
            ["train", t("tactics.treino")],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={pane === k}
            onClick={() => show(k)}
          >
            {td(label)}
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
  const { t } = useI18n();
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
              role: td(ROLE_LABEL[p.role]),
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
    const text = `${p.nick} · ${td(calloutName(map, plan.assignments[playerId]))} → ${td(calloutName(map, spot))}`;
    edit(
      { ...plan, assignments: { ...plan.assignments, [playerId]: spot } },
      text,
    );
    say(text);
    setFloor(floorOf(map, spot, floor));
    pick(null);
  }
  return (
    <section className="fm-board" aria-label={t("tactics.pranchetaTatica")}>
      <div className="fm-map-tabs" role="group" aria-label={t("tactics.mapaDaPrancheta")}>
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
                aria-label={t("tactics.mapaDaPartida")}
              >{t("tactics.proximo")}</span>
            )}
          </button>
        ))}
      </div>
      <div className="fm-board-head">
        <h2>{info.displayName}</h2>
        <div className="fm-side" role="group" aria-label={t("tactics.ladoEmEdicao")}>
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
      <p className="fm-note">{t("tactics.tendenciaPP", { description: td(info.description), value: info.ctBias >= 0 ? t("tactics.ct", { ctBias: info.ctBias }) : t("tactics.tr", { value: -info.ctBias }) })}</p>
      {hasFloors(map) && (
        <div className="fm-floors">
          <div className="fm-side" role="group" aria-label={t("tactics.pisoDoRadar")}>
            {(
              [
                ["upper", t("live.superior")],
                ["lower", t("live.inferior")],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                aria-pressed={floor === k}
                onClick={() => {
                  setFloor(k);
                  setBroken(false);
                }}
              >
                {td(label)}
              </button>
            ))}
          </div>
          {elsewhere > 0 && (
            <small>{t("tactics.noPiso", { elsewhere, value: elsewhere === 1 ? t("tactics.atleta") : t("tactics.atletas"), value2: floor === "upper" ? t("live.inferior") : t("live.superior") })}</small>
          )}
        </div>
      )}
      <div className="fm-radar" data-side={side}>
        {broken ? (
          <div className="fm-radar-fail">
            <p>{t("tactics.radarIndisponivelUseAListaDe")}</p>
            <button onClick={() => setBroken(false)}>{t("tactics.tentarNovamente")}</button>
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
            labelOf={(id) => td(calloutName(map, id))}
            onPick={choose}
            onMove={move}
            onFail={() => setBroken(true)}
          />
        )}
      </div>
      <p className="fm-board-state" data-on={F.hasFmSidePlan(s, map, side) || undefined}>
        {F.hasFmSidePlan(s, map, side) ? t("tactics.planoValendo") : t("tactics.igLivre")}
      </p>
      <p className="fm-hint" aria-live="polite">
        {active ? t("tactics.escolhaONovoPontoDeNo", { nick: starters.find((p) => p.id === active)?.nick }) : said || t("tactics.toqueNumJogadorParaMoverA")}
      </p>
      <div className="fm-board-tools">
        <button aria-pressed={exec} onClick={() => setExec(!exec)}>
          {side === "TR" ? t("tactics.verExecucao") : t("tactics.verRotacoes")}
        </button>
        {undo && undo.key === key && (
          <button
            onClick={() => {
              setDrafts((d) => ({ ...d, [key]: undo.plan }));
              setUndo(null);
              say(t("tactics.alteracaoDesfeita"));
            }}
          >{t("tactics.desfazer")}</button>
        )}
      </div>
      <details className="fm-positions" open>
        <summary>{t("tactics.posicoes")}</summary>
        <ol>
          {starters.map((p, i) => (
            <li key={p.id}>
              <button
                className="fm-legend"
                aria-pressed={active === p.id}
                aria-label={t("tactics.selecionarNoRadar", { nick: p.nick })}
                onClick={() => choose(active === p.id ? null : p.id)}
              >
                <span className="fm-pin-num-list" data-side={side}>
                  {i + 1}
                </span>
                <b>{p.nick}</b>
              </button>
              <span className="fm-role" data-role={p.role}>
                {td(ROLE_LABEL[p.role])}
              </span>
              <select
                aria-label={t("tactics.posicaoDe", { nick: p.nick })}
                value={plan.assignments[p.id]}
                onChange={(e) => move(p.id, e.target.value)}
              >
                {spots.map((id) => (
                  <option key={id} value={id}>
                    {td(calloutName(map, id))}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ol>
      </details>
      <div className="fm-orders">
        <fieldset>
          <legend>{t("tactics.ritmoDeJogo")}</legend>
          {PACE.map(([k, label, d]) => (
            <button
              key={k}
              aria-pressed={plan.pace === k}
              title={td(d)}
              onClick={() => edit({ ...plan, pace: k })}
            >
              {td(label)}
            </button>
          ))}
          <small>{td(PACE.find(([k]) => k === plan.pace)?.[2])}</small>
        </fieldset>
        <fieldset>
          <legend>{t("tactics.posturaEconomica")}</legend>
          {ECONOMY.map(([k, label, d]) => (
            <button
              key={k}
              aria-pressed={plan.economy === k}
              title={td(d)}
              onClick={() => edit({ ...plan, economy: k })}
            >
              {td(label)}
            </button>
          ))}
          <small>{td(ECONOMY.find(([k]) => k === plan.economy)?.[2])}</small>
        </fieldset>
        <p className="fm-note">{t("tactics.oPlanoFicaSalvoNoSave", { ct: Math.round(F.BOARD_ROUNDS.CT * 100), tr: Math.round(F.BOARD_ROUNDS.TR * 100) })}</p>
        <div className="flex">
          <button
            className="action"
            disabled={!dirty}
            onClick={() => {
              set(F.setFmSidePlan(s, map, side, plan));
              setDrafts((d) => without(d, key));
              say(t("tactics.planoDaSalvo", { displayName: info.displayName, side }));
            }}
          >{t("tactics.salvarPlano")}</button>
          <button
            onClick={() => {
              set(F.resetFmSidePlan(s, map, side));
              setDrafts((d) => without(d, key));
              say(t("tactics.voltouAoPadrao", { displayName: info.displayName, side }));
            }}
          >{t("tactics.restaurarPadrao")}</button>
          {dirty && <small>{t("tactics.alteracoesNaoSalvas")}</small>}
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
  const { t } = useI18n();
  const c = w.club,
    o = w.opponent,
    tags = F.getFmTactics(s).tags,
    suggested = F.suggestFmMapTags(s),
    unsure = MAP_IDS.filter((id) => suggested[id] && !tags[id]),
    expected = o && !s.veto.completed && !F.hasPlayedThisWeek(s) ? c.mapWinrates[s.selectedMapId] - o.mapWinrates[s.selectedMapId] : null,
    season = s.matchHistory.filter((m) => m.season === s.season);
  return (
    <section className="fm-map-pool" aria-label={t("tactics.mapPoolDoClube")}>
      <h2>{t("tactics.mapPool")}{" "}<small>
          {season.length ? t("tactics.jogosNaTemporada", { count: season.length }) : t("tactics.semPartidasNestaTemporada")}
        </small>
      </h2>
      <div className="fm-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("tactics.mapa")}</th>
              <th scope="col">{t("tactics.dominio")}</th>
              <th scope="col">
                <abbr title={t("tactics.vitoriasEDerrotasNaTemporada")}>{t("tactics.vd")}</abbr>
              </th>
              <th scope="col">{t("tactics.diretriz")}</th>
              <th scope="col">
                <span className="fm-sr">{t("tactics.treino")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {MAP_IDS.map((id) => {
              const played = season.flatMap(mapsOf).filter((m) => m.mapId === id && m.scoreUser !== undefined),
                v = played.filter((m) => m.scoreUser! > m.scoreOpponent!).length,
                d = played.length - v,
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
                      aria-label={t("tactics.estudarNaPrancheta", { id: mapName(id) })}
                    >
                      <Icon name={id} /> {mapName(id)}
                    </button>
                  </th>
                  <td>
                    <span className="fm-meter">
                      <progress
                        max={100}
                        value={c.mapWinrates[id]}
                        aria-label={t("tactics.dominioNa", { id: mapName(id) })}
                      />
                      <b>{c.mapWinrates[id]}%</b>
                    </span>
                    {diff !== null && (
                      <small
                        className={diff > 0 ? "good" : diff < 0 ? "bad" : ""}
                      >{t("tactics.pPVs", { value: diff > 0 ? "+" : diff < 0 ? "−" : "", diff: Math.abs(diff), tag: o!.tag })}</small>
                    )}
                  </td>
                  <td className="fm-num">
                    {v}–{d}
                  </td>
                  <td>
                    <select
                      aria-label={t("tactics.diretrizPara", { id: mapName(id), value: !tag && suggested[id] ? t("tactics.sugestaoDoAssistente") : "" })}
                      value={shown}
                      data-tag={shown}
                      data-suggested={(!tag && !!suggested[id]) || undefined}
                      onChange={(e) =>
                        set(F.setFmMapTag(s, id, e.target.value as FmMapTag))
                      }
                    >
                      {TAGS.map(([k, label]) => (
                        <option key={k} value={k}>
                          {td(label)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <button
                      className="fm-textlink"
                      aria-label={t("tactics.prepararTreinoEm", { id: mapName(id) })}
                      onClick={() => onTrain(id)}
                    >{t("tactics.treinar")}</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small className="fm-note">{t("tactics.bordaTracejadaESugestaoDoAssistente")}</small>
      {expected !== null && <p className="fm-note" role="status">{t("tactics.mapaPrevisto", { tag: o!.tag, map: mapName(s.selectedMapId), diff: signed(expected) })}</p>}
      {unsure.length > 0 && (
        <button className="fm-textlink" onClick={() => set(unsure.reduce((n, id) => F.setFmMapTag(n, id, suggested[id]!), s))}>{t("tactics.confirmarSugestoes")}</button>
      )}
    </section>
  );
}

/** O que ainda falta treinar nesta semana, rodado numa cópia: [rótulo, diferença, é bom?]. */
function trainingEffects(
  s: F.FmCareerState,
  map: MapId,
): [string, number, boolean][] {
  const next = F.runWeeklySchedule(s),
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
      [t("roster.utilitaria"), q.utility - p.utility, true],
      [t("tactics.retake"), q.retake - p.retake, true],
      [t("tactics.antiEco"), q.antiEco - p.antiEco, true],
      [t("career.moral"), Math.round(mean(b, "morale") - mean(a, "morale")), true],
      [t("roster.fadiga"), Math.round(mean(b, "fatigue") - mean(a, "fatigue")), false],
    ];
  return rows
    .map(([k, v, more]): [string, number, boolean] => [k, Math.round(v * 10) / 10, more])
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
  const { t } = useI18n();
  const c = F.getUserClub(s),
    camp = s.europeBootcamp,
    prof = s.weeklyPlan.proficiency,
    focus = F.trainingFocus(s),
    can = F.canRunSchedule(s),
    effects = can ? trainingEffects(s, map) : [];
  return (
    <section
      className="fm-training"
      id="fm-training"
      aria-label={t("tactics.treinoDaSemana")}
    >
      <h2>{t("tactics.treino")}{" "}<small>
          {can ? t("training.repeats") : t("training.done")}
        </small>
      </h2>
      <div className="flex">
        <label>{t("tactics.mapa")}<select value={map} onChange={(e) => {
              const next = e.target.value as MapId;
              setMap(next);
              if (focus) set(F.setTrainingFocus(s, focus, next));
            }}>
            {MAP_IDS.map((id) => (
              <option key={id} value={id}>
                {mapName(id)} · {c.mapWinrates[id]}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="fm-train-row" role="group" aria-label={t("tactics.focoDoTreino")}>
        {TRAINING.map(([k, label]) => (
          <button
            key={k}
            aria-pressed={focus === k}
            disabled={!can}
            onClick={() => set(F.setTrainingFocus(s, k, map))}
          >
            {td(label)}
          </button>
        ))}
      </div>
      <RestWord s={s} />
      <TrainingWeek s={s} />
      <div className="fm-train-confirm">
        {effects.length > 0 && (
          <span className="fm-effects" aria-live="polite">
            {effects.map(([k, v, up]) => (
              <span key={k} data-tone={up ? "up" : "down"}>
                {k} {v > 0 ? "+" : "−"}
                {Math.abs(v)}
              </span>
            ))}
          </span>
        )}
        <a className="fm-textlink" href="#carreira/staff">{t("training.byDay")}</a>
      </div>
      <small className="fm-note">{t("tactics.proficienciaUtilitariaRetakeAntiEcoDescanso", { utility: Math.round(prof.utility), retake: Math.round(prof.retake), antiEco: Math.round(prof.antiEco) })}</small>
      <button
        className="fm-bootcamp"
        disabled={
          camp.activeWeeks > 0 ||
          camp.cooldownWeeks > 0 ||
          c.balanceK < camp.costK
        }
        onClick={() => set(F.startEuropeBootcamp(s))}
      >
        {camp.activeWeeks > 0 ? t("tactics.bootcampEmAndamentoSem", { activeWeeks: camp.activeWeeks }) : camp.cooldownWeeks > 0 ? t("tactics.proximoBootcampEmSem", { cooldownWeeks: camp.cooldownWeeks }) : c.balanceK < camp.costK ? t("tactics.bootcampNaEuropaFaltam", { costK: moneyK(camp.costK - c.balanceK) }) : t("tactics.bootcampNaEuropa2SemanasSobra", { costK: moneyK(camp.costK), balanceK: moneyK(c.balanceK - camp.costK) })}
      </button>
      <small className="fm-note">
        {t("tactics.bootcampRende", {
          maps: F.BOOTCAMP_GAIN.maps * F.BOOTCAMP_WEEKS, cap: F.BOOTCAMP_CAP, attributes: F.BOOTCAMP_GAIN.attributes * F.BOOTCAMP_WEEKS,
          chemistry: F.BOOTCAMP_GAIN.chemistry * F.BOOTCAMP_WEEKS, fatigue: F.BOOTCAMP_GAIN.fatigue * F.BOOTCAMP_WEEKS,
        })}
      </small>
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
  const { t } = useI18n();
  const v = s.veto,
    o = w.opponent,
    action = currentVetoAction(v),
    locked = !!s.liveMatch || w.played;
  if (!o)
    return (
      <section className="fm-veto">
        <h2>{t("tactics.veto")}</h2>
        <p>{t("tactics.semConfrontoNestaSemanaUseA")}</p>
      </section>
    );
  return (
    <section className="fm-veto" aria-label={t("tactics.vetoDoProximoJogo")}>
      <h2>
        <span className="fm-vs">
          <Logo id={w.club.id} clubs={s.clubs} />{" "}{t("inbox.vs")}{" "}<Logo id={o.id} clubs={s.clubs} />
        </span>
        <small>
          {locked ? t("tactics.somenteConsulta") : action ? t("tactics.suaVezDe", { value: action === "BAN" ? t("tactics.banirMin") : t("tactics.escolherMin") }) : t("tactics.vetoConcluido")}
        </small>
      </h2>
      <p className="fm-format">
        {t("tactics.formato")}: <b>{v.format}</b>
      </p>
      <div className="fm-veto-maps">
        {MAP_IDS.map((id) => {
          const step = v.steps.find((x) => x.mapId === id),
            open = v.available.includes(id);
          return (
            <button
              key={id}
              data-step={step?.action}
              disabled={locked || v.completed || !open}
              aria-label={`${step ? t("tactics.por", { id: mapName(id), action: step.action, value: step.by === "TR" ? w.club.tag : step.by === "CT" ? o.tag : t("tactics.sobra") }) : `${action === "PICK" ? t("profile.escolher") : t("tactics.banir")} ${mapName(id)}`}`}
              onClick={() => set(F.stepFmVeto(s, id))}
            >
              <Icon name={id} size={20} />
              <span>{mapName(id)}</span>
              <small>
                {step ? `${step.action === "BAN" ? t("tactics.ban") : step.action === "PICK" ? t("tactics.pick") : t("tactics.decider")} · ${step.by === "TR" ? w.club.tag : step.by === "CT" ? o.tag : "—"}` : `${w.club.mapWinrates[id]}% / ${o.mapWinrates[id]}%`}
              </small>
            </button>
          );
        })}
      </div>
      {v.completed && (
        <p>
          {v.pickedMaps.length > 1 ? v.pickedMaps.map(mapName).join(" → ") : t("tactics.mapaDaPartida2", { pickedMaps: mapName(v.pickedMaps[0]) })}
        </p>
      )}
    </section>
  );
}
