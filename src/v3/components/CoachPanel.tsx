import { useI18n } from "../i18n";
import type { CoachEconomy, LiveMatchState, TeamStyle } from "../types";
import { COACH_ECONOMIES, matchupPp, planSide, rivalRead, TEAM_STYLES } from "../engine/coach";
import type { CoachOrder } from "../engine/coach";
import { BUYS, STYLE_LABEL, STYLE_NOTE, ECONOMY_LABEL, roundPts, styleWhy } from "./coachText";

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
      <p className="gotv-rival" data-edge={pp ? (pp > 0 ? "good" : "bad") : undefined}>
        {read === null ? (
          t(m.solo ? "solo.call.reading" : "coach.rivalUnknown")
        ) : (
          <>
            {t("coach.rivalStyle", { style: t(STYLE_LABEL[read]) })}{" "}
            <b>{pp ? t(pp > 0 ? "coach.edgeGood" : "coach.edgeBad", { pp: roundPts(pp) }) : t("coach.edgeEven")}</b>
          </>
        )}
      </p>
      {/* A estatística explica o jogo com que eles entraram. Depois que mudam, quem fala é o placar. */}
      {read && coach.rivalNumbers !== undefined && coach.rivalSince === 1 && <p className="gotv-note">{styleWhy({ style: read, numbers: coach.rivalNumbers })}</p>}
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
            {t(!buy && m.solo ? "solo.call.buyAuto" : label)}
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
