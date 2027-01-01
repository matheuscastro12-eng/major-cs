// A história da carreira: cada campeonato, do primeiro ao de ontem, em todos os clubes. O resumo é de todo mundo; o time de cada
// campanha, quem mais jogou e a imagem para postar são da conta vitalícia.
import { shareLink } from "../../../../state/invite";
import { stageArt, VENUE_THEMES } from "../../../data/tournaments";
import * as F from "../../../engine/career/fmCareer";
import type { FmHistory } from "../../../engine/career/fmCareer";
import type { FmChapter } from "../../../engine/career/types";
import { td, useI18n } from "../../../i18n";
import PerkOffer from "../../account/PerkOffer";
import { usePerk } from "../../account/plan";
import { Logo } from "../../PlayerJerseyPortrait";
import { useSendCard } from "../../sendCard";
import { drawTitleCard } from "../campaign/titleCard";
import { fmHref } from "../fmRoutes";
import { placeText } from "../fmText";
import { decimal } from "../fmWeek";
import "./history.css";

/** Quantos jogadores a tabela mostra. */
const VETERANS = 10;

function Share({ s, h }: { s: F.FmCareerState; h: FmHistory }) {
  const { t } = useI18n(),
    club = F.getUserClub(s),
    top = h.chapters.find((c) => c.major && F.wonIt(c)) ?? h.chapters.find(F.wonIt) ?? h.chapters[0],
    [state, send] = useSendCard({
      kind: "card-historia", name: `historia-${club.tag}`,
      text: t("hist.post", { cups: h.chapters.length, titles: h.titles, link: shareLink("card-historia") }),
      draw: () => drawTitleCard({
        // Na imagem ninguém clica: sem o link da pessoa, fica só o endereço do jogo.
        club, link: shareLink(), word: t("hist.card"), event: t("hist.cardTitles", { titles: h.titles, cups: h.chapters.length }), where: h.clubs.join(" · "),
        facts: [[t("balanco.series"), h.series.join("–")], [t("title.maps"), h.maps.join("–")], [t("hist.finals"), String(h.finals)]],
        arena: `/art/arena/${stageArt(top.venue)}.webp`, trophy: F.wonIt(top) ? `/art/arena/trophy-${top.major ? "major" : "cup"}.webp` : undefined, accent: VENUE_THEMES[top.venue].accent,
      }),
    });
  return (
    <div className="hs-share">
      <button type="button" className="fm-cta" disabled={state === "BUSY"} onClick={() => void send(true)}>{t("finale.toX")}</button>
      <button type="button" className="fm-textlink" disabled={state === "BUSY"} onClick={() => void send(false)}>{t("finale.save")}</button>
      <span role="status">{state === "SAVED" ? t("finale.saved") : state === "FAILED" ? t("finale.failed") : ""}</span>
    </div>
  );
}

function Chapter({ s, c, whole }: { s: F.FmCareerState; c: FmChapter; whole: boolean }) {
  const { t } = useI18n(),
    won = F.wonIt(c);
  return (
    <li className="hs-cup" data-won={won || undefined}>
      <span className="hs-mark">{won ? <img src={`/art/arena/trophy-${c.major ? "major" : "cup"}.webp`} alt="" loading="lazy" /> : <Logo id={c.clubId} clubs={s.clubs} />}</span>
      <div>
        <h3><a href={fmHref("torneio", c.id)}>{td(c.name)}</a></h3>
        <p>{[t("hist.when", { season: c.season, week: c.week }), c.clubName, c.champion && t("hist.champion", { club: c.champion })].filter(Boolean).join(" · ")}</p>
      </div>
      <p className="hs-place"><b>{won ? t("stage.champions") : c.place?.[1] === 2 ? t("fm.status.runnerUp") : c.place ? placeText(c.place) : "—"}</b> <span>{t("hist.record", { series: c.series.join("–"), maps: c.maps.join("–") })}</span></p>
      {whole && c.five.length > 0 && (
        <ul className="hs-five" aria-label={t("hist.five")}>
          {c.five.map((p) => <li key={p.id}><b>{p.nick}</b> {decimal(p.rating, 2)}{c.mvp === p.nick && <em>MVP</em>}</li>)}
        </ul>
      )}
    </li>
  );
}

export default function HistoryScreen({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    h = F.historyOf(s),
    open = usePerk("history"),
    { best } = h;
  return (
    <div className="hs">
      <h1 data-fm-focus tabIndex={-1}>{t("hist.title")}</h1>
      <p className="fm-lede">{h.chapters.length ? t("hist.lede", { clubs: h.clubs.join(", ") }) : t("hist.empty")}</p>
      {h.chapters.length > 0 && (
        <dl className="hs-sum">
          <div><dt>{t("hist.titles")}</dt><dd>{h.titles}</dd></div>
          <div><dt>{t("hist.finals")}</dt><dd>{h.finals}</dd></div>
          <div><dt>{t("hist.cups")}</dt><dd>{h.chapters.length}</dd></div>
          <div><dt>{t("balanco.series")}</dt><dd>{h.series.join("–")}</dd></div>
          <div><dt>{t("title.maps")}</dt><dd>{h.maps.join("–")}</dd></div>
        </dl>
      )}
      <div className="hs-body">
        {h.chapters.length > 0 && (
          <section>
            <h2>{t("hist.all")}</h2>
            <ol className="hs-list">{h.chapters.map((c) => <Chapter key={c.id} s={s} c={c} whole={open} />)}</ol>
          </section>
        )}
        <section className="hs-side">
          {!open ? (
            <>
              <h2>{t("hist.whole")}</h2>
              <PerkOffer src="v3-historia" text={t("hist.locked")} act={t("saves.buy")} />
            </>
          ) : h.chapters.length > 0 && (
            <>
              <h2>{t("hist.people")}</h2>
              {best && <p className="hs-best"><b>{decimal(best.rating, 2)}</b> {t("hist.best", { nick: best.nick, event: td(best.chapter.name) })}</p>}
              <table>
                <thead><tr><th scope="col">{t("hist.player")}</th><th scope="col">{t("hist.cups")}</th><th scope="col">{t("hist.titles")}</th><th scope="col">{t("ut.rating")}</th></tr></thead>
                <tbody>
                  {h.veterans.slice(0, VETERANS).map((p) => <tr key={p.id}><th scope="row">{p.nick}</th><td>{p.cups}</td><td>{p.titles}</td><td>{decimal(p.rating, 2)}</td></tr>)}
                </tbody>
              </table>
              <h2>{t("hist.show")}</h2>
              <Share s={s} h={h} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
