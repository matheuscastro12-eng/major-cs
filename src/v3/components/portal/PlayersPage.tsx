// Jogadores: os dez melhores de cada número, lado a lado, e a lista completa na ordem do número escolhido.
import { td, useI18n } from "../../i18n";
import { rankStats } from "../../engine/hltv/hltvEngine";
import type { HltvMetric, HltvSlice, HltvStatTable } from "../../engine/hltv/hltvEngine";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Go, Photo } from "./bits";
import { Block } from "./Front";
import { ListTools, More } from "./ListTools";
import { chunks, finds, PAGE, regionsOf, TOP, useKept, useMore } from "./lists";
import { fieldColor, METRIC_HINT, METRIC_LABEL, metricText, pageHref } from "./text";
import type { PortalWorld } from "./worlds";

const METRICS: HltvMetric[] = ["RATING", "ADR", "KAST", "IMPACT", "CLUTCHES"];
type Row = ReturnType<typeof rankStats>[number];
type Part = { world: PortalWorld; base: string; table: HltvStatTable };
const listHref = (base: string, metric: HltvMetric) => `${base}jogadores/${metric.toLowerCase()}`;

function Boards({ world, base, table, slice }: Part & { slice: HltvSlice }) {
  const { t } = useI18n();
  return (
    <div className="hl-boards">
      {METRICS.map((id) => {
        const [top, ...rest] = rankStats(table, id, slice).filter((r) => r.ranked).slice(0, 10);
        return top && (
          <div className="hl-board" key={id}>
            <Go className="hl-one" href={pageHref(base, "jogador", top.playerId)} data-mine={top.isUserClub || undefined}>
              <span className="hl-field" style={fieldColor(world, top.clubId)}>
                <span className="hl-one-text">
                  <span title={METRIC_HINT[id]()}>{METRIC_LABEL[id]()}</span>
                  <b>{metricText(id, top.values![id])}</b>
                </span>
                <Photo star={{ nick: top.nick, clubId: top.clubId }} clubId={top.clubId} clubs={world.clubs} eager />
              </span>
              <span className="hl-one-name"><b>{top.nick}</b><span>{td(top.clubName)}</span></span>
            </Go>
            <ol className="hl-list">
              {rest.map((l) => (
                <li key={l.playerId} data-mine={l.isUserClub || undefined}>
                  <Go href={pageHref(base, "jogador", l.playerId)}>
                    <span>{l.rank}</span>
                    {l.clubId ? <Logo id={l.clubId} clubs={world.clubs} /> : <span />}
                    <b>{l.nick}</b>
                    <span>{metricText(id, l.values![id])}</span>
                  </Go>
                </li>
              ))}
            </ol>
            <a className="hl-more" href={listHref(base, id)}>{t("hltv.fullList")}</a>
          </div>
        );
      })}
    </div>
  );
}

/** Metade de uma página: duas ficam lado a lado na tela larga e uma embaixo da outra na estreita. */
function Sheet({ rows, metric, world, base, table, near }: Part & { rows: Row[]; metric: HltvMetric; near?: boolean }) {
  const { t } = useI18n(),
    counted = table.basis === "TEMPORADA";
  return (
    <table className="hl-sheet" data-page={near ? undefined : ""} data-near={near || undefined} data-counted={counted || undefined}>
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">{t("roster.jogador")}</th>
          {counted && <th scope="col">{t("hltv.mapsPlayed")}</th>}
          {METRICS.map((m) => (
            <th scope="col" key={m} data-on={m === metric || undefined} aria-sort={m === metric ? "descending" : undefined}>
              <a href={listHref(base, m)} title={METRIC_HINT[m]()}>{METRIC_LABEL[m]()}</a>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.playerId} data-mine={r.isUserClub || undefined}>
            <td>{r.rank ?? "–"}</td>
            <th scope="row">
              <a href={pageHref(base, "jogador", r.playerId)}>
                <Portrait size="sm" nick={r.nick} displayClubId={r.clubId ?? "free-agent"} clubs={world.clubs} />
                <span className="hl-deal"><b>{r.nick}</b><span>{td(r.clubName)}</span></span>
              </a>
            </th>
            {counted && <td>{r.maps || "–"}</td>}
            {METRICS.map((m) => <td key={m} data-on={m === metric || undefined}>{r.values ? metricText(m, r.values[m]) : "–"}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Everyone({ rows, metric, list, ...part }: Part & { rows: Row[]; metric: HltvMetric; list: string }) {
  const { t } = useI18n(),
    { base } = part,
    [pages, more] = useMore(base + "jogadores/mais", list),
    shown = rows.slice(0, pages * PAGE),
    ours = rows.slice(shown.length).filter((r) => r.isUserClub);
  return (
    <Block title={t("hltv.allPlayers")} href={base + "jogadores"} more={t("hltv.theBest")}>
      {!rows.length && <p className="hl-none" role="status">{t("market.ninguemComEsseNomeTenteO")}</p>}
      <div className="hl-sheets">
        {chunks(shown, PAGE / 2).map((half) => <Sheet key={half[0].playerId} rows={half} metric={metric} {...part} />)}
      </div>
      {ours.length > 0 && <Sheet rows={ours} metric={metric} near {...part} />}
      {rows.length > shown.length + ours.length && <More onMore={more} />}
    </Block>
  );
}

/** metric: o número que ordena a lista completa. Sem ele, os melhores de cada um. */
export default function PlayersPage({ world, base, metric }: { world: PortalWorld; base: string; metric: string }) {
  const { t } = useI18n(),
    [value, keep] = useKept<{ slice: HltvSlice; query: string }>(base + "jogadores", { slice: "TOP", query: "" }),
    { slice, query } = value,
    table = world.stats(),
    asked = METRICS.find((m) => m.toLowerCase() === metric),
    order = asked ?? "RATING",
    part = { world, base, table };
  return (
    <div className="hl-page">
      <ListTools slices={[{ id: "TOP" as HltvSlice, label: TOP() }, { id: "ALL" as HltvSlice, label: t("fm.nav.world") }, ...regionsOf(table.rows)]} everything="ALL" value={value} keep={keep} find={t("hltv.findPlayer")} />
      {table.basis === "CARREIRA" && <p className="hl-basis">{t("hltv.aTemporadaAindaTemPoucosMapas")}</p>}
      {asked || query ? (
        <Everyone rows={rankStats(table, order, slice).filter((r) => !query || finds(query, r.nick, r.clubName))} metric={order} list={order + slice + query} {...part} />
      ) : <Boards slice={slice} {...part} />}
    </div>
  );
}
