import { useI18n, tk } from "../i18n";
import type { TranslationKey } from "../i18n";
import type { BuyType, CoachChoice, CoachDecision, CoachDecisionKind, CoachEconomy, LiveMatchState, TeamStyle } from "../types";
import { COACH_CHOICES, COACH_ECONOMIES, counterOf, matchupPp, planSide, rivalRead, TEAM_STYLES } from "../engine/coach";
import type { CoachEffect, CoachOrder } from "../engine/coach";
import { STYLE_LABEL, STYLE_NOTE, ECONOMY_LABEL } from "./coachText";

const BUYS: [BuyType | null, TranslationKey][] = [
  [null, tk("coach.buyAuto")],
  ["FULL", tk("coach.buyFull")],
  ["FORCE", tk("coach.buyForce")],
  ["ECO", tk("coach.buyEco")],
];
const signed = (n: number) => (n < 0 ? "−" : "+") + Math.abs(n);

/** Banco do técnico no menu Tática: forma de jogar, economia e a compra do próximo round. */
export function CoachPanel({ m, order }: { m: LiveMatchState; order: (o: CoachOrder) => void }) {
  const { t } = useI18n();
  const coach = m.coach;
  if (!coach) return null;
  const plan = coach.plans[planSide(m)],
    read = rivalRead(m),
    pp = read && matchupPp(plan.style, read);
  return (
    <div className="gotv-coach">
      <h3 id="coach-style">{t("coach.style")}</h3>
      <p className="gotv-read" data-edge={pp ? (pp > 0 ? "good" : "bad") : undefined}>
        {read === null ? (
          t("coach.rivalUnknown")
        ) : (
          <>
            {t("coach.rivalStyle", { style: t(STYLE_LABEL[read]) })}{" "}
            <b>{pp ? t(pp > 0 ? "coach.edgeGood" : "coach.edgeBad", { pp: Math.abs(pp) }) : t("coach.edgeEven")}</b>
          </>
        )}
      </p>
      <div className="gotv-choice" role="group" aria-labelledby="coach-style">
        {TEAM_STYLES.map((style: TeamStyle) => {
          const [w, l] = coach.record[style] ?? [0, 0];
          return (
            <button key={style} aria-pressed={plan.style === style} onClick={() => order({ style })}>
              {t(STYLE_LABEL[style])}
              {w + l > 0 && <small>{w}–{l}</small>}
            </button>
          );
        })}
      </div>
      <p className="gotv-note">{t(STYLE_NOTE[plan.style])}</p>
      <h3 id="coach-buy">{t("coach.nextBuy")}</h3>
      <div className="gotv-choice" role="group" aria-labelledby="coach-buy">
        {BUYS.map(([buy, label]) => (
          <button key={label} aria-pressed={coach.buy === buy} onClick={() => order({ buy })}>
            {t(label)}
          </button>
        ))}
      </div>
      <h3 id="coach-economy">{t("tactics.posturaEconomica")}</h3>
      <div className="gotv-choice" data-three role="group" aria-labelledby="coach-economy">
        {COACH_ECONOMIES.map((economy: CoachEconomy) => (
          <button key={economy} aria-pressed={plan.economy === economy} onClick={() => order({ economy })}>
            {t(ECONOMY_LABEL[economy])}
          </button>
        ))}
      </div>
    </div>
  );
}

const ASK: Record<CoachDecisionKind, [title: TranslationKey, body: TranslationKey]> = {
  SEQUENCIA: [tk("coach.SEQUENCIA.title"), tk("coach.SEQUENCIA.body")],
  PISTOL_PERDIDO: [tk("coach.PISTOL_PERDIDO.title"), tk("coach.PISTOL_PERDIDO.body")],
  INTERVALO: [tk("coach.INTERVALO.title"), tk("coach.INTERVALO.body")],
  POINT_CONTRA: [tk("coach.POINT_CONTRA.title"), tk("coach.POINT_CONTRA.body")],
  POINT_NOSSO: [tk("coach.POINT_NOSSO.title"), tk("coach.POINT_NOSSO.body")],
  ESTRELA: [tk("coach.ESTRELA.title"), tk("coach.ESTRELA.body")],
};
const CHOICE: Record<CoachChoice, TranslationKey> = {
  ESFRIAR: tk("coach.choice.ESFRIAR"), VIRAR_CHAVE: tk("coach.choice.VIRAR_CHAVE"), COBRAR: tk("coach.choice.COBRAR"),
  FORCAR: tk("coach.choice.FORCAR"), GUARDAR: tk("coach.choice.GUARDAR"), DEIXAR_IGL: tk("coach.choice.DEIXAR_IGL"),
  DETALHE: tk("coach.choice.DETALHE"), CONTROLE: tk("coach.choice.CONTROLE"), GRUPO: tk("coach.choice.GRUPO"),
  SIMPLES: tk("coach.choice.SIMPLES"), TUDO_OU_NADA: tk("coach.choice.TUDO_OU_NADA"), SURPRESA: tk("coach.choice.SURPRESA"),
  FECHAR: tk("coach.choice.FECHAR"), PRESSAO: tk("coach.choice.PRESSAO"), ACALMAR: tk("coach.choice.ACALMAR"),
  CONVERSAR: tk("coach.choice.CONVERSAR"), PROTEGER: tk("coach.choice.PROTEGER"), CONFIAR: tk("coach.choice.CONFIAR"),
};

