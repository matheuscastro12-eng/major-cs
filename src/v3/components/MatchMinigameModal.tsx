import { useI18n, td } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as Press } from "react";
import * as audio from "../audio/soundEngine";
import {
  flickMarks,
  holdBpmAt,
  holdMarks,
  MINIGAME_LEAD_MS as LEAD_MS,
  scorePlay,
  sprayMarks,
} from "../engine/minigames/matchMinigames";
import type {
  FlickChallenge,
  HoldChallenge,
  MinigameResult,
  PointerKind,
  SprayChallenge,
  SprayPoint,
} from "../engine/minigames/matchMinigames";
import type { Side } from "../types";
import { Icon } from "./CsIcons";
import { GAME, gradeOf } from "./minigameGrade";

export type Challenge = FlickChallenge | SprayChallenge | HoldChallenge;
/** O gesto acabou. Quem dá a nota é scorePlay, com os mesmos números que vão para o servidor. */
type End = (marks: number[], aspect?: number) => void;

export default function MatchMinigameModal({
  title,
  make,
  onDone,
  bonus,
  onSkip,
  skipLabel,
  doneLabel,
  backdrop,
  foe,
}: {
  title: string;
  /** Lado do adversário na mira. */
  foe: Side;
  /** Monta o desafio com o ponteiro que tocou em Começar: dedo ganha janela maior. */
  make: (pointer: PointerKind) => Challenge | null;
  onDone: (result: MinigameResult) => void;
  /** O que a nota vale nesta partida, pronto para exibir. */
  bonus: (result: MinigameResult) => string;
  onSkip: () => void;
  skipLabel: string;
  doneLabel?: string;
  /** Imagem do mapa atrás do mini-game quando não há cena 3D. */
  backdrop?: string;
}) {
  const { t } = useI18n();
  const [opened, start] = useState<{ game: Challenge; pointer: PointerKind } | null>(null),
    game = opened?.game,
    [result, finish] = useState<MinigameResult | null>(null),
    sheet = useRef<HTMLDialogElement>(null),
    // Só para o texto de abertura; o desafio que vale nasce no toque.
    [kind] = useState(() => make("mouse")?.kind ?? "FLICK"),
    info = GAME[kind],
    grade = result && gradeOf(result.quality);
  useEffect(() => {
    sheet.current?.showModal();
  }, []);
  function end(marks: number[], aspect = 1) {
    if (!opened) return;
    const r = scorePlay(opened.game, { pointer: opened.pointer, aspect: Math.round(aspect * 10_000) / 10_000 || 1, marks });
    if (!r) return;
    finish(r);
    if (r.kills > 0) audio.playKillDink(r.quality > 0.8);
    navigator.vibrate?.(r.success ? 40 : [30, 40, 30]);
  }
  return (
    <dialog
      ref={sheet}
      className="minigame"
      aria-label={td(title)}
      data-phase={result ? "done" : game ? "play" : "ask"}
      style={backdrop ? ({ "--table": `url(${backdrop})` } as CSSProperties) : undefined}
      onCancel={(e) => {
        e.preventDefault();
        if (!game) onSkip();
      }}
    >
      <div className="minigame-text">
        <p className="call-where"><b>{td(title)}</b></p>
        <h2>{t(info.name)}</h2>
        {result ? (
          <>
            <p role="status">{bonus(result)}</p>
            <div><button className="call-go" autoFocus onClick={() => onDone(result)}>{doneLabel ?? t("minigame.voltarAoRound")}<Icon name="Avançar" size={20} /></button></div>
          </>
        ) : (
          <>
            <p>{t(info.how)}</p>
            {!game && (
              <div>
                <button
                  className="call-go"
                  autoFocus
                  onClick={(e) => {
                    const native = e.nativeEvent as unknown as { pointerType?: string };
                    const pointer = native.pointerType === "touch" ? "touch" : "mouse", made = make(pointer);
                    if (made) start({ game: made, pointer });
                  }}
                >
                  {t("minigame.comecar")}
                  <Icon name={info.icon} size={22} />
                </button>
                <button className="call-skip" onClick={onSkip}>{skipLabel}</button>
              </div>
            )}
          </>
        )}
      </div>
      <div className="minigame-stage">
        {result ? (
          <p className="minigame-grade" data-grade={grade}>{grade}</p>
        ) : !game ? (
          <Demo kind={kind} foe={foe} />
        ) : game.kind === "FLICK" ? (
          <Flick game={game} foe={foe} end={end} />
        ) : game.kind === "SPRAY" ? (
          <Spray game={game} foe={foe} end={end} />
        ) : (
          <Hold game={game} end={end} />
        )}
      </div>
    </dialog>
  );
}
/** Quem está do outro lado da mira. O círculo tracejado é a cabeça e o de fora é o corpo: os mesmos da conta. */
const Foe = ({ side }: { side: Side }) => (
  <>
    <img alt="" draggable={false} src={`/art/foe-${side.toLowerCase()}.webp`} />
    <span className="body" />
    <span className="head" />
    <span className="ring" />
  </>
);
/** O gesto, em repetição, antes de valer. */
function Demo({ kind, foe }: { kind: Challenge["kind"]; foe: Side }) {
  if (kind === "FLICK")
    return (
      <div className="range" data-demo aria-hidden="true">
        <div className="target" style={{ left: "58%", top: "44%", "--head": "13cqmin", "--body": "34cqmin" } as CSSProperties}><Foe side={foe} /></div>
        <span className="demo-aim" />
      </div>
    );
  if (kind === "SPRAY")
    return (
      <div className="range" data-demo aria-hidden="true">
        <div className="target" data-still style={{ left: "50%", top: "24%", "--head": "13cqmin", "--body": "26cqmin" } as CSSProperties}><Foe side={foe} /></div>
        <svg viewBox="0 0 100 100"><path d="M50 24C49 40 46 54 42 62S30 74 34 78s30 2 34-4" /></svg>
        <span className="demo-trace" />
      </div>
    );
  return (
    <div className="holding" data-demo aria-hidden="true">
      <div className="gauge">
        <span className="zone good" style={{ left: "56%", width: "22%" }} />
        <span className="zone perfect" style={{ left: "63%", width: "8%" }} />
        <span className="fill" />
      </div>
      <span className="grip"><Icon name={GAME[kind].icon} size={52} /></span>
    </div>
  );
}
/** Relógio do gesto: começa depois da folga e avisa uma vez quando o tempo acaba. */
function useGestureClock(durationMs: number, expire: () => void) {
  const [ms, tick] = useState(-LEAD_MS),
    zero = useRef(0),
    last = useRef(expire);
  useEffect(() => {
    last.current = expire;
  });
  useEffect(() => {
    let id = 0;
    zero.current = performance.now() + LEAD_MS;
    const step = () => {
      const at = performance.now() - zero.current;
      tick(at);
      if (at >= durationMs) last.current();
      else id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [durationMs]);
  return { t: ms, now: () => performance.now() - zero.current };
}
const spot = (e: Press<HTMLElement>) => {
  const box = e.currentTarget.getBoundingClientRect();
  return {
    x: (e.clientX - box.left) / box.width,
    y: (e.clientY - box.top) / box.height,
    aspect: box.width / box.height,
  };
};
function Flick({
  game,
  foe,
  end,
}: {
  game: FlickChallenge;
  foe: Side;
  end: End;
}) {
  const { t } = useI18n();
  const over = useRef(false),
    close: End = (marks, aspect) => {
      if (over.current) return;
      over.current = true;
      end(marks, aspect);
    },
    { t: ms, now } = useGestureClock(game.durationMs, () =>
      close([]),
    ),
    ring = Math.max(0, 1 - Math.max(0, ms) / game.ringMs),
    near = Math.abs(ms - game.ringMs) <= game.goodMs;
  return (
    <div
      className="range"
      onPointerDown={(e) => {
        if (now() < 0) return;
        audio.playWeaponShot(game.weapon);
        const { x, y, aspect } = spot(e);
        close(flickMarks({ x, y, atMs: now() }), aspect);
      }}
    >
      {ms >= 0 && (
        <div
          className={"target " + (near ? "near" : "")}
          style={
            {
              left: game.target.x * 100 + "%",
              top: game.target.y * 100 + "%",
              "--head": game.headRadius * 200 + "cqmin",
              "--body": game.bodyRadius * 200 + "cqmin",
              "--ring": 1 + ring * 2.4,
            } as CSSProperties
          }
        >
          <Foe side={foe} />
        </div>
      )}
      {ms < 0 && <b>{t("minigame.miraPronta")}</b>}
      {game.noscope && <small>{t("minigame.semLunetaAlvoMenor")}</small>}
    </div>
  );
}
function Spray({
  game,
  foe,
  end,
}: {
  game: SprayChallenge;
  foe: Side;
  end: End;
}) {
  const { t } = useI18n();
  const path = useRef<SprayPoint[]>([]),
    aspect = useRef(1),
    zero = useRef(0),
    [ms, tick] = useState<number | null>(null),
    [dot, move] = useState<{ x: number; y: number } | null>(null),
    [holes, hit] = useState<{ x: number; y: number }[]>([]),
    over = useRef(false);
  function close() {
    if (over.current) return;
    over.current = true;
    end(sprayMarks(game, path.current), aspect.current);
  }
  const last = useRef(close),
    finger = useRef({ x: 0, y: 0 }),
    fired = useRef(0);
  useEffect(() => {
    last.current = close;
  });
  const running = ms !== null;
  useEffect(() => {
    if (!running) return;
    let id = 0;
    const step = () => {
      const at = performance.now() - zero.current;
      tick(at);
      // Dedo parado não gera evento, mas continua na tela.
      path.current.push({ ...finger.current, atMs: at });
      // Cada bala marca onde pegou: o desvio é o mesmo que a nota mede.
      const from = path.current[0], aim = game.guide[0];
      while (fired.current < game.guide.length && game.guide[fired.current].atMs <= at) {
        const g = game.guide[fired.current++];
        const hole = { x: aim.x + finger.current.x - from.x - (g.x - aim.x), y: aim.y + finger.current.y - from.y - (g.y - aim.y) };
        hit((all) => [...all, hole]);
        if (fired.current > 1) audio.playWeaponShot(game.weapon);
      }
      if (at >= game.durationMs) last.current();
      else id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [running, game]);
  function add(e: Press<HTMLElement>) {
    const p = spot(e);
    aspect.current = p.aspect;
    path.current.push({
      x: p.x,
      y: p.y,
      atMs: Math.max(0, performance.now() - zero.current),
    });
    finger.current = { x: p.x, y: p.y };
    move(p);
  }
  const at = ms ?? 0,
    bullet = game.guide.findLast((g) => g.atMs <= at) ?? game.guide[0];
  return (
    <div
      className="range"
      onPointerDown={(e) => {
        if (running) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        zero.current = performance.now();
        add(e);
        tick(0);
        audio.playWeaponShot(game.weapon);
      }}
      onPointerMove={(e) => {
        if (running && e.buttons) add(e);
      }}
      onPointerUp={() => running && close()}
      onPointerCancel={() => running && close()}
    >
      <div
        className="target"
        data-still
        style={{ left: game.guide[0].x * 100 + "%", top: game.guide[0].y * 100 + "%", "--head": game.tolerance * 200 + "cqmin", "--body": game.tolerance * 400 + "cqmin" } as CSSProperties}
      >
        <Foe side={foe} />
      </div>
      {holes.map((h, i) => <span key={i} className="hole" style={{ left: h.x * 100 + "%", top: h.y * 100 + "%" }} />)}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <polyline
          points={game.guide.map((g) => `${g.x * 100},${g.y * 100}`).join(" ")}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span
        className="bead"
        style={{ left: bullet.x * 100 + "%", top: bullet.y * 100 + "%" }}
      />
      {dot && (
        <span
          className="bead finger"
          style={{ left: dot.x * 100 + "%", top: dot.y * 100 + "%" }}
        />
      )}
      {!running && <b>{t("minigame.segureNoPontoEArraste")}</b>}
    </div>
  );
}
function Hold({
  game,
  end,
}: {
  game: HoldChallenge;
  end: End;
}) {
  const { t } = useI18n();
  const pressed = useRef<number | null>(null),
    [since, hold] = useState<number | null>(null),
    over = useRef(false);
  function close(releasedAt: number | null) {
    if (over.current) return;
    over.current = true;
    end(holdMarks(pressed.current, releasedAt));
  }
  const { t: ms, now } = useGestureClock(game.durationMs, () => close(null)),
    held = since === null ? 0 : Math.max(0, ms - since),
    span = game.holdMs * 1.5,
    beat = 60 / holdBpmAt(game, held),
    beatRef = useRef(beat);
  useEffect(() => {
    beatRef.current = beat;
  });
  useEffect(() => {
    if (since === null) return;
    let id = 0;
    const thump = () => {
      audio.playHeartbeat(0.7);
      navigator.vibrate?.(12);
      id = window.setTimeout(thump, beatRef.current * 1000);
    };
    thump();
    return () => clearTimeout(id);
  }, [since]);
  const press = () => {
      if (pressed.current !== null || now() < 0) return;
      pressed.current = now();
      hold(pressed.current);
    },
    release = () => {
      if (pressed.current !== null) close(now());
    };
  return (
    <div className="holding">
      <div className="gauge">
        <span
          className="zone good"
          style={{
            left: (100 * (game.holdMs - game.goodMs)) / span + "%",
            width: (200 * game.goodMs) / span + "%",
          }}
        />
        <span
          className="zone perfect"
          style={{
            left: (100 * (game.holdMs - game.perfectMs)) / span + "%",
            width: (200 * game.perfectMs) / span + "%",
          }}
        />
        <span
          className="fill"
          style={{ width: Math.min(100, (100 * held) / span) + "%" }}
        />
      </div>
      <button
        className="grip"
        style={{ animationDuration: beat + "s" }}
        data-held={since !== null}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          press();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            if (!e.repeat) press();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") release();
        }}
      >
        {ms < 0 ? t("minigame.prepareSe") : since === null ? t("minigame.segurar") : t("minigame.solteNaFaixa")}
      </button>
      <small>{t("minigame.bpm", { holdBpmAt: Math.round(holdBpmAt(game, held)) })}</small>
    </div>
  );
}
