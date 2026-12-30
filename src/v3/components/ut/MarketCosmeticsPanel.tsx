import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubEquipCosmetic, syncUtClubMarketBid, syncUtClubMarketBuyNow, syncUtClubMarketList, syncUtClubMarketWatchlist, syncUtClubUnlockCosmetic, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { formatPercent, td, tk, useI18n } from "../../i18n";
import { Fragment, useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { num, roleName, ROLES, signed, type Run } from "./adapters";
import Foil from "./Foil";
import { CardPoints } from "./MatchRead";
import OwnCard from "./OwnCard";
import { CosmeticSwatch } from "./SeasonPassPanel";
import { Phrase, Stats, Tag, ViewTabs } from "./UtParts";

/** A coleção cara fica à parte, da mais barata à mais cara. */
const SHELVES = [
  [...U.UT_COSMETICS.filter((c) => !c.prestige), ...U.UT_PREMIUM_COSMETICS],
  U.UT_COSMETICS.filter((c) => c.prestige),
];

type Tab = "explorar" | "vendas" | "watchlist" | "listar";
const PAGE = 12;
const clock = (sec: number) => {
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return sec >= 3600
    ? `${Math.floor(sec / 3600)}:${two((sec / 60) % 60)}:${two(sec % 60)}`
    : `${two(sec / 60)}:${two(sec % 60)}`;
};

function History({ points }: { points: U.UtPricePoint[] }) {
  const { t } = useI18n(),
    values = points.map((p) => p.price),
    trend = U.priceTrend(points),
    span = trend.high - trend.low || 1,
    y = (v: number) => 50 - (46 * (v - trend.low)) / span,
    // "D-3" é referência da casa, "Dia 3" é venda que fechou neste mercado.
    day = (label: string) =>
      label.startsWith("D-") ? t("ut.market.daysBefore", { n: label.slice(2) }) : t("ut.market.day", { n: label.slice(4) });
  if (!values.length) return <p>{t("ut.market.noSales")}</p>;
  return (
    <figure className="utv2-trend">
      <figcaption>
        {t("ut.market.average", { n: num(trend.average) })}{" "}
        <small>
          {t("ut.market.range", { low: num(trend.low), high: num(trend.high), pct: signed(trend.changePct) })}
        </small>
      </figcaption>
      <svg
        viewBox="0 0 240 54"
        role="img"
        aria-label={points.map((p) => day(p.label) + " " + p.price).join(", ")}
      >
        <line x1="2" x2="238" y1={y(trend.average)} y2={y(trend.average)} />
        <polyline
          points={values
            .map(
              (v, i) => `${2 + (236 * i) / Math.max(1, values.length - 1)},${y(v)}`,
            )
            .join(" ")}
        />
      </svg>
    </figure>
  );
}

function Verdict({ price, average }: { price: number; average: number }) {
  const { t } = useI18n(),
    { verdict, pct } = U.priceVerdict(price, average);
  return (
    <Tag tone={verdict === "ABAIXO" ? "good" : undefined}>
      {verdict === "NA_MEDIA"
        ? t("ut.market.onAverage")
        : t(verdict === "ABAIXO" ? "ut.market.below" : "ut.market.above", { n: Math.abs(pct) })}
    </Tag>
  );
}

export function WatchButton({ s, run, id, onSync }: { s: U.UtState; run: Run; id: string; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    on = !!s.watchlist?.includes(id);
  return (
    <button
      aria-pressed={on}
      className={on ? "on" : ""}
      onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.toggleWatchlist(s, id), server: () => syncUtClubMarketWatchlist(id) })}
    >
      {t(on ? "ut.market.watching" : "ut.market.watch")}
    </button>
  );
}

