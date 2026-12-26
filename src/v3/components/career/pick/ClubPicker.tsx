// Escolher o clube: a lista inteira de um lado, a ficha do clube marcado do outro. Marcar não começa nada; quem começa é o
// comando do rodapé, no mesmo lugar em que a análise do elenco continua.
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { CUSTOM_CASH_K } from "../../../data/realTeams";
import type { RegionId } from "../../../data/realTeams";
import { BRAZIL_JOURNEY_MILESTONES } from "../../../data/tournaments";
import { loadProfile } from "../../../engine/profile";
import { Icon } from "../../CsIcons";
import { go } from "../../motion/screen";
import { Logo } from "../../PlayerJerseyPortrait";
import { PLANS, usePlan } from "../../account/plan";
import type { CareerDesk } from "../careerDesk";
import { useCareerDesk } from "../careerDesk";
import { usePress } from "../deal/press";
import { arrivalHref, fmHref, OWN_CLUB, pickedClub, pickHref, SAVES } from "../fmRoutes";
import { moneyK } from "../fmWeek";
import UnreadSaves from "../saves/UnreadSaves";
import ClubSheet from "./ClubSheet";
import OwnOrg from "./OwnOrg";
import { blankOrg, DIFFICULTY, findClubs, homeRegion, orgInput, REGION, REGIONS, SORT, startsOf } from "./pickText";
import type { Hit, Org, SortKey } from "./pickText";
import "../arrival/arrival.css";
import "./pick.css";

/** Cabem a lista e a ficha: marcar outro clube troca a ficha no lugar. Não cabem: a ficha é um passo adiante, e o Voltar traz a lista. */
const WIDE = "(width >= 1024px)";
const twoSides = () => matchMedia(WIDE).matches;
function watchSides(tell: () => void) {
  const query = matchMedia(WIDE);
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
}
const COLUMNS = [["rank", "fm.nav.club"], ["room", "ut.dificuldade"], ["cash", "career.caixa"]] as const satisfies [SortKey, string][];

type RowProps = { hit: Hit; on: boolean; region: boolean; pick: (id: string) => void };
function Row({ hit: { offer: { club, goal, difficulty }, nick }, on, region, pick }: RowProps) {
  const { t } = useI18n();
  return (
    <label className="pick-row">
      <input type="radio" name="clube" checked={on} onChange={() => pick(club.id)} />
      <span>{club.vrsRank}</span>
      <Logo id={club.id} />
      <b>{club.name} {nick ? <small>{t("pick.with", { nick })}</small> : region && <small data-region>{t(REGION[club.region])}</small>}</b>
      <span data-hard={F.DIFFICULTIES.indexOf(difficulty) + 1}><small>{t("ut.dificuldade")} </small>{t(DIFFICULTY[difficulty])}</span>
      <span><small>{t("career.caixa")} </small>{moneyK(club.balanceK)}</span>
      <span><small>{t("pick.goal")} </small>{t("pick.top", { goal })}</span>
    </label>
  );
}

/** A carreira já nasce ao marcar o clube: a ficha lê a mesma que vai começar. */
function useNewCareer(id: string, org: Org, brazil: boolean): F.FmCareerState {
  const { t } = useI18n(),
    ghost = t("pick.own"),
    [seed] = useState(() => F.newCareerSeed());
  return useMemo(() => F.openFirstDay(F.createFmCareer(id, {
    customClub: id === OWN_CLUB ? orgInput(org, ghost) : undefined, careerMode: brazil ? "BRASIL_MAJOR" : "GLOBAL", seed,
  })), [id, org, ghost, brazil, seed]);
}

type Props = { desk: CareerDesk; s: F.FmCareerState | null; brazil: boolean; hash: string };
export default function ClubPicker({ desk, s, brazil, hash }: Props) {
  const { t, locale } = useI18n(),
    form = useId(),
    [offers] = useState(() => F.clubOffers().filter(({ club }) => !brazil || F.canJourney(club))),
    [favourite] = useState(() => { const id = loadProfile().favoriteClubId; return offers.find((x) => x.club.id === id)?.club; }),
    [query, search] = useState(""),
    [region, only] = useState<RegionId | "">(brazil ? "" : favourite?.region ?? homeRegion(locale)),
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
    opened = asked === OWN_CLUB || offers.some((x) => x.club.id === asked) ? asked : "",
    chosen = opened || initial,
    wide = useSyncExternalStore(watchSides, twoSides, () => true),
    // Sem a ficha ao lado, a lista não marca ninguém: o toque num clube já marcado não abriria a ficha dele.
    marked = opened || (wide ? initial : ""),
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
    go(arrivalHref("clube"), () => void desk.create(career, limit, full));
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
              onKeyDown={(e) => { if (e.key === "Enter" && query.trim() && hits[0]) pick(hits[0].offer.club.id); }} />
            <p className="fm-note">{t(brazil ? "pick.brazilAbout" : "pick.worldAbout", {
              count: brazil ? BRAZIL_JOURNEY_MILESTONES.length : offers.length, cash: moneyK(CUSTOM_CASH_K[brazil ? "brazil" : "world"]),
            })}</p>
            {copies.length > 0 && <UnreadSaves desk={desk} copies={copies} limit={limit} />}
            {stuck && <p role="alert" className="pick-stuck">{t("saves.unsaved")}</p>}
            {!query.trim() && (
              <div className="pick-starts" role="group" aria-label={t("pick.starts")}>
                {startsOf(here).map(({ label, offer: { club } }) => (
                  <button type="button" key={label} aria-pressed={marked === club.id} onClick={() => pick(club.id)}><Logo id={club.id} /> <span>{t(label)}</span> <b>{club.name}</b></button>
                ))}
                <button type="button" aria-pressed={marked === OWN_CLUB} onClick={() => pick(OWN_CLUB)}><span>{t("pick.zero")}</span> <b>{t("pick.own")}</b></button>
              </div>
            )}
            {!brazil && (
              <div className="pick-regions" role="group" aria-label={t("career.regiao")}>
                {(homeRegion(locale) ? [...REGIONS].sort((a, b) => Number(b === homeRegion(locale)) - Number(a === homeRegion(locale))) : REGIONS).map((r) => (
                  <button type="button" key={r} aria-pressed={!query && region === r} onClick={() => { search(""); only(r); }}>{t(REGION[r])} <small>{offers.filter((x) => x.club.region === r).length}</small></button>
                ))}
                <button type="button" aria-pressed={!query && !region} onClick={() => { search(""); only(""); }}>{t("pick.all")} <small>{offers.length}</small></button>
              </div>
            )}
          </div>
          <div className="pick-table" role="radiogroup" aria-label={t("career.escolhaSeuClube")}>
            <div className="pick-cols">
              {COLUMNS.map(([key, label]) => (
                <button type="button" key={key} aria-pressed={order === key} onClick={() => sortBy(key)}>{t(label)}</button>
              ))}
              <span>{t("pick.goal")}</span>
            </div>
            {hits.map((hit) => <Row key={hit.offer.club.id} hit={hit} on={marked === hit.offer.club.id} region={!brazil && (!region || !!query)} pick={pick} />)}
            <p role="status">{!hits.length && t("pick.none", { query })}</p>
          </div>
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
              {" "}<span className="pick-limit">{t("saves.taken", { used, limit })} <a href={paid ? SAVES : "#entrar/criar"}>{paid ? t("saves.choose") : t("saves.more", { limit: PLANS.paid.saves })}</a></span>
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
