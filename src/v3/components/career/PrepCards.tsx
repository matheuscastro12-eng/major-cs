import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import { averagePp, MAX_BENCH_PP } from "../../engine/prep";
import { useI18n } from "../../i18n";
import type { MapId } from "../../types";
import { cardName, decidedText, oftenText, points, pp, whenText } from "./prepText";
import "./prep.css";

/** Fichas à vista. O resto pesa menos e fica recolhido. */
const TOP = 3;

/** Uma coisa que o jogador fez: quanto vale, na hora de quê e quando foi decidida. */
export function PrepRow({ s, card, children }: { s: F.FmCareerState; card: F.WeekCard; children?: ReactNode }) {
  const often = oftenText(card),
    day = decidedText(s, card.day);
  return (
    <li data-bad={card.pp < 0 || undefined}>
      <b>{pp(card.pp)}</b>
      <span>
        <strong>{cardName(card)}</strong>
        <small>
          {whenText(card)}
          {often && ` · ${often}`}
          {day && ` · ${day}`}
        </small>
        {children}
      </span>
    </li>
  );
}

/** O que o time preparou para este mapa, do que mais pesa ao que menos pesa. */
export default function PrepCards({ s, map }: { s: F.FmCareerState; map: MapId }) {
  const { t } = useI18n();
  const rival = F.getNextFmOpponent(s),
    chance = F.explainFmChance(s, map);
  if (!rival || !chance) return null;
  const cards = F.careerPrep(s, rival, map).sort((a, b) => Math.abs(averagePp(b)) - Math.abs(averagePp(a))),
    rest = cards.slice(TOP);
  return (
    <section className="prep" aria-labelledby="prep-title">
      <h2 id="prep-title">{t("prep.title")}</h2>
      <p>{t(cards.length ? "prep.unit" : "prep.none")}</p>
      {cards.length > 0 && (
        <>
          <ul className="prep-list">
            {cards.slice(0, TOP).map((c) => <PrepRow key={c.id} s={s} card={c} />)}
          </ul>
          {rest.length > 0 && (
            <details className="prep-more">
              <summary>{t("prep.more", { n: rest.length })}</summary>
              <ul className="prep-list">
                {rest.map((c) => <PrepRow key={c.id} s={s} card={c} />)}
              </ul>
            </details>
          )}
          <p className="prep-sum">{t("prep.sum", { n: points(chance.parts.PREP), cap: MAX_BENCH_PP })}</p>
        </>
      )}
    </section>
  );
}
