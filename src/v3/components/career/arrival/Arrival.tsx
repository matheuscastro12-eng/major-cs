// A análise do elenco em três etapas: o clube, os cinco contra a meta e a decisão. Abre toda carreira nova, na tela inteira
// e antes da Visão Geral; depois, pelo Elenco. Nada vale antes de confirmar.
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { Icon } from "../../CsIcons";
import Peek from "../../motion/Peek";
import { go } from "../../motion/screen";
import { fmWorld } from "../../portal/worlds";
import CareerView from "../CareerView";
import { ARRIVAL_STEPS, arrivalHref, fmHref } from "../fmRoutes";
import type { ArrivalStep } from "../fmRoutes";
import { weekOf } from "../fmWeek";
import { pageName } from "../pageName";
import { callsLine, offersOf, planOf } from "./arrivalText";
import type { Call } from "./arrivalText";
import ClubStep from "./ClubStep";
import DecisionStep from "./DecisionStep";
import SquadStep from "./SquadStep";
import "../deal/deal.css";
import "./arrival.css";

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
    first = F.firstDayWaits(s),
    at = ARRIVAL_STEPS.indexOf(step),
    before = ARRIVAL_STEPS[at - 1],
    body = useRef<HTMLElement>(null),
    seen = useRef(step);
  const onCall = (id: string, call: Call) => {
    const next = { ...picked, [id]: call };
    draft = { day, picked: next };
    pick(next);
  };
  // O comando do rodapé é o mesmo botão nas três etapas: sem isto, o foco ficaria nele e quem ouve a tela perderia a troca.
  useEffect(() => {
    if (seen.current === step) return;
    seen.current = step;
    body.current?.querySelector<HTMLElement>("[data-fm-focus]")?.focus({ preventScroll: true });
  }, [step]);
  const leave = () => go(first ? fmHref("hub") : fmHref("elenco"), () => first && set(F.skipFirstDay(s)), { instead: true });
  const decide = () => {
    if (!plan) return;
    const next = plan.same ? s : F.decideSquad(s, calls);
    draft = { day: "", picked: {} };
    go(plan.hunting ? fmHref("mercado") : first ? fmHref("hub") : fmHref("elenco"), () => next !== s && set(next), { instead: !plan.hunting });
  };
  const said = step === "elenco" ? callsLine(s, calls) : "";
  return (
    <div className="fm-shell arrival" data-shell-in>
      <div className="arr-bar" role="banner">
        <nav aria-label={t("chegada.etapas")} data-menu>
          <ol>
            {ARRIVAL_STEPS.map((x, i) => (
              <li key={x}>
                <a href={arrivalHref(x)} aria-current={x === step ? "step" : undefined} data-done={i < at || undefined}>
                  <span>{i + 1}</span> {t(NAME[x])}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <button type="button" className="fm-textlink" aria-label={t(first ? "chegada.pular" : "chegada.fechar")} onClick={leave}>
          <span>{t(first ? "chegada.pular" : "chegada.fechar")}</span>
          <Icon name="Fechar" size={18} />
        </button>
      </div>
      <main className="arr-body" ref={body} data-screen-in>
        <div data-screen-in data-step={step}>
          {step === "clube" ? <ClubStep s={s} /> : step === "elenco" ? <SquadStep s={s} calls={calls} onCall={onCall} /> : preview && <DecisionStep s={s} calls={calls} preview={preview} />}
        </div>
      </main>
      <div className="arr-foot">
        {before && (
          <a className="fm-choice" href={arrivalHref(before)}>
            <Icon name="Voltar" size={18} /> <span>{t("data.icon.voltar")}</span>
          </a>
        )}
        <p aria-live="polite" data-hint={!said || undefined}>
          {step === "elenco" && (said || t("chegada.palavra", { morale: F.STAY.morale, week: weekOf(offersOf(s).keep.until) }))}
        </p>
        {plan ? <button type="button" className="fm-cta" onClick={decide}>{plan.text} <Icon name="Avançar" size={20} /></button>
          : step !== "decisao" && <a className="fm-cta" href={arrivalHref(ARRIVAL_STEPS[at + 1])}>{t(NEXT[step])} <Icon name="Avançar" size={20} /></a>}
      </div>
      <Peek name={(href) => pageName(s, href)}>
        {(href) => <CareerView href={href} s={s} set={set} world={fmWorld(s, set)} stops={[]} halted={false} />}
      </Peek>
    </div>
  );
}
