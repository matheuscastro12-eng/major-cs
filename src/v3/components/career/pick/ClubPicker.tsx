// Escolher o clube: a lista inteira de um lado, a ficha do clube marcado do outro. Marcar não começa nada; quem começa é o
// comando do rodapé, no mesmo lugar em que a análise do elenco continua.
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { COMEBACK, dormantOrg } from "../../../data/dormantOrgs";
import { CUSTOM_CASH_K } from "../../../data/realTeams";
import type { RegionId } from "../../../data/realTeams";
import { BRAZIL_JOURNEY_MILESTONES } from "../../../data/tournaments";
import { loadProfile } from "../../../engine/profile";
import { Icon } from "../../CsIcons";
import { go } from "../../motion/screen";
import { Logo } from "../../PlayerJerseyPortrait";
import { usePlan } from "../../account/plan";
import SlotOffer from "../../account/SlotOffer";
import type { CareerDesk } from "../careerDesk";
import { useCareerDesk } from "../careerDesk";
import { usePress } from "../deal/press";
import { arrivalHref, fmHref, OWN_CLUB, pickedClub, pickHref, SAVES } from "../fmRoutes";
import { moneyK } from "../fmWeek";
import UnreadSaves from "../saves/UnreadSaves";
import ClubSheet from "./ClubSheet";
import OwnOrg from "./OwnOrg";
import { blankOrg, comebacksOf, DIFFICULTY, FEAT, findClubs, findComebacks, homeRegion, orgInput, REGION, REGIONS, SORT, startsOf, TEMPER } from "./pickText";
import type { Comeback, Hit, Org, SortKey } from "./pickText";
import { twoSides } from "./sides";
import "../arrival/arrival.css";
import "./pick.css";

const COLUMNS = [["rank", "fm.nav.club"], ["room", "ut.dificuldade"], ["cash", "career.caixa"]] as const satisfies [SortKey, string][];

/** Sem a ficha ao lado, tocar no clube que já está marcado abre a ficha dele: o rádio sozinho não avisa, porque nada mudou. */
const again = (on: boolean, open: () => void) => (on ? () => { if (!twoSides()) open(); } : undefined);
type RowProps = { hit: Hit; on: boolean; region: boolean; pick: (id: string) => void };
function Row({ hit: { offer: { club, goal, difficulty }, nick }, on, region, pick }: RowProps) {
  const { t } = useI18n();
  return (
    <label className="pick-row">
      <input type="radio" name="clube" checked={on} onChange={() => pick(club.id)} onClick={again(on, () => pick(club.id))} />
      <span>{club.vrsRank}</span>
      <Logo id={club.id} />
      <b>{club.name} {nick ? <small>{t("pick.with", { nick })}</small> : region && <small data-region>{t(REGION[club.region])}</small>}</b>
      <span data-hard={F.DIFFICULTIES.indexOf(difficulty) + 1}><small>{t("ut.dificuldade")} </small>{t(DIFFICULTY[difficulty])}</span>
      <span><small>{t("career.caixa")} </small>{moneyK(club.balanceK)}</span>
      <span><small>{t("pick.goal")} </small>{t("pick.top", { goal })}</span>
    </label>
  );
}

/** A org que já teve time: em que ano parou, o maior feito e como ela volta. */
function BackRow({ x: { org, club }, on, pick }: { x: Comeback; on: boolean; pick: (id: string) => void }) {
  const { t } = useI18n(),
    [best] = org.feats;
  return (
    <label className="pick-row" data-back>
      <input type="radio" name="clube" checked={on} onChange={() => pick(org.id)} onClick={again(on, () => pick(org.id))} />
      <span>{org.left}</span>
      <Logo id={org.id} clubs={[club]} />
      <b>{org.name} <small>{t(FEAT[best.place])}, {best.event} {best.year}</small></b>
      <span>{t(TEMPER[org.temper][0])}</span>
      <span><small>{t("career.caixa")} </small>{moneyK(club.balanceK)}</span>
      <span><small>{t("pick.goal")} </small>{t("pick.top", { goal: COMEBACK[org.temper].rank })}</span>
    </label>
  );
}

/** A carreira já nasce ao marcar o clube: a ficha lê a mesma que vai começar. */
function useNewCareer(id: string, org: Org, brazil: boolean): F.FmCareerState {
  const { t } = useI18n(),
    ghost = t("pick.own"),
    [seed] = useState(() => F.newCareerSeed());
  return useMemo(() => {
    const born = F.createFmCareer(id, {
      customClub: id === OWN_CLUB ? orgInput(org, ghost) : undefined, dormantOrg: dormantOrg(id)?.id, careerMode: brazil ? "BRASIL_MAJOR" : "GLOBAL", seed,
    });
    // Sem elenco não há o que analisar: a carreira abre direto na montagem.
    return F.isBuilding(born) ? born : F.openFirstDay(born);
  }, [id, org, ghost, brazil, seed]);
}

