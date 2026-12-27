// A carta com história: a frente conta os abates, e um clique em qualquer ponto dela mostra o verso, com o que ela já fez.
import { useState } from "react";
import type { ReactNode } from "react";
import * as U from "../../engine/ut/utEngine";
import type { UtCard } from "../../engine/ut/types";
import { formatNumber, td, useI18n } from "../../i18n";
import Fill from "../motion/Fill";
import NumberShift from "../motion/NumberShift";
import { mapName, SEAL_COUNT, signed } from "./adapters";
import Foil from "./Foil";
import { SealIcon } from "./Seal";
import "./ownCard.css";

/** O verso: os abates, quanto falta para cada selo, a melhor partida e com quem ela mais jogou. */
export function CardBack({ c, log }: { c: UtCard; log: U.UtCardLog }) {
  const { t } = useI18n(),
    { last, best } = log,
    mates = U.matesOf(c);
  return (
    <div className={"foil " + c.rarity + (c.evo?.completed ? " evolved" : "")}>
      <div className="ut-tally">
        <strong>{c.nick}</strong>
        <b>{formatNumber(log.kills)}</b>
        <p>
          {td("Abates")}
          {!!last?.kills && <em>{t("ut.log.last", { n: formatNumber(last.kills) })}</em>}
        </p>
      </div>
      <ul>
        {U.UT_SEALS.map(({ id, counts, target }) => {
          const n = log[counts],
            won = n >= target;
          return (
            <li key={id} data-won={won || undefined}>
              <SealIcon id={id} />
              <span>
                {t(SEAL_COUNT[counts])} {!!last?.[counts] && <em>+{last[counts]}</em>}
              </span>
              <b>{won ? formatNumber(n) : `${n}/${target}`}</b>
              {!won && <Fill value={n} max={target} />}
            </li>
          );
        })}
      </ul>
      <p>{t("ut.log.rule", { points: t("ut.casa.star.adds", { points: signed(U.evenPoints(U.SEAL_BOOST / 5)) }) })}</p>
      {best && (
        <p>
          {t("ut.log.best")} <b>{best.kills}</b> {mapName(best.mapId)}
          <span className="ut-rival">{`, ${best.score.join("–")} ${best.rival}`}</span>
        </p>
      )}
      {mates.length > 0 && (
        <p>
          {t("ut.log.mates")} <b>{mates.join(", ")}</b>
        </p>
      )}
    </div>
  );
}

/** Carta que ainda não jogou não tem verso: é só a carta. */
export default function OwnCard({ c, children }: { c: UtCard; children?: ReactNode }) {
  const { t } = useI18n(),
    // null: ninguém virou ainda, e o verso nem existe.
    [turned, turn] = useState<boolean | null>(null),
    { log } = c;
  if (!log) return <Foil c={c}>{children}</Foil>;
  return (
    <div className="ut-own" onClick={() => turn(!turned)}>
      <div inert={!!turned}>
        <Foil c={c}>
          {children}
          <p className="ut-foot">
            {td("Abates")} <b><NumberShift value={log.kills} memory={`abates-${c.id}`} place="above" /></b>
          </p>
        </Foil>
      </div>
      {turned !== null && (
        <div className="ut-back" inert={!turned}>
          <CardBack c={c} log={log} />
        </div>
      )}
      {/* O clique sobe para a carta: aqui é só o alvo de quem usa teclado ou leitor de tela. */}
      <button type="button" className="ut-turn" aria-pressed={!!turned} aria-label={t("ut.log.turn", { nick: c.nick })}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 9.5C21 6.5 17 4.5 12 4.5S3 6.5 3 9.5s4 5 9 5h2M10.5 10.5l4 4-4 4" />
        </svg>
      </button>
    </div>
  );
}
