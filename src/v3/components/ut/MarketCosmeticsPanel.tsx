import { useI18n, td, formatNumber } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import type { Run } from "./adapters";
import Foil from "./Foil";

function History({ points }: { points: U.UtPricePoint[] }) {
  const { t } = useI18n();
  const values = points.map((p) => p.price),
    min = Math.min(...values),
    max = Math.max(...values);
  return (
    <figure style={{ margin: "12px 0" }}>
      <figcaption>{t("ut.historicoDePrecos", { min, max })}</figcaption>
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
  const { t } = useI18n();
  const [tab, select] = useState("LEILOES");
  const bench = s.clubCards.filter(
    (c) => !c.untradeable && !Object.values(s.activeSquad).includes(c.id),
  );
  const equipped = Object.values(U.getEquippedCosmetics(s));
  return (
    <>
      <div className="flex">
        {([["LEILOES", t("ut.leiloes")], ["LISTAR", t("ut.listarCarta")], ["COSMETICOS", t("ut.cosmeticos3d")]] as const).map(([item, label]) => (
          <button
            className={tab === item ? "on" : ""}
            key={item}
            onClick={() => select(item)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "COSMETICOS" ? (
        <>
          <h2 className="division">{t("ut.vitrine")}{" "}<small className="good">{t("ut.100CosmeticoSemP2w")}</small>
          </h2>
          <p>{t("ut.banner", { name: U.getProfileBanner(s)?.name ?? t("tactics.padrao"), value: U.viewmodelCosmetics(s) ? t("ut.personalizacao3dAtiva") : t("ut.visual3dPadrao") })}</p>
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
                    {{
                        STICKER: t("ut.stickerHolografico"),
                        GLOVE: t("ut.luvas"),
                        KNIFE: t("ut.faca"),
                        BANNER: t("ut.banner2"),
                      }[c.kind]}
                  </small>
                  <h2>{td(c.name)}</h2>
                  <p>{td(c.description)}</p>
                  {owned ? (
                    <button
                      onClick={() =>
                        run(U.equipUtCosmetic(s, active ? null : c.id, c.kind))
                      }
                    >
                      {active ? t("ut.equipadoRemover") : t("ut.equipar")}
                    </button>
                  ) : c.price === null ? (
                    <b>{c.source.replaceAll("_", " ")}</b>
                  ) : (
                    <button
                      disabled={c.price > s.utCoins}
                      onClick={() => run(U.unlockUtCosmetic(s, c.id))}
                    >{t("ut.desbloquear", { price: formatNumber(c.price) })}</button>
                  )}
                </section>
              );
            })}
          </div>
        </>
      ) : tab === "LISTAR" ? (
        <>
          <p>{t("ut.reservasNegociaveisTaxaDeVenda", { count: bench.length, auctionTax: U.AUCTION_TAX * 100 })}</p>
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
                    <label>{t("ut.lanceInicial")}<input
                        required
                        type="number"
                        min={min}
                        max={max - 1}
                        name="start"
                        defaultValue={min}
                      />
                    </label>
                    <label>{t("ut.comprarAgora")}<input
                        required
                        type="number"
                        min={min + 1}
                        max={max}
                        name="buy"
                        defaultValue={max}
                      />
                    </label>
                    <button>{t("ut.listarCarta")}</button>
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
              <p>{t("ut.lances", { bidCount: l.bidCount, currentBid: l.currentBid || t("ut.semLance"), isUserHighBidder: l.isUserHighBidder && t("ut.liderando") })}</p>
              {l.isUserListing ? (
                <b>{t("ut.seuAnuncio", { buyNowPrice: l.buyNowPrice })}</b>
              ) : (
                <>
                  <button
                    disabled={
                      l.isUserHighBidder ||
                      l.minNextBid >= l.buyNowPrice ||
                      !l.secondsLeft
                    }
                    onClick={() => run(U.placeMarketBid(s, l.id, l.minNextBid))}
                  >{t("ut.darLance", { minNextBid: l.minNextBid })}</button>
                  <button
                    className="action"
                    disabled={!l.secondsLeft}
                    onClick={() => run(U.buyNowListing(s, l.id))}
                  >{t("ut.comprarAgora2", { buyNowPrice: l.buyNowPrice })}</button>
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
