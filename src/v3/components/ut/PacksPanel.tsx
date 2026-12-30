import { formatNumber, td, tk, useI18n } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { syncUtClubOpenDailyDeal, syncUtClubOpenPack, syncUtClubOpenTotwPack, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { runAuthoritativeAction } from "./serverAction";
import { pct, photoFirst, type Run } from "./adapters";
import Foil from "./Foil";
import {
  Countdown,
  Odds,
  OnTheWay,
  PackDay,
  Phrase,
  SquadStrip,
  Tag,
  ViewTabs,
} from "./UtParts";

type Category = "destaque" | "promocao" | "padrao" | "estoque";
/** Os que a loja põe na frente. */
const FEATURED: U.UtPackId[] = ["MAJOR_FOIL", "LENDAS_BR"];

function PackOdds({ pack, sure }: { pack: U.UtPack; sure?: U.Promised }) {
  const { t } = useI18n();
  return (
    <details>
      <summary>{t("ut.store.odds")}</summary>
      <Odds
        caption={t("ut.store.byOverall")}
        rows={U.packOverallBands(pack, sure).map((b) => ({
          label: b.id,
          values: [b.perCard, b.perPack],
        }))}
      />
      <Odds
        caption={t("ut.store.byRarity")}
        rows={U.packRarities(pack, sure).map((r) => ({
          label: r.id,
          values: [r.perCard, r.perPack],
        }))}
      />
      <p>
        {t("ut.store.oddsNote", { column: t("ut.odds.inPack") })}
      </p>
    </details>
  );
}

function PackCard({
  s,
  pack,
  open,
  featured,
}: {
  s: U.UtState;
  pack: U.UtPack;
  open: () => void;
  featured?: boolean;
}) {
  const { t } = useI18n(),
    stock = s.unopenedPacks[pack.id] ?? 0,
    drawn = U.packNow(s, pack),
    { left } = U.packsToday(s),
    stars = photoFirst(U.packHighlights(drawn, 12)).slice(0, featured ? 10 : 3),
    top = U.packOverallBands(drawn)[0],
    sure = U.promisedCards(s, pack.id);
  return (
    <section className="utv2-pack" data-pack={pack.id}>
      <i className="ut-award" aria-hidden="true" />
      {featured && <span className="utv2-tag">{t("ut.store.featured")}</span>}
      <h2>{td(pack.name)}</h2>
      <p>{td(pack.description)}</p>
      <p>
        {sure ? <b>{t("ut.casa.pack.sure")}</b> : <Phrase text={t("ut.store.top")} parts={{ cards: <b>{t("ut.store.cards", { n: pack.cards })}</b>, pct: pct(top.perPack) }} />}
      </p>
      {!sure && <p><Phrase text={t("ut.casa.pack.why")} parts={{ pct: <b>{pct(U.packUpgrade(s, drawn))}</b> }} /></p>}
      {featured ? (
        <div className="cards utv2-showcase" tabIndex={0}>
          {stars.map((c) => (
            <Foil key={c.templateId} c={c} />
          ))}
        </div>
      ) : (
        <SquadStrip cards={stars.map((c) => ({ ...c, id: c.templateId }))} />
      )}
      <PackOdds pack={drawn} sure={sure} />
      <button
        className="action"
        disabled={!left || (!stock && s.utCoins < pack.price)}
        onClick={open}
      >
        {!left
          ? t("ut.pace.tomorrow")
          : stock
          ? t("ut.abrirNoEstoque", { unopenedPacks: stock })
          : s.utCoins < pack.price
            ? t("ut.faltam", { price: formatNumber(pack.price - s.utCoins) })
            : t("ut.abrirPor", { price: formatNumber(pack.price) })}
      </button>
    </section>
  );
}

export default function PacksPanel({ s, run, start, onSync }: { s: U.UtState; run: Run; /** #ut/packs/promocao: a Seleção da Semana manda direto para o pack dela. */ start: string; onSync?: (snap: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    [view, see] = useState<Category>(start === "promocao" ? "promocao" : "destaque"),
    [now] = useState(() => Date.now()),
    stocked = U.UT_PACK_CATALOG.filter((p) => s.unopenedPacks[p.id]),
    total = stocked.reduce((n, p) => n + (s.unopenedPacks[p.id] ?? 0), 0),
    deal = U.dailyPackDeal(s),
    promo = U.totwPackOdds(s, now);
  const { left } = U.packsToday(s);
  const [opening, setOpening] = useState(false);
  const openPack = (p: U.UtPack) => {
    if (opening) return;
    setOpening(true);
    void runAuthoritativeAction(s, run, onSync, {
      local: () => U.openStorePack(s, p.id),
      server: () => syncUtClubOpenPack(p.id),
      revealTitle: p.name,
    }).finally(() => setOpening(false));
  };
  const openTotw = () => {
    if (opening) return;
    setOpening(true);
    void runAuthoritativeAction(s, run, onSync, {
      local: () => U.openTotwPack(s),
      server: () => syncUtClubOpenTotwPack(),
      revealTitle: U.TOTW_PACK.name,
    }).finally(() => setOpening(false));
  };
  const openDeal = () => {
    if (opening) return;
    setOpening(true);
    void runAuthoritativeAction(s, run, onSync, {
      local: () => U.openDailyDeal(s),
      server: () => syncUtClubOpenDailyDeal(),
      revealTitle: deal.pack.name,
    }).finally(() => setOpening(false));
  };
  return (
    <>
      <ViewTabs
        label={t("ut.store.label")}
        value={view}
        onChange={see}
        items={[
          { id: "destaque", label: tk("ut.store.featured") },
          { id: "promocao", label: tk("ut.store.promo") },
          { id: "padrao", label: tk("ut.store.standard") },
          { id: "estoque", label: tk("ut.store.stock"), count: total },
        ]}
      />
      <div className="store-stage"><div><b>{t("ut.store.path")}</b><h2>{t(view === "estoque" ? "ut.store.mine" : "ut.store.title")}</h2>{t("ut.inStock", { n: total })}</div><i className="ut-award" aria-hidden="true" /></div>
      <PackDay s={s} />
      {view === "destaque" && (
        <div className="utv2-featured">
          {U.UT_PACK_CATALOG.filter((p) => FEATURED.includes(p.id)).map((p) => (
            <PackCard
              key={p.id}
              featured
              s={s}
              pack={p}
              open={() => openPack(p)}
            />
          ))}
        </div>
      )}
      {view === "promocao" && (
        <div className="utv2-featured">
          <section className="utv2-pack" data-pack="TOTW">
            <h2>
              {td(U.TOTW_PACK.name)}{" "}
              <Tag tone="hot">
                <Phrase text={t("ut.store.until")} parts={{ time: <Countdown to={U.totwPackEndsAt(now)} /> }} />
              </Tag>
            </h2>
            <p>{td(U.TOTW_PACK.description)}</p>
            <div className="cards utv2-showcase">
              {U.totwTemplates(now).map((c) => (
                <Foil key={c.templateId} c={c} />
              ))}
            </div>
            <details>
              <summary>{t("ut.store.odds")}</summary>
              <Odds
                caption={t("ut.store.byOverall")}
                rows={promo.bands.map((b) => ({
                  label: b.id,
                  values: [b.perCard, b.perPack],
                }))}
              />
              <Odds
                caption={t("ut.store.byRarity")}
                rows={[
                  { label: tk("ut.selecaoDaSemana"), p: promo.totw },
                  ...U.UT_RARITIES.map((r) => ({ label: r, p: promo.odds[r] })),
                ].map(({ label, p }) => ({
                  label,
                  values: [p, 1 - (1 - p) ** U.TOTW_PACK.cards],
                }))}
              />
              <p>{t("ut.store.untradeable")}</p>
            </details>
            <button
              className="action"
              disabled={opening || !left || s.utCoins < U.TOTW_PACK.price}
              onClick={openTotw}
            >
              {!left
                ? t("ut.pace.tomorrow")
                : s.utCoins < U.TOTW_PACK.price
                ? t("ut.faltam", { price: formatNumber(U.TOTW_PACK.price - s.utCoins) })
                : t("ut.abrirPor", { price: formatNumber(U.TOTW_PACK.price) })}
            </button>
          </section>
          <section className="utv2-pack" data-pack={deal.pack.id}>
            <h2>
              {t("ut.store.deal", { pack: td(deal.pack.name) })}{" "}
              <Tag tone="hot">
                <Phrase text={t("ut.store.dealUntil")} parts={{ pct: U.DAILY_DEAL_DISCOUNT * 100, time: <Countdown to={deal.endsAt} /> }} />
              </Tag>
            </h2>
            <p>
              {td(deal.pack.description)} {t("ut.store.dealNote")}
            </p>
            <div className="cards utv2-showcase">
              {photoFirst(U.packHighlights(U.packNow(s, deal.pack), 12))
                .slice(0, 5)
                .map((c) => (
                  <Foil key={c.templateId} c={c} />
                ))}
            </div>
            <PackOdds pack={U.packNow(s, deal.pack)} />
            <button
              className="action"
              disabled={opening || deal.used || !left || s.utCoins < deal.price}
              onClick={openDeal}
            >
              {deal.used ? (
                t("ut.store.dealUsed")
              ) : !left ? (
                t("ut.pace.tomorrow")
              ) : (
                <Phrase text={t("ut.coins")} parts={{ n: <><s>{formatNumber(deal.pack.price)}</s> {formatNumber(deal.price)}</> }} />
              )}
            </button>
          </section>
        </div>
      )}
      {view === "padrao" && (
        <div className="grid store">
          {U.UT_PACK_CATALOG.map((p) => (
            <PackCard key={p.id} s={s} pack={p} open={() => openPack(p)} />
          ))}
        </div>
      )}
      {view === "estoque" && <OnTheWay s={s} />}
      {view === "estoque" &&
        (stocked.length ? (
          <div className="grid store">
            {stocked.map((p) => (
              <PackCard key={p.id} s={s} pack={p} open={() => openPack(p)} />
            ))}
          </div>
        ) : (
          <section className="empty">
            <p>
              <Phrase
                text={t("ut.store.empty")}
                parts={{
                  rivals: <a href="#ut/online">Rivals</a>,
                  pass: <a href="#ut/passe">{t("ut.store.passWord")}</a>,
                  sbcs: <a href="#ut/dmes">{t("ut.sbcs")}</a>,
                }}
              />
            </p>
          </section>
        ))}
    </>
  );
}
