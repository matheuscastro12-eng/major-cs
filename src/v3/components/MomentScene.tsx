import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import * as audio from "../audio/soundEngine";
import * as S from "../engine/solo/soloCareer";
import type { MomentOutcome } from "../engine/solo/soloCareer";
import type { SoloKeyMoment, SoloMomentResult, SoloPlayer } from "../engine/solo/types";
import { td, tk, useI18n } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { LiveMatchState } from "../types";
import { Icon } from "./CsIcons";
import { GAME } from "./minigameGrade";

/** Na ordem de PlayerAttributes. */
const ATTRIBUTES: TranslationKey[] = [
  tk("roster.mira"), tk("roster.reflexo"), tk("roster.posicionamento"), tk("roster.utilitaria"), tk("roster.clutch"),
  tk("roster.comunicacao"), tk("roster.lideranca"), tk("roster.consistencia"), tk("roster.mental"),
];
const RISK = { ALTO: tk("moment.riskHigh"), MEDIO: tk("moment.riskMid"), BAIXO: tk("moment.riskLow") } as const;
const signed = (n: number) => (n < 0 ? "−" : "+") + Math.abs(n);
const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A marca varre a coluna, freia e para no número sorteado. Depois o resultado fica na tela. */
const SWEEP_MS = 1500;
const HOLD_MS = 2200;

/** O que acontece, em pedaços curtos. Os números são os da regra. */
function useOutcome() {
  const { t } = useI18n();
  return (o: MomentOutcome): string => {
    const out = [
      o.bomb === "DEFUSE" ? t("moment.fx.defuse") : o.bomb === "EXPLODE" ? t("moment.fx.explode") : "",
      o.kills ? (o.kills > 1 ? t("moment.fx.kills", { n: o.kills }) : t("moment.fx.kill")) : "",
      o.call === "SAVE" ? t("moment.fx.save") : "",
      o.dies ? t("moment.fx.fall") : "",
      o.teamPct ? t("moment.fx.team", { pct: signed(o.teamPct) }) : "",
      o.trust ? t("moment.fx.trust", { n: signed(o.trust) }) : "",
      o.hype ? t("moment.fx.hype", { n: signed(o.hype) }) : "",
    ].filter(Boolean);
    return out.join(", ") || t("moment.fx.none");
  };
}

export interface MomentFate {
  choiceId: string;
  result: SoloMomentResult;
}

/**
 * Momento-chave: a cena congela no jogador e as três escolhas viram colunas. A altura de cada uma é a chance de dar
 * certo; a parte listrada é até onde o mini-game pode levar. Escolhida, a marca sorteada cai na coluna: dentro, deu certo.
 */
