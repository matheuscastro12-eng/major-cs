// A capa: quem joga, o que aconteceu, quem subiu e quem trocou de time, com o clube da pessoa marcado em cada parte.
import type { ReactNode } from "react";
import { td, useI18n } from "../../i18n";
import { stageArt } from "../../data/tournaments";
import { factOf, frontDeals, frontPage, lastRound, nextOf, rankingBoard, seasonWeekOf, spotlightMetric, starOf, topMatches } from "../../engine/hltv/desk";
import type { PortalDeal, PortalDesk, PortalEvent, PortalMatch, Star } from "../../engine/hltv/desk";
import { editionOf } from "../../engine/hltv/hltvEngine";
import type { HltvArticle, HltvMetric, HltvRankingRow } from "../../engine/hltv/hltvEngine";
import { dayShort } from "../career/fmText";
import { moneyK } from "../career/fmWeek";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Fact, Go, MatchGroups, Move, Photo, Score } from "./bits";
import { fieldColor, hasPhoto, headlineOf, METRIC_LABEL, metricText, pageHref, points, priceText, stageText, weeksText, whenText } from "./text";
import type { PortalWorld } from "./worlds";

interface Page { world: PortalWorld; base: string; desk: PortalDesk }

/** wide: na página de duas colunas, ocupa as duas. */
export function Block({ title, note, href, more, wide, children }: { title: string; note?: string; href?: string; more?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="hl-block" data-wide={wide || undefined}>
      <div className="hl-block-head">
        <h2>{title}</h2>
        {note && <span>{note}</span>}
        {href && <a href={href}>{more}</a>}
      </div>
      {children}
    </div>
  );
}

// ─── Partidas ────────────────────────────────────────────────────────────────

