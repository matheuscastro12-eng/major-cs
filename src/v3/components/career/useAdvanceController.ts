// Liga o Avançar à tela: comando único da barra, salto até a decisão, foco e teclado.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { t } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import { front, spot, watchSpot } from "../motion/over";
import { go, shut } from "../motion/screen";
import { ms, token } from "../motion/tokens";
import { AdvanceController } from "./advanceController";
import { atStop, saleTableAt, sameRoute, stopHref } from "./fmRoutes";
import { mapName } from "./fmWeek";
import { dayWeek, stopLabel } from "./fmText";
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

/** Verbo e sublinha saem do save e do que está aberto: a página e, se houver, o assunto por cima dela. Clique e Espaço usam a mesma conta. */
export function commandOf(
  s: F.FmCareerState,
  open: { page: string; over: string },
  view: Pick<AdvanceView, "running">,
  status: SaveStatus,
): FmCommand {
  if (status === "FAILED" || status === "CONFLICT")
    return { kind: "RETRY", verb: t("fm.advance.retry"), sub: t("fm.advance.local") };
  if (view.running)
    return { kind: "PAUSE", verb: t("fm.advance.pause"), sub: dayWeek(s) };
  const [stop] = F.getAdvanceStops(s);
  if (!stop) return { kind: "ADVANCE", verb: t("career.avancar"), sub: t("fm.advance.until") };
  const here = [open.over, open.page].some((hash) => !!hash && atStop(s, stop, hash)) || !!saleTableAt(s, stop, [open.over, open.page]);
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
    // O que falta no quinteto se resolve em outra página: o botão diz qual, como diz "Pré-jogo".
    : { kind: "RESOLVE", verb: t(stop.kind === "LINEUP" ? "career.elenco" : "fm.advance.resolve"), sub: stopLabel(s, stop), stop };
}

/** A gaveta não conta: o comando da semana segue valendo com ela aberta. */
const dialogOpen = () => !!document.querySelector("dialog[open]:not(.peek), :popover-open");
const blocked = () => document.hidden || dialogOpen();
/** Elementos que já usam Espaço. */
const KEYED =
  'a, button, input, select, textarea, summary, [contenteditable], [role="button"], [role="tab"], [tabindex="0"]';

/** As respostas do assunto. Quando a barra só tem a saída sem resposta, elas estão logo abaixo, na página. */
const ANSWERS = "[data-fm-answers]:not(:has(> [data-way-out])), [data-decide] .choices, .chat .choices";
/** A decisão já estava na tela: as respostas acenam, para o clique ter efeito. O foco fica no título, e Espaço repetido não responde nada. */
function beckon() {
  const list = front().querySelector(ANSWERS) ?? front().querySelector("[data-fm-answers]");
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
  /** Endereço da página. O que abre por cima dela não redesenha a tela. */
  hash: string,
  status: SaveStatus,
  /** Abre a partida desta tela, com as perguntas que ela pedir. */
  onPlay: () => void,
) {
  /** Para onde foi o último salto. */
  const jumped = useRef(""),
    wantFocus = useRef<"" | "TITLE" | "ANSWERS">(""),
    [tick, bump] = useState(0);
  const jump = useCallback((href: string, to: "TITLE" | "ANSWERS" = "TITLE") => {
    const { page, over } = spot(),
      here = over || page;
    wantFocus.current = to;
    if (!sameRoute(here, href)) {
      // Segundo salto da mesma fila entra no lugar do primeiro, e a parada entra no lugar do que estava por cima:
      // Voltar continua levando à tela de origem.
      const again = !!over || here === jumped.current;
      jumped.current = href;
      go(href, undefined, { instead: again });
      // Aberto por cima, o título já recebeu o foco. Página nova recebe pelo efeito abaixo.
      if (spot().over) wantFocus.current = "";
      if (spot().over || spot().page !== page) return;
    }
    bump((n) => n + 1);
  }, []);
  const [ctl] = useState(
      () => new AdvanceController(save, () => {}, blocked),
    ),
    view = useSyncExternalStore(ctl.subscribe, ctl.read, ctl.read);

  useEffect(() => ctl.connect((stop, state) => jump(stopHref(state, stop))), [ctl, jump]);
  useEffect(() => () => ctl.reset(), [ctl]);
  // Trocou de tela ou abriu um assunto por conta própria: o tempo espera. Fechar o assunto não para nada.
  useEffect(() => ctl.pause(), [ctl, hash]);
  useEffect(() => watchSpot(() => spot().over && ctl.pause()), [ctl]);
  // Outra carreira no mesmo navegador não herda o registro da anterior.
  useEffect(() => ctl.reset(), [ctl, s.userClubId]);
  useEffect(() => {
    const on = () => document.hidden && ctl.pause();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [ctl]);

  // Depois de um salto, o foco vai ao título da decisão.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const want = wantFocus.current;
      if (!want) return;
      wantFocus.current = "";
      const title = front().querySelector<HTMLElement>("[data-fm-focus]");
      if (!title) return;
      title.closest(".fm-work")?.scrollTo(0, 0);
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: "nearest" });
      if (want === "ANSWERS") beckon();
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, tick]);

  const command = (over: string) => commandOf(s, { page: hash, over }, view, status);
  const run = (byKey = false) => {
    const { kind, stop } = command(spot().over);
    // A decisão se resolve por cima da página. Todo o resto acontece nela: a gaveta sai da frente.
    if (kind !== "FOCUS" && kind !== "RESOLVE") shut();
    switch (kind) {
      case "RETRY":
        if (status === "CONFLICT")
          document.querySelector<HTMLElement>(".fm-save-alert button")?.focus();
        else save.retry();
        return;
      case "PAUSE":
        return ctl.pause();
      case "PLAY":
        // Tecla solta nunca abre a partida: só leva à preparação.
        if (byKey) jump(hash);
        else onPlay();
        return;
      case "LIVE":
        go("#carreira/partida");
        return;
      case "FOCUS":
        return jump(saleTableAt(s, stop!, [spot().over, hash]) ?? stopHref(s, stop!), "ANSWERS");
      case "ADVANCE":
        return ctl.start();
      default:
        return jump(stopHref(s, stop!));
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
  return { command, run, view, pause: ctl.pause };
}
export type Advance = ReturnType<typeof useAdvanceController>;
