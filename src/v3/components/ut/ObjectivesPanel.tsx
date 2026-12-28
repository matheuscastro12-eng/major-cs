import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { syncUtClubClaimObjective, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { tk, useI18n, type TranslationKey } from "../../i18n";
import { num, type Run } from "./adapters";
import DebutTrail from "./DebutTrail";
import { Countdown, Phrase, Stats, Tag, ViewTabs } from "./UtParts";
import { useNow } from "./useNow";
import "./objectives.css";

const OBJ_TITLE: Record<string, TranslationKey> = {
  "obj-d-play": "ut.objectives.obj-d-play",
  "obj-d-win": "ut.objectives.obj-d-win",
  "obj-d-club": "ut.objectives.obj-d-club",
  "obj-w-battles": "ut.objectives.obj-w-battles",
  "obj-w-rivals": "ut.objectives.obj-w-rivals",
  "obj-w-sbc": "ut.objectives.obj-w-sbc",
  "obj-w-market": "ut.objectives.obj-w-market",
  "obj-m-wins-10": "ut.objectives.obj-m-wins-10",
  "obj-m-wins-30": "ut.objectives.obj-m-wins-30",
  "obj-m-chem-24": "ut.objectives.obj-m-chem-24",
  "obj-m-evo-1": "ut.objectives.obj-m-evo-1",
  "obj-m-sbc-3": "ut.objectives.obj-m-sbc-3",
};

export default function ObjectivesPanel({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (snap: ServerClubSnapshot) => void }) {
  const { t } = useI18n();
  const now = useNow(60_000);
  const [period, setPeriod] = useState<U.ObjectivePeriod>("DIARIA");
  const all = U.getObjectives(s, now);
  const pass = U.getSeasonPass(s, now);
  const level = U.seasonPassLevel(pass);

  const countReady = (p: U.ObjectivePeriod) => all.filter((o) => o.period === p && o.claimable).length;
  const totalReady = all.filter((o) => o.claimable).length;
  const totalDone = all.filter((o) => o.done).length;
  const list = all.filter((o) => o.period === period);

  const resetAt = period === "DIARIA"
    ? U.nextDayReset(now)
    : period === "SEMANAL"
      ? U.nextWeekReset(now)
      : null;

  return (
    <div className="ut-obj-page">
      <div className="ut-obj-header">
        <div>
          <h1>{t("ut.objectives.title")}</h1>
          <p>{t("ut.objectives.sub")}</p>
        </div>
        {totalReady > 0 && (
          <button
            type="button"
            className="action"
            onClick={() => { const readyIds = all.filter((o) => o.claimable).map((o) => o.id); run(U.claimAllObjectives(s, now)); void Promise.all(readyIds.map((id) => syncUtClubClaimObjective(id))).then((results) => { const last = [...results].reverse().find((r) => r?.club); if (last?.club) onSync?.(last.club); }); }}
          >
            {t("ut.objectives.claimAll", { n: totalReady })}
          </button>
        )}
      </div>

      <Stats
        items={[
          [t("ut.objectives.summary.ready"), totalReady],
          [t("ut.objectives.summary.done"), `${totalDone}/${all.length}`],
          [t("ut.objectives.summary.pass"), `${level}/${U.SEASON_PASS_LEVELS}`],
        ]}
      />

      <DebutTrail s={s} run={run} onSync={onSync} alwaysExpanded />

      <section className="ut-obj-section" aria-label={t("ut.objectives.title")}>
        <div className="ut-obj-bar">
          <ViewTabs
            label={t("ut.objectives.title")}
            value={period}
            onChange={setPeriod}
            items={[
              { id: "DIARIA", label: tk("ut.objectives.daily"), count: countReady("DIARIA") },
              { id: "SEMANAL", label: tk("ut.objectives.weekly"), count: countReady("SEMANAL") },
              { id: "MARCO", label: tk("ut.objectives.milestones"), count: countReady("MARCO") },
            ]}
          />
          <p className="ut-obj-reset">
            {resetAt ? (
              <Phrase text={t("ut.objectives.reset")} parts={{ time: <Countdown to={resetAt} /> }} />
            ) : (
              t("ut.objectives.permanent")
            )}
          </p>
        </div>

        <ul className="ut-obj-list">
          {list.map((item) => {
            const pct = Math.min(100, Math.round((item.current / item.target) * 100));
            return (
              <li
                key={item.id}
                className="ut-obj-card"
                data-claimed={item.claimed || undefined}
                data-claimable={item.claimable || undefined}
              >
                <div className="ut-obj-main">
                  <div className="ut-obj-top">
                    <b>{t(OBJ_TITLE[item.id] ?? "ut.objectives.title")}</b>
                    <span className="ut-obj-count">{item.current}/{item.target}</span>
                  </div>
                  <div className="ut-obj-track" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <small className="ut-obj-reward">
                    {t("ut.objectives.reward", { coins: num(item.coins), xp: num(item.xp) })}
                  </small>
                </div>
                <div className="ut-obj-act">
                  {item.claimed ? (
                    <Tag tone="good">{t("ut.objectives.claimed")}</Tag>
                  ) : item.claimable ? (
                    <button
                      type="button"
                      className="action"
                      onClick={() => { run(U.claimObjective(s, item.id, now)); void syncUtClubClaimObjective(item.id).then((res) => { if (res?.club) onSync?.(res.club); }); }}
                    >
                      {t("ut.objectives.claim")}
                    </button>
                  ) : (
                    <a className="ut-debut-link" href={item.href}>{t("ut.objectives.go")}</a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
