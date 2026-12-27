// Ranking: os clubes em colunas, com o movimento da semana e a forma. A faixa da pessoa aparece mesmo quando ela está longe do topo.
import { useI18n } from "../../i18n";
import { countryName } from "../../i18n/country";
import type { RegionId } from "../../data/realTeams";
import { rankingBoard } from "../../engine/hltv/desk";
import type { HltvRankingRow } from "../../engine/hltv/hltvEngine";
import { FormMark } from "../career/FormMark";
import Flag from "../Flag";
import { Logo } from "../PlayerJerseyPortrait";
import { Go, Move } from "./bits";
import { Block } from "./Front";
import { ListTools, More } from "./ListTools";
import { chunks, finds, PAGE, regionsOf, useKept, useMore } from "./lists";
import { gapText, pageHref, points } from "./text";
import type { PortalWorld } from "./worlds";

/** place: a posição no recorte. No mundo inteiro, ao lado do nome vai a região; numa região, a posição mundial. */
const Row = ({ r, place, land, note, world, base }: { r: HltvRankingRow; place: number; land: string; note: string; world: PortalWorld; base: string }) => (
  <li data-mine={r.isUser || undefined}>
    <Go href={pageHref(base, "time", r.clubId)}>
      <b>{place}</b>
      <Move by={r.move} />
      <span aria-hidden="true"><Logo id={r.clubId} clubs={world.clubs} /></span>
      <span className="hl-land" title={countryName(land)}><Flag code={land} /><span className="hl-name">{r.name}</span></span>
      <span className="hl-region">{note}</span>
      <span className="hl-forms">{r.form.slice(-5).map((f, i) => <FormMark key={i} r={f} />)}</span>
      <span className="hl-points">{points(r.points)}</span>
    </Go>
  </li>
);

export default function RankingPage({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    [value, keep] = useKept<{ slice: RegionId | "ALL"; query: string }>(base + "ranking", { slice: "ALL", query: "" }),
    { slice, query } = value,
    [pages, more] = useMore(base + "ranking/mais", slice + query),
    all = slice === "ALL",
    inside = all ? world.ranking : world.ranking.filter((r) => r.region === slice),
    place = new Map(inside.map((r, i) => [r.clubId, all ? r.rank : i + 1])),
    lands = new Map(world.clubs.map((c) => [c.id, c.country])),
    // Quem escreve o nome de um país quer os times dele.
    found = query ? inside.filter((r) => finds(query, r.name, r.tag, countryName(lands.get(r.clubId) ?? ""))) : inside,
    { top, near, mine, next } = rankingBoard(found, pages * PAGE),
    list = (rows: HltvRankingRow[]) => rows.map((r) => <Row key={r.clubId} r={r} place={place.get(r.clubId)!} land={lands.get(r.clubId) ?? ""} note={all ? r.region : `#${r.rank}`} world={world} base={base} />);
  return (
    <div className="hl-page">
      <Block title={t("hltv.rankingMundial")} note={!query && mine && next ? gapText(next.gap, next.row.name) : undefined}>
        <ListTools slices={[{ id: "ALL", label: t("fm.nav.world") }, ...regionsOf(world.ranking)]} everything="ALL" value={value} keep={keep} find={t("team.find")} />
        {!found.length && <p className="hl-none" role="status">{t("hltv.noTeam")}</p>}
        {chunks(top, PAGE).map((rows) => <ol key={rows[0].clubId} className="hl-rank hl-table" data-page="">{list(rows)}</ol>)}
        {near.length > 0 && <ol className="hl-rank hl-table" data-near>{list(near)}</ol>}
        {found.length > top.length + near.length && <More onMore={more} />}
      </Block>
    </div>
  );
}
