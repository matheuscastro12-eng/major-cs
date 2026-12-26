// As curtas da semana: uma linha por nota, da mais nova à mais velha, e ao lado os nomes para acompanhar e as outras semanas.
import { td, useI18n } from "../../i18n";
import { chaptersOf } from "../../engine/hltv/desk";
import type { HltvArticle } from "../../engine/hltv/hltvEngine";
import { isWatch } from "../../engine/hltv/shorts";
import type { HltvShort } from "../../engine/hltv/shorts";
import { dayShort } from "../career/fmText";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Go, Talk } from "./bits";
import { Block } from "./Front";
import { Chapters } from "./StoryList";
import { newsDate, pageHref } from "./text";
import { headlineOf, shortParts, storyText, whole } from "./tale";
import type { PortalWorld } from "./worlds";

interface Noted { a: HltvArticle; world: PortalWorld; base: string }

/** Quem está sem clube não veste a camisa de quem o quer nem a de quem o soltou. */
const NO_SHIRT: HltvShort["code"][] = ["CONVERSA_LIVRE", "DISPENSA"];

/** Uma linha, com o nome de quem ela fala em destaque. O clique abre a ficha dele. */
function Note({ note, a, world, base }: Noted & { note: HltvShort }) {
  const { code, playerId, clubIds: [clubId], w } = note,
    [before, name, after] = shortParts(a, note);
  return (
    <Go href={pageHref(base, playerId ? "jogador" : "time", playerId ?? clubId)}>
      <span className="hl-mark" aria-hidden="true">
        {playerId ? <Portrait size="sm" nick={String(w.nick)} displayClubId={NO_SHIRT.includes(code) ? "free-agent" : clubId} clubs={world.clubs} /> : <Logo id={clubId} clubs={world.clubs} />}
      </span>
      <span>{before}<b>{name}</b>{after}</span>
    </Go>
  );
}

const Notes = ({ list, ...page }: Noted & { list: HltvShort[] }) => (
  <ol className="hl-notes">{list.map((n) => <li key={n.code + (n.playerId ?? n.clubIds[0])}><Note note={n} {...page} /></li>)}</ol>
);

export default function ShortsPage({ a, world, base }: Noted) {
  const { t } = useI18n(),
    { before, after } = chaptersOf(world.hltv.articles, a),
    notes = a.shorts ?? [],
    news = notes.filter((n) => !isWatch(n)),
    watch = notes.filter(isWatch),
    page = { a, world, base };
  return (
    <div className="hl-article">
      <article className="hl-story">
        <h1 data-fm-focus tabIndex={-1}>{headlineOf(a)}</h1>
        <p className="hl-lead-line">{whole(storyText(a).lead)}</p>
        <p className="hl-stamp"><span className="hl-when">{td(a.byline)} · {newsDate(a, world)}</span><Talk a={a} today={world} /></p>
        {[...new Set(news.map((n) => n.at))].map((at) => (
          <div className="hl-noted" key={at ?? "semana"}>
            {at !== undefined && <h2>{dayShort(at)}</h2>}
            <Notes list={news.filter((n) => n.at === at)} {...page} />
          </div>
        ))}
      </article>
      <div className="hl-aside">
        {watch.length > 0 && <Block title={t("hltv.watch")}><Notes list={watch} {...page} /></Block>}
        {after.length > 0 && <Block title={t("hltv.after")}><Chapters list={after} world={world} base={base} /></Block>}
        {before.length > 0 && <Block title={t("hltv.before")}><Chapters list={before} world={world} base={base} /></Block>}
      </div>
    </div>
  );
}