type Props = { desk: CareerDesk; s: F.FmCareerState | null; brazil: boolean; hash: string };
export default function ClubPicker({ desk, s, brazil, hash }: Props) {
  const { t, locale } = useI18n(),
    form = useId(),
    [offers] = useState(() => F.clubOffers().filter(({ club }) => !brazil || F.canJourney(club))),
    [backs] = useState(() => comebacksOf(brazil)),
    [favourite] = useState(() => { const id = loadProfile().favoriteClubId; return offers.find((x) => x.club.id === id)?.club; }),
    [query, search] = useState(""),
    [region, only] = useState<RegionId | "">(brazil || dormantOrg(pickedClub(hash)) ? "" : favourite?.region ?? homeRegion(locale)),
    [order, sortBy] = useState<SortKey>("rank"),
    [org, setOrg] = useState(blankOrg),
    [asking, ask] = useState(""),
    { slots, copies } = useCareerDesk(desk),
    { saves: limit, paid } = usePlan(),
    used = slots.filter((x) => x.status === "save").length,
    /** O plano não comporta outra: esta só entra no lugar da que está aberta. */
    full = !!s && used >= limit,
    [stuck, stick] = useState(false),
    here = offers.filter((x) => !region || x.club.region === region),
    // A busca vale para o circuito todo: quem digita um nome não quer saber de filtro.
    hits = query.trim() ? findClubs(offers, query) : [...here].sort((a, b) => SORT[order](a) - SORT[order](b)).map((offer): Hit => ({ offer })),
    [initial] = useState(() => favourite?.id ?? hits[0]?.offer.club.id ?? OWN_CLUB),
    asked = pickedClub(hash),
    opened = asked === OWN_CLUB || offers.some((x) => x.club.id === asked) || backs.some((x) => x.org.id === asked) ? asked : "",
    // A terceira porta: a mesma lista, com quem já teve time.
    [back, showBack] = useState(() => backs.some((x) => x.org.id === asked)),
    backHits = query.trim() ? findComebacks(backs, query) : back ? backs.filter((x) => !region || x.org.region === region) : [],
    count = (r: RegionId | "") => (back ? backs.map((x) => x.org) : offers.map((x) => x.club)).filter((x) => !r || x.region === r).length,
    chosen = opened || initial,
    own = chosen === OWN_CLUB,
    career = useNewCareer(chosen, org, brazil),
    // A marca anda na hora; a ficha, logo atrás.
    sheet = useDeferredValue(career),
    page = useRef<HTMLDivElement>(null);
  const pick = (id: string) => { ask(""); go(pickHref(brazil, id), undefined, { instead: twoSides() }); };
  // A pergunta nasce em cima do comando que a abriu: o segundo clique de um duplo não apaga a carreira.
  const press = usePress(asking);
  const [begun, begin] = useState(false);
  const start = () => {
    // Clique repetido: a carreira já nasceu, e a segunda ocuparia outra vaga.
    if (begun) return;
    if (desk.whyNotCreate(limit, full)) return stick(true);
    begin(true);
    go(F.isBuilding(career) ? fmHref("hub") : arrivalHref("clube"), () => void desk.create(career, limit, full));
  };
  /** Carreira salva não some num clique: o mesmo lugar pergunta antes. */
  const take = () => (full ? ask(chosen) : start());
  useEffect(() => {
    if (twoSides()) page.current?.querySelector(".pick-row:has(:checked)")?.scrollIntoView({ block: "nearest" });
  }, []);
  useEffect(() => {
    if (opened && !twoSides()) page.current?.querySelector<HTMLElement>("[data-fm-focus]")?.focus({ preventScroll: true });
  }, [opened]);
  const club = F.getUserClub(career),
    now = s && F.getUserClub(s);
  return (
    <div className="fm-shell arrival" data-shell-in>
      <div className="arr-bar" role="banner">
        <nav aria-label={t("pick.mode")} data-menu>
          <ol>
            <li><a href={pickHref(false)} aria-current={brazil ? undefined : "page"}>{t("pick.world")}</a></li>
            <li><a href={pickHref(true)} aria-current={brazil ? "page" : undefined}>{t("pick.brazil")}</a></li>
          </ol>
        </nav>
        {now && <a className="fm-textlink pick-keep" href={fmHref("hub")} aria-label={t("pick.keep", { club: now.name, week: s.week })}><span>{t("pick.keep", { club: now.name, week: s.week })}</span><b>{t("moment.go")}</b></a>}
      </div>
      <main className="arr-body pick" data-open={opened || undefined} data-screen-in ref={page}>
        <div className="pick-list">
          <div className="pick-top">
            <h1>{t("career.escolhaSeuClube")}</h1>
            <input type="search" aria-label={t("ut.market.search")} placeholder={t("ut.market.search")} value={query} onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => { const first = hits[0]?.offer.club.id ?? backHits[0]?.org.id; if (e.key === "Enter" && query.trim() && first) pick(first); }} />
            <p className="fm-note">{back ? t("volta.about") : t(brazil ? "pick.brazilAbout" : "pick.worldAbout", {
              count: brazil ? BRAZIL_JOURNEY_MILESTONES.length : offers.length, cash: moneyK(CUSTOM_CASH_K[brazil ? "brazil" : "world"]),
            })}</p>
            {copies.length > 0 && <UnreadSaves desk={desk} copies={copies} limit={limit} />}
            {stuck && <p role="alert" className="pick-stuck">{t("saves.unsaved")}</p>}
            {!query.trim() && (
              <div className="pick-starts" role="group" aria-label={t("pick.starts")}>
                {startsOf(here).map(({ label, offer: { club } }) => (
                  <button type="button" key={label} aria-pressed={!back && chosen === club.id} onClick={() => { showBack(false); pick(club.id); }}><Logo id={club.id} /> <span>{t(label)}</span> <b>{club.name}</b></button>
                ))}
                <button type="button" aria-pressed={back} onClick={() => { showBack(!back); if (!back) { only(""); if (twoSides()) pick(backs[0].org.id); } }}><Logo id={backs[0].org.id} clubs={[backs[0].club]} /> <span>{t("volta.door")}</span> <b>{t("volta.count", { count: backs.length })}</b></button>
                <button type="button" aria-pressed={chosen === OWN_CLUB} onClick={() => { showBack(false); pick(OWN_CLUB); }}><span>{t("pick.zero")}</span> <b>{t("pick.own")}</b></button>
              </div>
            )}
            {!brazil && (
              <div className="pick-regions" role="group" aria-label={t("career.regiao")}>
                {(homeRegion(locale) ? [...REGIONS].sort((a, b) => Number(b === homeRegion(locale)) - Number(a === homeRegion(locale))) : REGIONS).map((r) => (
                  <button type="button" key={r} aria-pressed={!query && region === r} onClick={() => { search(""); only(r); }}>{t(REGION[r])} <small>{count(r)}</small></button>
                ))}
                <button type="button" aria-pressed={!query && !region} onClick={() => { search(""); only(""); }}>{t("pick.all")} <small>{count("")}</small></button>
              </div>
            )}
          </div>
          <div className="pick-table" role="radiogroup" aria-label={t("career.escolhaSeuClube")}>
            <div className="pick-cols">
              {back && !query.trim() ? <><span>{t("volta.left")}</span><span>{t("volta.start")}</span><span>{t("career.caixa")}</span></> : COLUMNS.map(([key, label]) => (
                <button type="button" key={key} aria-pressed={order === key} onClick={() => sortBy(key)}>{t(label)}</button>
              ))}
              <span>{t("pick.goal")}</span>
            </div>
            {!(back && !query.trim()) && hits.map((hit) => <Row key={hit.offer.club.id} hit={hit} on={chosen === hit.offer.club.id} region={!brazil && (!region || !!query)} pick={pick} />)}
            {backHits.map((x) => <BackRow key={x.org.id} x={x} on={chosen === x.org.id} pick={pick} />)}
          </div>
          <p role="status">{query.trim() ? !hits.length && !backHits.length && t("pick.none", { query }) : back && !backHits.length && t("volta.none")}</p>
        </div>
        <div className="pick-sheet">
          <ClubSheet s={sheet}>
            {own && <OwnOrg s={brazil ? null : sheet} id={form} org={org} onChange={setOrg} onCreate={take} />}
          </ClubSheet>
        </div>
      </main>
      <div className="arr-foot">
        <a className="fm-choice" href={opened ? pickHref(brazil) : "#hub"}><Icon name="Voltar" size={18} /> <span>{t("data.icon.voltar")}</span></a>
        {asking === chosen && now ? (
          <>
            <p role="alert">
              {t("pick.wipe", { club: now.name, week: s.week })}
              {" "}<span className="pick-limit">{t("saves.taken", { used, limit })} {paid ? <a href={SAVES}>{t("saves.choose")}</a> : <SlotOffer />}</span>
            </p>
            <button type="button" className="fm-choice" autoFocus onClick={() => ask("")}>{t("pick.wipeNo")}</button>
            <button type="button" className="fm-cta" {...press(start)}>{t("pick.wipeYes")} <Icon name="Avançar" size={20} /></button>
          </>
        ) : (
          <>
            <p />
            <button className="fm-cta" {...(own ? { type: "submit", form } : { type: "button", onClick: take })}>{t("pick.take", { club: club.name })} <Icon name="Avançar" size={20} /></button>
          </>
        )}
      </div>
    </div>
  );
}
