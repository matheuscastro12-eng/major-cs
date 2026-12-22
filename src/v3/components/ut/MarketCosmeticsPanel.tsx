import { td, t as i18nT } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { num, ROLES, signed, type Run } from "./adapters";
import Foil from "./Foil";
import { CosmeticSwatch } from "./SeasonBattlesPanel";
import { Stats, Tag, TemplateCard, ViewTabs } from "./UtParts";

type Tab = "explorar" | "vendas" | "watchlist" | "listar" | "cosmeticos";
const PAGE = 12;
const clock = (sec: number) => {
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return sec >= 3600
    ? `${Math.floor(sec / 3600)}:${two((sec / 60) % 60)}:${two(sec % 60)}`
    : `${two(sec / 60)}:${two(sec % 60)}`;
};

function History({ points }: { points: U.UtPricePoint[] }) {
  const values = points.map((p) => p.price),
    trend = U.priceTrend(points),
    span = trend.high - trend.low || 1,
    y = (v: number) => 50 - (46 * (v - trend.low)) / span;
  if (!values.length) return <p>{td("Nenhuma venda registrada ainda.")}</p>;
  return (
    <figure className="utv2-trend">
      <figcaption>
        {td("Média")} {num(trend.average)}{" "}
        <small>
          {td("de")} {num(trend.low)} {td("a")} {num(trend.high)}{td(", última")} {signed(trend.changePct)}
          %
        </small>
      </figcaption>
      <svg
        viewBox="0 0 240 54"
        role="img"
        aria-label={points.map((p) => p.label + " " + p.price).join(", ")}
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
  const { verdict, pct } = U.priceVerdict(price, average);
  return (
    <Tag tone={verdict === "ABAIXO" ? "good" : undefined}>
      {verdict === "NA_MEDIA"
        ? td("Na média")
        : `${Math.abs(pct)}% ${verdict === "ABAIXO" ? "abaixo" : "acima"} da média`}
    </Tag>
  );
}

function WatchButton({ s, run, id }: { s: U.UtState; run: Run; id: string }) {
  const on = !!s.watchlist?.includes(id);
  return (
    <button
      aria-pressed={on}
      className={on ? "on" : ""}
      onClick={() => run(U.toggleWatchlist(s, id))}
    >
      {on ? td("Na Watchlist") : td("Seguir na Watchlist")}
    </button>
  );
}

function Listing({
  s,
  run,
  l,
}: {
  s: U.UtState;
  run: Run;
  l: U.UtMarketListing;
}) {
  return (
    <section>
      <div className="row line">
        <b>{l.sellerName}</b>
        <span className="utv2-countdown">{clock(l.secondsLeft)}</span>
      </div>
      <Foil c={l.card} />
      <p>{l.card.realClubName}</p>
      <Verdict
        price={l.buyNowPrice}
        average={U.priceTrend(l.priceHistory).average}
      />
      <History points={l.priceHistory} />
      <p>
        {l.currentBid
          ? `${l.bidCount} ${l.bidCount === 1 ? "lance" : "lances"}, maior ${num(l.currentBid)}`
          : td("Sem lances")}
        {l.isUserHighBidder && <b className="good"> {td("Você lidera")}</b>}
      </p>
      <button
        className="action"
        disabled={!l.secondsLeft || l.buyNowPrice > s.utCoins + (l.isUserHighBidder ? l.currentBid : 0)}
        onClick={() => run(U.buyNowListing(s, l.id))}
      >
        {td("Comprar por")} {num(l.buyNowPrice)}
      </button>
      <button
        disabled={
          l.isUserHighBidder ||
          l.minNextBid >= l.buyNowPrice ||
          !l.secondsLeft ||
          l.minNextBid > s.utCoins
        }
        onClick={() => run(U.placeMarketBid(s, l.id, l.minNextBid))}
      >
        {td("Dar lance de")} {num(l.minNextBid)}
      </button>
      <WatchButton s={s} run={run} id={l.card.templateId} />
    </section>
  );
}

const SORTS: Record<U.MarketSort, string> = {
  TERMINANDO: "Terminando antes",
  DESCONTO: "Maior desconto",
  PRECO_MENOR: "Menor preço",
  PRECO_MAIOR: "Maior preço",
  OVERALL: "Maior overall",
};
const REGIONS: Record<U.LineupRegion, string> = {
  BR: "Brasil",
  EU: "Europa",
  CIS: "CIS",
  NA: "América do Norte",
  ASIA: "Ásia",
};

function Explore({ s, run }: { s: U.UtState; run: Run }) {
  const [f, set] = useState<U.MarketFilters>({}),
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
          <option value="">{i18nT("hltv.todas")}</option>
          {options.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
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
        aria-label={td("Filtros do mercado")}
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="utv2-search">
          {td("Jogador ou clube")}
          <input
            type="search"
            value={f.query ?? ""}
            onChange={(e) => set({ ...f, query: e.target.value })}
          />
        </label>
        {choice(
          "role",
          "Função",
          ROLES.map((r) => [r, r]),
        )}
        {choice("region", "Região", Object.entries(REGIONS))}
        {choice(
          "rarity",
          "Raridade",
          U.UT_RARITIES.map((r) => [r, r]),
        )}
        {number("minOverall", "OVR mínimo")}
        {number("maxOverall", "OVR máximo")}
        {number("maxPrice", "Preço máximo")}
        <label>
          {td("Ordenar")}
          <select
            value={f.sort ?? "TERMINANDO"}
            onChange={(e) =>
              set({ ...f, sort: e.target.value as U.MarketSort })
            }
          >
            {Object.entries(SORTS).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => set({})}>
          {td("Limpar filtros")}
        </button>
      </form>
      <p role="status">
        {found.length} {td("de")} {all.length} {td("anúncios abertos")}
      </p>
      {!found.length && <p>{td("Nenhum anúncio com esses filtros agora.")}</p>}
      <div className="grid challenges">
        {found.map((l) => (
          <Listing key={l.id} s={s} run={run} l={l} />
        ))}
      </div>
    </>
  );
}

const EVENT: Record<U.UtAuctionEventKind, string> = {
  VENDIDA: "vendida",
  NAO_VENDIDA: "voltou sem comprador",
  ARREMATADA: "arrematada por você",
  LANCE_SUPERADO: "alguém cobriu seu lance",
};

function Sales({ s }: { s: U.UtState }) {
  const all = U.getMarketListings(s),
    mine = all.filter((l) => l.isUserListing),
    leading = all.filter((l) => l.isUserHighBidder),
    log = s.market.log ?? [];
  return (
    <>
      <Stats
        items={[
          ["Anúncios", `${mine.length}/${U.MAX_USER_LISTINGS}`],
          ["Lances seus na frente", leading.length],
          [
            "Moedas em lances",
            num(leading.reduce((n, l) => n + l.currentBid, 0)),
          ],
        ]}
      />
      {!mine.length && (
        <p>{td("Você não tem anúncio aberto. Liste uma reserva na aba ao lado.")}</p>
      )}
      <div className="grid challenges">
        {mine.map((l) => (
          <section key={l.id}>
            <div className="row line">
              <b>{td("Seu anúncio")}</b>
              <span className="utv2-countdown">{clock(l.secondsLeft)}</span>
            </div>
            <Foil c={l.card} />
            <Verdict
              price={l.buyNowPrice}
              average={U.priceTrend(l.priceHistory).average}
            />
            <p>
              {td("Compra direta")} {num(l.buyNowPrice)}. {l.bidCount} {td("lances, maior")}{" "}
              {num(l.currentBid)}.
            </p>
            <p>
              {td("Vendendo pela compra direta, você recebe")}{" "}
              <b>{num(Math.round(l.buyNowPrice * (1 - U.AUCTION_TAX)))}</b>.
            </p>
          </section>
        ))}
      </div>
      <section>
        <h2>{td("Últimos movimentos")}</h2>
        {!log.length && <p>{td("Vendas, compras e lances cobertos aparecem aqui.")}</p>}
        {log.map((e, i) => (
          <div className="row line" key={e.listingId + e.kind + i}>
            <span>
              <b>{e.nick}</b> {EVENT[e.kind]}
            </span>
            {e.coins > 0 && <b className="good">+{num(e.coins)}</b>}
          </div>
        ))}
      </section>
    </>
  );
}

function Watchlist({ s, run }: { s: U.UtState; run: Run }) {
  const rows = U.watchlistRows(s);
  return (
    <>
      <p>
        {rows.length} {td("de")} {U.MAX_WATCHLIST} {td("cartas seguidas.")}
        {!rows.length &&
          " Marque uma carta em Explorar para acompanhar preço e anúncios."}
      </p>
      <div className="grid challenges">
        {rows.map((r) => (
          <section key={r.template.templateId}>
            <TemplateCard t={r.template} />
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
                    onClick={() => run(U.buyNowListing(s, l.id))}
                  >
                    {td("Comprar")}
                  </button>
                </div>
              ))
            ) : (
              <p>{td("Nenhum anúncio aberto agora.")}</p>
            )}
            <WatchButton s={s} run={run} id={r.template.templateId} />
          </section>
        ))}
      </div>
    </>
  );
}

