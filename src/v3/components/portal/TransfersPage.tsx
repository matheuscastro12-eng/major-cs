// Transferências: o que fechou no circuito e, ao lado, o que se comenta e o que passou pelo clube da pessoa.
import { useI18n } from "../../i18n";
import { biggestDeals } from "../../engine/hltv/desk";
import type { PortalDeal } from "../../engine/hltv/desk";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Go } from "./bits";
import { Block, DealRow } from "./Front";
import { More } from "./ListTools";
import { chunks, useMore } from "./lists";
import { pageHref, priceText, whenText } from "./text";
import type { PortalWorld } from "./worlds";

/** Quantos negócios fechados aparecem por vez. */
const DEALS = 24;

function Deal({ d, world, base }: { d: PortalDeal; world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    end = (x: { clubId: string | null; name: string }) => (
      <span className="hl-end">{x.clubId && <Logo id={x.clubId} clubs={world.clubs} />}<span className="hl-name">{x.clubId ? x.name : t("solo.semClube")}</span></span>
    );
  return (
    <li data-mine={d.mine ? "" : undefined} data-fell={d.status === "MELOU" || undefined}>
      <Go href={pageHref(base, "jogador", d.player.id)}>
        <Portrait nick={d.player.nick} displayClubId={d.from.clubId ?? "free-agent"} clubs={world.clubs} />
        <span className="hl-deal">
          <b>{d.player.nick}</b>
          <span className="hl-path">{end(d.from)} → {end(d.to)}</span>
          {d.out && <span>{t(d.out.back ? "hltv.outBack" : "hltv.outOf", { nick: d.out.nick })}</span>}
        </span>
        <span className="hl-price"><b>{d.status === "MELOU" ? t("hltv.fell") : priceText(d)}</b><span>{whenText(d.absWeek, world.absWeek)}</span></span>
      </Go>
    </li>
  );
}

export default function TransfersPage({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    { deals } = world.desk(),
    [pages, more] = useMore(base + "transferencias", ""),
    part = (title: string, list: PortalDeal[], rest = false) => list.length > 0 && (
      <Block title={title}>
        {chunks(list, DEALS).map((some) => <ol key={some[0].id} className="hl-deals" data-page="">{some.map((d) => <Deal key={d.id} d={d} world={world} base={base} />)}</ol>)}
        {rest && <More onMore={more} />}
      </Block>
    ),
    done = deals.filter((d) => !d.mine && d.status === "FECHADO"),
    closed = done.slice(0, pages * DEALS),
    rumors = deals.filter((d) => !d.mine && d.status !== "FECHADO").slice(0, 8),
    ours = deals.filter((d) => d.mine),
    // Com poucos negócios a lista ao lado já mostra os maiores.
    top = closed.length > 8 ? biggestDeals(deals, world.absWeek, 5) : [];
  if (!deals.length) return <p className="hl-none">{t("hltv.noDeals")}</p>;
  return (
    <div className="hl-page hl-market">
      {rumors.length + ours.length + top.length > 0 && (
        <div className="hl-aside">
          {part(world.clubs.find((c) => c.id === world.clubId)?.name ?? "", ours)}
          {part(t("hltv.rumors"), rumors)}
          {top.length > 0 && (
            <Block title={t("hltv.biggest")}>
              <ol className="hl-deals" data-small>{top.map((d) => <DealRow key={d.id} d={d} world={world} base={base} />)}</ol>
            </Block>
          )}
        </div>
      )}
      {part(t("hltv.closed"), closed, done.length > closed.length)}
    </div>
  );
}
