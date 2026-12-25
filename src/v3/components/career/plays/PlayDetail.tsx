import type { ReactNode } from "react";
import * as F from "../../../engine/career/fmCareer";
import { playName } from "../../../engine/plays";
import { td, useI18n } from "../../../i18n";
import type { PlayerRole } from "../../../types";
import { C4Icon, UtilityIcon } from "../../GearIcons";
import NumberShift from "../../motion/NumberShift";
import Portrait from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { dayFull } from "../fmText";
import { tenths } from "../prepText";
import { ROLE } from "../roles";
import type { Man } from "./PlayRadar";
import { placeText } from "./places";
import { edgesText, pathText, reasonText, TEMPO } from "./playText";

/** A jogada escolhida por extenso: quanto vale e por quê, quem faz o quê, contra quem serve, e o treino dela a um toque. */
export default function PlayDetail({ s, set, on, men, spots, stops, light, children }: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  on: F.PlayOn;
  men: Man[];
  spots: Record<PlayerRole, string>;
  /** Por onde cada posição passa até o fim. */
  stops: Record<PlayerRole, string[]>;
  /** Quem está sob o ponteiro: o caminho dele acende no mapa. */
  light: (slot: PlayerRole | null) => void;
  /** O desenho da jogada, quando ele vem na mesma coluna. */
  children?: ReactNode;
}) {
  const { t } = useI18n(),
    { play, inBook } = on,
    book = F.getMapPlaybook(s, play.mapId),
    club = F.getUserClub(s),
    /** Os dias que já ensinam esta jogada, marcados ou dados pelo assistente, e o próximo em que ela cabe. */
    lessons = F.playLessons(s).filter((l) => l.playId === play.id),
    last = lessons[lessons.length - 1],
    day = F.dayFor(s, play.id),
    next = F.bookPlay(s, play.id, day),
    after = F.playLessons(next).filter((l) => l.playId === play.id).pop(),
    from = last?.to ?? Math.round(on.level),
    { good, bad } = F.playEdges(play),
    tally = book.tally?.[play.id],
    toggled = F.togglePlay(s, play.id);
  return (
    <section className="pl-detail" aria-labelledby="pl-name">
      <div className="pl-title">
        <div>
          <h2 id="pl-name">{t(playName(play.id))}</h2>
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
                <span key={n.kind} data-kind={n.kind} title={`${td(n.kind)} · ${placeText(play.mapId, n.at)}`}><UtilityIcon type={n.kind} size={17} /></span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      <dl className="pl-edges">
        {good.length > 0 && <div><dt>{t("plays.good")}</dt><dd>{edgesText(good)}</dd></div>}
        {bad.length > 0 && <div><dt>{t("plays.bad")}</dt><dd>{edgesText(bad)}</dd></div>}
        {tally && <div><dt>{t("plays.tally")}</dt><dd>{t("plays.tallyOf", { won: tally.won, total: tally.total })}</dd></div>}
      </dl>
      <div className="pl-actions">
        <button type="button" className="fm-cta" disabled={next === s} onClick={() => set(next)}>
          {t(last ? "plays.trainMore" : "plays.train")}
          <small>{day === null || !after ? t("plays.weekFull") : t("plays.lesson", { day: dayFull(day), from, to: after.to, gain: tenths(F.levelGain(from, after.to)) })}</small>
        </button>
        <button type="button" disabled={toggled === s} onClick={() => set(toggled)}>{t(inBook ? "plays.remove" : "plays.add")}</button>
        {last && (
          <p role="status">
            {t("plays.booked", { days: lessons.map((l) => dayFull(l.day)).join(", "), from: lessons[0].from, to: last.to })}
            {F.playDays(s, play.id).length > 0 && <button type="button" className="fm-textlink" onClick={() => set(F.unbookPlay(s, play.id))}>{t("plays.unbook")}</button>}
          </p>
        )}
        {book.moves?.[play.id] && <p><button type="button" className="fm-textlink" onClick={() => set(F.resetPlay(s, play.id))}>{t("tactics.restaurarPadrao")}</button></p>}
      </div>
    </section>
  );
}
