// Transferências: o que fechou no circuito e, ao lado, o que se comenta e o que passou pelo clube da pessoa.
import { t, useI18n } from "../../i18n";
import { biggestDeals } from "../../engine/hltv/desk";
import type { PortalDeal } from "../../engine/hltv/desk";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Go, Trust } from "./bits";
import { Block, DealRow } from "./Front";
import { More } from "./ListTools";
import { chunks, useMore } from "./lists";
import { pageHref, priceText, whenText } from "./text";
import type { PortalWorld } from "./worlds";

/** Quantos negócios fechados aparecem por vez, e quantos dos que se comenta e dos que não saíram. */
const DEALS = 24,
  TALKS = 8,
  FELL = 4;

/** O que aconteceu com quem perdeu a vaga ou, no que não saiu, o motivo. */
const sideNote = ({ cold, out, player, from, to }: PortalDeal): string | null =>
  cold ? t(`hltv.cold.${cold}`, { nick: player.nick, from: from.name, to: to.name, out: out?.nick }) : out && t(out.back ? "hltv.outBack" : "hltv.outOf", { nick: out.nick });

function Deal({ d, world, base }: { d: PortalDeal; world: PortalWorld; base: string }) {
  const note = sideNote(d),
    end = (x: { clubId: string | null; name: string }, to?: boolean) => (
      <span className="hl-end">{to && "→ "}{x.clubId && <Logo id={x.clubId} clubs={world.clubs} />}<span className="hl-name">{x.clubId ? x.name : t("solo.semClube")}</span></span>
    );
  return (
    <li data-mine={d.mine ? "" : undefined} data-fell={d.status === "MELOU" || undefined}>
      <Go href={pageHref(base, "jogador", d.player.id)}>
        <Portrait nick={d.player.nick} displayClubId={d.from.clubId ?? "free-agent"} clubs={world.clubs} />
        <span className="hl-deal">
          <b>{d.player.nick}</b>
          <span className="hl-path">{end(d.from)} {end(d.to, true)}</span>
          {note && <span>{note}</span>}
        </span>
        <span className="hl-price"><b>{priceText(d)}</b>{d.trust ? <Trust is={d.trust} /> : <span>{whenText(d.absWeek, world.absWeek)}</span>}</span>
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
    rumors = deals.filter((d) => d.status === "RUMOR").slice(0, TALKS),
    fell = deals.filter((d) => d.status === "MELOU").slice(0, FELL),
    ours = deals.filter((d) => d.mine),
    // Com poucos negócios a lista ao lado já mostra os maiores.
    top = closed.length > 8 ? biggestDeals(deals, world.absWeek, 5) : [];
  if (!deals.length) return <p className="hl-none">{t("hltv.noDeals")}</p>;
  return (
    <div className="hl-page hl-market">
      {rumors.length + fell.length + ours.length + top.length > 0 && (
        <div className="hl-aside">
          {part(world.clubs.find((c) => c.id === world.clubId)?.name ?? "", ours)}
          {part(t("hltv.talking"), rumors)}
          {part(t("hltv.fellThrough"), fell)}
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
