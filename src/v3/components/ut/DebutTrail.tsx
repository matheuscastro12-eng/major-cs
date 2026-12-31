import * as U from "../../engine/ut/utEngine";
import { syncUtClubClaimDebutStep, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { runAuthoritativeAction } from "./serverAction";
import { td, useI18n, type TranslationKey } from "../../i18n";
import { num, type Run } from "./adapters";
import { Tag } from "./UtParts";
import "./objectives.css";

const STEP_TITLE: Record<U.DebutStepId, TranslationKey> = {
  "squad-chem": "ut.debut.step.squad-chem.title",
  "first-battle": "ut.debut.step.first-battle.title",
  "first-pack": "ut.debut.step.first-pack.title",
  "first-market-sbc": "ut.debut.step.first-market-sbc.title",
  "first-rivals": "ut.debut.step.first-rivals.title",
};

const STEP_DESC: Record<U.DebutStepId, TranslationKey> = {
  "squad-chem": "ut.debut.step.squad-chem.desc",
  "first-battle": "ut.debut.step.first-battle.desc",
  "first-pack": "ut.debut.step.first-pack.desc",
  "first-market-sbc": "ut.debut.step.first-market-sbc.desc",
  "first-rivals": "ut.debut.step.first-rivals.desc",
};

export default function DebutTrail({
  s,
  run,
  onSync,
  alwaysExpanded = false,
}: {
  s: U.UtState;
  run: Run;
  onSync?: (snap: ServerClubSnapshot) => void;
  /** Na Central de Objetivos, a trilha permanece visível mesmo se ocultada no Hub. */
  alwaysExpanded?: boolean;
}) {
  const { t } = useI18n();
  const trail = U.getDebutTrail(s);

  if (trail.allClaimed) {
    if (!alwaysExpanded) return null;
    return (
      <section className="ut-debut ut-debut-done" aria-label={t("ut.debut.title")}>
        <div className="ut-debut-head">
          <div>
            {alwaysExpanded ? <h2>{t("ut.debut.title")}</h2> : <h3 className="ut-debut-title">{t("ut.debut.title")}</h3>}
            <p>{t("ut.debut.allDone")}</p>
          </div>
          <Tag tone="good">{trail.claimedCount}/{trail.total}</Tag>
        </div>
      </section>
    );
  }

  if (trail.dismissed && !alwaysExpanded) {
    return (
      <div className="ut-debut-collapsed">
        <button
          type="button"
          className="ut-debut-resume"
          onClick={() => run(U.setDebutTrailDismissed(s, false))}
        >
          <span>{t("ut.debut.resume", { done: trail.completedCount, total: trail.total })}</span>
          {trail.claimableCount > 0 && (
            <Tag tone="good">{t("ut.objectives.ready", { n: trail.claimableCount })}</Tag>
          )}
        </button>
      </div>
    );
  }

  const next = trail.nextStep;

  return (
    <section className="ut-debut" aria-label={t("ut.debut.title")}>
      <div className="ut-debut-head">
        <div>
          <p className="ut-debut-kicker">
            {t("ut.debut.progress", { done: trail.completedCount, total: trail.total })}
          </p>
          {alwaysExpanded ? <h2>{t("ut.debut.title")}</h2> : <h3 className="ut-debut-title">{t("ut.debut.title")}</h3>}
          <p className="ut-debut-sub">{t("ut.debut.sub")}</p>
        </div>
        {!alwaysExpanded && (
          <button
            type="button"
            className="ut-debut-hide"
            onClick={() => run(U.setDebutTrailDismissed(s, true))}
          >
            {t("ut.debut.hide")}
          </button>
        )}
      </div>

      <div className="ut-debut-segments" aria-hidden="true">
        {trail.steps.map((step) => (
          <span
            key={step.id}
            data-claimed={step.claimed || undefined}
            data-done={step.done || undefined}
            data-next={next?.id === step.id || undefined}
          />
        ))}
      </div>

      {next && (
        <div className="ut-debut-focus" data-claimable={next.claimable || undefined}>
          <div className="ut-debut-focus-copy">
            <span className="ut-debut-label">
              {t("ut.debut.next")} · {next.order}/{trail.total}
            </span>
            <h3>{t(STEP_TITLE[next.id])}</h3>
            <p>{t(STEP_DESC[next.id])}</p>
            <small className="ut-debut-reward">
              {td(U.describeReward(next.reward))} · +{num(next.xp)} XP
            </small>
          </div>
          <div className="ut-debut-focus-actions">
            {next.claimable ? (
              <button
                type="button"
                className="action"
                onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimDebutStep(s, next.id), server: () => syncUtClubClaimDebutStep(next.id) })}
              >
                {t("ut.debut.claim")}
              </button>
            ) : (
              <>
                <a className="action" href={next.href}>{t("ut.debut.go")}</a>
                {next.altHref && (
                  <a className="ut-debut-alt" href={next.altHref}>{t("ut.debut.altSbc")}</a>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <ol className="ut-debut-list">
        {trail.steps.map((step) => (
          <li
            key={step.id}
            data-claimed={step.claimed || undefined}
            data-claimable={step.claimable || undefined}
            data-active={next?.id === step.id || undefined}
          >
            <span className="ut-debut-num" aria-hidden="true">
              {step.claimed ? "✓" : step.order}
            </span>
            <div className="ut-debut-item-copy">
              <b>{t(STEP_TITLE[step.id])}</b>
              <small>{td(U.describeReward(step.reward))} · +{num(step.xp)} XP</small>
            </div>
            <div className="ut-debut-item-act">
              {step.claimed ? (
                <Tag tone="good">{t("ut.debut.claimed")}</Tag>
              ) : step.claimable ? (
                <button
                  type="button"
                  className="action"
                  onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimDebutStep(s, step.id), server: () => syncUtClubClaimDebutStep(step.id) })}
                >
                  {t("ut.objectives.claim")}
                </button>
              ) : (
                <a className="ut-debut-link" href={step.href}>{t("ut.objectives.go")}</a>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