export default function MomentScene({ m, moment, player, backdrop, fate, onPick, onSettled }: {
  m: LiveMatchState;
  moment: SoloKeyMoment;
  player: SoloPlayer;
  /** Imagem do mapa, quando não há cena 3D atrás. */
  backdrop?: string;
  fate: MomentFate | null;
  onPick: (choiceId: string) => void;
  onSettled: () => void;
}) {
  const { t } = useI18n();
  const outcome = useOutcome(),
    attributes = S.getSoloAttributes(player),
    [marker, mark] = useState<number | null>(null),
    [landed, land] = useState(false),
    settled = useRef(onSettled),
    [mine, theirs] = m.userSide === "TR" ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  useEffect(() => {
    settled.current = onSettled;
  });
  useEffect(() => {
    if (!fate) return;
    const { roll = 0, success } = fate.result,
      from = performance.now(),
      total = calmMotion() ? 0 : SWEEP_MS;
    let frame = 0,
      tick = -1;
    const step = () => {
      const k = total ? Math.min(1, (performance.now() - from) / total) : 1,
        rest = (1 - k) ** 2,
        // Três idas e voltas que encolhem até o número.
        swing = 50 - 50 * Math.cos(k * Math.PI * 6);
      mark(roll * (1 - rest) + swing * rest);
      const beat = Math.floor(k * 9);
      if (beat !== tick && k < 1) {
        tick = beat;
        audio.playUiTick();
      }
      if (k < 1) {
        frame = requestAnimationFrame(step);
        return;
      }
      land(true);
      if (success) {
        audio.playMapDecided();
        audio.playCrowdRoar(0.5);
      } else audio.playMapBan();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [fate]);
  useEffect(() => {
    if (!landed) return;
    const id = setTimeout(() => settled.current(), HOLD_MS);
    return () => clearTimeout(id);
  }, [landed]);

  // O foco entra na cena, e não na primeira escolha: um Enter solto não decide nada.
  const scene = useRef<HTMLElement>(null);
  useEffect(() => scene.current?.focus({ preventScroll: true }), []);
  const won = landed && fate?.result.success;
  return (
    <section
      ref={scene}
      tabIndex={-1}
      className="call"
      role="dialog"
      aria-modal="true"
      aria-labelledby="moment-title"
      aria-describedby="moment-why"
      data-side={m.userSide}
      data-fate={fate ? (landed ? (won ? "won" : "lost") : "rolling") : undefined}
    >
      {backdrop && <img className="call-table" alt="" src={backdrop} />}
      <div className="call-head" key={landed ? "end" : "ask"}>
        <p className="call-where">
          <b>{player.nick}</b>
          <span>{t("live.round", { round: moment.round })}</span>
          <span>{mine}–{theirs}</span>
          {moment.stake && <span>{t(`rp.glory.stake.${moment.stake}`)}</span>}
        </p>
        <h2 id="moment-title">{landed ? t(won ? "moment.worked" : "moment.missed") : td(moment.title)}</h2>
        <p id="moment-why" role={landed ? "status" : undefined}>
          {landed ? td(fate!.result.callout) : fate ? t("moment.rolling") : td(moment.situation)}
        </p>
        {landed && <button className="call-go" autoFocus onClick={() => settled.current()}>{t("moment.go")}<Icon name="Avançar" size={20} /></button>}
      </div>
      <div className="call-options">
        {moment.choices.map((a, i) => {
          const game = S.minigameForChoice(m, moment, a.id),
            fx = S.momentOutcomes(m, moment, a.id),
            chosen = fate?.choiceId === a.id,
            pct = Math.round((chosen && fate.result.chance) || a.successPct),
            low = Math.round(S.gestureChance(a.successPct, 0)),
            high = Math.round(S.gestureChance(a.successPct, 1));
          return (
            <button
              key={a.id}
              disabled={!!fate}
              data-chosen={chosen || undefined}
              style={{ "--i": i, "--pct": pct / 100, "--hi": (game && !fate ? high : pct) / 100 } as CSSProperties}
              onClick={() => onPick(a.id)}
            >
              <span className="call-bar" aria-hidden="true">
                {game && !fate && <span className="call-reach" />}
                <span className="call-level" />
                <span className="call-pct">{pct}<small>%</small></span>
                {chosen && marker !== null && <span className="call-mark" style={{ "--at": marker / 100 } as CSSProperties} />}
              </span>
              <span className="call-text">
                <b>{td(a.label)}</b>
                <span className="call-note">{td(a.description)}</span>
                <span className="fm-sr">{t("moment.chance", { pct })}</span>
                {fx && (
                  <span className="call-fx">
                    <span data-on={landed && chosen && won ? "" : undefined}><small>{t("moment.win")}</small>{outcome(fx.win)}</span>
                    <span data-on={landed && chosen && !won ? "" : undefined}><small>{t("moment.lose")}</small>{outcome(fx.lose)}</span>
                  </span>
                )}
                <span className="call-foot">
                  <span>{t(RISK[a.risk])}</span>
                  <span>{a.attributes.map((at) => `${t(ATTRIBUTES[at])} ${attributes[at]}`).join(", ")}</span>
                  {game && <span className="call-game"><Icon name={GAME[game].icon} size={16} />{t("moment.hand", { game: t(GAME[game].name), lo: low, hi: high })}</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
