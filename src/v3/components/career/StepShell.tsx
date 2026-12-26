// A casca das telas em etapas: as etapas em cima, o miolo que rola e o comando fixo embaixo. Sem menu, porque aqui só há uma coisa a fazer.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import { Icon } from "../CsIcons";
import Peek from "../motion/Peek";
import { fmWorld } from "../portal/worlds";
import { useI18n } from "../../i18n";
import CareerView from "./CareerView";
import { pageName } from "./pageName";
import "./arrival/arrival.css";

export interface ShellStep { id: string; name: string; href: string }
type Props = {
  s: F.FmCareerState;
  set: (next: F.FmCareerState) => void;
  /** O que a lista de etapas é, para quem ouve a tela. */
  label: string;
  steps: ShellStep[];
  step: string;
  /** O Voltar vai para cá, e não para a etapa anterior. */
  back?: string;
  leaveLabel: string;
  onLeave: () => void;
  /** Entre o Voltar e o comando. */
  note?: ReactNode;
  /** Pode sumir da vista no celular. */
  hint?: boolean;
  /** Nomes compridos: no celular, só a etapa aberta mostra o dela. */
  compact?: boolean;
  /** O comando da etapa. */
  command?: ReactNode;
  children: ReactNode;
};
export default function StepShell({ s, set, label, steps, step, back, leaveLabel, onLeave, note, hint, compact, command, children }: Props) {
  const { t } = useI18n(),
    at = steps.findIndex((x) => x.id === step),
    before = back ?? steps[at - 1]?.href,
    body = useRef<HTMLElement>(null),
    seen = useRef(step);
  // O comando do rodapé é o mesmo botão em todas as etapas: sem isto, o foco ficaria nele e quem ouve a tela perderia a troca.
  useEffect(() => {
    if (seen.current === step) return;
    seen.current = step;
    body.current?.querySelector<HTMLElement>("[data-fm-focus]")?.focus({ preventScroll: true });
  }, [step]);
  return (
    <div className="fm-shell arrival" data-shell-in>
      <div className="arr-bar" role="banner">
        <nav aria-label={label} data-menu data-compact={compact || undefined}>
          <ol>
            {steps.map((x, i) => (
              <li key={x.id}>
                <a href={x.href} aria-current={x.id === step ? "step" : undefined} data-done={i < at || undefined}>
                  <span>{i + 1}</span> <b>{x.name}</b>
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <button type="button" className="fm-textlink" aria-label={leaveLabel} onClick={onLeave}>
          <span>{leaveLabel}</span>
          <Icon name="Fechar" size={18} />
        </button>
      </div>
      <main className="arr-body" ref={body} data-screen-in>
        <div data-screen-in data-step={step}>{children}</div>
      </main>
      <div className="arr-foot">
        {before && (
          <a className="fm-choice" href={before}>
            <Icon name="Voltar" size={18} /> <span>{t("data.icon.voltar")}</span>
          </a>
        )}
        <p aria-live="polite" data-hint={hint || undefined}>{note}</p>
        {command}
      </div>
      <Peek name={(href) => pageName(s, href)}>
        {(href) => <CareerView href={href} s={s} set={set} world={fmWorld(s, set)} stops={[]} halted={false} />}
      </Peek>
    </div>
  );
}