function SellForm({ s, run, c }: { s: U.UtState; run: Run; c: U.UtCard }) {
  const { min, max } = U.auctionPriceRange(c),
    history = U.priceHistory(s, c),
    { average } = U.priceTrend(history),
    [buy, setBuy] = useState(
      Math.min(max, Math.max(min + 1, average || max)),
    ),
    [start, setStart] = useState(min);
  return (
    <section>
      <Foil c={c} />
      <History points={history} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(U.listCardForAuction(s, c.id, start, buy));
        }}
      >
        <label>
          {i18nT("ut.lanceInicial")}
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
          {i18nT("ut.comprarAgora")}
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
          <Verdict price={buy} average={average} /> {td("Você recebe")}{" "}
          {num(Math.round(buy * (1 - U.AUCTION_TAX)))}.
        </p>
        <button>{i18nT("ut.listarCarta")}</button>
      </form>
    </section>
  );
}

function Sell({ s, run }: { s: U.UtState; run: Run }) {
  const [shown, more] = useState(PAGE),
    starters = new Set(Object.values(s.activeSquad)),
    bench = s.clubCards
      .filter(
        (c) =>
          !c.untradeable && !starters.has(c.id) && !U.isEvolving(s, c),
      )
      .sort((a, b) => b.overall - a.overall);
  return (
    <>
      <p>
        {bench.length} {td("reservas negociáveis. A casa fica com")}{" "}
        {U.AUCTION_TAX * 100}{td("% da venda. O preço sugerido é a média da carta.")}
      </p>
      <div className="grid challenges">
        {bench.slice(0, shown).map((c) => (
          <SellForm key={c.id} s={s} run={run} c={c} />
        ))}
      </div>
      {bench.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{i18nT("market.mostrarMais")}</button>
      )}
    </>
  );
}

