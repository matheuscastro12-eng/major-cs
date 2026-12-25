import { useI18n } from "../../i18n";
import type { StyleHabit, StyleNumbers } from "../../types";
import { HABITS } from "../../engine/coach";
import { habitText } from "../coachText";
import "./prep.css";

/** A estatística pública do quinteto ao lado do normal. Com o rival estudado, o número que dá a cara do time fica marcado. */
export default function RivalHabits({ numbers, tells }: { numbers: StyleNumbers; tells: StyleHabit | null }) {
  const { t } = useI18n();
  return (
    <dl className="rival-habits">
      {HABITS.map((habit) => (
        <div key={habit} data-tells={habit === tells || undefined}>
          <dt>{t(`coach.habit.${habit}`)}</dt>
          <dd>
            <b>{habitText(habit, numbers[habit].value)}</b> <small>{t("coach.habit.usual", { n: habitText(habit, numbers[habit].usual) })}</small>
          </dd>
        </div>
      ))}
    </dl>
  );
}