/** O jogo do clube: o de agora, o que vem ou o último. */
function Ours({ m, world, base }: { m: PortalMatch; world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    [us, them] = m.sides,
    foot = [m.day !== undefined && dayShort(m.day), stageText(m)].filter(Boolean).join(" · "),
    label = m.status === "AO_VIVO" ? t("hltv.aoVivo") : m.status === "AGENDA" ? t("hltv.next") : t("hltv.last"),
    team = (x: typeof us) => (
      <span className="hl-ours-team">
        <span aria-hidden="true"><Logo id={x.clubId} clubs={world.clubs} /></span>
        <b>{x.name}</b>
        {x.rank && <small>#{x.rank}</small>}
      </span>
    );
  return (
    <Go className="hl-ours" href={m.loose ? undefined : pageHref(base, "partida", m.id)} data-live={m.status === "AO_VIVO" || undefined} data-won={m.won === null ? undefined : String(m.won)}>
      <span className="hl-ours-head"><b>{label}</b><span>{td(m.event.name)}</span></span>
      <span className="hl-ours-row">{team(us)}<Score m={m} />{team(them)}</span>
      {foot && <span className="hl-ours-foot">{foot}</span>}
    </Go>
  );
}

/** Sem par marcado, o calendário responde o que vem por aí. */
function Coming({ events, week, base }: { events: PortalEvent[]; week: number; base: string }) {
  const { t } = useI18n(),
    list = events.filter((e) => e.status !== "FIM" && (e.tier < 3 || e.mine)).slice(0, 5);
  if (!list.length) return null;
  return (
    <Block title={t("hltv.coming")} href={base + "eventos"} more={t("hltv.eventos")}>
      <ol className="hl-coming">
        {list.map((e) => (
          <li key={e.id} data-mine={e.mine || undefined}>
            <b>{td(e.name)}</b>
            <span>{e.weeks[0] <= week ? t("hltv.now") : weeksText(e)}</span>
            <span>{moneyK(e.prizePoolK)}</span>
          </li>
        ))}
      </ol>
    </Block>
  );
}

function Matches({ world, base, desk }: Page) {
  const { t } = useI18n(),
    now = desk.absWeek,
    round = lastRound(desk),
    ours = nextOf(desk) ?? desk.results.find((m) => m.mine && now - m.absWeek <= 2) ?? null,
    others = desk.agenda.filter((m) => m !== ours),
    today = others.filter((m) => m.absWeek === now),
    open = today.length ? today : others,
    played = desk.results.filter((m) => m.absWeek === round && m !== ours),
    ask = world.id === "solo" ? world.hltv.interviews.find((i) => i.status === "ABERTA") : undefined;
  return (
    <div className="hl-matches">
      {ours && <Ours m={ours} world={world} base={base} />}
      {ask && (
        <a className="hl-ask" href={base + "entrevistas"}>
          <b>{t("hltv.ask")}</b>
          <span>{td(ask.question)}</span>
        </a>
      )}
      {open.length > 0 && (
        <Block title={today.length ? t("hltv.thisWeek") : t("hltv.upcoming")} href={base + "partidas"} more={t("hltv.allMatches")}>
          <MatchGroups groups={topMatches(open, played.length ? 5 : 8)} clubs={world.clubs} base={base} />
        </Block>
      )}
      {(!open.length || !played.length) && <Coming events={desk.events} week={world.week} base={base} />}
      {!open.length && !played.length && <Stars world={world} base={base} desk={desk} />}
      {round !== null && played.length > 0 && (
        <Block title={t("hltv.results")} note={round === now ? undefined : t("hltv.week", { week: seasonWeekOf(round).week })}>
          <MatchGroups groups={topMatches(played, open.length ? 6 : 10)} clubs={world.clubs} base={base} />
        </Block>
      )}
    </div>
  );
}

// ─── Notícias ────────────────────────────────────────────────────────────────

/** O que toda notícia mostra: a foto, o fato e quando foi. */
function storiesOf({ world, desk }: Page, list: HltvArticle[]) {
  const used = new Set<string>();
  return new Map(list.map((a): [string, { star: Star | null; clubId: string | null }] => {
    const star = starOf(a, world.clubs, desk, used, hasPhoto);
    if (star) used.add(star.nick);
    return [a.id, { star, clubId: star?.clubId ?? a.clubIds[0] ?? null }];
  }));
}

export function StoryArt({ a, star, clubId, world, desk, eager }: Page & { a: HltvArticle; star: Star | null; clubId: string | null; eager?: boolean }) {
  const fact = factOf(a, desk);
  return (
    <Photo star={fact?.kind === "EVENTO" || fact?.kind === "PATCH" ? null : star} clubId={clubId} clubs={world.clubs} eager={eager}
      mark={fact?.kind === "PATCH" ? fact.version : undefined} art={fact?.kind === "EVENTO" ? `/art/arena/${stageArt(fact.venue)}.webp` : undefined} />
  );
}

function Lead({ a, star, clubId, ...page }: Page & { a: HltvArticle; star: Star | null; clubId: string | null }) {
  const { world, base, desk } = page,
    fact = factOf(a, desk);
  return (
    <Go className="hl-lead" href={pageHref(base, "noticia", a.id)}>
      <span className="hl-field" style={fieldColor(world, clubId)}>
        <span className="hl-lead-text">
          {fact && <Fact fact={fact} clubs={world.clubs} />}
          <h2>{headlineOf(a)}</h2>
          <span className="hl-lead-line">{td(a.lead)}</span>
          <span className="hl-when">{whenText(editionOf(a), desk.absWeek, a.day)}</span>
        </span>
        <StoryArt a={a} star={star} clubId={clubId} {...page} eager />
      </span>
    </Go>
  );
}

function News(page: Page & { medium: HltvArticle[]; briefs: HltvArticle[]; stories: ReturnType<typeof storiesOf> }) {
  const { t } = useI18n(),
    { world, base, desk, medium, briefs, stories } = page;
  return (
    <div className="hl-news">
      {medium.length > 0 && (
        <ol className="hl-medium">
          {medium.map((a) => {
            const fact = factOf(a, desk),
              { star, clubId } = stories.get(a.id)!;
            return (
              <li key={a.id}>
                <Go href={pageHref(base, "noticia", a.id)}>
                  <span className="hl-field" style={fieldColor(world, clubId)}><StoryArt a={a} star={star} clubId={clubId} {...page} /></span>
                  {fact && <Fact fact={fact} clubs={world.clubs} />}
                  <h3>{headlineOf(a)}</h3>
                  <span className="hl-when">{whenText(editionOf(a), desk.absWeek, a.day)}</span>
                </Go>
              </li>
            );
          })}
        </ol>
      )}
      {briefs.length > 0 && (
        <ol className="hl-briefs">
          {briefs.map((a) => (
            <li key={a.id}>
              <Go href={pageHref(base, "noticia", a.id)}>
                <span className="hl-when">{whenText(editionOf(a), desk.absWeek, a.day)}</span>
                <b>{headlineOf(a)}</b>
                <span className="hl-brief-clubs" aria-hidden="true">{a.clubIds.slice(0, 2).map((id) => <Logo key={id} id={id} clubs={world.clubs} />)}</span>
              </Go>
            </li>
          ))}
        </ol>
      )}
      <a className="hl-more" href={base + "arquivo"}>{t("hltv.archive")}</a>
    </div>
  );
}

// ─── Ranking e mercado ───────────────────────────────────────────────────────

export function RankRow({ r, world, base }: { r: HltvRankingRow; world: PortalWorld; base: string }) {
  return (
    <li data-mine={r.isUser || undefined}>
      <Go href={pageHref(base, "time", r.clubId)}>
        <b>{r.rank}</b>
        <Move by={r.move} />
        <span aria-hidden="true"><Logo id={r.clubId} clubs={world.clubs} /></span>
        <span className="hl-name">{r.name}</span>
        <span className="hl-points">{points(r.points)}</span>
      </Go>
    </li>
  );
}

function Rank({ world, base }: Page) {
  const { t } = useI18n(),
    { top, near, next, mine } = rankingBoard(world.ranking);
  return (
    <Block title={t("hltv.rankingMundial")} href={base + "ranking"} more={t("hltv.fullRanking", { total: world.ranking.length })}>
      <ol className="hl-rank">{top.map((r) => <RankRow key={r.clubId} r={r} world={world} base={base} />)}</ol>
      {near.length > 0 && <ol className="hl-rank" data-near>{near.map((r) => <RankRow key={r.clubId} r={r} world={world} base={base} />)}</ol>}
      {mine && next && <p className="hl-gap">{t("hltv.gap", { points: points(next.gap), name: next.row.name })}</p>}
    </Block>
  );
}

export function DealRow({ d, world, base }: { d: PortalDeal; world: PortalWorld; base: string }) {
  const { t } = useI18n();
  return (
    <li data-mine={d.mine ? "" : undefined} data-rumor={d.status !== "FECHADO" || undefined}>
      <Go href={pageHref(base, "jogador", d.player.id)}>
        <Portrait size="sm" nick={d.player.nick} displayClubId={d.from.clubId ?? "free-agent"} clubs={world.clubs} />
        <span className="hl-deal">
          <b>{d.player.nick}</b>
          <span>{d.from.clubId ? d.from.name : t("solo.semClube")} → {d.to.name}</span>
        </span>
        <span className="hl-price"><b>{priceText(d)}</b>{d.status !== "FECHADO" && <span>{t(d.status === "RUMOR" ? "hltv.rumor" : "hltv.fell")}</span>}</span>
      </Go>
    </li>
  );
}

function Market({ world, base, desk }: Page) {
  const { t } = useI18n(),
    deals = frontDeals(desk.deals, 4);
  if (!deals.length) return null;
  return (
    <Block title={t("hltv.transfers")} href={base + "transferencias"} more={t("hltv.allMatches")}>
      <ol className="hl-deals">{deals.map((d) => <DealRow key={d.id} d={d} world={world} base={base} />)}</ol>
    </Block>
  );
}

/** O número 1 de uma estatística, que muda a cada semana. Sem mercado para contar, as cinco. Sem jogo, elas ocupam o lugar das partidas. */
function Stars({ world, base, desk }: Page) {
  const { t } = useI18n(),
    metrics: HltvMetric[] = desk.deals.length ? [spotlightMetric(desk.absWeek)] : ["RATING", "ADR", "KAST", "IMPACT", "CLUTCHES"],
    list = metrics.flatMap((id) => {
      const { leaders: [top], basis } = world.leaders(id);
      return top ? [{ id, top, basis }] : [];
    });
  if (!list.length) return null;
  return (
    <Block title={t("hltv.numberOne")} href={base + "jogadores"} more={t("hltv.jogadores")}>
      <ol className="hl-stars" data-one={list.length === 1 || undefined}>
        {list.map(({ id, top, basis }) => (
          <li key={id} data-mine={top.isUserClub || undefined}>
            <Go href={pageHref(base, "jogador", top.playerId)}>
              <Portrait size="sm" nick={top.nick} displayClubId={top.clubId ?? ""} clubs={world.clubs} />
              <span className="hl-deal">
                <b>{top.nick}</b>
                <span>{td(top.clubName)}{basis === "TEMPORADA" && list.length === 1 ? ` · ${t("hltv.maps", { maps: top.maps })}` : ""}</span>
              </span>
              <span className="hl-price"><b>{metricText(id, top.value)}</b><span>{METRIC_LABEL[id]()}</span></span>
            </Go>
          </li>
        ))}
      </ol>
    </Block>
  );
}

export default function Front({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    desk = world.desk(),
    { lead, medium, briefs } = frontPage(world.hltv.articles, world.absWeek, world.clubId),
    page = { world, base, desk },
    stories = storiesOf(page, [...(lead ? [lead] : []), ...medium]);
  return (
    <div className="hl-front">
      <div className="hl-top">
        {lead ? <Lead a={lead} {...stories.get(lead.id)!} {...page} /> : <p>{t("hltv.nenhumaMateriaPublicadaAinda")}</p>}
      </div>
      <Matches {...page} />
      <News {...page} medium={medium} briefs={briefs} stories={stories} />
      <div className="hl-world">
        <Rank {...page} />
        <Market {...page} />
        {desk.agenda.length + desk.results.length > 0 && <Stars {...page} />}
      </div>
    </div>
  );
}
