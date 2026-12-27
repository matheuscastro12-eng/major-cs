import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import VetoStage from "../VetoStage";
import { readScreen } from "../viewPrefs";
import type { FmWeek } from "./fmWeek";
import type { MatchAsk } from "./MatchDialog";

/** O veto da carreira: cada passo fica no save. */
export default function FmVetoStage({ s, set, w, next, onReady, close }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  /** O que fazer com o mapa decidido, ou null se o veto foi adiantado e a partida ainda não chegou. */
  next: MatchAsk | null;
  onReady: (ask: MatchAsk) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  return (
    <VetoStage
      veto={s.veto}
      tip={F.suggestVetoMap(s)}
      onStep={(id) => set(F.stepFmVeto(s, id))}
      onAssist={() => set(F.completeFmVeto(s))}
      us={w.club}
      them={w.opponent!}
      clubs={s.clubs}
      goLabel={next && (next === "DELEGATE" ? t("fm.sim.title") : `${t("fm.match.play")} · ${readScreen() === "3D" ? "3D" : t("live.minimapa")}`)}
      opens={next === "PLAY"}
      onGo={() => next && onReady(next)}
      close={close}
    />
  );
}
