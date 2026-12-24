// Liga o Avançar à tela: comando único da barra, salto até a decisão, foco e teclado.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { t } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import { go } from "../motion/screen";
import { ms, token } from "../motion/tokens";
import { AdvanceController } from "./advanceController";
import { atStop, parseFmHash, sameRoute, stopHref } from "./fmRoutes";
import { mapName } from "./fmWeek";
import { dayFull, dayWeek, stopLabel } from "./fmText";
import type { ManagerSave, SaveStatus } from "./managerSave";
import type { AdvanceView } from "./advanceController";

export type CommandKind =
  "RETRY" | "PAUSE" | "LIVE" | "PLAY" | "PREVIEW" | "FOCUS" | "RESOLVE" | "ADVANCE";
export interface FmCommand {
  kind: CommandKind;
  verb: string;
  sub: string;
  stop?: FmStop;
}

/** Verbo e sublinha saem do save e da rota. A mesma conta alimenta clique e Espaço. */
export function commandOf(
  s: F.FmCareerState,
  hash: string,
  view: Pick<AdvanceView, "running" | "halt">,
  status: SaveStatus,
): FmCommand {
  if (status === "FAILED" || status === "CONFLICT")
    return { kind: "RETRY", verb: t("fm.advance.retry"), sub: t("fm.advance.local") };
  if (view.running)
    return { kind: "PAUSE", verb: t("fm.advance.pause"), sub: dayWeek(s) };
  const [stop] = F.getAdvanceStops(s);
  if (!stop)
    return {
      kind: "ADVANCE",
      verb: t("career.avancar"),
      sub:
        view.halt === "PAUSED" || view.halt === "LIMIT"
          ? t("fm.advance.resume", { day: dayFull(F.getDiary(s).day) })
          : t("fm.advance.until"),
    };
  const here = atStop(s, stop, hash);
  if (stop.kind === "LIVE")
    return {
      kind: "LIVE",
      verb: t(s.liveMatch!.finished ? "career.verResultado" : "live.retomar"),
      sub: mapName(s.liveMatch!.mapId),
      stop,
    };
  if (stop.kind === "FIXTURE")
    return here
      ? {
          kind: "PLAY",
          verb: t("fm.match.play"),
          sub: s.veto.completed ? mapName(s.veto.pickedMaps[F.openSeries(s)?.maps.length ?? 0]) : t("fm.pre.check.veto"),
          stop,
        }
      : { kind: "PREVIEW", verb: t("fm.match.preview"), sub: stopLabel(s, stop), stop };
  return here
    ? { kind: "FOCUS", verb: t("fm.advance.focus"), sub: t("fm.advance.still"), stop }
    : { kind: "RESOLVE", verb: t("fm.advance.resolve"), sub: stopLabel(s, stop), stop };
}

const dialogOpen = () => !!document.querySelector("dialog[open], :popover-open");
const blocked = () => document.hidden || dialogOpen();
/** Elementos que já usam Espaço. */
const KEYED =
  'a, button, input, select, textarea, summary, [contenteditable], [role="button"], [role="tab"], [tabindex="0"]';

/** A decisão já estava na tela: as respostas acenam, para o clique ter efeito. O foco fica no título, e Espaço repetido não responde nada. */
function beckon() {
  const list = document.querySelector("[data-fm-answers]");
  if (!list) return;
  list.scrollIntoView({ block: "nearest" });
  const rest = { opacity: 1, translate: "0 0" };
  [...list.children].forEach((el, i) =>
    el.animate([rest, { opacity: 0.5, translate: "0 calc(var(--m-near) * -1)" }, rest], { duration: ms("--m-count"), delay: i * 60, easing: token("--m-both") }),
  );
}

export function useAdvanceController(
  save: ManagerSave,
  s: F.FmCareerState,
  hash: string,
  status: SaveStatus,
  /** Abre a partida desta tela, com as perguntas que ela pedir. */
  onPlay: () => void,
) {
  /** Rolagem e tela de onde saiu o último salto. */
  const origin = useRef<{ hash: string; top: number } | null>(null),
    jumped = useRef(""),
    wantFocus = useRef<"" | "TITLE" | "ANSWERS">(""),
    [tick, bump] = useState(0);
  const jump = useCallback((href: string, to: "TITLE" | "ANSWERS" = "TITLE") => {
    wantFocus.current = to;
    if (sameRoute(location.hash, href) && href !== "#carreira/partida") {
      bump((n) => n + 1);
      return;
    }
    if (jumped.current && location.hash === jumped.current) {
      // Segundo salto da mesma fila: Voltar continua levando à tela de origem.
      history.replaceState(null, "", href);
      jumped.current = href;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      return;
    }
    origin.current = {
      hash: location.hash,
      top: document.getElementById("fm-work")?.scrollTop ?? 0,
    };
    jumped.current = href;
    location.hash = href;
  }, []);
  const [ctl] = useState(
      () => new AdvanceController(save, () => {}, blocked),
    ),
    view = useSyncExternalStore(ctl.subscribe, ctl.read, ctl.read),
    command = commandOf(s, hash, view, status);

  useEffect(() => ctl.connect((stop, state) => jump(stopHref(state, stop))), [ctl, jump]);
  useEffect(() => () => ctl.reset(), [ctl]);
  // Trocou de tela por conta própria: o tempo espera.
  useEffect(() => ctl.pause(), [ctl, hash]);
  // Outra carreira no mesmo navegador não herda o registro da anterior.
  useEffect(() => ctl.reset(), [ctl, s.userClubId]);
  useEffect(() => {
    const on = () => document.hidden && ctl.pause();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [ctl]);

  // A rolagem é do painel central. Depois de um salto, o foco vai ao título da decisão.
  useEffect(() => {
    const pane = document.getElementById("fm-work"),
      back = origin.current?.hash === hash ? origin.current.top : 0;
    if (!wantFocus.current) pane?.scrollTo(0, back);
    const frame = requestAnimationFrame(() => {
      const want = wantFocus.current;
      if (!want) return;
      wantFocus.current = "";
      const title = document.querySelector<HTMLElement>("[data-fm-focus]");
      if (!title) return;
      pane?.scrollTo(0, 0);
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: "nearest" });
      if (want === "ANSWERS") beckon();
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, tick]);

  const run = (byKey = false) => {
    switch (command.kind) {
      case "RETRY":
        if (status === "CONFLICT")
          document.querySelector<HTMLElement>(".fm-save-alert button")?.focus();
        else save.retry();
        return;
      case "PAUSE":
        return ctl.pause();
      case "PLAY":
        // Tecla solta nunca abre a partida: só leva à preparação.
        if (byKey) jump(location.hash);
        else onPlay();
        return;
      case "LIVE":
        go("#carreira/partida");
        return;
      case "FOCUS":
        return jump(stopHref(s, command.stop!), "ANSWERS");
      case "ADVANCE":
        return ctl.start();
      default:
        return jump(stopHref(s, command.stop!));
    }
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    let held = false;
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === "Escape") {
        if (!dialogOpen() && ctl.read().running) {
          e.preventDefault();
          ctl.pause();
        }
        return;
      }
      if (e.code !== "Space" || dialogOpen() || (e.target as Element).closest?.(KEYED)) return;
      e.preventDefault();
      if (held || e.repeat) return;
      held = true;
      latest.current(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") held = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [ctl]);
  return { command, run, view, jump, route: parseFmHash(hash), pause: ctl.pause };
}
export type Advance = ReturnType<typeof useAdvanceController>;
