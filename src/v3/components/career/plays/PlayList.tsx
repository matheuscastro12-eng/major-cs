import * as F from "../../../engine/career/fmCareer";
import { playName } from "../../../engine/plays";
import { useI18n } from "../../../i18n";
import type { MapId, Side } from "../../../types";
import Fill from "../../motion/Fill";
import NumberShift from "../../motion/NumberShift";
import type { FmWeek } from "../fmWeek";
import { tenths } from "../prepText";
import { bestAgainst, edgeText, MASTERY } from "./playText";
import SideChoices from "./SideChoices";

/** As jogadas de um lado: as do livro na frente, as outras embaixo. Escolher uma a desenha no mapa. */
export default function PlayList({ s, set, w, map, side, turn, plays, picked, pick }: {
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
}) {
  const { t } = useI18n(),
    { max } = F.BOOK_SIZE[side],
    book = plays.filter((p) => p.inBook),
    rest = plays.filter((p) => !p.inBook);
  const row = (p: F.PlayOn) => {
    const edge = bestAgainst(p),
      next = F.togglePlay(s, p.play.id),
      name = t(playName(p.play.id));
    return (
      <li key={p.play.id} data-out={!p.inBook || undefined}>
        <button type="button" className="pl-play" aria-pressed={p.play.id === picked} onClick={() => pick(p.play.id)}>
          <span className="pl-play-name">{name}</span>
          <b data-tone={p.pp >= 0.05 ? "good" : p.pp <= -0.05 ? "bad" : undefined}><NumberShift value={p.pp} digits={1} format={tenths} bare /></b>
          {p.inBook && <Fill value={p.level} className={`pl-level pl-${p.mastery}`} />}
          <small>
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
      <SideChoices s={s} set={set} w={w} map={map} side={side} />
    </section>
  );
}
