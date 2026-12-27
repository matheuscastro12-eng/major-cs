// A sede do clube: para onde dá para ir, a vida de hoje ao lado da de lá, quem vai bem na mudança e o preço, tudo antes de assinar.
import { useState } from "react";
import * as F from "../../../engine/career/fmCareer";
import { formatNumber, td, useI18n } from "../../../i18n";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { usePress } from "../deal/press";
import { signed } from "../fmText";
import { decimal, weekOf } from "../fmWeek";
import { baseHref, blockLine, countryOf, money, placeName, WHY } from "./baseText";
import "./base.css";

type Props = { s: F.FmCareerState; set: (n: F.FmCareerState) => void; place: string };

export default function BaseScreen({ s, set, place }: Props) {
  const { t } = useI18n(),
    base = F.baseOf(s),
    places = F.placesFor(s),
    chosen = places.find((p) => p === place) ?? places[0],
    plan = F.movePlan(s, chosen),
    left = F.getUserClub(s).players.filter((p) => base.adapting?.[p.id]);
  return (
    <div className="bs">
      <h1 data-fm-focus tabIndex={-1}>{t("sede.title")}</h1>
      <p className="fm-lede">
        <b>{base.city === "HOME" ? t("sede.nowHome", { country: placeName(s, "HOME") }) : t("sede.nowAway", { city: placeName(s, base.city), rent: money(F.rentK(s)) })}</b>{" "}
        {t("sede.lede")}
      </p>
      {base.move && <p className="bs-moving" role="status">{base.move.city === "HOME" ? t("sede.movingHome", { week: weekOf(base.move.arrives) }) : t("sede.moving", { city: placeName(s, base.move.city), week: weekOf(base.move.arrives) })}</p>}
      {left.length > 0 && (
        <section className="bs-left">
          <h2>{t("sede.adapting")}</h2>
          <p>{t("sede.adaptCost", { morale: formatNumber(-F.HOMESICK.morale), burnout: decimal(F.HOMESICK.burnout, 1) })}</p>
          <ul className="bs-people">
            {left.map((p) => (
              <li key={p.id}>
                <Portrait nick={p.nick} playerId={p.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
                <span><b>{p.nick}</b></span>
                <strong>{t("sede.weeks", { weeks: base.adapting![p.id] })}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2>{t("sede.where")}</h2>
      <nav className="bs-places" aria-label={t("sede.where")}>
        {places.map((p) => {
          const city = F.cityOffer(p);
          return (
            <a key={p} href={baseHref(p)} aria-current={p === chosen ? "true" : undefined} data-home={!city || undefined}>
              {city ? <img src={`/art/arena/${city.venue}.webp`} alt="" loading="lazy" /> : <i aria-hidden="true"><Logo id={s.userClubId} clubs={s.clubs} /></i>}
              <b>{city ? placeName(s, p) : t("sede.back")}</b>
              <small title={countryOf(s, p)}>{countryOf(s, p)}</small>
              <span>{money(F.moveCostK(s, p))}</span>
            </a>
          );
        })}
      </nav>
      <Move key={chosen} s={s} set={set} plan={plan} />
    </div>
  );
}

function Move({ s, set, plan }: { s: F.FmCareerState; set: Props["set"]; plan: F.MovePlan }) {
  const { t } = useI18n(),
    [asking, ask] = useState(false),
    // A pergunta nasce em cima do comando que a abriu: o segundo clique de um duplo não paga a mudança.
    press = usePress(String(asking)),
    { place, now, there, block, costK } = plan,
    home = place === "HOME",
    city = placeName(s, place),
    away = plan.gate < 100,
    burden = { morale: signed(F.HOMESICK.morale), burnout: `+${decimal(F.HOMESICK.burnout, 1)}` },
    slow = plan.movers.some((m) => m.weeks > 0),
    // Entre a chegada e o patrocinador novo, a conta é outra: a tela mostra as duas.
    gap = there.sponsorK[0] !== there.sponsorK[1];
  function sign() {
    const next = F.requestMove(s, place);
    ask(false);
    if (next !== s) set(next);
  }
  return (
    <section className="bs-move" aria-labelledby="bs-city">
      <div className="bs-head">
        <div>
          <h2 id="bs-city">{home ? t("sede.back") : city}</h2>
          <p>{t(WHY[place])}</p>
        </div>
        <div className="bs-sign">
          {asking && !block ? (
            <>
              <p role="alert">{t("sede.sure", { cost: money(costK), left: money(F.getUserClub(s).balanceK - costK), week: weekOf(F.absWeek(s) + plan.weeks) })}</p>
              <div className="fm-actions">
                <button type="button" className="fm-outline" autoFocus onClick={() => ask(false)}>{t("sede.no")}</button>
                <button type="button" className="fm-cta" {...press(sign)}>{t("sede.yes")}</button>
              </div>
            </>
          ) : (
            <>
              <p><strong>{t("sede.price", { cost: money(costK) })}</strong> {t("sede.wait", { weeks: plan.weeks })}</p>
              <button type="button" className="fm-cta" disabled={!!block} aria-describedby={block ? "bs-block" : undefined} onClick={() => ask(true)}>{home ? t("sede.back") : t("sede.sign", { city })}</button>
              {block && <p id="bs-block" className="bs-block">{blockLine(s, block)}</p>}
            </>
          )}
        </div>
      </div>
      <div className="bs-cols">
        <div>
          <table className="bs-life">
            <thead><tr><td /><th scope="col">{t("sede.col.now")}</th><th scope="col">{t("sede.col.there")}</th></tr></thead>
            <tbody>
              <Row label={t("sede.row.net")} now={now.netK[0]} there={there.netK[0]} text={money} note={gap ? t("sede.note.later", { weeks: F.SPONSOR_GAP.weeks, value: money(there.netK[1]) }) : undefined} />
              <Row label={t("sede.row.rent")} now={now.rentK} there={there.rentK} text={money} worse />
              <Row label={t("sede.row.sponsor")} now={now.sponsorK[0]} there={there.sponsorK[0]} text={money} note={gap ? t("sede.note.later", { weeks: F.SPONSOR_GAP.weeks, value: money(there.sponsorK[1]) }) : undefined} />
              <Row label={t("sede.row.fans")} now={now.fansK} there={there.fansK} text={money} note={away ? t("sede.note.gate", { pct: plan.gate }) : undefined} />
              <Row label={t("sede.row.growth")} now={now.growth} there={there.growth} text={(n) => `+${decimal(n, 1)}`} note={t("sede.note.growth")} />
              <Row label={t("sede.row.hours")} now={now.hours} there={there.hours} text={formatNumber} worse />
            </tbody>
          </table>
          <div className="bs-events">
            <Events title={t("sede.gains")} list={plan.gains} />
            <Events title={t("sede.losses")} list={plan.losses} />
          </div>
          <p className="bs-note">{t("sede.same")}</p>
        </div>
        <div>
          <h3>{t("sede.who")}</h3>
          <p className="bs-note">{slow && t("sede.whoCost", burden)} {(plan.chemistry !== 0 || plan.fans !== 0) && t("sede.toll", { chemistry: signed(plan.chemistry), fans: signed(plan.fans) })}</p>
          <ul className="bs-people">
            {plan.movers.map((m) => (
              <li key={m.id} data-refuses={m.refuses || undefined}>
                <Portrait nick={m.nick} playerId={m.id} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
                <span><b>{m.nick}</b><small>{m.why.map((w) => t(`sede.reason.${w}`)).join(" · ")}</small>{m.refuses && <em>{t("sede.refuses")}</em>}</span>
                <strong>{m.weeks ? t("sede.weeks", { weeks: m.weeks }) : t("sede.zero")}</strong>
              </li>
            ))}
          </ul>
          <dl className="bs-asks">
            {home ? <Ask q={t("sede.ask.next")} a={t("sede.say.next", { wait: F.MOVE_WAIT })} /> : <Ask q={t("sede.ask.back")} a={t("sede.say.back", { wait: F.MOVE_WAIT, cost: money(F.moveCostK(s, "HOME")) })} />}
            <Ask q={t("sede.ask.spot")} a={plan.dropped ? t("sede.say.spotDrop", { count: plan.dropped }) : t("sede.say.spot")} />
            {plan.movers.some((m) => m.refuses) && <Ask q={t("sede.ask.refuse")} a={t("sede.say.refuse")} />}
            <Ask q={t("sede.ask.base")} a={t(home ? "sede.say.baseHome" : "sede.say.base")} />
            {plan.bootcamp && <Ask q={t("sede.ask.camp")} a={t("sede.say.camp")} />}
          </dl>
        </div>
      </div>
    </section>
  );
}

/** Um número de hoje ao lado do de lá. `worse` = subir é ruim. */
function Row({ label, now, there, text, note, worse }: { label: string; now: number; there: number; text: (n: number) => string; note?: string; worse?: boolean }) {
  const tone = Math.sign(there - now) * (worse ? -1 : 1);
  return (
    <tr>
      <th scope="row">{label}{note && <small>{note}</small>}</th>
      <td>{text(now)}</td>
      <td data-tone={tone > 0 ? "up" : tone < 0 ? "down" : undefined}>{text(there)}</td>
    </tr>
  );
}

function Events({ title, list }: { title: string; list: F.CircuitChange[] }) {
  const { t } = useI18n();
  return (
    <div>
      <h3>{title}</h3>
      {list.length ? (
        <ul>{list.map((x) => <li key={x.name} data-shut={!x.open || undefined}><b>{td(x.name)}</b><small>{t(x.open ? "sede.open" : "sede.shut", { count: x.weeks })}</small></li>)}</ul>
      ) : <p className="bs-note">{t("sede.none")}</p>}
    </div>
  );
}

const Ask = ({ q, a }: { q: string; a: string }) => <div><dt>{q}</dt><dd>{a}</dd></div>;
