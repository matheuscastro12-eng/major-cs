import { useMemo, useRef } from "react";
import { useI18n } from "../../i18n";
import { starOf } from "../../engine/hltv/desk";
import { useArrivals } from "../motion/useArrivals";
import { Photo, Trust } from "../portal/bits";
import { Mark } from "../portal/StoryList";
import { headlineOf, storyText, whole } from "../portal/tale";
import { fieldColor, hasPhoto, newsWhen } from "../portal/text";
import type { PortalWorld } from "../portal/worlds";
import { fmHref } from "./fmRoutes";
import { careerNews } from "./news";
import "./news.css";

/** O que está acontecendo na carreira, como a imprensa conta: a maior do clube com foto, e as outras em linha. */
export default function FmNews({ world }: { world: PortalWorld }) {
  const { t } = useI18n(),
    rows = useRef<HTMLOListElement>(null),
    { hltv, clubs, clubId, absWeek, day } = world,
    list = useMemo(() => careerNews(hltv.articles, { absWeek, day }, clubId), [hltv.articles, absWeek, day, clubId]),
    [lead, ...rest] = list;
  useArrivals(rows);
  if (!lead) return null;
  const star = starOf(lead, clubs, world.desk(), undefined, hasPhoto),
    side = star?.clubId ?? lead.clubIds[0] ?? null;
  return (
    <section className="fm-ov-news" aria-labelledby="fm-news-title">
      <div className="fm-ov-head">
        <h2 id="fm-news-title">{t("hltv.noticias")}</h2>
        <a href="#carreira/hltv/noticias">{t("hltv.archive")}</a>
      </div>
      <a className="fm-news-lead" href={fmHref("hltv", "noticia", lead.id)}>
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
            <a href={fmHref("hltv", "noticia", a.id)}>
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
