import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubOpenCapsule, syncUtClubTradeUp, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { formatNumber, td, tk, useI18n } from "../../i18n";
import { useState } from "react";
import { playPackReveal, playUiTick } from "../../audio/soundEngine";
import * as U from "../../engine/ut/utEngine";
import { CAPSULE_TIER, pct, type Run } from "./adapters";
import { getUtTemplate } from "../../engine/ut/cards";
import Foil from "./Foil";
import { SquadStrip, Tag, ViewTabs } from "./UtParts";
const PAGE = 20;
type Category = "adesivos" | "autografos" | "lendas";
const CATEGORIES: { id: Category; label: string; capsules: U.UtCapsuleId[] }[] =
  [
    { id: "adesivos", label: tk("ut.capsule.major"), capsules: ["MAJOR", "SUICO"] },
    { id: "autografos", label: tk("ut.capsule.autographs"), capsules: ["AUTOGRAFOS"] },
    { id: "lendas", label: tk("ut.capsule.legends"), capsules: ["ICONES"] },
  ];

/** A cápsula aberta em detalhe: chance de cada acabamento e o que de melhor pode sair. */
function CapsuleOffer({
  s,
  capsule: c,
  spinning,
  open,
}: {
  s: U.UtState;
  capsule: U.UtCapsule;
  spinning: boolean;
  open: () => void;
}) {
  const { t } = useI18n(),
    free = s.unopenedCapsules?.[c.id] ?? 0,
    short = c.price !== null && s.utCoins < c.price,
    stars = U.capsuleHighlights(c.id, 5);
  return (
    <section><i aria-hidden="true" className="ut-can" />
      <h2>
        {td(c.name)} {free > 0 && <Tag tone="good">{t("ut.inStock", { n: free })}</Tag>}
      </h2>
      <p>{td(c.description)}</p>
      <table className="utv2-odds">
        <caption>{t("ut.capsule.odds")}</caption>
        <tbody>
          {(Object.entries(c.odds) as [U.CapsuleTier, number][])
            .filter(([, v]) => v > 0)
            .map(([tier, v]) => (
              <tr key={tier}>
                <th scope="row">
                  <span className="utv2-finish" data-tier={tier} />{" "}
                  {td(CAPSULE_TIER[tier])}
                </th>
                <td style={{ backgroundSize: `${100 * v}% 3px` }}>{pct(v)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <h3>{t("ut.capsule.top")}</h3>
      <SquadStrip
        cards={stars.map((d) => ({
          id: d.templateId,
          nick: d.nick,
          overall: d.overall,
          role: d.role,
          realClubId: getUtTemplate(d.templateId)?.realClubId ?? "",
        }))}
      />
      <details>
        <summary>{t("ut.capsule.topOdds")}</summary>
        {stars.map((d) => (
          <div className="row line" key={d.templateId}>
            <span>{td(d.label)}</span>
            <b>
              {formatNumber(d.chance * 100, { maximumSignificantDigits: 2 })}%
            </b>
          </div>
        ))}
      </details>
      <button
        className="action"
        disabled={spinning || (!free && (c.price === null || short))}
        onClick={open}
      >
        {free
          ? t("ut.capsule.openStock")
          : c.price === null
            ? t("ut.capsule.earn")
            : short
              ? t("ut.faltam", { price: formatNumber(c.price - s.utCoins) })
              : t("ut.abrirPor", { price: formatNumber(c.price) })}
      </button>
    </section>
  );
}

type Spin = {
  key: number;
  reel: U.CapsuleDrop[];
  winnerIndex: number;
  card: U.UtCard;
};
export default function CapsulePanel({
  s,
  set,
  run,
  onSync,
}: {
  s: U.UtState;
  set: (s: U.UtState) => void;
  run: Run;
  onSync?: (club: ServerClubSnapshot) => void;
}) {
  const { t } = useI18n(),
    stockOf = (ids: U.UtCapsuleId[]) =>
      ids.reduce((n, id) => n + (s.unopenedCapsules?.[id] ?? 0), 0),
    // Abre onde já existe cápsula ganha.
    [category, browse] = useState<Category>(
      () => CATEGORIES.find((c) => stockOf(c.capsules) > 0)?.id ?? "adesivos",
    );
  const [spin, roll] = useState<Spin | null>(null),
    [stopped, stop] = useState(false),
    [rarity, sift] = useState<U.UtRarity | "">(""),
    [picked, pick] = useState<string[]>([]),
    [shown, more] = useState(PAGE),
    active = new Set(Object.values(s.activeSquad)),
    album = [...s.clubCards]
      .filter((c) => !rarity || c.rarity === rarity)
      .sort((a, b) => b.overall - a.overall),
    chosen = s.clubCards.filter((c) => picked.includes(c.id)),
    target = chosen.length ? U.tradeUpTarget(chosen[0].rarity) : null;
  function open(id: U.UtCapsuleId) {
    void runAuthoritativeAction(s, run, onSync, {
      local: () => {
        const r = U.openCapsule(s, id);
        if (r.ok && r.card) {
          playUiTick();
          stop(false);
          roll({ key: (spin?.key ?? 0) + 1, reel: r.reel, winnerIndex: r.winnerIndex, card: r.card });
        }
        return { ...r, message: r.ok ? t("ut.capsulaAberta") : r.message };
      },
      server: () => syncUtClubOpenCapsule(id),
      revealTitle: t("ut.capsulaAberta"),
    });
  }
  function land() {
    if (stopped || !spin) return;
    stop(true);
    playPackReveal(spin.card.rarity);
  }
  return (
    <>
      <ViewTabs
        label={t("ut.capsule.kinds")}
        value={category}
        onChange={browse}
        items={CATEGORIES.map((c) => ({
          id: c.id,
          label: c.label,
          count: stockOf(c.capsules),
        }))}
      />
      <div className="grid store capsules">
        {CATEGORIES.find((c) => c.id === category)!.capsules.map((id) => (
          <CapsuleOffer
            key={id}
            s={s}
            capsule={U.getUtCapsule(id)!}
            spinning={!!spin && !stopped}
            open={() => open(id)}
          />
        ))}
      </div>
      {spin && (
        <section aria-live="polite">
          <div className="reel">
            <div
              key={spin.key}
              className="strip60"
              style={{ "--stop": spin.winnerIndex } as React.CSSProperties}
              onAnimationEnd={land}
            >
              {spin.reel.map((d, i) => (
                <span
                  key={i}
                  className={
                    "drop " +
                    (d.isIcon ? "ICONE" : d.finish) +
                    (stopped && i === spin.winnerIndex ? " won" : "")
                  }
                >
                  <b>{d.nick}</b>
                  <small>{d.overall}</small>
                </span>
              ))}
            </div>
          </div>
          {stopped ? (
            <div className="reveal prize">
              <Foil c={spin.card} />
              <p>{t("ut.ovr2", { capsuleTier: td(CAPSULE_TIER[U.capsuleTierOf(spin.card.rarity)]), nick: spin.card.nick, overall: spin.card.overall })}</p>
            </div>
          ) : (
            <button onClick={land}>{t("ut.pularAnimacao")}</button>
          )}
        </section>
      )}
      <section>
        <h2>{t("ut.contratoDeTroca")}{" "}<small>
            {picked.length}/{U.TRADE_UP_SIZES.join(` ${t("ut.ou")} `)}
          </small>
        </h2>
        <p>{t("ut.marqueNoAlbum5Ou10", { target: target && (" " + t("ut.premioGarantido", { target: td(target) })) })}</p>
        <div className="flex">
          <button
            className="action"
            disabled={!U.TRADE_UP_SIZES.includes(picked.length)}
            onClick={() => {
              void runAuthoritativeAction(s, run, onSync, {
                local: () => {
                  const r = U.tradeUp(s, picked);
                  return r.card ? { ...r, cards: [r.card] } : r;
                },
                server: () => syncUtClubTradeUp(picked),
                revealTitle: t("ut.contratoDeTroca"),
                onSuccess: () => pick([]),
              }).then((ok) => { if (ok) pick([]); });
            }}
          >{t("ut.fecharContrato")}</button>
          <button disabled={!picked.length} onClick={() => pick([])}>{t("ut.limparSelecao")}</button>
        </div>
      </section>
      <h2>{t("ut.album")}{" "}<small>{t("ut.stickers", { count: s.clubCards.length })}</small>
      </h2>
      <div className="flex" role="group" aria-label={t("ut.raridade")}>
        {(["", ...U.UT_RARITIES] as const).map((r) => (
          <button
            key={r}
            className={r === rarity ? "on" : ""}
            aria-pressed={r === rarity}
            onClick={() => {
              sift(r);
              more(PAGE);
            }}
          >
            {r ? td(CAPSULE_TIER[U.capsuleTierOf(r)]) : t("career.todos")}
          </button>
        ))}
      </div>
      <div className="cards">
        {album.slice(0, shown).map((c) => {
          const glued = s.stickerCardId === c.id,
            marked = picked.includes(c.id),
            blocked =
              !marked &&
              (active.has(c.id) ||
                picked.length >= 10 ||
                U.tradeUpTarget(c.rarity) === null ||
                (chosen.length > 0 && chosen[0].rarity !== c.rarity));
          return (
            <div key={c.id} className="sticked">
              <Foil c={c} />
              <button
                className={glued ? "on" : ""}
                aria-pressed={glued}
                onClick={() =>
                  set({ ...s, stickerCardId: glued ? undefined : c.id })
                }
              >
                {glued ? t("ut.naArmaTirar") : t("ut.colarNaArma")}
              </button>
              <button
                className={marked ? "on" : ""}
                aria-pressed={marked}
                disabled={blocked}
                onClick={() =>
                  pick(
                    marked
                      ? picked.filter((id) => id !== c.id)
                      : [...picked, c.id],
                  )
                }
              >
                {active.has(c.id) ? t("solo.titular") : marked ? t("ut.noContrato") : t("ut.trocar")}
              </button>
            </div>
          );
        })}
      </div>
      {album.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>
      )}
    </>
  );
}
