// A análise do elenco em três etapas: o clube, os cinco contra a meta e a decisão. Abre toda carreira nova, na tela inteira
// e antes da Visão Geral; depois, pelo Elenco. Nada vale antes de confirmar.
import { useMemo, useState } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { Icon } from "../../CsIcons";
import { go } from "../../motion/screen";
import { ARRIVAL_STEPS, arrivalHref, fmHref } from "../fmRoutes";
import type { ArrivalStep } from "../fmRoutes";
import { weekOf } from "../fmWeek";
import StepShell from "../StepShell";
import { callsLine, offersOf, planOf } from "./arrivalText";
import type { Call } from "./arrivalText";
import ClubStep from "./ClubStep";
import DecisionStep from "./DecisionStep";
import SquadStep from "./SquadStep";
import "../deal/deal.css";

const NAME = { clube: "fm.nav.club", elenco: "career.elenco", decisao: "chegada.decisao" } as const satisfies Record<ArrivalStep, string>;
const NEXT = { clube: "chegada.verElenco", elenco: "chegada.verMudanca" } as const;

/** Respostas ainda não confirmadas. Sobrevivem a quem sai para renovar um contrato e volta no mesmo dia. */
let draft: { day: string; picked: F.SquadCalls } = { day: "", picked: {} };

export default function Arrival({ s, set, step }: { s: F.FmCareerState; set: (next: F.FmCareerState) => void; step: ArrivalStep }) {
  const { t } = useI18n(),
    day = `${s.matchSalt}:${s.userClubId}:${F.absDay(s)}`,
    [picked, pick] = useState(() => (draft.day === day ? draft.picked : {})),
    { calls, preview, plan } = useMemo(() => {
      const calls = { ...F.currentCalls(s), ...picked },
        preview = step === "decisao" ? F.previewCalls(s, calls) : null;
      return { calls, preview, plan: preview && planOf(s, calls, preview) };
    }, [s, picked, step]),
    first = F.firstDayWaits(s);
  const onCall = (id: string, call: Call) => {
    const next = { ...picked, [id]: call };
    draft = { day, picked: next };
    pick(next);
  };
  const leave = () => go(first ? fmHref("hub") : fmHref("elenco"), () => first && set(F.openStart(F.skipFirstDay(s))), { instead: true });
  const decide = () => {
    if (!plan) return;
    // A carreira nova sai daqui para a história das primeiras semanas.
    const decided = plan.same ? s : F.decideSquad(s, calls),
      next = first ? F.openStart(decided) : decided;
    draft = { day: "", picked: {} };
    go(plan.hunting ? fmHref("mercado") : first ? fmHref("hub") : fmHref("elenco"), () => next !== s && set(next), { instead: !plan.hunting });
  };
  const said = step === "elenco" ? callsLine(s, calls) : "";
  return (
    <StepShell
      s={s} set={set} step={step} label={t("chegada.etapas")}
      steps={ARRIVAL_STEPS.map((id) => ({ id, name: t(NAME[id]), href: arrivalHref(id) }))}
      leaveLabel={t(first ? "chegada.pular" : "chegada.fechar")} onLeave={leave} hint={!said}
      note={step === "elenco" && (said || t("chegada.palavra", { morale: F.STAY.morale, week: weekOf(offersOf(s).keep.until) }))}
      command={plan ? <button type="button" className="fm-cta" onClick={decide}>{plan.text} <Icon name="Avançar" size={20} /></button>
        : step !== "decisao" && <a className="fm-cta" href={arrivalHref(ARRIVAL_STEPS[ARRIVAL_STEPS.indexOf(step) + 1])}>{t(NEXT[step])} <Icon name="Avançar" size={20} /></a>}
    >
      {step === "clube" ? <ClubStep s={s} /> : step === "elenco" ? <SquadStep s={s} calls={calls} onCall={onCall} /> : preview && <DecisionStep s={s} calls={calls} preview={preview} />}
    </StepShell>
  );
}
