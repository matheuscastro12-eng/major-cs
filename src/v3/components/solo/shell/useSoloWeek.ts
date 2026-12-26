// A semana do atleta mora na casca: o comando da barra executa o mesmo passo em qualquer página.
import { useLayoutEffect, useRef, useState } from "react";
import type { VetoSides } from "../../../engine/mapVeto";
import type { SoloAsk, SoloAskOption } from "../../../engine/solo/asks";
import * as S from "../../../engine/solo/soloCareer";
import { t } from "../../../i18n";
import type { MapId } from "../../../types";
import { mapName } from "../../career/fmWeek";
import { dropVeto, readVeto } from "../../houseVetoStore";
import { go } from "../../motion/screen";
import { calm } from "../../motion/tokens";
import type { SoloTold } from "../SoloMoment";
import { askFrom } from "../soloText";
import { leaveForLater, putOff, weekBeat, weekSteps } from "../weekBeat";
import type { WeekStep, WeekView } from "../weekBeat";

export const HUB = "#solo/hub";
/** A área de trabalho rola sozinha: a semana nova começa do alto dela. */
const toTop = (smooth = false) =>
  document.querySelector(".pro-shell > .fm-work")?.scrollTo({ top: 0, behavior: smooth && !calm() ? "smooth" : "auto" });

/** hub: a pessoa está na página da semana. radar: está na das propostas. */
export function useSoloWeek(s: S.SoloCareerState, set: (s: S.SoloCareerState) => void, { hub, radar }: { hub: boolean; radar: boolean }) {
  // O veto vale para jogar e para simular: quem decidiu o mapa e avançou joga nele.
  const week = `solo-${s.seed}-${S.soloAbsWeek(s)}`,
    kept = readVeto(week),
    mapId = s.liveMatch?.mapId ?? S.getSoloSimMap(s, kept);
  const [veto, openVeto] = useState<VetoSides | null>(null),
    /** O save de antes da virada, enquanto a semana nova entra em cena. */
    [past, turn] = useState<S.SoloCareerState | null>(null),
    [seen, show] = useState<Omit<WeekView, "told"> & { week: string; told?: SoloTold }>({ week, later: putOff(week) }),
    title = useRef<HTMLHeadingElement>(null),
    asked = useRef<HTMLHeadingElement>(null),
    main = useRef<HTMLButtonElement>(null),
    /** Quem recebe o foco quando a cena troca: quem estava com ele sai da tela. */
    next = useRef<"main" | "asked" | null>(null);
  // Saiu da semana: a resposta lida e a pergunta aberta não esperam a volta.
  if (!hub && (seen.told || seen.opened || seen.training)) show({ week, later: putOff(week) });
  const view = seen.week === week ? seen : { week, later: putOff(week) },
    { beat, ask } = weekBeat(s, { ...view, told: !!view.told }),
    { main: lead, quiet, skip } = weekSteps(s, { beat, ask }),
    scene = `${week}-${beat}-${ask?.id ?? view.told?.n ?? ""}`;
  useLayoutEffect(() => {
    const to = next.current;
    next.current = null;
    if (to) (to === "asked" ? asked : main).current?.focus({ preventScroll: true });
  }, [scene]);

  const arrive = () => {
      turn(null);
      // A semana nova começa do alto, e não no meio da rolagem da que passou.
      title.current?.focus({ preventScroll: true });
    },
    advance = (from: S.SoloCareerState) => {
      set(S.advanceSoloWeek(from, kept));
      dropVeto(week);
      toTop();
      if (calm()) arrive();
      else turn(from);
    },
    choose = (to: S.SoloCareerState) => {
      // A segunda sessão fecha a rotina e leva as cinco linhas embora.
      if (to.weekActions.length >= S.ACTIONS_PER_WEEK) next.current = "main";
      set(to);
    },
    answer = (from: SoloAsk, { label, outcome, after }: SoloAskOption) => {
      next.current = "main";
      show({ ...view, opened: undefined, told: { from: askFrom(from), label, outcome, n: after.receipts?.[0]?.n ?? -1 } });
      set(after);
    },
    putAway = (id: string) => {
      next.current = "main";
      show({ ...view, opened: undefined, later: leaveForLater(week, id) });
    },
    open = ({ id }: SoloAsk) => {
      next.current = "asked";
      show({ ...view, told: undefined, opened: id });
      toTop(true);
    },
    press = (step: WeekStep) => {
      const routine = () => S.runSoloWeek(s, S.suggestSoloRoutine(s));
      switch (step) {
        case "RESUME": return go("#solo/partida");
        case "OFFER": return go("#solo/radar", () => ask && putAway(ask.id));
        case "LATER": return ask ? putAway(ask.id) : undefined;
        case "COACH": return choose(routine());
        case "PLAY": return openVeto(S.getSoloVetoSides(s));
        case "SIMULATE": return advance(beat === "ROUTINE" ? routine() : s);
        case "ADVANCE": return advance(s);
        case "CONTINUE":
        case "TRAIN":
          next.current = "main";
          show({ ...view, told: undefined, training: view.training || step === "TRAIN" });
      }
    },
    play = (map: MapId) => go("#solo/partida", () => set({ ...s, liveMatch: S.createSoloMatch(s, map) }));

  /** O texto de cada passo. */
  const text = (step: WeekStep): string => {
    switch (step) {
      case "RESUME": return t("career.retomarPartida");
      case "CONTINUE": return t("moment.go");
      case "OFFER": return t("solo.wk.offer");
      case "LATER": return t("solo.wk.later");
      case "TRAIN": return t("solo.wk.train");
      case "COACH": return t(s.contract ? "solo.wk.coach" : "solo.wk.plan");
      case "PLAY": return t("landing.jogar");
      case "ADVANCE": return t("solo.avancarSemana");
      case "SIMULATE": return beat === "READY" && mapId ? t("solo.wk.simIn", { map: mapName(mapId) }) : t("solo.wk.simWeek");
    }
  };

  /** O comando da barra. Fora da semana, o que só aparece nela leva a pessoa junto; na pergunta, a resposta é a própria escolha. */
  const command: { verb: string; step?: WeekStep; run: () => void } | null =
    ask && !hub
      ? ask.kind === "OFERTA" && !radar
        ? { verb: text("OFFER"), step: "OFFER", run: () => press("OFFER") }
        : radar && ask.kind === "OFERTA"
          ? { verb: t("rp.shell.back"), run: () => go(HUB, () => putAway(ask.id)) }
          : { verb: t("rp.shell.answer"), run: () => go(HUB) }
      : lead
        ? { verb: text(lead), step: lead, run: () => (hub || lead === "RESUME" || lead === "PLAY" || lead === "OFFER" ? press(lead) : go(HUB, () => press(lead))) }
        : null;
  return {
    week, mapId, view, beat, ask, scene, quiet, skip, command, veto, past, refs: { title, asked, main },
    text, press, choose, answer, open, arrive, play, closeVeto: () => openVeto(null),
  };
}
export type SoloWeekHand = ReturnType<typeof useSoloWeek>;
