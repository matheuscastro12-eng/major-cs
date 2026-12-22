import { useI18n, td, tk } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as Press } from "react";
import * as audio from "../audio/soundEngine";
import {
  holdBpmAt,
  scoreFlick,
  scoreHold,
  scoreSpray,
} from "../engine/minigames/matchMinigames";
import type {
  FlickChallenge,
  HoldChallenge,
  MinigameResult,
  PointerKind,
  SprayChallenge,
  SprayPoint,
} from "../engine/minigames/matchMinigames";
import { Icon } from "./CsIcons";
import { gradeOf } from "./minigameGrade";

export type Challenge = FlickChallenge | SprayChallenge | HoldChallenge;
const INFO: Record<Challenge["kind"], { name: string; how: string }> = {
  FLICK: { name: tk("minigame.flick"), how: tk("minigame.toqueNaCabecaQuandoOAnel") },
  SPRAY: {
    name: tk("minigame.spray"),
    how: tk("minigame.segureESigaOPontoEle"),
  },
  POP_FLASH: {
    name: tk("minigame.popFlash"),
    how: tk("minigame.segureOBotaoSolteQuandoA"),
  },
  DEFUSE_NINJA: {
    name: tk("minigame.defuseNinja"),
    how: tk("minigame.segureOKitNoRitmoDo"),
  },
};
/** Folga para o dedo chegar depois do toque em Começar. */
const LEAD_MS = 700;

export default function MatchMinigameModal({
  title,
  make,
  onDone,
  bonus,
  onSkip,
  skipLabel,
}: {
  title: string;
  /** Monta o desafio com o ponteiro que tocou em Começar: dedo ganha janela maior. */
  make: (pointer: PointerKind) => Challenge | null;
  onDone: (result: MinigameResult) => void;
  /** O que a nota vale nesta partida, pronto para exibir. */
  bonus: (result: MinigameResult) => string;
  onSkip: () => void;
  skipLabel: string;
}) {
  const { t } = useI18n();
  const [game, start] = useState<Challenge | null>(null),
    [result, finish] = useState<MinigameResult | null>(null),
    sheet = useRef<HTMLDialogElement>(null),
    // Só para o texto de abertura; o desafio que vale nasce no toque.
    [kind] = useState(() => make("mouse")?.kind ?? "FLICK"),
    info = INFO[kind],
    grade = result && gradeOf(result.quality);
  useEffect(() => {
    sheet.current?.showModal();
  }, []);
  function end(r: MinigameResult) {
    finish(r);
    if (r.kills > 0) audio.playKillDink(r.quality > 0.8);
    navigator.vibrate?.(r.success ? 40 : [30, 40, 30]);
  }
  return (
    <dialog
      ref={sheet}
      className="minigame"
      aria-label={td(title)}
      onCancel={(e) => {
        e.preventDefault();
        if (!game) onSkip();
      }}
    >
      <small>{td(title)}</small>
      <strong>
        <Icon
          name={
            {
              FLICK: "AWP",
              SPRAY: "Tática",
              POP_FLASH: "flash",
              DEFUSE_NINJA: "kit",
            }[kind]
          }
          size={32}
        />
        {td(info.name)}
      </strong>
      {!game && (
        <>
          <p>{td(info.how)}</p>
          <div className="flex">
            <button
              className="action"
              onClick={(e) => {
                const native = e.nativeEvent as unknown as {
                  pointerType?: string;
                };
                start(make(native.pointerType === "touch" ? "touch" : "mouse"));
              }}
            >{t("minigame.comecar")}</button>
            <button onClick={onSkip}>{skipLabel}</button>
          </div>
        </>
      )}
      {game && !result && (
        <>
          <p>{td(info.how)}</p>
          {game.kind === "FLICK" ? (
            <Flick game={game} end={end} />
          ) : game.kind === "SPRAY" ? (
            <Spray game={game} end={end} />
          ) : (
            <Hold game={game} end={end} />
          )}
        </>
      )}
      {result && (
        <div className="graded">
          <b className={"grade " + grade}>{grade}</b>
          <p>{bonus(result)}</p>
          <button className="action" onClick={() => onDone(result)}>{t("minigame.voltarAoRound")}</button>
        </div>
      )}
    </dialog>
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
  end,
}: {
  game: FlickChallenge;
  end: (r: MinigameResult) => void;
}) {
  const { t } = useI18n();
  const over = useRef(false),
    close = (r: MinigameResult) => {
      if (over.current) return;
      over.current = true;
      end(r);
    },
    { t: ms, now } = useGestureClock(game.durationMs, () =>
      close(scoreFlick(game, null)),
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
        close(scoreFlick(game, { x, y, atMs: now() }, aspect));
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
          <span className="body" />
          <span className="head" />
          <span className="ring" />
        </div>
      )}
      {ms < 0 && <b>{t("minigame.miraPronta")}</b>}
      {game.noscope && <small>{t("minigame.semLunetaAlvoMenor")}</small>}
    </div>
  );
}
function Spray({
  game,
  end,
}: {
  game: SprayChallenge;
  end: (r: MinigameResult) => void;
}) {
  const { t } = useI18n();
  const path = useRef<SprayPoint[]>([]),
    aspect = useRef(1),
    zero = useRef(0),
    [ms, tick] = useState<number | null>(null),
    [dot, move] = useState<{ x: number; y: number } | null>(null),
    over = useRef(false);
  function close() {
    if (over.current) return;
    over.current = true;
    end(scoreSpray(game, path.current, aspect.current));
  }
  const last = useRef(close),
    finger = useRef({ x: 0, y: 0 });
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
      if (at >= game.durationMs) last.current();
      else id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [running, game.durationMs]);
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
  end: (r: MinigameResult) => void;
}) {
  const { t } = useI18n();
  const pressed = useRef<number | null>(null),
    [since, hold] = useState<number | null>(null),
    over = useRef(false);
  function close(releasedAt: number | null) {
    if (over.current) return;
    over.current = true;
    end(scoreHold(game, pressed.current ?? game.durationMs, releasedAt));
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
