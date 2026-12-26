// Quem olha para o atleta: as propostas na mesa, a reputação dele e cada clube numa linha, com o que o nível inteiro pede dito uma vez.
import { useState } from "react";
import * as S from "../../engine/solo/soloCareer";
import { formatCurrency, formatDecimal, formatPercent, td, useI18n } from "../../i18n";
import Fill from "../motion/Fill";
import { SOLO_PORTAL } from "../clubHref";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import SoloReceipts, { SoloAnswer, SoloEffects } from "./SoloReceipts";
import { oddsText, offerLine, roleText, salaryText } from "./soloText";
import type { SoloPanel } from "./SoloWeek";
import "./solo.css";

const ANSWER = { ACEITAR: "solo.aceitar", NEGOCIAR: "solo.negociar", RECUSAR: "solo.recusar" } as const;
const HAGGLED: S.SoloReceipt["kind"][] = ["NEGOCIOU_MELHOR", "NEGOCIOU_IGUAL"],
  CLOSED: S.SoloReceipt["kind"][] = ["NEGOCIOU_PERDEU", "RECUSOU", "ASSINOU", "RENOVOU"];

/** As três saídas de pedir mais, com a chance que o motor usa. */
function OfferOdds({ s, offer }: { s: S.SoloCareerState; offer: S.SoloOffer }) {
  const { t } = useI18n();
  const deal = S.getSoloNegotiation(s, offer),
    outcomes = [
      ["better", t("solo.odds.better", { salary: salaryText(deal.salaryK), bonus: formatCurrency(deal.signingBonus), role: roleText(deal.rolePromise) })],
      ["same", t("solo.odds.same")],
      ["lose", t("solo.odds.lose")],
    ] as const;
  return (
    <div className="offer-odds">
      <h3>{t("solo.odds.title")}</h3>
      <div aria-hidden="true">
        {outcomes.map(([key]) => <i key={key} data-odds={key} style={{ flexGrow: deal[key] }} />)}
      </div>
      <ul>
        {outcomes.map(([key, text]) => (
          <li key={key} data-odds={key}>
            <b>{oddsText(deal[key])}</b> {text}
          </li>
        ))}
      </ul>
      <p>{t("solo.odds.why", { hype: deal.because.hype, rating: formatDecimal(deal.because.rating, 2), rivals: deal.because.rivals })}</p>
    </div>
  );
}
/** O que assinar faz com o Major que está na mesa. */
export function MajorMove({ s, clubId }: { s: S.SoloCareerState; clubId: string }) {
  const { t } = useI18n();
  const major = S.getSoloMajorMove(s, clubId);
  return major && <p className={major.move.startsWith("PERDE") ? "solo-warn" : ""}>{t(`solo.major.${major.move}`, { name: major.name })}</p>;
}