const KIND: Record<U.UtCosmeticKind, string> = {
  STICKER: "Sticker holográfico",
  GLOVE: "Luvas",
  KNIFE: "Faca",
  BANNER: "Banner",
};
const SOURCE: Record<U.UtCosmeticSource, string> = {
  LOJA: "Loja",
  PASSE: "Prêmio do Passe grátis",
  PASSE_PREMIUM: "Prêmio do Passe Premium",
  DME: "Prêmio de DME",
  WEEKEND_MAJOR: "Prêmio do Weekend Major",
  VETERANO: "Presente de veterano",
};

function Cosmetics({ s, run }: { s: U.UtState; run: Run }) {
  const equipped = Object.values(U.getEquippedCosmetics(s));
  return (
    <>
      <h2 className="division">
        {i18nT("ut.vitrine")} <small>{td("Só visual, sem vantagem na partida")}</small>
      </h2>
      <p>
        {td("Banner:")} {U.getProfileBanner(s)?.name ?? "padrão"}.{" "}
        {U.viewmodelCosmetics(s)
          ? td("Personalização 3D ativa.")
          : td("Visual 3D padrão.")}
      </p>
      <div className="grid challenges">
        {[
          ...U.UT_VETERAN_COSMETICS.filter((c) => U.ownsCosmetic(s, c.id)),
          ...U.UT_COSMETICS,
          ...U.UT_PREMIUM_COSMETICS,
        ].map((c) => {
          const active = equipped.includes(c.id);
          return (
            <section key={c.id}>
              <CosmeticSwatch item={c} />
              <small>{KIND[c.kind]}</small>
              <h2>{td(c.name)}</h2>
              <p>{td(c.description)}</p>
              {U.ownsCosmetic(s, c.id) ? (
                <button
                  className={active ? "on" : ""}
                  aria-pressed={active}
                  onClick={() =>
                    run(U.equipUtCosmetic(s, active ? null : c.id, c.kind))
                  }
                >
                  {active ? td("Equipado, remover") : i18nT("ut.equipar")}
                </button>
              ) : c.price === null ? (
                <b>{SOURCE[c.source]}</b>
              ) : (
                <button
                  disabled={c.price > s.utCoins}
                  onClick={() => run(U.unlockUtCosmetic(s, c.id))}
                >
                  {td("Desbloquear por")} {num(c.price)}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}

export default function MarketCosmeticsPanel({
  s,
  run,
}: {
  s: U.UtState;
  run: Run;
}) {
  const [tab, select] = useState<Tab>("explorar");
  return (
    <>
      <ViewTabs
        label={i18nT("career.mercado")}
        value={tab}
        onChange={select}
        items={[
          { id: "explorar", label: "Explorar" },
          {
            id: "vendas",
            label: "Minhas vendas",
            count: s.market.listings.filter((l) => l.isUserListing).length,
          },
          {
            id: "watchlist",
            label: "Watchlist",
            count: s.watchlist?.length,
          },
          { id: "listar", label: "Listar carta" },
          { id: "cosmeticos", label: "Cosméticos 3D" },
        ]}
      />
      {tab === "explorar" && <Explore s={s} run={run} />}
      {tab === "vendas" && <Sales s={s} />}
      {tab === "watchlist" && <Watchlist s={s} run={run} />}
      {tab === "listar" && <Sell s={s} run={run} />}
      {tab === "cosmeticos" && <Cosmetics s={s} run={run} />}
    </>
  );
}
