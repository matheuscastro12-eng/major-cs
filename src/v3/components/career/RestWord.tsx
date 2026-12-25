import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { weekOf } from "./fmWeek";
import "./depth.css";

/** O que foi prometido ao lado da agenda que cumpre: a folga e o treino individual. A conta anda a cada dia trocado. */
export default function RestWord({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    duty = F.restDuty(s);
  return (
    <>
      {duty && (
        <p className="rest-word" role="status">
          {t(duty.next ? "training.wordNext" : "training.word", { nick: duty.promise.playerNick, need: duty.promise.target, week: weekOf(duty.promise.deadlineAbsWeek), have: duty.have })}
          {!duty.next && duty.have < duty.promise.target && <b className="bad">{t(duty.swap.length ? "training.wordShort" : "training.wordGone")}</b>}
        </p>
      )}
      {F.sessionDuties(s).map(({ promise: p, booked }) => (
        <p key={p.id} className="rest-word" role="status">
          {t("training.wordSessions", { nick: p.playerNick, have: p.progress, need: p.target, week: weekOf(p.deadlineAbsWeek), booked })}
          {p.progress + booked < p.target && <b className="bad">{t("training.wordSessionsShort")}</b>}
        </p>
      ))}
    </>
  );
}