/** O que a escolha faz, em frases curtas tiradas da própria regra. */
function useEffects() {
  const { t } = useI18n();
  const buyLabel = (buy: BuyType) => t(BUYS.find(([b]) => b === buy)![1]);
  return (e: CoachEffect, m: LiveMatchState, nick: string): string[] => {
    const out: string[] = [];
    if (e.pp) out.push(e.rounds === 1 ? t("coach.fx.ppOne", { pp: signed(e.pp) }) : t("coach.fx.pp", { pp: signed(e.pp), rounds: e.rounds ?? 1 }));
    if (e.risk) out.push(t("coach.fx.risk", { risk: Math.round(e.risk * 100), pp: signed(e.backfire ?? 0) }));
    if (e.style) {
      const read = rivalRead(m),
        to = e.style !== "RESPOSTA" ? e.style : read && counterOf(read);
      out.push(to ? t("coach.fx.style", { style: t(STYLE_LABEL[to]) }) : t("coach.fx.answer"));
    }
    if (e.buy) out.push(t("coach.fx.buy", { buy: buyLabel(e.buy) }));
    if (e.tilt) out.push(t(e.tilt === "CALMA" ? "coach.fx.calm" : e.tilt === "FOCO" ? "coach.fx.focus" : "coach.fx.push"));
    if (e.star) out.push(t(e.star === "CALMA" ? "coach.fx.starCalm" : "coach.fx.starEase", { nick }));
    if (e.morale) out.push(t("coach.fx.morale", { value: signed(e.morale) }));
    return out.length ? out : [t("coach.fx.none")];
  };
}

/** A partida para e o banco decide. Sai do caminho com um toque: o assistente também sabe responder. */
export function CoachDecisionCard({
  m,
  decision,
  answer,
}: {
  m: LiveMatchState;
  decision: CoachDecision;
  answer: (choice: CoachChoice, assistant: boolean) => void;
}) {
  const { t } = useI18n();
  const effects = useEffects(),
    [title, body] = ASK[decision.kind],
    { options, assistant } = COACH_CHOICES[decision.kind],
    nick = m.units.find((u) => u.id === decision.unitId)?.nick ?? "",
    [mine, theirs] = m.userSide === "TR" ? [m.scoreTR, m.scoreCT] : [m.scoreCT, m.scoreTR];
  return (
    <section className="gotv-decision" role="dialog" aria-labelledby="coach-ask" aria-describedby="coach-why">
      <small>
        {t("coach.decision")} · {mine}–{theirs}
      </small>
      <h2 id="coach-ask">{t(title, { nick })}</h2>
      <p id="coach-why">{t(body, { nick })}</p>
      <div>
        {options.map(([id, effect], i) => (
          <button key={id} autoFocus={i === 0} onClick={() => answer(id, false)}>
            <b>{t(CHOICE[id])}</b>
            <ul>
              {effects(effect, m, nick).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </button>
        ))}
      </div>
      <button className="gotv-decision-skip" onClick={() => answer(assistant, true)}>
        {t("coach.leave")}
      </button>
    </section>
  );
}

/** No fim do jogo: quanto cada forma de jogar rendeu. */
export function CoachRecord({ m }: { m: LiveMatchState }) {
  const { t } = useI18n();
  const rows = TEAM_STYLES.flatMap((style) => (m.coach?.record[style] ? [[style, m.coach.record[style]] as const] : []));
  // Um estilo só repete o placar.
  if (rows.length < 2) return null;
  return (
    <div className="gotv-styles">
      <h3>{t("coach.byStyle")}</h3>
      <dl>
      {rows.map(([style, [w, l]]) => (
        <div key={style}>
          <dt>{t(STYLE_LABEL[style])}</dt>
          <dd>{w}–{l}</dd>
        </div>
      ))}
      </dl>
    </div>
  );
}
