import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubMarketBuyNow, type ServerClubSnapshot } from "../../engine/ut/clubSync";
// O álbum: quem falta para fechar cada clube, onde achar, e o que os cinco juntos fazem em campo.
import { useEffect, useRef, useState } from "react";
import type { RegionId } from "../../data/realTeams";
import * as U from "../../engine/ut/utEngine";
import { tk, useI18n } from "../../i18n";
import { REGION, REGIONS } from "../career/pick/pickText";
import { Logo } from "../PlayerJerseyPortrait";
import { num, signed, type Run } from "./adapters";
import Foil from "./Foil";
import { WatchButton } from "./MarketCosmeticsPanel";
import OwnCard from "./OwnCard";
import { Stats } from "./UtParts";
import "./album.css";

const PAGE = 24;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Quem falta: a compra na hora, se alguém está vendendo agora; se não, o jeito de ficar sabendo. */
function Missing({ s, run, slot, onSync }: { s: U.UtState; run: Run; slot: U.AlbumSlot; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    { base } = slot,
    [offer] = U.getMarketListings(s)
      .filter((l) => !l.isUserListing && l.secondsLeft > 0 && l.card.playerId === base.playerId && l.card.realClubId === base.realClubId)
      .sort((a, b) => a.buyNowPrice - b.buyNowPrice),
    short = offer && offer.buyNowPrice - s.utCoins - (offer.isUserHighBidder ? offer.currentBid : 0);
  return (
    <>
      {offer && (
        <button className="action" disabled={short > 0} onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.buyNowListing(s, offer.id), server: () => syncUtClubMarketBuyNow(offer.id) })}>
          {short > 0 ? t("ut.coinsShort", { n: num(short) }) : t("ut.market.buyFor", { price: num(offer.buyNowPrice) })}
        </button>
      )}
      {!offer && <WatchButton s={s} run={run} id={base.templateId} />}
    </>
  );
}

function Page({ s, run, page, onSync }: { s: U.UtState; run: Run; page: U.AlbumPage; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    [now] = useState(() => Date.now()),
    { club, slots, have } = page,
    full = have === U.ALBUM_SLOTS,
    { chemistry, points } = U.albumWorth(s, page, now),
    fielded = full && slots.every((x) => s.activeSquad[x.role] === x.mine!.id);
  return (
    <section className="ut-page" data-full={full || undefined}>
      <h2>
        <Logo id={club.id} /> {club.name} <small>{t("ut.legend.owned", { n: have, max: U.ALBUM_SLOTS })}</small>
      </h2>
      <p>
        {t(full ? "ut.album.full" : points === null || points >= 0.5 ? "ut.album.goal" : "ut.album.weaker", { n: chemistry, max: U.MAX_CS_CHEMISTRY })}{" "}
        {!fielded && points !== null && (
          <b className={points >= 0.5 ? "good" : undefined}>{t("ut.album.versus", { points: signed(Math.round(points * 10) / 10) })}</b>
        )}
      </p>
      <div className="cards ut-five">
        {slots.map((slot) => (
          <div key={slot.role} data-missing={!slot.mine || undefined}>
            {slot.mine ? <OwnCard c={slot.mine} /> : <Foil c={slot.base} />}
            {!slot.mine && <Missing s={s} run={run} slot={slot} onSync={onSync} />}
          </div>
        ))}
      </div>
      {full ? (
        <button className={points === null || points >= 0 ? "action" : undefined} disabled={fielded || !!s.liveMatch} onClick={() => run(U.fieldAlbumPage(s, club.id))}>
          {t(fielded ? "ut.album.fielded" : "ut.album.field")}
        </button>
      ) : (
        <p>
          {t("ut.album.where")} <a href="#ut/packs">{t("ut.openPacks")}</a>
        </p>
      )}
    </section>
  );
}

/** A página que abre primeiro: entre as que o clube já começou, a que mais daria ao quinteto de hoje. */
function bestPage(s: U.UtState, pages: U.AlbumPage[]): U.AlbumPage {
  const begun = pages.filter((p) => p.have > 0 && p.have < U.ALBUM_SLOTS).map((p) => ({ p, points: U.albumWorth(s, p).points ?? 0 }));
  return begun.reduce((a, b) => (b.points > a.points ? b : a), begun[0] ?? { p: pages[0], points: 0 }).p;
}

/** `start`: o clube que o endereço abre, `#ut/album/<clube>`. */
export default function Album({ s, run, start, onSync }: { s: U.UtState; run: Run; start: string; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    pages = U.albumPages(s),
    [query, search] = useState(""),
    [region, choose] = useState<RegionId | "">(""),
    [shown, more] = useState(PAGE),
    // Fica no clube escolhido mesmo quando a compra muda a ordem da lista.
    [open, turn] = useState(() => (pages.find((p) => p.club.id === start) ?? bestPage(s, pages)).club.id),
    top = useRef<HTMLDivElement>(null),
    asked = useRef(false),
    page = pages.find((p) => p.club.id === open)!,
    found = pages.filter(({ club, slots }) => (!region || club.region === region)
      && (!query || [club.name, club.tag, ...slots.map((x) => x.base.nick)].some((name) => plain(name).includes(plain(query)))));
  useEffect(() => {
    if (!asked.current) return;
    top.current?.scrollIntoView({ block: "start" });
    top.current?.focus({ preventScroll: true });
  }, [open]);
  return (
    <>
      <Stats
        items={[
          [tk("ut.album.pages"), `${pages.filter((p) => p.have === U.ALBUM_SLOTS).length}/${pages.length}`],
          [tk("ut.album.players"), `${num(pages.reduce((n, p) => n + p.have, 0))}/${num(pages.length * U.ALBUM_SLOTS)}`],
        ]}
      />
      <div ref={top} tabIndex={-1} className="ut-page-top">
        <Page key={open} s={s} run={run} page={page} onSync={onSync} />
      </div>
      <h2 className="division">{t("ut.album.all")}</h2>
      <form className="utv2-filters" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="utv2-search">
          {t("ut.market.search")}
          <input type="search" value={query} onChange={(e) => search(e.target.value)} />
        </label>
        <label>
          {t("career.regiao")}
          <select value={region} onChange={(e) => choose(e.target.value as RegionId | "")}>
            <option value="">{t("hltv.todas")}</option>
            {REGIONS.map((id) => <option key={id} value={id}>{t(REGION[id])}</option>)}
          </select>
        </label>
      </form>
      {!found.length && <p role="status">{t("ut.album.none")}</p>}
      <div className="ut-pages">
        {found.slice(0, shown).map(({ club, slots, have }) => (
          <button
            key={club.id}
            className={club.id === open ? "on" : ""}
            aria-pressed={club.id === open}
            onClick={() => {
              asked.current = true;
              turn(club.id);
            }}
          >
            <Logo id={club.id} />
            <b>{club.name}</b>
            <span className="ut-pips" aria-hidden="true">
              {slots.map((x) => <i key={x.role} data-on={!!x.mine || undefined} />)}
            </span>
            <small>{have}/{U.ALBUM_SLOTS}</small>
          </button>
        ))}
      </div>
      {found.length > shown && <button onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>}
    </>
  );
}
