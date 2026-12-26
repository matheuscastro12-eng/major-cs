import { useMemo, useRef } from "react";
import { formatDecimal, useI18n } from "../../i18n";
import { starOf } from "../../engine/hltv/desk";
import { NOTICED_AT } from "../../engine/solo/papers";
import { useArrivals } from "../motion/useArrivals";
import { Photo, Trust } from "../portal/bits";
import { Mark } from "../portal/StoryList";
import { headlineOf, storyText, whole } from "../portal/tale";
import { fieldColor, hasPhoto, newsWhen, pageHref } from "../portal/text";
import type { PortalWorld } from "../portal/worlds";
import { aboutAthlete, careerNews, soloNews } from "./news";
import "./news.css";

/** O que está acontecendo na carreira, como a imprensa conta: a maior do clube, ou do atleta na solo, com foto, e as outras em linha. */
export default function FmNews({ world }: { world: PortalWorld }) {
  const { t } = useI18n(),
    rows = useRef<HTMLOListElement>(null),
    { hltv, clubs, clubId, absWeek, day, protagonist } = world,
    /** O nome do atleta, na carreira solo. */
    nick = world.id === "solo" ? protagonist : null,
    base = nick === null ? "#carreira/hltv/" : "#solo/hltv/",
    list = useMemo(() => (nick === null ? careerNews(hltv.articles, { absWeek, day }, clubId) : soloNews(hltv.articles, { absWeek, day }, clubId, nick)), [hltv.articles, absWeek, day, clubId, nick]),
    [lead, ...rest] = list;
  useArrivals(rows);
  if (!lead) return null;
  const star = starOf(lead, clubs, world.desk(), undefined, hasPhoto),
    side = star?.clubId ?? lead.clubIds[0] ?? null;
  return (
    <section className="fm-ov-news" aria-labelledby="fm-news-title">
      <div className="fm-ov-head">
        <h2 id="fm-news-title">{t("hltv.noticias")}</h2>
        <a href={base + "noticias"}>{t("hltv.archive")}</a>
      </div>
      {nick !== null && !aboutAthlete(nick)(lead) && <p className="fm-news-none">{t("solo.news.none", { rating: formatDecimal(NOTICED_AT, 2) })}</p>}
      <a className="fm-news-lead" href={pageHref(base, "noticia", lead.id)}>
        <span className="fm-news-art" style={fieldColor(world, side)}><Photo star={star} clubId={side} clubs={clubs} /></span>
        <span className="fm-news-text">
          <b>{headlineOf(lead)}</b>
          <span>{whole(storyText(lead).lead)}</span>
          <small><Trust is={lead.trust} />{newsWhen(lead, world)}</small>
        </span>
      </a>
      <ol ref={rows} className="fm-news-rows">
        {rest.map((a) => (
          <li key={a.id} data-row={a.id}>
            <a href={pageHref(base, "noticia", a.id)}>
              <span className="fm-news-mark" aria-hidden="true"><Mark a={a} world={world} /></span>
              <b>{headlineOf(a)}</b>
              <small><Trust is={a.trust} />{newsWhen(a, world)}</small>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
