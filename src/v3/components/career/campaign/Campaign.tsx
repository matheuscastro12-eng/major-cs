// O balanço do campeonato em três etapas: a campanha até a taça (ou até onde deu), os números dos jogadores do clube e os do
// evento inteiro. Abre sozinho quando o campeonato acaba e, depois, pela página do torneio.
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { Icon } from "../../CsIcons";
import { spot } from "../../motion/over";
import { go } from "../../motion/screen";
import { CUP_STEPS, cupStepHref, fmHref } from "../fmRoutes";
import type { CupStep } from "../fmRoutes";
import StepShell from "../StepShell";
import PathStep from "./PathStep";
import PlayersStep from "./PlayersStep";
import StatsStep from "./StatsStep";
import "./campaign.css";

const NAME = { campanha: "balanco.campanha", jogadores: "balanco.jogadores", numeros: "balanco.numeros" } as const satisfies Record<CupStep, string>;
const NEXT = { campanha: "balanco.verJogadores", jogadores: "balanco.verNumeros" } as const;

export default function Campaign({ s, set, id, step }: { s: F.FmCareerState; set: (next: F.FmCareerState) => void; id: string; step: CupStep }) {
  const { t } = useI18n(),
    v = F.getCompetitionView(s, id),
    run = F.cupRunOf(s, id),
    waits = run?.done && !run.seen;
  if (!v || !run) return null;
  const cup = fmHref("torneio", id),
    // Quem o reabriu pela página do torneio volta a ela, como a deixou. Por link direto, ela abre inteira no lugar dele.
    leave = () => (waits ? go(fmHref("hub"), () => set(F.seeCup(s, id)), { instead: true }) : spot().up?.to === cup ? go(cup) : go(cup, undefined, { instead: true, whole: true }));
  return (
    <StepShell
      s={s} set={set} step={step} label={t("balanco.etapas")} compact
      steps={CUP_STEPS.map((x) => ({ id: x, name: t(NAME[x]), href: cupStepHref(id, x) }))}
      leaveLabel={t(waits ? "balanco.pular" : "balanco.fechar")} onLeave={leave}
      note={step === "jogadores" && run.partial && t("balanco.parcial")}
      command={step === "numeros"
        ? <button type="button" className="fm-cta" onClick={leave}>{t(waits ? "fm.advance.home" : "fm.overview.seeTournament")} <Icon name="Avançar" size={20} /></button>
        : <a className="fm-cta" href={cupStepHref(id, CUP_STEPS[CUP_STEPS.indexOf(step) + 1])}>{t(NEXT[step])} <Icon name="Avançar" size={20} /></a>}
    >
      {step === "campanha" ? <PathStep s={s} v={v} /> : step === "jogadores" ? <PlayersStep s={s} v={v} run={run} /> : <StatsStep s={s} v={v} run={run} />}
    </StepShell>
  );
}
