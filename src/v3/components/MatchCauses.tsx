import { matchCauses, matchStrengths } from "../engine/matchCauses";
import { useI18n } from "../i18n";
import type { TopicTallies, TopicTally } from "../types";
import { causeText } from "./causeText";

/** Casos demais para um quadrado cada: vira uma régua. */
const MAX_PIPS = 14;

/** Uma marca por caso: cheia a que deu certo, vazia a que não deu. */
export function TallyPips({ won, total }: TopicTally) {
  const n = Math.min(total, MAX_PIPS),
    filled = Math.round((won / total) * n);
  return (
    <span className="tally-pips" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => <i key={i} data-on={i < filled || undefined} />)}
    </span>
  );
}

/** Por que o jogo foi assim: o que custou e o que rendeu, contado nos rounds. */
export default function MatchCauses({ tallies, won }: { tallies: TopicTallies | null; won: boolean }) {
  const { t } = useI18n();
  if (!tallies) return null;
  const bad = matchCauses(tallies).slice(0, won ? 1 : 3),
    good = matchStrengths(tallies).slice(0, won ? 3 : 1);
  if (!bad.length && !good.length) return null;
  const groups = [
    { title: t(won ? "cause.almost" : "cause.cost"), list: bad, tone: "bad" },
    { title: t("cause.worked"), list: good, tone: "good" },
  ];
  return (
    <div className="match-causes">
      {(won ? groups.reverse() : groups).filter((g) => g.list.length).map(({ title, list, tone }) => (
        <section key={tone} data-tone={tone}>
          <h3>{title}</h3>
          <ul>
            {list.map((c) => (
              <li key={c.topic}>
                <b>{c.won}<small>/{c.total}</small></b>
                <span>{causeText(c, tone === "good")}</span>
                <TallyPips won={c.won} total={c.total} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
