// O time: a posição no mundo, na região e no país, a line, as taças, o que vem, o que passou, quem entrou e saiu e o que saiu sobre ele.
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { realMajorsOf } from "../../data/majors";
import { formatDecimal, td, useI18n } from "../../i18n";
import { countryName } from "../../i18n/country";
import { teamSheet } from "../../engine/hltv/pages";
import type { TeamSheet } from "../../engine/hltv/pages";
import { recordOf } from "../career/bracket";
import { FormMark } from "../career/FormMark";
import { fmHref } from "../career/fmRoutes";
import { ROLE } from "../career/roles";
import { RoleBadgeIcon } from "../CsIcons";
import Flag from "../Flag";
import { Logo } from "../PlayerJerseyPortrait";
import { Gone, Go, Move, Photo, RivalRow } from "./bits";
import { Block, DealRow } from "./Front";
import { REGION } from "./lists";
import { StoryList } from "./StoryList";
import { fieldColor, pageHref, points, ratingText } from "./text";
import type { PortalWorld } from "./worlds";
import { PartnerMark } from "../Marks";
import { getClubById } from "../../data/realTeams";
import { partnersOf } from "../../data/partners";
import { staffPhoto } from "../../data/playerPhotos";

type Page = { world: PortalWorld; base: string };

/** Quem capitaneia e quem fica com a AWP têm marca na foto. Nos outros, a função escrita basta. */
const MARKED = new Set(["IGL", "AWP"]);

function Line({ world, base, id, starters }: Page & { id: string; starters: TeamSheet["starters"] }) {
  const { t } = useI18n();
  return (
    <ol className="hl-line" style={fieldColor(world, id)}>
      {starters.map(({ player: p, numbers: n }) => (
        <li key={p.id}>
          <Go href={pageHref(base, "jogador", p.id)}>
            <Photo star={{ nick: p.nick, clubId: id }} clubId={id} clubs={world.clubs} drawn eager />
            {MARKED.has(p.role) && <span className="hl-line-mark"><RoleBadgeIcon role={p.role} /></span>}
            <span className="hl-line-who">
              <b style={{ "--letters": p.nick.length } as CSSProperties}><span title={countryName(p.nationality)}><Flag code={p.nationality} /></span>{p.nick}</b>
              <span>{td(ROLE[p.role])}</span>
            </span>
            <span className="hl-line-rating"><b>{ratingText(n)}</b><span>{n.maps ? t("hltv.maps", { maps: n.maps }) : t("ut.rating")}</span></span>
          </Go>
        </li>
      ))}
    </ol>
  );
}

/** A taça no traço dos ícones do jogo. A do Major é cheia, com a estrela; a dos outros é só o contorno. */
const Trophy = ({ major }: { major: boolean }) => (
  <svg className="hl-cup" viewBox="0 0 48 56" aria-hidden="true" data-major={major || undefined}>
    {major ? (
      <>
        <path d="M11 4H37V16Q37 31 24 34Q11 31 11 16ZM11 8H3Q3 21 13 24M37 8H45Q45 21 35 24M24 34V43M15 43H33V52H15Z" />
        <path data-star="" d="M24 9.5L26.4 15.2L32.5 15.7L27.9 19.7L29.3 25.7L24 22.5L18.7 25.7L20.1 19.7L15.5 15.7L21.6 15.2Z" />
      </>
    ) : <path d="M15 11H33V23Q33 32 24 34Q15 32 15 23ZM15 15H9Q9 24 16 26M33 15H39Q39 24 32 26M24 34V44M17 50V44H31V50Z" />}
  </svg>
);

interface Won { key: string; name: string; when: string; note?: string; major: boolean; href?: string }

const Shelf = ({ label, list, children }: { label: string; list: Won[]; children?: ReactNode }) => (
  <div className="hl-shelf">
    <h3>{label}</h3>
    {list.length > 0 && (
      <ol>
        {list.map((w) => (
          <li key={w.key} data-major={w.major || undefined}>
            <Go href={w.href}>
              <Trophy major={w.major} />
              <span><b>{w.name}</b><span>{w.when}</span>{w.note && <span>{w.note}</span>}</span>
            </Go>
          </li>
        ))}
      </ol>
    )}
    {children}
  </div>
);

/** Quantas taças da carreira aparecem antes do botão. */
const SHELF = 12;

