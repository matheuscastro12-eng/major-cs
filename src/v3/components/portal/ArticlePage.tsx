// A matéria: foto e fato no alto, o texto, a partida de que ela fala, quem aparece nela e o que mais saiu sobre eles.
import { t, td, useI18n } from "../../i18n";
import { absOf, chaptersOf, factOf, findMatch, newestFirst, playerOf, starOf } from "../../engine/hltv/desk";
import { editionOf, hasCrowd } from "../../engine/hltv/hltvEngine";
import type { HltvArticle, HltvArticleKind } from "../../engine/hltv/hltvEngine";
import { dayShort } from "../career/fmText";
import { ROLE } from "../career/roles";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Gone, Go, Kicker, MatchGroups, Trust } from "./bits";
import { Block, StoryArt } from "./Front";
import { dateText, fieldColor, hasPhoto, pageHref, whenText } from "./text";
import { headlineOf, storyText } from "./tale";
import type { PortalWorld } from "./worlds";

/** Lista de uma linha: quando foi, o título e os escudos. Dentro de uma semana, só o dia, quando ele é conhecido; nos capítulos de uma história, a data inteira. */
export function StoryList({ list, world, base, within }: { list: HltvArticle[]; world: PortalWorld; base: string; within?: "week" | "story" }) {
  const dated = within === "story" ? "full" : !within ? undefined : list.some((a) => a.day !== undefined) ? "day" : "no";
  return (
    <ol className="hl-briefs" data-dated={dated}>
      {list.map((a) => (
        <li key={a.id}>
          <Go href={pageHref(base, "noticia", a.id)}>
            {dated !== "no" && <span className="hl-when">{dated === "full" ? dateText(absOf(a), world.absWeek, a.day) : !dated ? whenText(editionOf(a), world.absWeek, a.day) : a.day === undefined ? "" : dayShort(a.day)}</span>}
            <b>{headlineOf(a)}</b>
            <Trust is={a.trust} />
            <span className="hl-brief-clubs" aria-hidden="true">{a.clubIds.slice(0, 2).map((id) => <Logo key={id} id={id} clubs={world.clubs} />)}</span>
          </Go>
        </li>
      ))}
    </ol>
  );
}

export default function ArticlePage({ world, base, id }: { world: PortalWorld; base: string; id: string }) {
  const { t } = useI18n(),
    desk = world.desk(),
    a = world.hltv.articles.find((x) => x.id === id);
  if (!a) return <Gone base={base} />;
  const { lead, paragraphs } = storyText(a),
    { before, after } = chaptersOf(world.hltv.articles, a),
    told = new Set([a, ...before, ...after]),
    star = starOf(a, world.clubs, desk, undefined, hasPhoto),
    clubId = star?.clubId ?? a.clubIds[0] ?? null,
    who = star && playerOf(star, world.clubs),
    match = a.matchId ? findMatch(desk, a.matchId) : null,
    clubs = a.clubIds.flatMap((x) => world.clubs.find((c) => c.id === x) ?? []),
    related = newestFirst(world.hltv.articles.filter((x) => !told.has(x) && ((a.matchId && x.matchId === a.matchId) || x.clubIds.some((c) => a.clubIds.includes(c))))).slice(0, 6);
  return (
    <div className="hl-article">
      <article className="hl-story">
        <div className="hl-field" style={fieldColor(world, clubId)}>
          <div className="hl-lead-text">
            <Kicker fact={factOf(a, desk)} trust={a.trust} clubs={world.clubs} />
            <h1 data-fm-focus tabIndex={-1}>{headlineOf(a)}</h1>
          </div>
          <StoryArt a={a} star={star} clubId={clubId} world={world} base={base} desk={desk} eager />
        </div>
        <p className="hl-lead-line">{lead}</p>
        {paragraphs.map((p) => <p key={p}>{p}</p>)}
        <p className="hl-when">{td(a.byline)} · {dateText(absOf(a), desk.absWeek, a.day)}</p>
        {after.length > 0 && <Block title={t("hltv.after")}><StoryList list={after} world={world} base={base} within="story" /></Block>}
        {before.length > 0 && <Block title={t("hltv.before")}><StoryList list={before} world={world} base={base} within="story" /></Block>}
        {hasCrowd(a, world.clubId) && a.comments.length > 0 && (
          <div className="hl-crowd">
            <h2>{t("hltv.crowd")}</h2>
            {a.comments.map((c) => <p key={c.user + c.text}><b>{c.user}</b> {td(c.text)}</p>)}
          </div>
        )}
      </article>
      <div className="hl-aside">
        {match && (
          <Block title={t("hltv.theMatch")}>
            <MatchGroups groups={[{ event: match.event, matches: [match] }]} clubs={world.clubs} base={base} />
          </Block>
        )}
        {clubs.length > 0 && (
          <Block title={t("hltv.inThisStory")}>
            <ol className="hl-teams">
              {who && (
                <li>
                  <Go href={pageHref(base, "jogador", who.id)}><Portrait size="sm" nick={who.nick} displayClubId={clubId ?? ""} clubs={world.clubs} /><b>{who.nick}</b><span>{td(ROLE[who.role])}</span></Go>
                </li>
              )}
              {clubs.map((c) => (
                <li key={c.id} data-mine={c.id === world.clubId || undefined}>
                  <Go href={pageHref(base, "time", c.id)}><span aria-hidden="true"><Logo id={c.id} clubs={world.clubs} /></span><b>{c.name}</b><span>#{c.vrsRank}</span></Go>
                </li>
              ))}
            </ol>
          </Block>
        )}
        {related.length > 0 && (
          <Block title={t("hltv.moreOn")} href={base + "arquivo"} more={t("hltv.archive")}>
            <StoryList list={related} world={world} base={base} />
          </Block>
        )}
      </div>
    </div>
  );
}