/** Os clubes de um nível. O que todos eles pedem fica no título; na linha, só o que muda de um para o outro. */
function Tier({ list, next }: { list: S.ScoutRadarEntry[]; next: boolean }) {
  const { t } = useI18n();
  const [{ tier, mapsLeft }] = list;
  return (
    <section className="solo-tier" data-next={next || undefined}>
      <h2>Tier {tier} <small>{!mapsLeft ? t("solo.rd.seen") : t(tier === 3 ? mapsLeft === 1 ? "solo.rd.mapsOne" : "solo.rd.maps" : mapsLeft === 1 ? "solo.rd.officialOne" : "solo.rd.official", { n: mapsLeft })}</small></h2>
      <ul>
        {list.map((r) => (
          <li key={r.clubId} data-ready={r.status === "PRONTO" || r.status === "PROPOSTA" || undefined}>
            <Logo id={r.clubId} />
            <strong><ClubLink id={r.clubId} base={SOLO_PORTAL} row>{r.clubName}</ClubLink></strong>
            <small>#{r.vrsRank} · {r.region}</small>
            <Fill value={r.interestPct} label={t("solo.wk.closest", { name: r.clubName, pct: formatPercent(r.interestPct / 100) })} />
            <b>{formatPercent(r.interestPct / 100)}</b>
            {(r.gap > 0 || r.status === "PROPOSTA") && <span>{r.gap && r.status !== "PROPOSTA" ? t("solo.rd.gap", { value: formatDecimal(r.gap, 1) }) : t("solo.propostaNaMesa")}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function SoloRadar({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const radar = S.getScoutRadar(s),
    rep = S.getSoloReputationParts(s),
    // O próximo degrau de verdade vem na frente: a base do circuito para quem ainda não assinou, o nível de cima para quem já joga.
    goal = Math.max(1, S.getSoloSquadStatus(s) === "ACADEMIA" || !s.contract ? 3 : (S.getSoloClub(s)?.tier ?? 3) - 1),
    tiers = [...new Set(radar.map((r) => r.tier))].sort((a, b) => Number(b === goal) - Number(a === goal) || b - a),
    wait = radar[0]?.wait ?? 0,
    talks = (s.receipts ?? []).filter((r) => HAGGLED.includes(r.kind) || CLOSED.includes(r.kind)),
    // A proposta que sai da mesa deixa a resposta no lugar dela: nada some nem sobe embaixo do cursor.
    [atOpen] = useState(s.offers),
    cards = [...atOpen, ...s.offers.filter((o) => !atOpen.some((x) => x.id === o.id))].flatMap((old) => {
      const offer = s.offers.find((o) => o.id === old.id),
        answer = talks.find((r) => r.name === old.clubName && (offer ? offer.negotiated && HAGGLED.includes(r.kind) : CLOSED.includes(r.kind) && S.soloAbsWeek(r) === S.soloAbsWeek(s)));
      return offer || answer ? [{ o: offer ?? old, open: !!offer, answer }] : [];
    });
  return (
    <>
      <h1>{t("solo.radarDeOlheiros")}</h1>
      {s.offers.length > 1 && <p>{t("solo.offer.dropsOthers")}</p>}
      {cards.map(({ o, open, answer }) => !open ? (
        <section className="mine" key={o.id}>
          <h2>
            <span>
              <Logo id={o.clubId} /> <ClubLink id={o.clubId} base={SOLO_PORTAL}>{o.clubName}</ClubLink>
            </span>
          </h2>
          <SoloAnswer s={s} r={answer!} lead />
        </section>
      ) : (
        <section className="mine" key={o.id}>
          <h2>
            <span>
              <Logo id={o.clubId} /> <ClubLink id={o.clubId} base={SOLO_PORTAL}>{o.clubName}</ClubLink>
            </span>
          </h2>
          <p>{offerLine(s, o)}</p>
          <p className="solo-deal">{t("solo.kMesMeses", { salaryK: salaryText(o.salaryK), monthsLeft: o.monthsLeft, rolePromise: roleText(o.rolePromise) })}</p>
          <p>
            {td(S.soloOfferPitch(o))}
            {o.signingBonus > 0 && (" " + t("solo.luvasDe", { signingBonus: formatCurrency(o.signingBonus) }))}
          </p>
          {!s.liveMatch && (
            <p>
              {t("solo.offer.onSign")} <SoloEffects rows={S.previewSoloSigning(s, o.id)} />
            </p>
          )}
          <MajorMove s={s} clubId={o.clubId} />
          {answer ? <SoloAnswer s={s} r={answer} /> : !s.liveMatch && !o.negotiated && <OfferOdds s={s} offer={o} />}
          <div className="flex">
            {(["ACEITAR", "NEGOCIAR", "RECUSAR"] as const).map((k) => (
              <button
                key={k}
                className={k === "ACEITAR" ? "action" : ""}
                disabled={!!s.liveMatch || (k === "NEGOCIAR" && o.negotiated)}
                onClick={() => set(S.respondSoloOffer(s, o.id, k))}
              >
                {k === "NEGOCIAR" && o.negotiated ? t("solo.jaNegociada") : t(ANSWER[k])}
              </button>
            ))}
          </div>
          {s.liveMatch && <p>{t("solo.termineAPartidaAbertaParaResponder")}</p>}
        </section>
      ))}
      <SoloReceipts s={s} list={talks.filter((r) => !cards.some((c) => c.answer === r))} />
      <section className="solo-rep">
        <h2>{t("solo.rd.reputation")} <b>{formatDecimal(rep.total, 1)}</b></h2>
        <dl>
          {([["OVR", rep.overall], [t("solo.rd.rating"), rep.rating], [t("solo.hype"), rep.hype], [s.contract ? t("solo.rd.club") : "ELO", rep.stage]] as const).map(([name, value], i) => (
            <div key={name} data-bad={(i > 0 && value < 0) || undefined}>
              <dt>{name}</dt>
              <dd>{i > 0 && value > 0 && "+"}{value < 0 ? "−" : ""}{formatDecimal(Math.abs(value), i ? 1 : 0)}</dd>
            </div>
          ))}
        </dl>
        <p>{wait ? t(wait === 1 ? "solo.rd.waitOne" : "solo.rd.wait", { n: wait }) : t("solo.com100DeInteresseENada")}</p>
      </section>
      {tiers.map((tier) => <Tier key={tier} list={radar.filter((r) => r.tier === tier)} next={tier === goal} />)}
    </>
  );
}
