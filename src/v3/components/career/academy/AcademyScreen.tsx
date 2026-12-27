// O academy do clube: o que espera resposta, o jogo da semana, quem está subindo, onde investir tempo e o mercado de garotos.
import { useMemo, useState } from "react";
import { academyInfo } from "../../../data/academies";
import { MAP_IDS } from "../../../data/maps";
import { PLAYER_ROLES } from "../../../data/realTeams";
import type { AcademyProspect, RegionId } from "../../../data/realTeams";
import * as F from "../../../engine/career/fmCareer";
import type { MapId, PlayerRole } from "../../../types";
import { formatNumber, t, td, tk, useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import Portrait from "../../PlayerJerseyPortrait";
import { useMore } from "../../portal/lists";
import { once } from "../deal/press";
import { fmHref } from "../fmRoutes";
import { clubOf, deskLine } from "../fmText";
import { decimal, mapName, moneyK } from "../fmWeek";
import { ATTRS, ROLE } from "../roles";
import { focusText } from "../scoutText";
import AcademyCrest from "./AcademyCrest";
import "../market/market.css";
import "./academy.css";

type Props = { s: F.FmCareerState; set: (next: F.FmCareerState) => void };
const REGIONS: RegionId[] = ["BR/SA", "EU", "CIS", "NA", "ASIA"];
const TOPICS = Object.keys(F.GROW_TOPICS) as F.GrowTopic[];
const topicName = (topic: F.GrowTopic) => td(ATTRS[F.GROW_TOPICS[topic][0]]);
const pct = (n: number) => `${decimal(n * 100, 0)}%`;
const mean = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const STAGE: Record<F.AcademyStage, TranslationKey> = { LIGA: tk("academy.stage.LIGA"), SEMI: tk("academy.stage.SEMI"), FINAL: tk("academy.stage.FINAL"), MUNDIAL: tk("academy.stage.MUNDIAL") };

export default function AcademyScreen({ s: saved, set }: Props) {
  const { t } = useI18n(),
    s = F.openAcademies(saved),
    club = F.getUserClub(s),
    info = academyInfo(club),
    world = F.academyWorld(s),
    group = F.groupOf(world, club.id),
    place = group ? F.standings(group).findIndex((r) => r[0] === club.id) + 1 : 0,
    props = { s, set };
  return (
    <div className="mkt ac">
      <div className="mkt-head">
        <div className="ac-name">
          <AcademyCrest club={club} />
          <span>
            <h1 data-fm-focus tabIndex={-1}>{t("academy.title")}</h1>
            <p>{t("academy.who", { name: info.name, coach: info.coach })}</p>
          </span>
        </div>
        <div className="mkt-desk">
          <p>{t("academy.lede")}</p>
        </div>
        <dl>
          {group && <div><dt>{t("academy.division", { n: group.div + 1 })}</dt><dd>{t("academy.place", { n: place })}</dd></div>}
          <div><dt>{t("academy.hours")}</dt><dd>{F.hoursLeft(s)}/{F.academyHours(s)}</dd></div>
          <div><dt>{t("career.caixa")}</dt><dd>{moneyK(club.balanceK)}</dd></div>
        </dl>
      </div>
      <Decide {...props} />
      <div className="mkt-pair">
        <Game s={s} />
        <Table s={s} />
      </div>
      <Invest {...props} />
      <Squad {...props} />
      <Hunt {...props} />
      <Scouts {...props} />
      <Circuit s={s} />
    </div>
  );
}

/** Propostas abertas e quem já briga por vaga no principal. */
function Decide({ s, set }: Props) {
  const { t } = useI18n(),
    { offers } = F.academyDesk(s),
    ready = F.atAcademy(s).filter((p) => F.isReady(s, p) && F.promoteAcademyProspect(s, p.id) !== s).sort((a, b) => b.overall - a.overall).slice(0, 3);
  if (!offers.length && !ready.length) return null;
  return (
    <div className="mkt-block">
      <h2>{t("academy.decide")}</h2>
      <ul className="mkt-feed">
        {offers.map((o) => {
          const blocker = F.offerBlocker(s, o.id),
            buyer = clubOf(s, o.buyerId)?.name ?? "";
          return (
            <li key={o.id}>
              <Portrait nick={o.nick} playerId={o.playerId} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
              <span>
                <b>{t(o.weeks ? "academy.offer.loan" : "academy.offer.buy", { club: buyer, nick: o.nick })}</b>
                <small>
                  {moneyK(o.priceK)} · {o.weeks ? t("roster.nSemanas", { weeks: o.weeks }) + " · " : ""}{t("academy.offer.due", { n: Math.max(1, o.dueAbsWeek - F.absWeek(s)) })}
                  {blocker && <> · {blockLine(s, blocker)}</>}
                </small>
              </span>
              <div className="ac-acts">
                <button type="button" className="fm-choice" disabled={!!blocker} {...once(() => set(F.acceptKidOffer(s, o.id)))}>{t(o.weeks ? "deals.emprestar" : "academy.sell")}</button>
                <button type="button" className="fm-textlink" {...once(() => set(F.refuseKidOffer(s, o.id)))}>{t("solo.recusar")}</button>
              </div>
            </li>
          );
        })}
        {ready.map((p) => (
          <li key={p.id}>
            <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
            <span>
              <b>{t("academy.ready", { nick: p.nick })}</b>
              <small>{gapLine(s, p)} · {t("academy.salary", { salary: moneyK(p.salaryK) })}</small>
            </span>
            <div className="ac-acts"><button type="button" className="fm-choice" {...once(() => set(F.promoteAcademyProspect(s, p.id)))}>{t("roster.promover")}</button></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Por que não dá agora. */
function blockLine(s: F.FmCareerState, code: F.OfferBlocker | F.BidBlocker): string {
  return code === "CLOSED" ? deskLine(s) : t(`academy.block.${code}`);
}
/** O que falta para ele brigar por vaga no principal. */
function gapLine(s: F.FmCareerState, p: AcademyProspect): string {
  const near = F.gapToMain(s, p);
  if (!near) return t("staff.vagaAberta");
  return near.gap > 0 ? t("academy.gap", { n: near.gap, nick: near.rival.nick }) : t("academy.over", { nick: near.rival.nick });
}

/** O jogo da semana e os últimos resultados. */
function Game({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    next = F.academyNext(s),
    phase = F.phaseOf(s.week),
    { games } = F.academyDesk(s),
    foe = next && clubOf(s, next.foe),
    stage = phase.kind === "LIGA" ? t("academy.round", { n: phase.round + 1, total: F.ROUNDS }) : phase.kind === "FERIAS" ? t("academy.off") : t(STAGE[phase.kind]);
  return (
    <div className="mkt-block">
      <h2>{t("academy.next")} <small>{stage}</small></h2>
      {next && foe ? (
        <div className="ac-next">
          <AcademyCrest club={foe} />
          <span>
            <b>{academyInfo(foe).name}</b>
            <small>{mapName(next.map)} · {t(next.home ? "academy.mapOurs" : "academy.mapTheirs")}</small>
            <small>{t("academy.levels", { us: decimal(next.level[0], 1), them: decimal(next.level[1], 1) })}</small>
          </span>
          <p><strong>{pct(next.chance)}</strong><small>{t("academy.chance")}</small></p>
        </div>
      ) : <p className="fm-note">{t("academy.noGame")}</p>}
      {games.length > 0 && (
        <ul className="ac-games" aria-label={t("academy.last")}>
          {games.slice(0, 5).map((g) => {
            const rival = clubOf(s, g.foe);
            return (
              <li key={g.abs} data-won={g.us > g.them || undefined}>
                <b data-tone={g.us > g.them ? "up" : "down"}>{g.us}–{g.them}</b>
                <span>{rival ? academyInfo(rival).name : "—"}</span>
                <small>{g.stage === "LIGA" ? mapName(g.map) : t(STAGE[g.stage])}</small>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Table({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    group = F.groupOf(F.academyWorld(s), s.userClubId);
  if (!group) return null;
  const rows = F.standings(group);
  return (
    <div className="mkt-block">
      <h2>{t("academy.table")} <small>{group.region} · {t("academy.division", { n: group.div + 1 })}</small></h2>
      <table className="ac-table">
        <thead><tr><th scope="col">#</th><th scope="col">{t("academy.col.team")}</th><th scope="col"><abbr title={t("academy.col.won")}>{t("academy.col.w")}</abbr></th><th scope="col"><abbr title={t("academy.col.lost")}>{t("academy.col.l")}</abbr></th><th scope="col">{t("academy.col.rounds")}</th></tr></thead>
        <tbody>
          {rows.map(([id, won, lost, rounds], i) => {
            const club = clubOf(s, id);
            return club && (
              <tr key={id} aria-current={id === s.userClubId || undefined} data-cut={i === 3 || undefined}>
                <td>{i + 1}</td>
                <th scope="row"><span><AcademyCrest club={club} /> {academyInfo(club).name}</span></th>
                <td>{won}</td><td>{lost}</td><td>{rounds > 0 ? "+" : ""}{formatNumber(rounds)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <small>{t("academy.table.rule")}</small>
    </div>
  );
}

/** Onde pôr as horas da semana, e a diferença entre deixar rodar e investir. */
function Invest({ s, set }: Props) {
  const { t } = useI18n(),
    kids = F.atAcademy(s),
    { focus, map, maps, guests } = F.academyDesk(s),
    now = F.absWeek(s),
    on = focus && focus.until >= now ? focus : null,
    here = guests.filter((g) => g.until >= now),
    left = F.hoursLeft(s),
    gain = (key: "alone" | "now") => mean(kids.map((p) => F.seasonGain(p, F.kidOdds(s, p)[key]))),
    logs = kids.map((p) => ({ up: p.overall - F.kidLog(s, p).from, mine: F.kidLog(s, p).mine })),
    up = logs.reduce((n, x) => n + x.up, 0),
    mine = logs.reduce((n, x) => n + x.mine, 0);
  return (
    <div className="mkt-block">
      <h2>{t("academy.invest")} <small>{t("academy.invest.hint", { left, total: F.academyHours(s) })}</small></h2>
      <dl className="ac-pace">
        <div><dt>{t("academy.pace.alone")}</dt><dd>+{decimal(gain("alone"), 1)}</dd></div>
        <div data-on={gain("now") > gain("alone") + 0.05 || undefined}><dt>{t("academy.pace.now")}</dt><dd>+{decimal(gain("now"), 1)}</dd></div>
        <div><dt>{t("academy.pace.season")}</dt><dd>+{up}</dd><dd>{t("academy.pace.mine", { n: mine })}</dd></div>
      </dl>
      <div className="mkt-look">
        <div className="mkt-pick" role="group" aria-label={t("academy.focus")}>
          <span>{t("academy.focus")}{on && ` · ${t("academy.until", { n: on.until - now + 1 })}`}</span>
          <div className="mkt-roles">
            <button type="button" aria-pressed={!on} onClick={() => set(F.setAcademyFocus(s, null))}>{t("academy.focus.none")}</button>
            {TOPICS.map((x) => (
              <button key={x} type="button" aria-pressed={on?.topic === x} disabled={!on && !left} onClick={() => set(F.setAcademyFocus(s, x))}>{topicName(x)}</button>
            ))}
          </div>
        </div>
        <label className="mkt-pick">
          <span>{t("academy.map")}</span>
          <select value={map ?? ""} onChange={(e) => set(F.setAcademyMap(s, (e.target.value || null) as MapId | null))}>
            <option value="">{t("academy.map.none")}</option>
            {MAP_IDS.map((id) => <option key={id} value={id}>{mapName(id)}{maps[id] ? ` · +${decimal(maps[id]! / 5, 1)}` : ""}</option>)}
          </select>
        </label>
      </div>
      <p className="fm-note">{t("academy.cost", { fatigue: F.GUEST_FATIGUE, n: here.length, max: F.MAX_GUESTS })}</p>
    </div>
  );
}

function Squad({ s, set }: Props) {
  const { t } = useI18n(),
    chosen = F.academyDesk(s).five,
    five = new Set(F.academyFive(s).map((p) => p.id)),
    focus = F.getDepth(s).academyFocus,
    list = [...s.academy].sort((a, b) => Number(five.has(b.id)) - Number(five.has(a.id)) || b.overall - a.overall);
  return (
    <div className="mkt-block">
      <h2>
        {t("academy.squad")} <small>{F.academySize(s)}/{F.MAX_ACADEMY}</small>
        {chosen && <button type="button" className="fm-textlink" onClick={() => set(F.letCoachPick(s))}>{t("academy.five.coach")}</button>}
      </h2>
      <table className="mkt-table ac-squad">
        <thead>
          <tr>
            <th scope="col">{t("mkt.col.player")}</th>
            <th scope="col">{t("mkt.col.level")}</th>
            <th scope="col">{t("academy.col.missing")}</th>
            <th scope="col">{t("academy.col.week")}</th>
            <th scope="col">{t("academy.col.season")}</th>
            <th scope="col">{t("career.moral")}</th>
            <th scope="col"><span className="fm-sr">{t("roster.acao")}</span></th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => {
            const log = F.kidLog(s, p), odds = F.kidOdds(s, p), loan = F.getAcademyLoan(s, p.id), plays = five.has(p.id), guest = F.isGuest(s, p.id), up = p.overall - log.from,
              faster = pct(odds.now) !== pct(odds.alone) && odds.now > odds.alone;
            return (
              <tr key={p.id}>
                <th scope="row">
                  <div className="mkt-who">
                    <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
                    <span>
                      <a href={fmHref("elenco", p.id)}>{p.nick}</a>
                      <small>{td(ROLE[p.role])} · {t("chegada.idade", { age: p.age })} · {p.nationality}</small>
                      {plays && !loan && <small className="ac-on">{t("academy.plays")}</small>}
                      {focus?.prospectId === p.id && <small className="ac-on">{focusText(focus)}</small>}
                    </span>
                  </div>
                </th>
                <td data-label={t("mkt.col.level")}><b className="ac-num">{p.overall}</b> <small>→ {p.potential}</small></td>
                <td data-label={t("academy.col.missing")}>{gapLine(s, p)}</td>
                <td data-label={t("academy.col.week")} data-tone={faster ? "up" : undefined}>
                  {loan ? "—" : p.overall >= p.potential ? t("academy.top") : faster ? `${pct(odds.alone)} → ${pct(odds.now)}` : pct(odds.now)}
                </td>
                <td data-label={t("academy.col.season")}>
                  <b>{up > 0 ? "+" : ""}{up}</b>{log.mine > 0 && <small> {t("academy.pace.mine", { n: log.mine })}</small>}
                  {log.maps > 0 && <small className="ac-line">{t("academy.rating", { rating: decimal(log.sum / log.maps / 100, 2), maps: log.maps })}</small>}
                </td>
                <td data-label={t("career.moral")} data-tone={p.morale < 45 ? "down" : undefined}>{Math.round(p.morale)}</td>
                <td data-cell="act">
                  {loan ? <small>{t("deals.sem", { clubName: loan.clubName, weeksLeft: loan.weeksLeft })}</small> : (
                    <div className="ac-acts">
                      {!plays && <button type="button" className="fm-choice" onClick={() => set(F.giveMinutes(s, p.id))}>{t("academy.play")}</button>}
                      <button type="button" className="fm-choice" aria-pressed={guest} disabled={F.toggleGuest(s, p.id) === s} onClick={() => set(F.toggleGuest(s, p.id))}>{t("academy.guest")}</button>
                      <button type="button" className="fm-choice" disabled={!F.canTalk(s, p) || !F.hoursLeft(s)} onClick={() => set(F.talkToKid(s, p.id))}>{t("academy.talk")}</button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="fm-note">{t("academy.squad.hint")}</p>
    </div>
  );
}

const PAGE = 8;
/** Garotos dos academies dos outros clubes. */
function Hunt({ s, set }: Props) {
  const { t } = useI18n(),
    [role, setRole] = useState<PlayerRole | "">(""),
    [region, setRegion] = useState<RegionId | "">(""),
    [open, bid] = useState(""),
    [said, say] = useState(""),
    [pages, more] = useMore("academy/mais", role + region),
    // Quem o dono não vende fica no fim: a lista começa por quem dá para trazer.
    sorted = useMemo(() => {
      const kept = (x: F.AcademyTarget) => ["READY", "FAR"].includes(F.bidBlocker(s, x.kid.id) ?? "");
      return F.academyTargets(s).map((x) => ({ x, last: kept(x) })).sort((a, b) => Number(a.last) - Number(b.last)).map(({ x }) => x);
    }, [s]),
    list = sorted.filter((x) => (!role || x.kid.role === role) && (!region || x.club.region === region)),
    lock = F.deskLock(s);
  return (
    <div className="mkt-block">
      <h2>{t("academy.hunt")} <small>{t("academy.hunt.hint")}</small></h2>
      {lock && <p className="fm-note">{deskLine(s)}</p>}
      <div className="mkt-look">
        <label className="mkt-pick"><span>{t("solo.funcao")}</span>
          <select value={role} onChange={(e) => setRole(e.target.value as PlayerRole | "")}>
            <option value="">{t("mkt.role.any")}</option>
            {PLAYER_ROLES.map((r) => <option key={r} value={r}>{td(ROLE[r])}</option>)}
          </select>
        </label>
        <label className="mkt-pick"><span>{t("academy.region")}</span>
          <select value={region} onChange={(e) => setRegion(e.target.value as RegionId | "")}>
            <option value="">{t("academy.region.any")}</option>
            {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      </div>
      <p role="status" className="ac-said">{said}</p>
      <ul className="mkt-feed ac-hunt">
        {list.slice(0, pages * PAGE).map((x) => (
          <Target key={x.kid.id} s={s} x={x} open={open === x.kid.id} toggle={() => { bid(open === x.kid.id ? "" : x.kid.id); say(""); }}
            offer={(cashK, wish) => {
              const { state, reply } = F.bidForKid(s, x.kid.id, cashK, wish);
              if (!reply) return;
              set(state);
              const ask = F.academyDesk(state).bids[x.kid.id];
              say(reply === "SIM" ? t("academy.reply.SIM", { nick: x.kid.nick, value: moneyK(cashK) })
                : reply === "CONTRA" ? t(ask?.wish ? `academy.reply.CONTRA.${ask.wish}` : "academy.reply.CONTRA", { club: x.club.name, value: moneyK(x.askK), full: moneyK(F.priceWith(x, undefined)), pct: F.WISH_PCT })
                  : t("academy.reply.NAO", { club: x.club.name }));
              if (reply === "SIM") bid("");
            }} />
        ))}
      </ul>
      {!list.length && <p className="fm-note">{t("mkt.none")}</p>}
      {list.length > pages * PAGE && <button type="button" className="fm-choice" onClick={more}>{t("market.mostrarMais")}</button>}
    </div>
  );
}

function Target({ s, x, open, toggle, offer }: { s: F.FmCareerState; x: F.AcademyTarget; open: boolean; toggle: () => void; offer: (cashK: number, wish?: F.AcademyWish) => void }) {
  const { t } = useI18n(),
    { kid, club } = x,
    worth = F.kidValueK(kid),
    known = F.academyDesk(s).bids[kid.id],
    [cash, setCash] = useState<number>(),
    [wish, setWish] = useState<F.AcademyWish | "">(""),
    value = cash ?? known?.askK ?? Math.round(worth * 1.2),
    blocker = F.bidBlocker(s, kid.id),
    poor = value > F.getUserClub(s).balanceK;
  return (
    <li data-open={open || undefined}>
      <Portrait nick={kid.nick} playerId={kid.id} displayClubId={club.id} clubs={s.clubs} size="sm" />
      <span>
        <b>{kid.nick}</b>
        <small>{td(ROLE[kid.role])} · {t("chegada.idade", { age: kid.age })} · {academyInfo(club).name}</small>
      </span>
      <p className="ac-worth"><b className="ac-num">{kid.overall}</b> <small>→ {x.ceiling[0]}–{x.ceiling[1]}</small><small>{t("academy.worth", { value: moneyK(worth) })}</small></p>
      <div className="ac-acts">
        <button type="button" className="fm-choice" aria-expanded={open} disabled={!!blocker} onClick={toggle}>{t("academy.bid")}</button>
        {blocker && blocker !== "CLOSED" && <small>{blockLine(s, blocker)}</small>}
      </div>
      {open && !blocker && (
        <form className="ac-bid" onSubmit={(e) => { e.preventDefault(); offer(value, wish || undefined); }}>
          <label><span>{t("academy.bid.cash")}</span><input type="number" min={1} step={1} value={value} onChange={(e) => setCash(Math.max(0, Number(e.target.value)))} /></label>
          <label><span>{t("academy.bid.wish")}</span>
            <select value={wish} onChange={(e) => setWish(e.target.value as F.AcademyWish | "")}>
              <option value="">{t("academy.wish.none")}</option>
              <option value="PCT">{t("academy.wish.PCT", { pct: F.WISH_PCT })}</option>
              <option value="FIRST">{t("academy.wish.FIRST")}</option>
            </select>
          </label>
          <button type="submit" className="fm-cta" disabled={poor || !value}>{t("academy.bid.send", { value: moneyK(value) })}</button>
          {poor && <small>{t("academy.block.CASH")}</small>}
        </form>
      )}
    </li>
  );
}

/** Olheiros por região: trazem nomes que não estão em academy nenhum. */
function Scouts({ s, set }: Props) {
  const { t } = useI18n(),
    cash = F.getUserClub(s).balanceK,
    full = !F.academyRoom(s);
  return (
    <div className="mkt-block">
      <h2>{t("academy.scouts")} <small>{t("market.missaoDeOlheiroK", { scoutingCostK: moneyK(F.SCOUTING_COST_K) })}</small></h2>
      <p className="fm-note">{full ? t("academy.block.FULL") : t("market.missaoTraz", F.missionPlan(s))}</p>
      <div className="fm-choices">
        {REGIONS.map((r) => {
          const mission = s.scoutingMissions.find((m) => m.region === r),
            next = F.launchScoutingMission(s, r);
          return (
            <button key={r} type="button" className="fm-choice" disabled={next === s} onClick={() => set(next)}>
              <b>{r}</b> {mission ? t("market.voltaEmSem", { weeksLeft: mission.weeksLeft }) : next !== s ? t("market.enviarOlheiro") : full ? t("academy.block.FULL") : cash < F.SCOUTING_COST_K ? t("market.semCaixa") : s.scoutingMissions.length ? t("market.olheirosOcupados") : t("market.jaMapeada")}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Revelação do mês, taças e o mundial. */
function Circuit({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    world = F.academyWorld(s),
    { region } = F.getUserClub(s),
    [star] = world.stars,
    titles = world.titles.filter((x) => !x.region || x.region === region).slice(0, 6),
    nameOf = (id: string) => { const c = clubOf(s, id); return c ? academyInfo(c).name : "—"; };
  if (!star && !titles.length && !world.cup) return null;
  return (
    <div className="mkt-pair">
      {star && (
        <div className="mkt-block">
          <h2>{t("academy.star")} <small>{star.region}</small></h2>
          <div className="ac-next">
            <Portrait nick={star.nick} playerId={star.id} displayClubId={star.clubId} clubs={s.clubs} size="sm" />
            <span><b>{star.nick}</b><small>{nameOf(star.clubId)}</small></span>
            <p><strong>{star.overall}</strong></p>
          </div>
        </div>
      )}
      {world.cup && (
        <div className="mkt-block">
          <h2>{t("academy.stage.MUNDIAL")}</h2>
          <ul className="ac-games">
            {world.cup.ties.length ? [...world.cup.ties].reverse().map((x, i) => <li key={i}><b>{x.sa}–{x.sb}</b><span>{nameOf(x.a)} × {nameOf(x.b)}</span></li>)
              : world.cup.teams.map((id) => <li key={id}><span>{nameOf(id)}</span></li>)}
          </ul>
        </div>
      )}
      {titles.length > 0 && (
        <div className="mkt-block">
          <h2>{t("academy.titles")}</h2>
          <ul className="ac-games">
            {titles.map((x, i) => (
              <li key={i} data-won={x.clubId === s.userClubId || undefined}>
                <span>{nameOf(x.clubId)}</span>
                <small>{x.split === 3 ? t("academy.stage.MUNDIAL") : t("academy.split", { n: x.split })} · {t("academy.season", { n: x.season })}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
