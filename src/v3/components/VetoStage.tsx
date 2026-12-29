import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { playCrowdRoar, playMapBan, playMapDecided, playUiTick, playWhiteboardClick } from "../audio/soundEngine";
import { MAP_IDS } from "../data/maps";
import { currentVetoAction } from "../engine/career";
import { MAP_THEMES } from "../engine/render3d/mapThemes";
import type { SiteMarks, VetoScene } from "../engine/render3d/vetoScene";
import { rivalOpened } from "../engine/mapVeto";
import type { VetoSide } from "../engine/mapVeto";
import { getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";
import { useI18n } from "../i18n";
import type { MapId, VetoState } from "../types";
import { Icon } from "./CsIcons";
import { mapName } from "./career/fmWeek";
import { buildAhead, holdWarmup, warmMatch, warmModels } from "./matchWarmup";
import { calm as calmMotion, ms as timeOf } from "./motion/tokens";
import { Logo } from "./PlayerJerseyPortrait";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
/** Passadas da roleta do rival, em ms: corre e vai freando até parar no mapa. */
const HOPS = [130, 130, 145, 170, 215, 290];
/** O veto do assistente em revista, em ms: cada mapa chega e cai em 0,7 s, e o que decide fica mais. */
const REVIEW = { come: 200, fall: 500, last: 900 };
/** A maquete costuma chegar antes disto. Passou, entra a foto dela. */
const PHOTO_MS = 1200;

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

type TableSide = Omit<VetoSide, "mapWinrates"> & Partial<Pick<VetoSide, "mapWinrates">>;

/** Veto da partida: as maquetes dos sete mapas na mesa. O mapa banido desmorona; o que sobra é jogado. */
export default function VetoStage({ veto: v, tip: advice, onStep, onAssist, us: mineSide, them: o, sec, clubs, goLabel, opens = true, onGo, close }: {
  /** Sem o aproveitamento por mapa (partida online), a tela não inventa vantagem. */
  us: TableSide;
  them: TableSide;
  /** Relógio do servidor, no online. */
  sec?: number;
  veto: VetoState;
  /** O que o assistente faria agora. */
  tip: MapId | null;
  onStep: (id: MapId) => void;
  /** O assistente termina o veto de uma vez, e a tela só mostra o que ele fez. */
  onAssist?: () => void;
  /** Clubes do save, para o escudo da org própria. */
  clubs?: RealClub[];
  /** Texto do botão com o mapa decidido, ou null se o veto foi adiantado e a partida ainda não chegou. */
  goLabel: string | null;
  /** O botão abre a partida: a câmera mergulha no mapa e a tela de carregamento continua deste palco. */
  opens?: boolean;
  onGo: () => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    stage = useRef<HTMLDivElement>(null),
    table = useRef<HTMLDivElement>(null),
    siteA = useRef<HTMLSpanElement>(null),
    siteB = useRef<HTMLSpanElement>(null),
    scene = useRef<VetoScene | null>(null),
    // O motor responde na hora; a tela mostra um passo de cada vez.
    // O rival que abriu a mesa mostra o passo dele quando a pessoa chega.
    [seen, reveal] = useState(() => (v.steps.length === 1 && rivalOpened(v) ? 0 : v.steps.length)),
    /** Com o assistente, a tela passa os mapas em revista ou vai direto ao fim. */
    [assisted, assist] = useState<"review" | "end" | null>(null),
    shown = assisted === "end" ? v.steps.length : seen,
    [solid, setSolid] = useState(false),
    // Sem a maquete em 3D, a foto dela.
    [photo, showPhoto] = useState(false),
    // As imagens da mesa já chegaram: daqui em diante a rede é da partida.
    [laid, lay] = useState(false),
    /** Mapa caindo agora: o nome dele racha e leva o carimbo. */
    [hit, setHit] = useState<{ id: MapId; tag: string; pick: boolean } | null>(null),
    [leaving, leave] = useState<"dive" | "close" | null>(null),
    steps = v.steps.slice(0, shown),
    waiting = v.steps[shown],
    done = v.completed && !waiting,
    action = currentVetoAction(v),
    final = v.pickedMaps[0],
    // Contra gente, a vez do rival pode estar aberta sem passo nenhum para mostrar.
    theirs = waiting ? waiting.by === "CT" : !done && v.nextTurn === "AI",
    mine = !waiting && !done && !theirs,
    rated = mineSide.mapWinrates && o.mapWinrates,
    tip = mine ? advice : null,
    gone = steps.filter((x) => x.action === "BAN").map((x) => x.mapId),
    left = MAP_IDS.filter((id) => !gone.includes(id)),
    open = left.filter((id) => !steps.some((x) => x.mapId === id)),
    [looking, look] = useState<MapId>(() => (done ? final : tip) ?? MAP_IDS[0]),
    // O mapa em cena pode ter acabado de sair da mesa. Na minha vez, o já escolhido também não vale.
    focus = done ? final : assisted && waiting ? waiting.mapId : (mine ? open : left).includes(looking) ? looking : (tip ?? open[0] ?? left[0]),
    reel = left.join(),
    lastBan = steps.findLast((x) => x.by === "CT" && x.action === "BAN");

  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
  }, []);

  // Cena 3D: entra quando chega. Demorou, ou sem WebGL, vale a foto da maquete.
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
    void import("../engine/render3d/vetoScene").then(({ VetoScene: Scene }) => {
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
            showPhoto(true);
          },
        });
        scene.current = it;
        it.setReel(first.current.reel);
        it.focus(first.current.focus);
        setSolid(true);
        void it.preload(first.current.reel).then(() => !off && lay(true));
      } catch (error) {
        console.warn("Veto sem 3D:", error);
        showPhoto(true);
        lay(true);
      }
    }, () => {
      if (off) return;
      showPhoto(true);
      lay(true);
    });
    const late = setTimeout(() => showPhoto(true), PHOTO_MS);
    return () => {
      off = true;
      clearTimeout(late);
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
  useEffect(() => scene.current?.focus(focus, assisted ? 16 : waiting?.by === "CT" ? 14 : 5.5), [focus, solid, waiting, assisted]);
  useEffect(() => {
    if (assisted) scene.current?.hurry();
  }, [assisted, solid]);
  useEffect(() => {
    if (done) scene.current?.crown();
  }, [done, solid]);
  // Primeiro as imagens da mesa. Depois delas, ou já no mergulho, chega o que a partida vai pedir, e o mapa decidido, que o assistente entrega
  // antes de a mesa mostrar, começa a ser montado.
  const free = laid || leaving === "dive",
    early = free && opens;
  useEffect(() => (free ? undefined : holdWarmup()), [free]);
  useEffect(() => {
    if (early) warmModels();
  }, [early]);
  useEffect(() => {
    if (!early || !v.completed) return;
    warmMatch(final);
    return buildAhead(final);
  }, [early, v.completed, final]);

  // Um passo por vez: o rival passeia pela mesa antes de escolher.
  const script = useRef({ open, tag: mineSide.tag, rival: o.tag });
  useEffect(() => {
    script.current = { open, tag: mineSide.tag, rival: o.tag };
  });
  useEffect(() => {
    if (!waiting) return;
    let off = false;
    const { mapId, by, action: what } = waiting,
      calm = calmMotion(),
      quick = !!assisted,
      { open: table_, tag, rival } = script.current;
    void (async () => {
      if (quick) {
        if (by !== "SYS") await wait(REVIEW.come);
      } else if (by === "CT") {
        const others = table_.filter((id) => id !== mapId);
        if (!calm && others.length > 1) {
          await wait(450);
          for (const [i, ms] of HOPS.entries()) {
            if (off) return;
            look(others[(i * 2 + shown) % others.length]);
            playUiTick();
            await wait(ms);
          }
        }
        if (off) return;
        look(mapId);
        playWhiteboardClick();
        await wait(calm ? 700 : 650);
      }
      if (off) return;
      if (by === "SYS") {
        look(mapId);
        playMapDecided();
        await wait(quick ? REVIEW.last : calm ? 300 : 620);
        if (off) return;
        playCrowdRoar(0.55);
      } else {
        setHit({ id: mapId, tag: by === "TR" ? tag : rival, pick: what === "PICK" });
        if (what === "BAN") {
          playMapBan();
          const fall = scene.current?.shatter(mapId, quick ? REVIEW.fall / 1000 : undefined);
          // Na revista quem manda é o relógio: aparelho lento não estica os cinco segundos.
          await (quick ? wait(REVIEW.fall) : Promise.all([fall, wait(calm ? 500 : 1150)]));
        } else {
          playMapDecided();
          await wait(quick ? REVIEW.fall : 900);
        }
      }
      if (off) return;
      setHit(null);
      reveal((n) => n + 1);
    })();
    return () => {
      off = true;
    };
  }, [waiting, shown, assisted]);

  const ended = useRef(0);
  const toEnd = () => {
    ended.current = performance.now();
    setHit(null);
    assist("end");
    playMapDecided();
  };
  const delegate = () => {
    if (calmMotion()) toEnd();
    else assist("review");
    onAssist?.();
  };

  const choose = useCallback((id: MapId) => {
    playUiTick();
    look(id);
  }, []);
  // O palco fica no mapa decidido até o carimbo sair, mesmo quando ele veio da sugestão.
  const confirm = (id: MapId) => {
    look(id);
    onStep(id);
  };
  const arrows = (e: KeyboardEvent) => {
    // Enter segurado não atravessa o veto e abre a partida.
    if (e.key === "Enter" && e.repeat) e.preventDefault();
    const way = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!way || !mine || assisted) return;
    e.preventDefault();
    choose(open[(open.indexOf(focus) + way + open.length) % open.length]);
  };
  const shut = (then: () => void) => {
    leave("close");
    setTimeout(then, timeOf("--m-quick"));
  };
  const go = async () => {
    // Toque duplo para ver o resultado não abre a partida junto.
    if (performance.now() - ended.current < 400) return;
    if (!opens) return shut(onGo);
    leave("dive");
    await Promise.race([scene.current?.plunge() ?? wait(timeOf("--m-move")), wait(1700)]);
    onGo();
  };

  const [us, them] = rated ? [mineSide.mapWinrates![focus], o.mapWinrates![focus]] : [0, 0],
    edge = us - them,
    status = done
      ? t("fm.veto.result")
      : assisted
        ? t("fm.veto.assisted")
        : theirs
          ? t("fm.veto.theirs", { tag: o.tag })
          : waiting?.by === "SYS"
            ? t("fm.veto.left")
            : t((waiting?.action ?? action) === "PICK" ? "fm.veto.yourPick" : "fm.veto.yourBan"),
    turn = done ? "none" : (waiting?.by ?? (theirs ? "CT" : "TR")),
    note = !rated || done || assisted || waiting?.by === "SYS"
      ? null
      : !shown
        ? t("fm.veto.coin", { tag: rivalOpened(v) ? o.tag : mineSide.tag })
      : waiting || !lastBan
        ? tip && `${t("fm.veto.tip")}: ${mapName(tip)}`
        : t("fm.veto.took", { tag: o.tag, map: mapName(lastBan.mapId), mine: mineSide.tag, a: mineSide.mapWinrates![lastBan.mapId], b: o.mapWinrates![lastBan.mapId] });
  // Time sem escudo (mix, elenco do Ultimate) fica só com a tag.
  const crest = (id: string) => (getClubById(id, clubs) ?? getClubById(id)) && <Logo id={id} clubs={clubs} />,
    // Os dois do alto sobem do cartaz do pré-jogo.
    badge = (id: string) => crest(id) && <span data-travel={`escudo-${id}`}>{crest(id)}</span>;
  const side = (tag: string, value: number, lead: boolean) => (
    <p className="fm-vetoshow-odds" data-lead={lead || undefined}>
      <span>{tag}</span>
      <b><Count value={value} /><span>%</span></b>
      <span className="fm-vetoshow-bar" style={{ "--at": value / 100 } as CSSProperties} />
    </p>
  );
  const slot = (id: MapId, i: number) => {
    const step = steps.find((x) => x.mapId === id),
      club = step?.by === "TR" ? mineSide : step?.by === "CT" ? o : null,
      what = step && t(step.action === "BAN" ? "tactics.ban" : step.action === "PICK" ? "tactics.pick" : "tactics.decider");
    return (
      <li key={id} style={{ "--i": i } as CSSProperties} data-step={step?.action} data-on={focus === id || undefined}>
        <button
          disabled={!mine || !!assisted || !!step}
          aria-pressed={focus === id}
          aria-label={`${what ? `${what} ${club?.tag ?? ""} ` : ""}${mapName(id)}${rated ? `. ${t("fm.veto.rates", { mine: mineSide.tag, a: mineSide.mapWinrates![id], theirs: o.tag, b: o.mapWinrates![id] })}` : ""}`}
          onClick={() => choose(id)}
        >
          <Mini id={id} />
          <b>{mapName(id)}</b>
          {step ? (
            <small>{club && crest(club.id)}{what}</small>
          ) : rated && (
            <small data-tip={tip === id || undefined}>{mineSide.mapWinrates![id]}% <span>× {o.mapWinrates![id]}%</span></small>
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
      data-review={(assisted && !done) || undefined}
      data-leaving={leaving ?? undefined}
      data-screen-keep={leaving === "dive" || undefined}
      style={{ "--map": `#${MAP_THEMES[focus].horizon.color.toString(16).padStart(6, "0")}` } as CSSProperties}
      onKeyDown={arrows}
      onCancel={(e) => !rated && e.preventDefault()}
      onClose={close}
    >
      <p className="fm-vetoshow-name" aria-hidden="true">
        {["alto", "baixo"].map((half) => <span key={half + focus}>{mapName(focus)}</span>)}
      </p>
      <div className="fm-vetoshow-table" ref={table} />
      <span className="fm-vetoshow-site" ref={siteA} aria-hidden="true"><b>A</b></span>
      <span className="fm-vetoshow-site" ref={siteB} aria-hidden="true"><b>B</b></span>

      <header>
        <span className="fm-vetoshow-club" data-side="TR">{badge(mineSide.id)} <b>{mineSide.tag}</b></span>
        <div>
          <small>{t("fm.pre.check.veto")} · {v.format}</small>
          <h2 id="fm-veto-title" role="status">{status}</h2>
          <span className="fm-vetoshow-pips" aria-hidden="true">
            {MAP_IDS.map((id, i) => <i key={id} data-by={steps[i]?.by} data-now={(!done && i === steps.length) || undefined} />)}
          </span>
        </div>
        <span className="fm-vetoshow-club" data-side="CT"><b>{o.tag}</b> {badge(o.id)}</span>
      </header>

      <div className="fm-vetoshow-stage" ref={stage}>
        {photo && !solid && <img alt="" src={`/maps/table/${focus}.webp`} />}
        {hit && (
          <p className="fm-vetoshow-stamp" key={hit.id} data-pick={hit.pick || undefined}>
            {t(hit.pick ? "tactics.pick" : "tactics.ban")} {hit.tag}
          </p>
        )}
      </div>

      <div className="fm-vetoshow-call">
        {rated ? side(mineSide.tag, us, edge > 0) : <span />}
        <div>
          <p>{sec !== undefined ? !done && t("freeze.left", { n: sec }) : edge ? t(Math.abs(edge) === 1 ? "fm.veto.edgeOne" : "fm.veto.edge", { tag: edge > 0 ? mineSide.tag : o.tag, n: Math.abs(edge) }) : t("fm.veto.even")}</p>
          {done ? (
            goLabel && (
              <button key="go" className="fm-cta" autoFocus disabled={!!leaving} onClick={() => void go()}>
                {goLabel}
                <Icon name="Avançar" size={20} />
              </button>
            )
          ) : assisted ? (
            <button key="end" className="fm-outline fm-vetoshow-end" autoFocus onClick={toEnd}>
              {t(window.matchMedia("(pointer: coarse)").matches ? "fm.veto.endTap" : "fm.veto.endClick")}
            </button>
          ) : (
            <button className="fm-cta" disabled={!mine} onClick={() => confirm(focus)}>
              {t(action === "PICK" ? "fm.veto.pickMap" : "fm.veto.banMap", { map: mapName(focus) })}
            </button>
          )}
        </div>
        {rated ? side(o.tag, them, edge < 0) : <span />}
      </div>

      <ol>{MAP_IDS.map(slot)}</ol>

      <footer>
        {rated && <button onClick={() => shut(() => sheet.current?.close())}>{t(done ? "backstage.fechar" : "depth.cancelar")}</button>}
        <p>{note}</p>
        {onAssist && !done && <button disabled={!!assisted} onClick={delegate}>{t("coach.leave")}</button>}
      </footer>
    </dialog>
  );
}
