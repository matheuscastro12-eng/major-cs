import { isOwnPlay } from "../../../data/plays";
import * as F from "../../../engine/career/fmCareer";
import { playTitle } from "./playTitle";
import { OWN_LIMIT } from "../../../engine/playDesign";
import { useI18n } from "../../../i18n";
import type { MapId, Side } from "../../../types";
import Fill from "../../motion/Fill";
import NumberShift from "../../motion/NumberShift";
import type { FmWeek } from "../fmWeek";
import { tenths } from "../prepText";
import { bestAgainst, edgeText, MASTERY } from "./playText";
import SideChoices from "./SideChoices";

/** As jogadas de um lado: as do livro na frente, as outras embaixo. Escolher uma a desenha no mapa. */
export default function PlayList({ s, set, w, map, side, turn, plays, picked, pick, draw }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  map: MapId;
  side: Side;
  turn: (side: Side) => void;
  /** Todas as deste lado, na ordem do catálogo. */
  plays: F.PlayOn[];
  picked: string;
  pick: (id: string) => void;
  /** Abre o desenho de uma jogada nova. */
  draw: () => void;
}) {
  const { t } = useI18n(),
    { max } = F.BOOK_SIZE[side],
    book = plays.filter((p) => p.inBook),
    rest = plays.filter((p) => !p.inBook),
    left = F.designsLeft(s, map, side),
    shelf = F.droppedOf(s, map, side);
  const row = (p: F.PlayOn) => {
    const edge = bestAgainst(p),
      next = F.togglePlay(s, p.play.id),
      name = playTitle(p.play.id, [p.play]);
    return (
      <li key={p.play.id} data-out={!p.inBook || undefined}>
        <button type="button" className="pl-play" aria-pressed={p.play.id === picked} onClick={() => pick(p.play.id)}>
          <span className="pl-play-name">{name}</span>
          <b data-tone={p.pp >= 0.05 ? "good" : p.pp <= -0.05 ? "bad" : undefined}><NumberShift value={p.pp} digits={1} format={tenths} bare /></b>
          {p.inBook && <Fill value={p.level} className={`pl-level pl-${p.mastery}`} />}
          <small>
            {isOwnPlay(p.play.id) && <span className="pd-mine">{t("design.mine")}</span>}
            {t(MASTERY[p.mastery])} {Math.round(p.level)}
            {edge && <em>{edgeText(edge)}</em>}
          </small>
        </button>
        {!p.inBook && (
          <button type="button" className="pl-add" disabled={next === s} onClick={() => (set(next), pick(p.play.id))} aria-label={t("plays.addNamed", { name })} title={next === s ? t("plays.full", { max }) : t("plays.add")}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
          </button>
        )}
      </li>
    );
  };
  return (
    <section className="pl-list" aria-label={t("plays.title")}>
      <div className="pl-list-head">
        <div className="fm-side" role="group" aria-label={t("tactics.ladoEmEdicao")}>
          {(["TR", "CT"] as const).map((k) => <button key={k} type="button" data-side={k} aria-pressed={side === k} onClick={() => turn(k)}>{k}</button>)}
        </div>
        <small>{t("plays.inBook", { n: book.length, max })}</small>
      </div>
      <ul>{book.map(row)}</ul>
      {rest.length > 0 && <h3>{t("plays.outside")}</h3>}
      <ul>{rest.map(row)}</ul>
      <div className="pd-new">
        <button type="button" disabled={left <= 0} onClick={draw}>{t("design.new")}</button>
        <small>{left > 0 ? t("design.count", { n: OWN_LIMIT - left, max: OWN_LIMIT }) : t("design.limit", { max: OWN_LIMIT })}</small>
      </div>
      {shelf.length > 0 && (
        <details className="pd-shelf">
          <summary>{t("design.shelf")} <b>{shelf.length}</b></summary>
          <ul>
            {shelf.map((p) => {
              const name = playTitle(p.id, [p]);
              return <li key={p.id}><button type="button" disabled={!F.canRestore(s, p.id)} onClick={() => set(F.restorePlay(s, p.id))}>{t("design.restore", { name })}</button></li>;
            })}
          </ul>
        </details>
      )}
      <SideChoices s={s} set={set} w={w} map={map} side={side} />
    </section>
  );
}
