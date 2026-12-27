// A matéria: foto e fato no alto, o texto, a partida de que ela fala, quem aparece nela e o que mais saiu sobre eles.
import { t, td, useI18n } from "../../i18n";
import { absOf, ageOf, castIn, chaptersOf, factOf, findMatch, newestFirst, starOf } from "../../engine/hltv/desk";
import { hasCrowd } from "../../engine/hltv/hltvEngine";
import type { HltvArticle, HltvArticleKind } from "../../engine/hltv/hltvEngine";
import { ROLE } from "../career/roles";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Gone, Go, Kicker, MatchGroups, Talk } from "./bits";
import { Block, StoryArt } from "./Front";
import ShortsPage from "./ShortsPage";
import { Chapters, StoryList } from "./StoryList";
import { ageName, fieldColor, hasPhoto, newsDate, pageHref, whenText } from "./text";
import { headlineOf, storyText, whole } from "./tale";
import type { PortalWorld } from "./worlds";

export default function ArticlePage({ world, base, id }: { world: PortalWorld; base: string; id: string }) {
  const { t } = useI18n(),
    desk = world.desk(),
    a = world.hltv.articles.find((x) => x.id === id);
  if (!a) return <Gone base={base} />;
  if (a.shorts) return <ShortsPage a={a} world={world} base={base} />;
  const { lead, paragraphs } = storyText(a),
    { before, after } = chaptersOf(world.hltv.articles, a),
    told = new Set([a, ...before, ...after]),
    star = starOf(a, world.clubs, desk, undefined, hasPhoto),
    clubId = star?.clubId ?? a.clubIds[0] ?? null,
    cast = castIn(a, star, world.clubs).flatMap((x) => world.player(x) ?? []),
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
        <p className="hl-lead-line">{whole(lead)}</p>
        {paragraphs.map((p) => <p key={p}>{whole(p)}</p>)}
        <p className="hl-stamp"><span className="hl-when">{td(a.byline)} · {newsDate(a, world)}</span><Talk a={a} today={world} /></p>
        {after.length > 0 && <Block title={t("hltv.after")}><Chapters list={after} world={world} base={base} /></Block>}
        {before.length > 0 && <Block title={t("hltv.before")}><Chapters list={before} world={world} base={base} /></Block>}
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
        {cast.length + clubs.length > 0 && (
          <Block title={t("hltv.inThisStory")}>
            <ol className="hl-teams">
              {cast.map(({ player: p, club }) => (
                <li key={p.id}>
                  <Go href={pageHref(base, "jogador", p.id)}><Portrait size="sm" nick={p.nick} displayClubId={club?.id ?? "free-agent"} clubs={world.clubs} /><b>{p.nick}</b><span>{td(ROLE[p.role])}</span></Go>
                </li>
              ))}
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
  RANKING: "RANKING", MERCADO: "MERCADO", ENTREVISTA: "RESTO", META: "RESTO", EDITORIAL: "RESTO", CURTAS: "RESTO",
};
const TOPIC_NAME: Record<Topic, () => string> = {
  PARTIDA: () => t("hltv.partidas"), MERCADO: () => t("hltv.transfers"), RANKING: () => t("hltv.ranking"), RESTO: () => t("hltv.editorial"),
};

/** Em que parte do arquivo ela entra: hoje, ontem, a semana em que saiu ou, para o que já tinha acontecido quando a carreira começou, antes da temporada. */
function partOf(a: HltvArticle, world: PortalWorld): { title: string; within?: "day" | "week" } {
  if (a.date) return { title: t("hltv.beforeSeason") };
  const age = ageOf(a, world);
  return world.day === undefined || age === "ANTES" ? { title: whenText(absOf(a), world.absWeek), within: "week" } : { title: ageName(age, world), within: "day" };
}
/** Tudo que saiu e ainda está guardado, do mais novo ao mais antigo. */
export function Archive({ world, base, topic }: { world: PortalWorld; base: string; topic: string }) {
  const { t } = useI18n(),
    all = newestFirst(world.hltv.articles),
    topics = (Object.keys(TOPIC_NAME) as Topic[]).filter((k) => all.some((a) => TOPIC[a.kind] === k)),
    active = topics.find((k) => k.toLowerCase() === topic) ?? null,
    list = all.filter((a) => !active || TOPIC[a.kind] === active),
    parts = [...new Set(list.map((a) => partOf(a, world).title))];
  return (
    <div className="hl-archive">
      <div className="hl-chips" role="group" aria-label={t("hltv.categoria")}>
        <a href={base + "arquivo"} aria-current={!active || undefined}>{t("hltv.todas")}</a>
        {topics.map((k) => <a key={k} href={`${base}arquivo/${k.toLowerCase()}`} aria-current={active === k || undefined}>{TOPIC_NAME[k]()}</a>)}
      </div>
      {parts.map((title) => {
        const told = list.filter((a) => partOf(a, world).title === title);
        return <Block key={title} title={title}><StoryList list={told} within={partOf(told[0], world).within} world={world} base={base} /></Block>;
      })}
    </div>
  );
}