function Listing({
  s,
  run,
  l,
  onSync,
}: {
  s: U.UtState;
  run: Run;
  l: U.UtMarketListing;
  onSync?: (club: ServerClubSnapshot) => void;
}) {
  const { t } = useI18n();
  return (
    <section>
      <div className="row line">
        <b>{l.sellerName}</b>
        <span className="utv2-countdown">{clock(l.secondsLeft)}</span>
      </div>
      <OwnCard c={l.card} />
      <p>{l.card.realClubName}</p>
      <CardPoints s={s} c={l.card} />
      <Verdict
        price={l.buyNowPrice}
        average={U.priceTrend(l.priceHistory).average}
      />
      <History points={l.priceHistory} />
      <p>
        {l.currentBid
          ? t(l.bidCount === 1 ? "ut.market.bids.one" : "ut.market.bids.other", { n: l.bidCount, max: num(l.currentBid) })
          : t("ut.market.noBids")}
        {l.isUserHighBidder && <b className="good"> {t("ut.market.leading")}</b>}
      </p>
      <button
        className="action"
        disabled={!l.secondsLeft || l.buyNowPrice > s.utCoins + (l.isUserHighBidder ? l.currentBid : 0)}
        onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.buyNowListing(s, l.id), server: () => syncUtClubMarketBuyNow(l.id) })}
      >
        {t("ut.market.buyFor", { price: num(l.buyNowPrice) })}
      </button>
      <button
        disabled={
          l.isUserHighBidder ||
          l.minNextBid >= l.buyNowPrice ||
          !l.secondsLeft ||
          l.minNextBid > s.utCoins
        }
        onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.placeMarketBid(s, l.id, l.minNextBid), server: () => syncUtClubMarketBid(l.id, l.minNextBid) })}
      >
        {t("ut.market.bidOf", { price: num(l.minNextBid) })}
      </button>
      <WatchButton s={s} run={run} id={l.card.templateId} />
    </section>
  );
}

const SORTS: Record<U.MarketSort, string> = {
  TERMINANDO: tk("ut.market.sort.ending"),
  DESCONTO: tk("ut.market.sort.discount"),
  PRECO_MENOR: tk("ut.market.sort.cheap"),
  PRECO_MAIOR: tk("ut.market.sort.dear"),
  OVERALL: tk("ut.market.sort.overall"),
};
const REGIONS: Record<U.LineupRegion, string> = {
  BR: tk("ut.region.br"),
  EU: tk("ut.region.eu"),
  CIS: tk("ut.region.cis"),
  NA: tk("ut.region.na"),
  ASIA: tk("ut.region.asia"),
};

