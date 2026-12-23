import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { playCrowdRoar, playMapBan, playMapDecided, playUiTick, playWhiteboardClick } from "../../audio/soundEngine";
import { MAP_IDS } from "../../data/maps";
import { currentVetoAction } from "../../engine/career";
import * as F from "../../engine/career/fmCareer";
import { MAP_THEMES } from "../../engine/render3d/mapThemes";
import type { SiteMarks, VetoScene } from "../../engine/render3d/vetoScene";
import { useI18n } from "../../i18n";
import type { MapId } from "../../types";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { readScreen } from "../viewPrefs";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import type { MatchAsk } from "./MatchDialog";

const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Passadas da roleta do rival, em ms: corre e vai freando até parar no mapa. */
const HOPS = [130, 130, 145, 170, 215, 290];

/** Foto pequena da maquete, para a fila. No palco sem 3D entra a grande, de /maps/table. */
const Mini = ({ id }: { id: MapId }) => <img className="fm-mini" alt="" src={`/maps/mini/${id}.webp`} />;

/** Número que corre até o valor novo quando o mapa em cena muda. */
function Count({ value }: { value: number }) {
  const [shown, show] = useState(value),
    from = useRef(value);
  useEffect(() => {
    const start = performance.now(),
      a = from.current;
    if (a === value) return;
    let id = 0;
    const step = (now: number) => {
      const k = calmMotion() ? 1 : Math.min(1, (now - start) / 420),
        n = Math.round(a + (value - a) * (1 - (1 - k) ** 3));
      from.current = n;
      show(n);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value]);
  return <>{shown}</>;
}

/** Veto da partida: as maquetes dos sete mapas na mesa. O mapa banido desmorona; o que sobra é jogado. */
export default function FmVetoStage({
  s,
  set,
  w,
  next,
  onReady,
  close,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  /** O que fazer com o mapa decidido, ou null se o veto foi adiantado e a partida ainda não chegou. */
  next: MatchAsk | null;
  onReady: (ask: MatchAsk) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    stage = useRef<HTMLDivElement>(null),
    table = useRef<HTMLDivElement>(null),
    siteA = useRef<HTMLSpanElement>(null),
    siteB = useRef<HTMLSpanElement>(null),
    scene = useRef<VetoScene | null>(null),
    v = s.veto,
    o = w.opponent!,
    // O motor responde na hora; a tela mostra um passo de cada vez.
    [shown, reveal] = useState(v.steps.length),
    [assisted, assist] = useState(false),
    [solid, setSolid] = useState(false),
    /** Mapa caindo agora: o nome dele racha e leva o carimbo. */
    [hit, setHit] = useState<{ id: MapId; tag: string; pick: boolean } | null>(null),
    [leaving, leave] = useState(false),
    steps = v.steps.slice(0, shown),
    waiting = v.steps[shown],
    done = v.completed && !waiting,
    action = currentVetoAction(v),
    final = v.pickedMaps[0],
    mine = !waiting && !done,
    tip = mine ? F.suggestVetoMap(s) : null,
    gone = steps.filter((x) => x.action === "BAN").map((x) => x.mapId),
    left = MAP_IDS.filter((id) => !gone.includes(id)),
    open = left.filter((id) => !steps.some((x) => x.mapId === id)),
    [looking, look] = useState<MapId>(() => (done ? final : tip) ?? MAP_IDS[0]),
    // O mapa em cena pode ter acabado de sair da mesa. Na minha vez, o já escolhido também não vale.
    focus = done ? final : (mine ? open : left).includes(looking) ? looking : (tip ?? open[0] ?? left[0]),
    reel = left.join(),
    lastBan = steps.findLast((x) => x.by === "CT" && x.action === "BAN");

  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
  }, []);

  // Cena 3D: entra quando chega. Até lá, e sem WebGL, vale a foto da maquete.
  const first = useRef({ focus, reel: left });
  useEffect(() => {
    let off = false;
    const place = ({ a, b, shown: seen }: SiteMarks) => {
      for (const [el, [x, y]] of [[siteA.current, a], [siteB.current, b]] as const) {
        if (!el) continue;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.style.opacity = String(seen);
      }
    };
    void import("../../engine/render3d/vetoScene").then(({ VetoScene: Scene }) => {
      if (off || !table.current) return;
      try {
        const it = new Scene(table.current, getComputedStyle(table.current).getPropertyValue("--accent").trim() || "#78b4ff", {
          calm: calmMotion(),
          onMarks: place,
          onSlow: () => {
            it.dispose();
            scene.current = null;
            for (const el of [siteA.current, siteB.current]) if (el) el.style.opacity = "0";
            setSolid(false);
          },
        });
        scene.current = it;
        it.setReel(first.current.reel);
        it.focus(first.current.focus);
        setSolid(true);
        void it.preload(first.current.reel);
      } catch (error) {
        console.warn("Veto sem 3D:", error);
      }
    }, () => {});
    return () => {
      off = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    const measure = () => {
      const r = stage.current?.getBoundingClientRect(),
        host = sheet.current;
      if (r && host) scene.current?.setStage({ x: r.x, y: r.y, width: r.width, height: r.height }, host.clientWidth, host.clientHeight);
    };
    measure();
    const eye = new ResizeObserver(measure);
    if (stage.current) eye.observe(stage.current);
    if (sheet.current) eye.observe(sheet.current);
    return () => eye.disconnect();
  }, [solid]);
  useEffect(() => scene.current?.setReel(reel.split(",") as MapId[]), [reel, solid]);
  useEffect(() => scene.current?.focus(focus, waiting?.by === "CT" ? 14 : 5.5), [focus, solid, waiting]);
  useEffect(() => {
    if (done) scene.current?.crown();
  }, [done, solid]);

  // Um passo por vez: o rival passeia pela mesa antes de escolher.
  const script = useRef({ open, assisted, tag: w.club.tag, rival: o.tag });
  useEffect(() => {
    script.current = { open, assisted, tag: w.club.tag, rival: o.tag };
  });
  useEffect(() => {
    if (!waiting) return;
    let off = false;
    const { mapId, by, action: what } = waiting,
      calm = calmMotion(),
      { open: table_, assisted: quick, tag, rival } = script.current;
    void (async () => {
      if (by === "CT") {
        const others = table_.filter((id) => id !== mapId);
        if (!calm && others.length > 1) {
          await wait(quick ? 150 : 450);
          for (const [i, ms] of (quick ? HOPS.slice(3) : HOPS).entries()) {
            if (off) return;
            look(others[(i * 2 + shown) % others.length]);
            playUiTick();
            await wait(ms);
          }
        }
        if (off) return;
        look(mapId);
        playWhiteboardClick();
        await wait(calm ? 700 : quick ? 380 : 650);
      }
      if (off) return;
      if (by === "SYS") {
        look(mapId);
        playMapDecided();
        await wait(calm ? 300 : 620);
        playCrowdRoar(0.55);
      } else {
        setHit({ id: mapId, tag: by === "TR" ? tag : rival, pick: what === "PICK" });
        if (what === "BAN") {
          playMapBan();
          await Promise.all([scene.current?.shatter(mapId), wait(calm ? 500 : 1150)]);
        } else {
          playMapDecided();
          await wait(900);
        }
      }
      if (off) return;
      setHit(null);
      reveal((n) => n + 1);
    })();
    return () => {
      off = true;
    };
  }, [waiting, shown]);

  useEffect(() => {
    if (!assisted || !tip) return;
    const id = setTimeout(() => {
      look(tip);
      set(F.stepFmVeto(s, tip));
    }, 520);
    return () => clearTimeout(id);
  }, [assisted, tip, s, set]);

  const choose = useCallback((id: MapId) => {
    playUiTick();
    look(id);
  }, []);
  // O palco fica no mapa decidido até o carimbo sair, mesmo quando ele veio da sugestão.
  const confirm = (id: MapId) => {
    look(id);
    set(F.stepFmVeto(s, id));
  };
  const arrows = (e: KeyboardEvent) => {
    const way = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!way || !mine || assisted) return;
    e.preventDefault();
    choose(open[(open.indexOf(focus) + way + open.length) % open.length]);
  };
  const go = async (ask: MatchAsk) => {
    leave(true);
    await Promise.race([scene.current?.plunge(), wait(1700)]);
    onReady(ask);
  };

  const [us, them] = [w.club.mapWinrates[focus], o.mapWinrates[focus]],
    edge = us - them,
    status = done
      ? t("fm.veto.result")
      : waiting?.by === "CT"
        ? t("fm.veto.theirs", { tag: o.tag })
        : waiting?.by === "SYS"
          ? t("fm.veto.left")
          : t((waiting?.action ?? action) === "PICK" ? "fm.veto.yourPick" : "fm.veto.yourBan"),
    turn = done ? "none" : (waiting?.by ?? "TR"),
    note = done || waiting?.by === "SYS"
      ? null
      : waiting || !lastBan
        ? tip && `${t("fm.veto.tip")}: ${mapName(tip)}`
        : t("fm.veto.took", { tag: o.tag, map: mapName(lastBan.mapId), mine: w.club.tag, a: w.club.mapWinrates[lastBan.mapId], b: o.mapWinrates[lastBan.mapId] });
  const side = (tag: string, value: number, lead: boolean) => (
    <p className="fm-vetoshow-odds" data-lead={lead || undefined}>
      <span>{tag}</span>
      <b><Count value={value} /><span>%</span></b>
      <span className="fm-vetoshow-bar" style={{ "--at": value / 100 } as CSSProperties} />
    </p>
  );
  const slot = (id: MapId, i: number) => {
    const step = steps.find((x) => x.mapId === id),
      club = step?.by === "TR" ? w.club : step?.by === "CT" ? o : null,
      what = step && t(step.action === "BAN" ? "tactics.ban" : step.action === "PICK" ? "tactics.pick" : "tactics.decider");
    return (
      <li key={id} style={{ "--i": i } as CSSProperties} data-step={step?.action} data-on={focus === id || undefined}>
        <button
          disabled={!mine || assisted || !!step}
          aria-pressed={focus === id}
          aria-label={`${what ? `${what} ${club?.tag ?? ""} ` : ""}${mapName(id)}. ${t("fm.veto.rates", { mine: w.club.tag, a: w.club.mapWinrates[id], theirs: o.tag, b: o.mapWinrates[id] })}`}
          onClick={() => choose(id)}
        >
          <Mini id={id} />
          <b>{mapName(id)}</b>
          {step ? (
            <small>{club && <Logo id={club.id} clubs={s.clubs} />}{what}</small>
          ) : (
            <small data-tip={tip === id || undefined}>{w.club.mapWinrates[id]}% <span>× {o.mapWinrates[id]}%</span></small>
          )}
        </button>
      </li>
    );
  };

  return (
    <dialog
      ref={sheet}
      className="fm-vetoshow"
      aria-labelledby="fm-veto-title"
      data-turn={turn}
      data-done={done || undefined}
      data-hit={hit && !hit.pick ? "" : undefined}
      data-leaving={leaving || undefined}
      style={{ "--map": `#${MAP_THEMES[focus].horizon.color.toString(16).padStart(6, "0")}` } as CSSProperties}
      onKeyDown={arrows}
      onClose={close}
    >
      <p className="fm-vetoshow-name" key={focus} aria-hidden="true">
        <span>{mapName(focus)}</span>
        <span>{mapName(focus)}</span>
      </p>
      <div className="fm-vetoshow-table" ref={table} />
      <span className="fm-vetoshow-site" ref={siteA} aria-hidden="true"><b>A</b></span>
      <span className="fm-vetoshow-site" ref={siteB} aria-hidden="true"><b>B</b></span>

      <header>
        <span className="fm-vetoshow-club" data-side="TR"><Logo id={w.club.id} clubs={s.clubs} /> <b>{w.club.tag}</b></span>
        <div>
          <small>{t("fm.pre.check.veto")} · {v.format}</small>
          <h2 id="fm-veto-title" role="status">{status}</h2>
          <span className="fm-vetoshow-pips" aria-hidden="true">
            {MAP_IDS.map((id, i) => <i key={id} data-by={steps[i]?.by} data-now={(!done && i === steps.length) || undefined} />)}
          </span>
        </div>
        <span className="fm-vetoshow-club" data-side="CT"><b>{o.tag}</b> <Logo id={o.id} clubs={s.clubs} /></span>
      </header>

      <div className="fm-vetoshow-stage" ref={stage}>
        {!solid && <img alt="" src={`/maps/table/${focus}.webp`} />}
        {hit && (
          <p className="fm-vetoshow-stamp" key={hit.id} data-pick={hit.pick || undefined}>
            {t(hit.pick ? "tactics.pick" : "tactics.ban")} {hit.tag}
          </p>
        )}
      </div>

      <div className="fm-vetoshow-call">
        {side(w.club.tag, us, edge > 0)}
        <div>
          <p>{edge ? t("fm.veto.edge", { tag: edge > 0 ? w.club.tag : o.tag, n: Math.abs(edge) }) : t("fm.veto.even")}</p>
          {done ? (
            next && (
              <button className="fm-cta" autoFocus disabled={leaving} onClick={() => void go(next)}>
                {next === "DELEGATE" ? t("fm.sim.title") : `${t("fm.match.play")} · ${readScreen() === "3D" ? "3D" : t("live.minimapa")}`}
                <Icon name="Avançar" size={20} />
              </button>
            )
          ) : (
            <button className="fm-cta" disabled={!mine || assisted} onClick={() => confirm(focus)}>
              {t(action === "PICK" ? "fm.veto.pickMap" : "fm.veto.banMap", { map: mapName(focus) })}
            </button>
          )}
        </div>
        {side(o.tag, them, edge < 0)}
      </div>

      <ol>{MAP_IDS.map(slot)}</ol>

      <footer>
        <button onClick={() => sheet.current?.close()}>{t(done ? "backstage.fechar" : "depth.cancelar")}</button>
        <p>{note}</p>
        {!done && <button disabled={assisted} onClick={() => assist(true)}>{t("coach.leave")}</button>}
      </footer>
    </dialog>
  );
}
