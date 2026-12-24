// Ranking: todos os clubes em duas colunas, com o movimento da semana e a forma, e o clube da pessoa marcado.
import { useI18n } from "../../i18n";
import { rankingBoard } from "../../engine/hltv/desk";
import type { HltvRankingRow } from "../../engine/hltv/hltvEngine";
import { FormMark } from "../career/FormMark";
import { Logo } from "../PlayerJerseyPortrait";
import { Go, Move } from "./bits";
import { Block } from "./Front";
import { pageHref, points } from "./text";
import type { PortalWorld } from "./worlds";

const Row = ({ r, world, base }: { r: HltvRankingRow; world: PortalWorld; base: string }) => (
  <li data-mine={r.isUser || undefined}>
    <Go href={pageHref(base, "time", r.clubId)}>
      <b>{r.rank}</b>
      <Move by={r.move} />
      <span aria-hidden="true"><Logo id={r.clubId} clubs={world.clubs} /></span>
      <span className="hl-name">{r.name}</span>
      <span className="hl-region">{r.region}</span>
      <span className="hl-forms">{r.form.slice(-5).map((f, i) => <FormMark key={i} r={f} />)}</span>
      <span className="hl-points">{points(r.points)}</span>
    </Go>
  </li>
);

export default function RankingPage({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    rows = world.ranking,
    half = Math.ceil(rows.length / 2),
    { mine, next } = rankingBoard(rows);
  return (
    <div className="hl-page">
      <Block title={t("hltv.rankingMundial")} note={mine && next ? t("hltv.gap", { points: points(next.gap), name: next.row.name }) : undefined}>
        <div className="hl-table">
          {[rows.slice(0, half), rows.slice(half)].map((part, i) => (
            <ol className="hl-rank" key={i} start={i * half + 1}>{part.map((r) => <Row key={r.clubId} r={r} world={world} base={base} />)}</ol>
          ))}
        </div>
      </Block>
    </div>
  );
}
