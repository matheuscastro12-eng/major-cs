import * as F from "../../engine/career/fmCareer";
import { td, useI18n } from "../../i18n";
import { fmHref, RIVAL } from "./fmRoutes";
import { dayFull } from "./fmText";
import type { FmWeek } from "./fmWeek";
import { points } from "./prepText";
import "./prep.css";

/** O que ainda dá para fazer por este jogo, com o que cada coisa muda na chance. */
export default function PrepMoves({ s, set, w, onVeto }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  /** Abre o veto por cima da tela. Sem isto, leva à tela dele. */
  onVeto?: () => void;
}) {
  const { t } = useI18n();
  // O plano contra o favorito, logo acima, já leva ao estudo e ao veto que ele pede.
  const upset = F.upsetView(s);
  const moves = F.prepMoves(s, w.mapId).filter(({ kind }) => !(upset && (kind === "STUDY" || (kind === "VETO" && upset.chosen?.path === "HOME"))));
  if (!moves.length || !w.opponent) return null;
  const tag = w.opponent.tag,
    rows = moves.map((m) => {
      switch (m.kind) {
        case "VETO":
          return { key: m.kind, gain: 0, name: t("prep.move.veto"), why: t("prep.move.vetoWhy"), go: t("prep.move.vetoGo"), href: onVeto ? undefined : fmHref("tatica", w.mapId, "veto"), act: onVeto };
        case "STUDY":
          return { key: m.kind, gain: m.gain, name: t("fm.overview.study", { tag }), why: t("prep.move.studyWhy"), go: t("prep.move.studyGo"), href: fmHref("sala", RIVAL) };
        case "TRAIN": {
          const block = td(F.TRAINING_BLOCKS[m.block].label), days = m.days.map(dayFull).join(", ");
          return {
            key: m.kind, gain: m.gain, name: t("work.drill", { block, days }), why: t(m.booked ? "prep.move.trainBooked" : "prep.move.trainWhy", { tag }),
            go: m.booked ? "" : t("prep.move.trainGo"), act: m.booked ? undefined : () => set(F.trainAsked(s)),
          };
        }
        case "REST":
          return { key: m.kind, gain: m.gain, name: t("prep.move.rest"), why: t("prep.move.restWhy"), go: t("prep.move.restGo"), href: "#carreira/elenco" };
      }
    });
  return (
    <section className="prep" aria-labelledby="prep-moves-title">
      <h2 id="prep-moves-title">{t("prep.move.title")}</h2>
      <ul className="prep-list">
        {rows.map(({ key, gain, name, why, go, href, act }) => {
          const body = (
            <>
              <b data-none={gain < 0.5 || undefined}>{gain < 0.5 ? "–" : points(gain)}</b>
              <span>
                <strong>{name}</strong>
                <small>{why}</small>
              </span>
              {go && <em>{go}</em>}
            </>
          );
          return <li key={key}>{href ? <a href={href}>{body}</a> : act ? <button onClick={act}>{body}</button> : <div>{body}</div>}</li>;
        })}
      </ul>
      {moves.some((m) => m.kind !== "VETO") && <p className="prep-sum">{t("prep.move.unit")}</p>}
    </section>
  );
}
