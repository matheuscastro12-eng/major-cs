// A jornada: os degraus do mix ao topo do mundo e o rival da geração.
import * as S from "../../engine/solo/soloCareer";
import { formatNumber, td, useI18n } from "../../i18n";
import Portrait from "../PlayerJerseyPortrait";
import { Bar } from "../ui";

export default function SoloJourney({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const goal = S.getSoloNextGoal(s),
    done = (step: S.SoloLadderStep) =>
      s.milestones.includes(step.id) || step.done(s),
    count = S.SOLO_LADDER.filter(done).length,
    wait = S.soloDuelIn(s);
  return (
    <>
      <h1>{t("solo.doMixAoTopoDoMundo")}</h1>
      <Bar
        label={t("solo.degrausDaJornada")}
        value={count}
        max={S.SOLO_LADDER.length}
        text={`${count}/${S.SOLO_LADDER.length}`}
      />
      <ol className="ladder tall">
        {S.SOLO_LADDER.map((step) => (
          <li
            key={step.id}
            className={done(step) ? "done" : step.id === goal?.id ? "now" : ""}
          >
            <b>{td(step.label)}</b>
            <span>+{formatNumber(step.xp)} XP</span>
            <p>{done(step) ? t("solo.feito") : td(step.hint)}</p>
          </li>
        ))}
      </ol>
      <section>
        <h2>{t("solo.oRivalDaSuaGeracao")}</h2>
        <div className="flex playerHead">
          <Portrait
            nick={s.nemesis.nick}
            displayClubId={s.nemesis.clubId ?? ""}
            showOrgBadge={!!s.nemesis.clubId}
          />
          <div>
            <strong>{s.nemesis.nick}</strong>
            <p>{t("solo.ovrContraOsSeusSobeJunto", { overall: Math.round(s.nemesis.overall), soloOverall: S.getSoloOverall(s.player) })}</p>
            <p>{s.duels ? t("solo.duel.score", { ...s.duels }) : t("solo.duel.none")}</p>
            <p>
              {S.getSoloFixture(s)?.duel && !S.hasPlayedSoloWeek(s) ? t("solo.duel.now")
                : wait === null ? t("solo.duel.table") : t(wait === 1 ? "solo.duel.nextOne" : "solo.duel.next", { n: wait })}{" "}
              {t("solo.duel.rule")}
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