function Explore({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    [f, set] = useState<U.MarketFilters>({}),
    all = U.getMarketListings(s).filter((l) => !l.isUserListing),
    found = U.filterMarketListings(all, f),
    number = (key: "minOverall" | "maxOverall" | "maxPrice", label: string) => (
      <label>
        {label}
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={key === "maxPrice" ? undefined : 99}
          step={key === "maxPrice" ? 500 : 1}
          value={f[key] ?? ""}
          onChange={(e) =>
            set({
              ...f,
              [key]: e.target.value === "" ? undefined : +e.target.value,
            })
          }
        />
      </label>
    ),
    choice = (
      key: "role" | "region" | "rarity",
      label: string,
      options: [string, string][],
    ) => (
      <label>
        {label}
        <select
          value={f[key] ?? ""}
          onChange={(e) => set({ ...f, [key]: e.target.value || undefined })}
        >
          <option value="">{t("hltv.todas")}</option>
          {options.map(([id, name]) => (
            <option key={id} value={id}>
              {td(name)}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <>
      <form
        className="utv2-filters"
        role="search"
        aria-label={t("ut.market.filters")}
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="utv2-search">
          {t("ut.market.search")}
          <input
            type="search"
            value={f.query ?? ""}
            onChange={(e) => set({ ...f, query: e.target.value })}
          />
        </label>
        {choice(
          "role",
          t("solo.funcao"),
          ROLES.map((r) => [r, roleName(r)]),
        )}
        {choice("region", t("career.regiao"), Object.entries(REGIONS))}
        {choice(
          "rarity",
          t("ut.raridade"),
          U.UT_RARITIES.map((r) => [r, r]),
        )}
        {number("minOverall", t("ut.market.minOvr"))}
        {number("maxOverall", t("ut.market.maxOvr"))}
        {number("maxPrice", t("ut.market.maxPrice"))}
        <label>
          {t("ut.market.sort")}
          <select
            value={f.sort ?? "TERMINANDO"}
            onChange={(e) =>
              set({ ...f, sort: e.target.value as U.MarketSort })
            }
          >
            {Object.entries(SORTS).map(([id, name]) => (
              <option key={id} value={id}>
                {td(name)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => set({})}>
          {t("ut.market.clear")}
        </button>
      </form>
      <p role="status">
        {t("ut.market.found", { n: found.length, total: all.length })}
      </p>
      {!found.length && <p>{t("ut.market.noneFound")}</p>}
      <div className="grid challenges">
        {found.map((l) => (
          <Listing key={l.id} s={s} run={run} l={l} onSync={onSync} />
        ))}
      </div>
    </>
  );
}

const EVENT: Record<U.UtAuctionEventKind, string> = {
  VENDIDA: tk("ut.market.event.sold"),
  NAO_VENDIDA: tk("ut.market.event.unsold"),
  ARREMATADA: tk("ut.market.event.won"),
  LANCE_SUPERADO: tk("ut.market.event.outbid"),
};

function Sales({ s, onList }: { s: U.UtState; onList: () => void }) {
  const { t } = useI18n(),
    all = U.getMarketListings(s),
    mine = all.filter((l) => l.isUserListing),
    leading = all.filter((l) => l.isUserHighBidder),
    log = s.market.log ?? [];
  return (
    <>
      <Stats
        items={[
          [tk("ut.market.listings"), `${mine.length}/${U.MAX_USER_LISTINGS}`],
          [tk("ut.market.leadingBids"), leading.length],
          [
            tk("ut.market.heldCoins"),
            num(leading.reduce((n, l) => n + l.currentBid, 0)),
          ],
        ]}
      />
      {!mine.length && (
        <div className="flex">
          <p>{t("ut.market.noListing")}</p>
          <button onClick={onList}>{t("ut.listarCarta")}</button>
        </div>
      )}
      <div className="grid challenges">
        {mine.map((l) => (
          <section key={l.id}>
            <div className="row line">
              <b>{t("ut.market.yours")}</b>
              <span className="utv2-countdown">{clock(l.secondsLeft)}</span>
            </div>
            <OwnCard c={l.card} />
            <Verdict
              price={l.buyNowPrice}
              average={U.priceTrend(l.priceHistory).average}
            />
            <p>
              {t("ut.market.mine", {
                price: num(l.buyNowPrice),
                bids: t(l.bidCount === 1 ? "ut.market.bids.one" : "ut.market.bids.other", { n: l.bidCount, max: num(l.currentBid) }),
              })}
            </p>
            <p>
              <Phrase text={t("ut.market.mineNet")} parts={{ n: <b>{num(Math.round(l.buyNowPrice * (1 - U.AUCTION_TAX)))}</b> }} />
            </p>
          </section>
        ))}
      </div>
      <section>
        <h2>{t("ut.market.log")}</h2>
        {!log.length && <p>{t("ut.market.logEmpty")}</p>}
        {log.map((e, i) => (
          <div className="row line" key={e.listingId + e.kind + i}>
            <span>
              <Phrase text={td(EVENT[e.kind])} parts={{ nick: <b>{e.nick}</b> }} />
            </span>
            {e.coins > 0 && <b className="good">+{num(e.coins)}</b>}
          </div>
        ))}
      </section>
    </>
  );
}

function Watchlist({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    rows = U.watchlistRows(s);
  return (
    <>
      <p>
        {t("ut.market.watched", { n: rows.length, max: U.MAX_WATCHLIST })}
        {!rows.length && ` ${t("ut.market.watchHint", { tab: t("ut.market.browse") })}`}
      </p>
      <div className="grid challenges">
        {rows.map((r) => (
          <section key={r.template.templateId}>
            <Foil c={r.template} />
            <History points={r.history} />
            {r.listings.length ? (
              r.listings.map((l) => (
                <div className="row line" key={l.id}>
                  <span>
                    {num(l.buyNowPrice)}{" "}
                    <Verdict price={l.buyNowPrice} average={r.trend.average} />
                  </span>
                  <button
                    disabled={l.buyNowPrice > s.utCoins || !l.secondsLeft}
                    onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.buyNowListing(s, l.id), server: () => syncUtClubMarketBuyNow(l.id) })}
                  >
                    {t("ut.market.buy")}
                  </button>
                </div>
              ))
            ) : (
              <p>{t("ut.market.noneOpen")}</p>
            )}
            <WatchButton s={s} run={run} id={r.template.templateId} />
          </section>
        ))}
      </div>
    </>
  );
}

function SellForm({ s, run, c, onSync }: { s: U.UtState; run: Run; c: U.UtCard; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    { min, max } = U.auctionPriceRange(c),
    // Na venda, o gráfico e o aviso de preço falam do que os compradores pagam, e não do preço de compra.
    history = U.priceHistory(s, c).filter((p) => p.label.startsWith("D-")).map((p) => ({ ...p, price: Math.round((p.price * U.HOUSE_PAYS) / 50) * 50 })),
    seals = U.sealsOf(c).length,
    { average } = U.priceTrend(history),
    [buy, setBuy] = useState(
      Math.min(max, Math.max(min + 50, Math.round(average / 50) * 50 || max)),
    ),
    [start, setStart] = useState(min);
  return (
    <section>
      <OwnCard c={c} />
      {seals > 0 && <p>{t("ut.log.sale", { pct: formatPercent(seals * U.SEAL_VALUE) })}</p>}
      <History points={history} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runAuthoritativeAction(s, run, onSync, { local: () => U.listCardForAuction(s, c.id, start, buy), server: () => syncUtClubMarketList(c.id, start, buy) });
        }}
      >
        <label>
          {t("ut.lanceInicial")}
          <input
            required
            type="number"
            min={min}
            max={max - 1}
            value={start}
            onChange={(e) => setStart(+e.target.value)}
          />
        </label>
        <label>
          {t("ut.comprarAgora")}
          <input
            required
            type="number"
            min={min + 1}
            max={max}
            value={buy}
            onChange={(e) => setBuy(+e.target.value)}
          />
        </label>
        <p>
          <Verdict price={buy} average={average} />{" "}
          {t("ut.market.net", { n: num(Math.round(buy * (1 - U.AUCTION_TAX))) })}
        </p>
        <button>{t("ut.listarCarta")}</button>
      </form>
    </section>
  );
}

function Sell({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    [shown, more] = useState(PAGE),
    starters = new Set(Object.values(s.activeSquad)),
    bench = s.clubCards
      .filter(
        (c) =>
          !c.untradeable && !starters.has(c.id) && !U.isEvolving(s, c),
      )
      .sort((a, b) => b.overall - a.overall);
  if (!bench.length)
    return (
      <div className="flex">
        <p>{t("ut.market.sellNone")}</p>
        <a href="#ut/packs">{t("ut.openPacks")}</a>
      </div>
    );
  return (
    <>
      <p>
        {t(bench.length === 1 ? "ut.market.sellIntro.one" : "ut.market.sellIntro.other", { n: bench.length, pct: U.AUCTION_TAX * 100 })}
      </p>
      <div className="grid challenges">
        {bench.slice(0, shown).map((c) => (
          <SellForm key={c.id} s={s} run={run} c={c} onSync={onSync} />
        ))}
      </div>
      {bench.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>
      )}
    </>
  );
}

const KIND: Record<U.UtCosmeticKind, string> = {
  STICKER: tk("ut.stickerHolografico"),
  GLOVE: tk("ut.luvas"),
  KNIFE: tk("ut.faca"),
  BANNER: tk("ut.banner2"),
};
const SOURCE: Record<U.UtCosmeticSource, string> = {
  LOJA: tk("ut.src.shop"),
  PASSE: tk("ut.src.pass"),
  PASSE_PREMIUM: tk("ut.src.premium"),
  DME: tk("ut.src.sbc"),
  WEEKEND_MAJOR: tk("ut.src.weekend"),
};

export function Cosmetics({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    equipped = Object.values(U.getEquippedCosmetics(s)),
    banner = U.getProfileBanner(s);
  return (
    <>
      <h2 className="division">
        {t("ut.vitrine")} <small>{t("ut.look.note")}</small>
      </h2>
      <p>
        {banner ? t("ut.look.banner", { name: td(banner.name) }) : t("ut.look.bannerNone")}{" "}
        {t(U.viewmodelCosmetics(s) ? "ut.look.on" : "ut.look.off")}
      </p>
      {SHELVES.map((shelf, i) => (
      <Fragment key={i}>
      {i === 1 && (
        <>
          <h2 className="division">{t("ut.look.prestige")}</h2>
          <p>{t("ut.look.prestigeNote")}</p>
        </>
      )}
      <div className="grid challenges">
        {shelf.map((c) => {
          const active = equipped.includes(c.id);
          return (
            <section key={c.id}>
              <CosmeticSwatch item={c} />
              <small>{td(KIND[c.kind])}</small>
              <h2>{td(c.name)}</h2>
              <p>{td(c.description)}</p>
              {U.ownsCosmetic(s, c.id) ? (
                <button
                  className={active ? "on" : ""}
                  aria-pressed={active}
                  onClick={() =>
                    void runAuthoritativeAction(s, run, onSync, { local: () => U.equipUtCosmetic(s, active ? null : c.id, c.kind), server: () => syncUtClubEquipCosmetic(active ? null : c.id, c.kind) })
                  }
                >
                  {t(active ? "ut.look.unequip" : "ut.equipar")}
                </button>
              ) : c.price === null ? (
                <b>{td(SOURCE[c.source])}</b>
              ) : (
                <button
                  disabled={c.price > s.utCoins}
                  onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.unlockUtCosmetic(s, c.id), server: () => syncUtClubUnlockCosmetic(c.id) })}
                >
                  {t("ut.look.unlock", { price: num(c.price) })}
                </button>
              )}
            </section>
          );
        })}
      </div>
      </Fragment>
      ))}
    </>
  );
}

export default function MarketPanel({
  s,
  run,
  onSync,
}: {
  s: U.UtState;
  run: Run;
  onSync?: (club: ServerClubSnapshot) => void;
}) {
  const { t } = useI18n(),
    [tab, select] = useState<Tab>("explorar");
  return (
    <>
      <ViewTabs
        label={t("career.mercado")}
        value={tab}
        onChange={select}
        items={[
          { id: "explorar", label: tk("ut.market.browse") },
          {
            id: "vendas",
            label: tk("ut.market.mySales"),
            count: s.market.listings.filter((l) => l.isUserListing).length,
          },
          {
            id: "watchlist",
            label: tk("ut.market.watchlist"),
            count: s.watchlist?.length,
          },
          { id: "listar", label: tk("ut.listarCarta") },
        ]}
      />
      {tab === "explorar" && <Explore s={s} run={run} onSync={onSync} />}
      {tab === "vendas" && <Sales s={s} onList={() => select("listar")} />}
      {tab === "watchlist" && <Watchlist s={s} run={run} onSync={onSync} />}
      {tab === "listar" && <Sell s={s} run={run} onSync={onSync} />}
    </>
  );
}
