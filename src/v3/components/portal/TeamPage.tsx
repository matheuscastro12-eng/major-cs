// O time: a posição, quem joga, o que vem, o que passou, quem entrou e saiu e o que saiu sobre ele.
import { td, useI18n } from "../../i18n";
import { teamSheet } from "../../engine/hltv/pages";
import { recordOf } from "../career/bracket";
import { FormMark } from "../career/FormMark";
import { ROLE } from "../career/roles";
import { Logo } from "../PlayerJerseyPortrait";
import { Gone, Go, Move, Photo, RivalRow } from "./bits";
import { Block, DealRow } from "./Front";
import { StoryList } from "./StoryList";
import { fieldColor, pageHref, points, ratingText } from "./text";
import type { PortalWorld } from "./worlds";

export default function TeamPage({ world, base, id }: { world: PortalWorld; base: string; id: string }) {
  const { t } = useI18n(),
    sheet = teamSheet(id, { clubs: world.clubs, desk: world.desk(), portal: world.hltv });
  if (!sheet) return <Gone base={base} />;
  const { club, starters, bench, next, results, record, deals, news } = sheet,
    row = world.ranking.find((r) => r.clubId === id);
  return (
    <div className="hl-page">
      <div className="hl-field hl-team" style={fieldColor(world, id)}>
        <span aria-hidden="true"><Logo id={id} clubs={world.clubs} /></span>
        <div>
          <h1 data-fm-focus tabIndex={-1}>{club.name}</h1>
          <p>{[club.region, id === world.clubId && world.livesIn && t("sede.livesIn", { city: td(world.livesIn) }), club.coach && t("hltv.coachIs", { name: club.coach })].filter(Boolean).join(" · ")}</p>
        </div>
        {row && <div className="hl-forms">{row.form.slice(-5).map((f, i) => <FormMark key={i} r={f} />)}</div>}
        {row && <div className="hl-team-rank"><b>#{row.rank}</b><Move by={row.move} /><span>{t("hltv.pts", { points: points(row.points) })}</span></div>}
      </div>
      <ol className="hl-roster">
        {starters.map(({ player: p, numbers: n }) => (
          <li key={p.id}>
            <Go href={pageHref(base, "jogador", p.id)}>
              <span className="hl-field" style={fieldColor(world, id)}><Photo star={{ nick: p.nick, clubId: id }} clubId={id} clubs={world.clubs} drawn eager /></span>
              <span className="hl-deal"><b>{p.nick}</b><span>{td(ROLE[p.role])}</span></span>
              <span className="hl-price"><b>{ratingText(n)}</b><span>{n.maps ? t("hltv.maps", { maps: n.maps }) : t("ut.rating")}</span></span>
            </Go>
          </li>
        ))}
      </ol>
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