function Titles({ world, club }: { world: PortalWorld; club: TeamSheet["club"] }) {
  const { t } = useI18n(),
    [open, show] = useState(false),
    // Os Majors na frente; dentro de cada grupo, do mais novo ao mais antigo.
    won = world.titles(club.id).sort((a, b) => Number(b.major) - Number(a.major) || b.season - a.season || b.week - a.week),
    before = realMajorsOf(club),
    nameOf = (id: string) => world.clubs.find((c) => c.id === id)?.name,
    career = (open ? won : won.slice(0, SHELF)).map((w): Won => {
      const lost = nameOf(w.runnerUpId);
      return { key: w.id, name: td(w.name), when: t("hltv.weekOf", { season: w.season, week: w.week }), note: lost && t("team.beat", { name: lost }), major: w.major, href: world.eventHref?.(w.id) };
    }),
    solo = world.id === "solo",
    total = won.length + before.length;
  return (
    <Block title={t("team.titles")} note={total ? t("cup.titles", { count: total }) : undefined}>
      {!total && <p className="hl-shelf-none">{t("team.none")}</p>}
      {total > 0 && (
        <div className="hl-shelves">
          {(won.length > 0 || solo) && (
            <Shelf label={t("team.inCareer")} list={career}>
              {!open && won.length > SHELF && <button type="button" className="hl-show" onClick={() => show(true)}>{t("team.more", { n: won.length })}</button>}
              {!won.length && <p className="hl-shelf-none">{t("team.solo")}</p>}
            </Shelf>
          )}
          {before.length > 0 && (
            <Shelf
              label={t("team.before")}
              list={before.map((m) => ({ key: m.event + m.year, name: `${m.event} ${m.year}`, when: t("calendar.major"), note: m.as && t("team.as", { name: m.as }), major: true }))}
            />
          )}
        </div>
      )}
      {!total && solo && <p className="hl-shelf-none">{t("team.solo")}</p>}
    </Block>
  );
}

export default function TeamPage({ world, base, id }: Page & { id: string }) {
  const { t } = useI18n(),
    sheet = teamSheet(id, { clubs: world.clubs, desk: world.desk(), portal: world.hltv });
  if (!sheet) return <Gone base={base} />;
  const { club, places, age, starters, bench, next, results, record, deals, news } = sheet,
    row = world.ranking.find((r) => r.clubId === id),
    // No clube da pessoa quem comanda é ela, e não quem estava lá antes.
    coach = world.id === "carreira" && id === world.clubId ? t("team.you") : club.coach && t("hltv.coachIs", { name: club.coach }),
    facts: [string, ReactNode][] = [
      [t("team.world"), <>#{places.world}{!!row?.move && <Move by={row.move} />}</>],
      [REGION[club.region](), `#${places.region}`],
      [countryName(club.country), `#${places.country}`],
      ...(age ? [[t("team.age"), `${age.guess ? "~" : ""}${formatDecimal(age.mean, 1)}`] as [string, ReactNode]] : []),
    ];
  return (
    <div className="hl-page">
      <div className="hl-field hl-team" style={fieldColor(world, id)}>
        <span aria-hidden="true"><Logo id={id} clubs={world.clubs} /></span>
        <div>
          <p className="hl-team-land"><Flag code={club.country} /> {countryName(club.country)}</p>
          <h1 data-fm-focus tabIndex={-1}>{club.name}</h1>
          <p>{id !== world.clubId && staffPhoto(club.coach) && <span className="coach-face"><img alt="" src={staffPhoto(club.coach)} /></span>}{[coach, id === world.clubId && world.livesIn && t("sede.livesIn", { city: td(world.livesIn) }), row && t("hltv.pts", { points: points(row.points) })].filter(Boolean).join(" · ")}</p>
          {row && row.form.length > 0 && <div className="hl-forms">{row.form.slice(-5).map((f, i) => <FormMark key={i} r={f} />)}</div>}
        </div>
        <dl className="hl-team-facts">
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>
      <Line world={world} base={base} id={id} starters={starters} />
      {world.id === "carreira" && id !== world.clubId && (
        <p><Go className="hl-more" href={fmHref("mercado", id)}>{t("line.offer")}</Go></p>
      )}
      <Titles key={id} world={world} club={club} />
      <Block title={t("team.partners")}>
        <ul className="partners">{(world.partners?.(id) ?? partnersOf(id, getClubById(id)?.vrsRank ?? club.vrsRank)).map((name) => <li key={name}><PartnerMark name={name} /><b>{name}</b></li>)}</ul>
      </Block>
      <div className="hl-three">
        {(next || results.length > 0) && (
          <Block title={t("hltv.partidas")} note={results.length ? recordOf({ wins: record[0], losses: record[1] }) : undefined}>
            {next && <RivalRow m={next} world={world} base={base} />}
            {results.map((m) => <RivalRow key={m.id} m={m} world={world} base={base} />)}
          </Block>
        )}
        {news.length > 0 && <Block title={t("hltv.noticias")}><StoryList list={news} about={[id]} world={world} base={base} /></Block>}
        {deals.length + bench.length > 0 && (
          <div className="hl-aside">
            {deals.length > 0 && <Block title={t("hltv.transfers")}><ol className="hl-deals">{deals.map((d) => <DealRow key={d.id} d={d} world={world} base={base} />)}</ol></Block>}
            {bench.length > 0 && (
              <Block title={t("roster.banco")}>
                <ol className="hl-list" data-plain>{bench.map((p) => <li key={p.id}><Go href={pageHref(base, "jogador", p.id)}><b>{p.nick}</b><span>{td(ROLE[p.role])}</span></Go></li>)}</ol>
              </Block>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
