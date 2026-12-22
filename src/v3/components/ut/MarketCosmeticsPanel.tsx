import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import type { Run } from "./adapters";
import Foil from "./Foil";

function History({ points }: { points: U.UtPricePoint[] }) {
  const values = points.map((p) => p.price),
    min = Math.min(...values),
    max = Math.max(...values);
  return (
    <figure style={{ margin: "12px 0" }}>
      <figcaption>
        Histórico de preços · {min}–{max}
      </figcaption>
      <svg
        viewBox="0 0 240 54"
        width="100%"
        className="orange"
        role="img"
        aria-label={points.map((p) => p.label + " " + p.price).join(", ")}
      >
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          points={values
            .map((v, i) =>
              [
                2 + (236 * i) / Math.max(1, values.length - 1),
                50 - (46 * (v - min)) / (max - min || 1),
              ].join(","),
            )
            .join(" ")}
        />
      </svg>
    </figure>
  );
}

export default function MarketCosmeticsPanel({
  s,
  run,
}: {
  s: U.UtState;
  run: Run;
}) {
  const [tab, select] = useState("Leilões");
  const bench = s.clubCards.filter(
    (c) => !c.untradeable && !Object.values(s.activeSquad).includes(c.id),
  );
  const equipped = Object.values(U.getEquippedCosmetics(s));
  return (
    <>
      <div className="flex">
        {["Leilões", "Listar carta", "Cosméticos 3D"].map((t) => (
          <button
            className={tab === t ? "on" : ""}
            key={t}
            onClick={() => select(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Cosméticos 3D" ? (
        <>
          <h2 className="division">
            Vitrine <small className="good">100% Cosmético · Sem P2W</small>
          </h2>
          <p>
            Banner · {U.getProfileBanner(s)?.name ?? "Padrão"} ·{" "}
            {U.viewmodelCosmetics(s)
              ? "Personalização 3D ativa"
              : "Visual 3D padrão"}
          </p>
          <div className="grid challenges">
            {U.UT_COSMETICS.map((c) => {
              const active = equipped.includes(c.id),
                owned = U.ownsCosmetic(s, c.id);
              const colors =
                c.kind === "BANNER"
                  ? [c.banner.from, c.banner.to, c.banner.accent]
                  : c.kind === "KNIFE"
                    ? [c.knife.handle, c.knife.blade]
                    : c.kind === "GLOVE"
                      ? [c.glove.main, c.glove.pad, c.glove.trim]
                      : [c.sticker.color, "white", c.sticker.color];
              return (
                <section key={c.id}>
                  <div
                    style={{
                      height: 36,
                      background:
                        "linear-gradient(115deg," + colors.join(",") + ")",
                    }}
                  />
                  <small>
                    {
                      {
                        STICKER: "Sticker holográfico",
                        GLOVE: "Luvas",
                        KNIFE: "Faca",
                        BANNER: "Banner",
                      }[c.kind]
                    }
                  </small>
                  <h2>{c.name}</h2>
                  <p>{c.description}</p>
                  {owned ? (
                    <button
                      onClick={() =>
                        run(U.equipUtCosmetic(s, active ? null : c.id, c.kind))
                      }
                    >
                      {active ? "Equipado · Remover" : "Equipar"}
                    </button>
                  ) : c.price === null ? (
                    <b>{c.source.replaceAll("_", " ")}</b>
                  ) : (
                    <button
                      disabled={c.price > s.utCoins}
                      onClick={() => run(U.unlockUtCosmetic(s, c.id))}
                    >
                      Desbloquear · {c.price.toLocaleString("pt-BR")}
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        </>
      ) : tab === "Listar carta" ? (
        <>
          <p>
            {bench.length} reservas negociáveis · Taxa de venda{" "}
            {U.AUCTION_TAX * 100}%
          </p>
          <div className="grid">
            {bench.map((c) => {
              const { min, max } = U.auctionPriceRange(c);
              return (
                <section key={c.id}>
                  <Foil c={c} />
                  <History points={U.priceHistory(s, c)} />
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = new FormData(e.currentTarget);
                      run(
                        U.listCardForAuction(
                          s,
                          c.id,
                          Number(data.get("start")),
                          Number(data.get("buy")),
                        ),
                      );
                    }}
                  >
                    <label>
                      Lance inicial
                      <input
                        required
                        type="number"
                        min={min}
                        max={max - 1}
                        name="start"
                        defaultValue={min}
                      />
                    </label>
                    <label>
                      Comprar agora
                      <input
                        required
                        type="number"
                        min={min + 1}
                        max={max}
                        name="buy"
                        defaultValue={max}
                      />
                    </label>
                    <button>Listar carta</button>
                  </form>
                </section>
              );
            })}
          </div>
        </>
      ) : (
        <div className="grid challenges">
          {U.getMarketListings(s).map((l) => (
            <section key={l.id}>
              <div className="row line">
                <b>{l.sellerName}</b>
                {Math.ceil(l.secondsLeft)} s
              </div>
              <Foil c={l.card} />
              <History points={l.priceHistory} />
              <p>
                {l.bidCount} lances · {l.currentBid || "Sem lance"}{" "}
                {l.isUserHighBidder && "· Liderando"}
              </p>
              {l.isUserListing ? (
                <b>Seu anúncio · {l.buyNowPrice}</b>
              ) : (
                <>
                  <button
                    disabled={
                      l.isUserHighBidder ||
                      l.minNextBid >= l.buyNowPrice ||
                      !l.secondsLeft
                    }
                    onClick={() => run(U.placeMarketBid(s, l.id, l.minNextBid))}
                  >
                    Dar lance · {l.minNextBid}
                  </button>
                  <button
                    className="action"
                    disabled={!l.secondsLeft}
                    onClick={() => run(U.buyNowListing(s, l.id))}
                  >
                    Comprar agora · {l.buyNowPrice}
                  </button>
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
