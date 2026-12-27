import { useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { isOwnPlay } from "../../../data/plays";
import * as F from "../../../engine/career/fmCareer";
import { playTitle } from "./playTitle";
import { OWN_LIMIT } from "../../../engine/playDesign";
import { td, useI18n } from "../../../i18n";
import type { PlayerRole } from "../../../types";
import { C4Icon, UtilityIcon } from "../../GearIcons";
import NumberShift from "../../motion/NumberShift";
import Portrait from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { dayFull } from "../fmText";
import { mapName } from "../fmWeek";
import { tenths } from "../prepText";
import { ROLE } from "../roles";
import { craftText } from "./designText";
import type { Man } from "./PlayRadar";
import { placeText } from "./places";
import { edgesText, lastText, pathText, reasonText, TEMPO, trainingName } from "./playText";

/** A jogada escolhida por extenso: quanto vale e por quê, quem faz o quê, contra quem serve, e o treino dela a um toque. */
export default function PlayDetail({ s, set, on, men, spots, stops, light, design, children }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  on: F.PlayOn;
  men: Man[];
  spots: Record<PlayerRole, string>;
  /** Por onde cada posição passa até o fim. */
  stops: Record<PlayerRole, string[]>;
  /** Quem está sob o ponteiro: o caminho dele acende no mapa. */
  light: (slot: PlayerRole | null) => void;
  /** Mudar, copiar e apagar. A gaveta não tem: lá só se lê e se treina. */
  design?: { redraw: (id: string, how: "edit" | "copy") => void; drop: (id: string) => void };
  /** O desenho da jogada, quando ele vem na mesma coluna. */
  children?: ReactNode;
}) {
  const { t } = useI18n(),
    booked = useRef<HTMLParagraphElement>(null),
    { play, inBook } = on,
    { id } = play,
    book = F.getMapPlaybook(s, play.mapId),
    club = F.getUserClub(s),
    /** Os dias que já ensinam esta jogada, e o que mais soma na semana se ela entrar: o que aprende nele e o treino que sai dali. */
    { lessons, best, after, out } = useMemo(() => {
      const all = F.playLessons(s),
        best = F.bestDay(s, id);
      return {
        lessons: all.filter((l) => l.playId === id), best,
        after: best && F.playLessons(best.next).filter((l) => l.playId === id).pop(),
        out: all.find((l) => l.day === best?.day),
      };
    }, [s, id]),
    last = lessons[lessons.length - 1],
    change = best?.change ?? null,
    { good, bad } = F.playEdges(play),
    tally = book.tally?.[play.id],
    toggled = F.togglePlay(s, play.id),
    craft = craftText(play.side, on.mastery),
    lone = F.isLastPlay(s, id),
    original = F.originalOf(s, id),
    room = F.designsLeft(s, play.mapId, play.side) > 0;
  // O aviso nasce embaixo do botão, e no telefone ali já é fora da tela.
  const train = (next: F.FmCareerState) => {
    set(next);
    requestAnimationFrame(() => booked.current?.scrollIntoView({ block: "nearest" }));
  };
  return (
    <section className="pl-detail" aria-labelledby="pl-name">
      <div className="pl-title">
        <div>
          <h2 id="pl-name">{playTitle(play.id, [play])}</h2>
          <p>{[t(TEMPO[play.tempo]), inBook && t("plays.often", { n: Math.max(1, Math.round(on.calls)) })].filter(Boolean).join(" · ")}</p>
        </div>
        <p className="pl-worth">
          <strong data-tone={on.pp >= 0.05 ? "good" : on.pp <= -0.05 ? "bad" : undefined}><NumberShift value={on.pp} digits={1} format={tenths} bare /></strong>
          <span>{t(inBook ? "plays.worth" : "plays.wouldBe")}</span>
        </p>
      </div>
      {children}
      <ul className="pl-why">
        {on.reasons.filter((r) => Math.abs(r.pp) >= 0.05).map((r) => (
          <li key={r.of + (r.habit ?? "")}>
            <b data-bad={r.pp < 0 || undefined}>{tenths(r.pp)}</b> <span>{reasonText(s, on, r)}</span>
          </li>
        ))}
      </ul>
      <ol className="pl-men">
        {men.map((m) => (
          <li key={m.slot} onPointerEnter={() => light(m.slot)} onPointerLeave={() => light(null)}>
            <b>{m.n}</b>
            <Portrait nick={m.nick} playerId={m.id} displayClubId={club.id} clubs={s.clubs} size="sm" />
            <div>
              <a href={fmHref("elenco", m.id)} onFocus={() => light(m.slot)} onBlur={() => light(null)}>{m.nick}</a>
              <small>{td(ROLE[m.slot])} · {pathText(play, [spots[m.slot], ...stops[m.slot].slice(1)])}</small>
            </div>
            <span className="pl-nades">
              {play.side === "TR" && m.slot === "ANCHOR" && <C4Icon size={15} />}
              {play.nades.filter((n) => n.by === m.slot).map((n) => (
                <span key={n.kind} data-kind={n.kind} title={`${t(`plays.nade.${n.kind}`)} · ${placeText(play.mapId, n.at)}`}><UtilityIcon type={n.kind} size={17} /></span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      <dl className="pl-edges">
        <div><dt>{t("design.does")}</dt><dd>{craft.does}</dd></div>
        {craft.lacks && <div><dt>{t("design.lacks")}</dt><dd>{craft.lacks}. {craft.next}</dd></div>}
        {good.length > 0 && <div><dt>{t("plays.good")}</dt><dd>{edgesText(good)}</dd></div>}
        {bad.length > 0 && <div><dt>{t("plays.bad")}</dt><dd>{edgesText(bad)}</dd></div>}
        {tally && <div><dt>{t("plays.tally")}</dt><dd>{t("plays.tallyOf", { won: tally.won, total: tally.total })}</dd></div>}
        {tally && <div><dt>{t("live.run.last")}</dt><dd>{lastText(tally.last)}</dd></div>}
      </dl>
      <div className="pl-actions">
        <button type="button" className={change !== null && change < 0 ? "pl-train" : "pl-train fm-cta"} disabled={!best} onClick={() => best && train(best.next)}>
          <span>
            {t(last ? "plays.trainMore" : "plays.train")}
            {best && after ? (
              <>
                <small>{t("plays.lesson", { day: dayFull(best.day), from: last?.to ?? after.from, to: after.to })}</small>
                <small>{t("plays.leaves", { block: trainingName(s, F.getWeeklySchedule(s).blocks[best.day], out) })}</small>
              </>
            ) : <small>{t("plays.weekFull")}</small>}
          </span>
          {change !== null && (
            <span>
              <b data-bad={change < 0 || undefined}>{tenths(change)}</b>
              <small>{play.mapId === s.selectedMapId ? t("plays.inWeek") : t("plays.inWeekOn", { map: mapName(s.selectedMapId) })}</small>
            </span>
          )}
        </button>
        <button type="button" disabled={toggled === s} onClick={() => set(toggled)}>{t(inBook ? "plays.remove" : "plays.add")}</button>
        {!inBook && toggled === s && <small className="fm-note">{t("plays.full", { max: F.BOOK_SIZE[play.side].max })}</small>}
        {last && (
          <p ref={booked} role="status">
            {t("plays.booked", { days: lessons.map((l) => dayFull(l.day)).join(", "), from: lessons[0].from, to: last.to })}
            {F.playDays(s, play.id).length > 0 && <button type="button" className="fm-textlink" onClick={() => set(F.unbookPlay(s, play.id))}>{t("plays.unbook")}</button>}
          </p>
        )}
        {book.moves?.[play.id] && <p><button type="button" className="fm-textlink" onClick={() => set(F.resetPlay(s, play.id))}>{t("tactics.restaurarPadrao")}</button></p>}
      </div>
      {design && (
        <div className="pd-edit">
          <button type="button" disabled={!room && !isOwnPlay(id)} onClick={() => design.redraw(id, "edit")}>{t("design.edit")}</button>
          <button type="button" disabled={!room} onClick={() => design.redraw(id, "copy")}>{t("design.copy")}</button>
          <button type="button" disabled={lone} onClick={() => design.drop(id)}>{t("design.drop")}</button>
          {original && <button type="button" onClick={() => set(F.backToOriginal(s, id))}>{t("design.back")}</button>}
          {lone ? <small>{t("design.min", { min: F.BOOK_SIZE[play.side].min })}</small> : !room && <small>{t("design.limit", { max: OWN_LIMIT })}</small>}
        </div>
      )}
    </section>
  );
}
