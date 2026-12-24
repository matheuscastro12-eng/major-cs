import { formatNumber, t as i18nT, td } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { pct, photoFirst, type Run } from "./adapters";
import {
  Countdown,
  Odds,
  SquadStrip,
  Tag,
  TemplateCard,
  ViewTabs,
} from "./UtParts";

type Category = "destaque" | "promocao" | "padrao" | "estoque";
/** Os que a loja põe na frente. */
const FEATURED: U.UtPackId[] = ["MAJOR_FOIL", "LENDAS_BR"];

function PackOdds({ pack }: { pack: U.UtPack }) {
  return (
    <details>
      <summary>{td("Chances")}</summary>
      <Odds
        caption="Por overall"
        rows={U.packOverallBands(pack).map((b) => ({
          label: b.id,
          values: [b.perCard, b.perPack],
        }))}
      />
      <Odds
        caption="Por raridade"
        rows={U.UT_RARITIES.map((r) => ({
          label: r,
          values: [pack.odds[r], 1 - (1 - pack.odds[r]) ** pack.cards],
        }))}
      />
      <p>
        {td("“No pack” é a chance de sair ao menos uma. São as do sorteio: sem garantia escondida nem ajuste por sorte.")}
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
  const stock = s.unopenedPacks[pack.id] ?? 0,
    stars = photoFirst(U.packHighlights(pack, 12)).slice(0, featured ? 10 : 3),
    top = U.packOverallBands(pack)[0];
  return (
    <section className="utv2-pack" data-pack={pack.id}>
      <i className="ut-award" aria-hidden="true" />
      {featured && <span className="utv2-tag">{td("Destaque")}</span>}
      <h2>{td(pack.name)}</h2>
      <p>{td(pack.description)}</p>
      <p>
        <b>{pack.cards} {td("cartas")}</b>, {pct(top.perPack)} {td("de sair uma 88+")}
      </p>
      {featured ? (
        <div className="cards utv2-showcase" tabIndex={0}>
          {stars.map((t) => (
            <TemplateCard key={t.templateId} t={t} />
          ))}
        </div>
      ) : (
        <SquadStrip cards={stars.map((t) => ({ ...t, id: t.templateId }))} />
      )}
      <PackOdds pack={pack} />
      <button
        className="action"
        disabled={!stock && s.utCoins < pack.price}
        onClick={open}
      >
        {stock
          ? i18nT("ut.abrirNoEstoque", { unopenedPacks: stock })
          : s.utCoins < pack.price
            ? i18nT("ut.faltam", { price: formatNumber(pack.price - s.utCoins) })
            : i18nT("ut.abrirPor", { price: formatNumber(pack.price) })}
      </button>
    </section>
  );
}

export default function PacksPanel({ s, run }: { s: U.UtState; run: Run }) {
  const [view, see] = useState<Category>(() =>
      // #ut/packs/promocao: a Seleção da Semana manda direto para o pack dela.
      location.hash.endsWith("/promocao") ? "promocao" : "destaque",
    ),
    [now] = useState(() => Date.now()),
    stocked = U.UT_PACK_CATALOG.filter((p) => s.unopenedPacks[p.id]),
    total = stocked.reduce((n, p) => n + (s.unopenedPacks[p.id] ?? 0), 0),
    deal = U.dailyPackDeal(s),
    promo = U.totwPackOdds();
  const openPack = (p: U.UtPack) => run(U.openStorePack(s, p.id), p.name);
  return (
    <>
      <ViewTabs
        label={td("Categorias da loja")}
        value={view}
        onChange={see}
        items={[
          { id: "destaque", label: "Destaque" },
          { id: "promocao", label: "Promoção" },
          { id: "padrao", label: "Padrão" },
          { id: "estoque", label: "Estoque", count: total },
        ]}
      />
      <div className="store-stage"><div><b>{td("ULTIMATE TEAM / LOJA")}</b><h2>{view === "estoque" ? td("Meus packs") : td("Loja de packs")}</h2>{total} {td("no estoque")}</div><i className="ut-award" aria-hidden="true" /></div>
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
                {td("Até")} <Countdown to={U.totwPackEndsAt(now)} />
              </Tag>
            </h2>
            <p>{td(U.TOTW_PACK.description)}</p>
            <div className="cards utv2-showcase">
              {U.totwTemplates(now).map((t) => (
                <TemplateCard key={t.templateId} t={t} />
              ))}
            </div>
            <details>
              <summary>{td("Chances")}</summary>
              <Odds
                caption="Por overall"
                rows={promo.bands.map((b) => ({
                  label: b.id,
                  values: [b.perCard, b.perPack],
                }))}
              />
              <Odds
                caption="Por raridade"
                rows={[
                  { label: "Seleção da Semana", p: promo.totw },
                  ...U.UT_RARITIES.map((r) => ({ label: r, p: promo.odds[r] })),
                ].map(({ label, p }) => ({
                  label,
                  values: [p, 1 - (1 - p) ** U.TOTW_PACK.cards],
                }))}
              />
              <p>{td("As cartas da Seleção saem intransferíveis.")}</p>
            </details>
            <button
              className="action"
              disabled={s.utCoins < U.TOTW_PACK.price}
              onClick={() => run(U.openTotwPack(s), U.TOTW_PACK.name)}
            >
              {s.utCoins < U.TOTW_PACK.price
                ? i18nT("ut.faltam", { price: formatNumber(U.TOTW_PACK.price - s.utCoins) })
                : i18nT("ut.abrirPor", { price: formatNumber(U.TOTW_PACK.price) })}
            </button>
          </section>
          <section className="utv2-pack" data-pack={deal.pack.id}>
            <h2>
              {td("Oferta do dia:")} {td(deal.pack.name)}{" "}
              <Tag tone="hot">
                −{U.DAILY_DEAL_DISCOUNT * 100}{td("%, até")}{" "}
                <Countdown to={deal.endsAt} />
              </Tag>
            </h2>
            <p>
              {td(deal.pack.description)} {td("Uma compra por clube, sem gastar o estoque.")}
            </p>
            <div className="cards utv2-showcase">
              {photoFirst(U.packHighlights(deal.pack, 12))
                .slice(0, 5)
                .map((t) => (
                  <TemplateCard key={t.templateId} t={t} />
                ))}
            </div>
            <PackOdds pack={deal.pack} />
            <button
              className="action"
              disabled={deal.used || s.utCoins < deal.price}
              onClick={() => run(U.openDailyDeal(s), deal.pack.name)}
            >
              {deal.used ? (
                td("Oferta usada hoje")
              ) : (
                <>
                  <s>{formatNumber(deal.pack.price)}</s> {formatNumber(deal.price)} {td("moedas")}
                </>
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
              {td("Estoque vazio. Packs ganhos no")} <a href="#ut/online">{td("Rivals")}</a>{td(", no")}{" "}
              <a href="#ut/passe">{td("passe")}</a> {td("e nos")} <a href="#ut/dmes">{td("DMEs")}</a>{" "}
              {td("esperam aqui.")}
            </p>
          </section>
        ))}
    </>
  );
}