type Topic = "PARTIDA" | "MERCADO" | "RANKING" | "RESTO";
const TOPIC: Record<HltvArticleKind, Topic> = {
  VIRADA: "PARTIDA", COLAPSO: "PARTIDA", CLUTCH: "PARTIDA", ACE: "PARTIDA", MVP: "PARTIDA", ZEBRA: "PARTIDA", ATROPELO: "PARTIDA", RESULTADO: "PARTIDA", TITULO: "PARTIDA", CIRCUITO: "PARTIDA",
  RANKING: "RANKING", MERCADO: "MERCADO", ENTREVISTA: "RESTO", META: "RESTO", EDITORIAL: "RESTO",
};
const TOPIC_NAME: Record<Topic, () => string> = {
  PARTIDA: () => t("hltv.partidas"), MERCADO: () => t("hltv.transfers"), RANKING: () => t("hltv.ranking"), RESTO: () => t("hltv.editorial"),
};

/** Tudo que saiu e ainda está guardado, semana por semana. */
export function Archive({ world, base, topic }: { world: PortalWorld; base: string; topic: string }) {
  const { t } = useI18n(),
    all = newestFirst(world.hltv.articles),
    topics = (Object.keys(TOPIC_NAME) as Topic[]).filter((k) => all.some((a) => TOPIC[a.kind] === k)),
    active = topics.find((k) => k.toLowerCase() === topic) ?? null,
    list = all.filter((a) => !active || TOPIC[a.kind] === active),
    weeks = [...new Set(list.map(editionOf))];
  return (
    <div className="hl-archive">
      <div className="hl-chips" role="group" aria-label={t("hltv.categoria")}>
        <a href={base + "arquivo"} aria-current={!active || undefined}>{t("hltv.todas")}</a>
        {topics.map((k) => <a key={k} href={`${base}arquivo/${k.toLowerCase()}`} aria-current={active === k || undefined}>{TOPIC_NAME[k]()}</a>)}
      </div>
      {weeks.map((w) => (
        <Block key={w} title={whenText(w, world.absWeek)}>
          <StoryList within="week" list={list.filter((a) => editionOf(a) === w)} world={world} base={base} />
        </Block>
      ))}
    </div>
  );
}
