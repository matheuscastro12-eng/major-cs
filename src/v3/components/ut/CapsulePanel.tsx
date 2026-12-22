import { useI18n, td, formatNumber } from "../../i18n";
import { useState } from "react";
import { playPackReveal, playUiTick } from "../../audio/soundEngine";
import * as U from "../../engine/ut/utEngine";
import { CAPSULE_TIER } from "./adapters";
import type { Run } from "./adapters";
import Foil from "./Foil";
const PAGE = 20;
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
}: {
  s: U.UtState;
  set: (s: U.UtState) => void;
  run: Run;
}) {
  const { t } = useI18n();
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
    const r = U.openCapsule(s, id);
    run({
      ...r,
      message: r.ok ? t("ut.capsulaAberta") : r.message,
    });
    if (!r.ok || !r.card) return;
    playUiTick();
    stop(false);
    roll({
      key: (spin?.key ?? 0) + 1,
      reel: r.reel,
      winnerIndex: r.winnerIndex,
      card: r.card,
    });
  }
  function land() {
    if (stopped || !spin) return;
    stop(true);
    playPackReveal(spin.card.rarity);
  }
  return (
    <>
      <h2 className="division">{t("ut.capsulasDeSticker")}</h2>
      <div className="grid store capsules">
        {U.UT_CAPSULE_CATALOG.map((c) => {
          const free = s.unopenedCapsules?.[c.id] ?? 0,
            short = c.price !== null && s.utCoins < c.price;
          return (
            <section key={c.id}>
              <h2>{td(c.name)}</h2>
              <p>{td(c.description)}</p>
              {(Object.entries(c.odds) as [U.CapsuleTier, number][])
                .filter(([, v]) => v > 0)
                .map(([tier, v]) => (
                  <div className="row line" key={tier}>
                    <span>{td(CAPSULE_TIER[tier])}</span>
                    <b>{+(v * 100).toFixed(3)}%</b>
                  </div>
                ))}
              <button
                className="action"
                disabled={
                  (!!spin && !stopped) || (!free && (c.price === null || short))
                }
                onClick={() => open(c.id)}
              >
                {free ? t("ut.abrirNoEstoque2", { free }) : c.price === null ? t("ut.ganheNoMajorDeFimDe") : short ? t("ut.faltam", { price: formatNumber(c.price - s.utCoins) }) : t("ut.abrirPor", { price: formatNumber(c.price) })}
              </button>
            </section>
          );
        })}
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
        <p>{t("ut.marqueNoAlbum5Ou10", { target: target && (" " + t("ut.premioGarantido", { target })) })}</p>
        <div className="flex">
          <button
            className="action"
            disabled={!U.TRADE_UP_SIZES.includes(picked.length)}
            onClick={() => {
              const r = U.tradeUp(s, picked);
              run(r);
              if (!r.ok || !r.card) return;
              playPackReveal(r.card.rarity);
              pick([]);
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
