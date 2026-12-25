import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { ageText } from "../../../data/realTeams";
import type { RealPlayer } from "../../../data/realTeams";
import NumberShift from "../../motion/NumberShift";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { fmHref } from "../fmRoutes";
import { clubOf, dayFull } from "../fmText";
import { decimal, moneyK } from "../fmWeek";
import { ROLE } from "../roles";
import type { Receipt } from "./Closing";
import { ppText } from "./dealText";

/** Cada nome assina do seu jeito: a letra decide a altura e a largura do traço. */
function scribble(name: string): string {
  const letters = [...name].slice(0, 9).map((ch) => ch.charCodeAt(0));
  let x = 8,
    d = `M8 40`;
  letters.forEach((code, i) => {
    const w = 11 + (code % 6) * 1.6,
      up = i === 0 ? 34 : 9 + (code % 5) * 3.4,
      dip = 2 + (code % 4);
    d += ` c${w * 0.1} ${-up * 0.9} ${w * 1.05} ${-up * 1.25} ${w * 0.62} ${-up * 0.2} s${-w * 0.35} ${up * 0.42} ${w * 0.38} ${dip - 2}`;
    x += w;
  });
  return `${d} q18 -6 34 -9 M${x + 26} 49 q${-(x + 10) / 2} -7 ${-(x + 6)} 3`;
}

/** Clique ou tecla termina a apresentação. O que já foi assinado não espera por ela. */
function useSkip(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    const end = () => ref.current?.getAnimations({ subtree: true }).forEach((a) => a.finish());
    addEventListener("pointerdown", end);
    addEventListener("keydown", end);
    return () => {
      removeEventListener("pointerdown", end);
      removeEventListener("keydown", end);
    };
  }, [ref, on]);
}

function Hero({ s, player, clubId, kicker, meta, children }: { s: F.FmCareerState; player: RealPlayer; clubId: string; kicker: string; meta: string; children?: ReactNode }) {
  const club = clubOf(s, clubId);
  return (
    <div className="deal-hero">
      <span className="deal-slash" aria-hidden="true" />
      <div className="deal-hero-photo">
        <Portrait nick={player.nick} playerId={player.id} displayClubId={clubId} size="lg" clubs={s.clubs} />
      </div>
      <div className="deal-hero-name">
        <p>{club && <span className="fm-crest"><Logo id={club.id} clubs={s.clubs} /></span>} {kicker}</p>
        <h2 tabIndex={-1} data-fm-focus>{player.nick}</h2>
        <p>{meta}</p>
        {children}
      </div>
    </div>
  );
}

/** A apresentação de quem assinou, com o previsto ao lado do que veio. Reaberta depois, mostra o que ele rendeu. */
export function Welcome({ s, table, player, fresh, receipt }: { s: F.FmCareerState; table: F.NegotiationTable; player: RealPlayer; fresh: boolean; receipt: Receipt | null }) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  useSkip(root, fresh);
  const user = F.getUserClub(s),
    renewal = table.kind === "RENOVACAO",
    loan = table.kind === "EMPRESTIMO",
    arrival = F.getDepth(s).arrivals.find((a) => a.id === `chegada-${table.id}`),
    { fixture } = F.getDayContext(s),
    rival = fixture && !F.hasPlayedThisWeek(s) ? clubOf(s, fixture.opponentId) : undefined,
    impact = receipt?.impact,
    [low, high] = receipt?.range ?? [0, 0];
  return (
    <div className="deal-welcome" ref={root} data-fresh={fresh || undefined}>
      <Hero
        s={s}
        player={player}
        clubId={user.id}
        kicker={t(renewal ? "mesa.signed.renewal" : loan ? "mesa.signed.loan" : "mesa.signed.new", { club: user.name })}
        meta={`${t("solo.anos", { role: td(ROLE[player.role]), age: ageText(player) })} · ${loan ? t("mesa.paper.weeks", { n: player.loan?.weeksLeft ?? F.LOAN_WEEKS }) : t("mesa.piece.months", { value: table.player.months })}`}
      >
        <span className="deal-ink" role="img" aria-label={t("mesa.signature", { nick: player.nick })}>
          <svg viewBox="0 0 190 56"><path d={scribble(player.nick)} /></svg>
        </span>
      </Hero>
      <ul className="deal-receipt">
        {!renewal && (
          <li>
            <span>{t("mesa.signed.debut")}</span>
            <b>{player.isStarter ? (rival ? t("mesa.signed.against", { day: dayFull(F.MATCH_DAY), club: rival.name }) : t("mesa.signed.next")) : t("mesa.close.bench")}</b>
          </li>
        )}
        {receipt?.starter && (
          <li data-tone={impact!.fieldPp > 0 ? "up" : impact!.fieldPp < 0 ? "down" : undefined}>
            <span>{t("mesa.close.field")}</span>
            <b>{ppText(impact!.fieldPp)}</b>
            {low !== high && <small>{t("mesa.signed.scoutSaid", { low: ppText(low), high: ppText(high) })}</small>}
          </li>
        )}
        {impact && (
          <>
            <li>
              <span>{t("mesa.close.payroll")}</span>
              <b><NumberShift value={impact.payrollK[1]} from={impact.payrollK[0]} format={moneyK} good="none" digits={1} place="below" /></b>
            </li>
            <li>
              <span>{t("career.quimica")}</span>
              <b><NumberShift value={s.chemistry} from={s.chemistry - impact.chemistry} place="below" /></b>
            </li>
          </>
        )}
        {arrival && arrival.since.total > 0 && (
          <li>
            <span>{t("mesa.since")}</span>
            <b>{t("mesa.since.record", { won: arrival.since.won, total: arrival.since.total })}</b>
            <small>{t("mesa.since.rating", { rating: decimal(arrival.since.ratingSum / arrival.since.total, 2) })}</small>
          </li>
        )}
      </ul>
      <div className="fm-choices">
        <a className="action" href={fmHref("elenco", player.id)}>{t("mesa.seeSquad")}</a>
        <a className="fm-goto" href={fmHref("mercado")}>{t("mesa.backToMarket")}</a>
      </div>
    </div>
  );
}

/** Quem saiu, com a camisa nova e o dinheiro na conta. */
export function Farewell({ s, table, player, fresh }: { s: F.FmCareerState; table: F.NegotiationTable; player: RealPlayer; fresh: boolean }) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  useSkip(root, fresh);
  const { cashK, laterK, sellOnPct } = table.club,
    balanceK = F.getUserClub(s).balanceK;
  return (
    <div className="deal-welcome" ref={root} data-fresh={fresh || undefined} data-out>
      <Hero s={s} player={player} clubId={table.clubId} kicker={t("mesa.gone", { club: table.clubName })} meta={t("solo.anos", { role: td(ROLE[player.role]), age: ageText(player) })} />
      <ul className="deal-receipt">
        <li data-tone="up">
          <span>{t("career.caixa")}</span>
          <b>{fresh ? <NumberShift value={balanceK} from={balanceK - cashK} format={moneyK} place="below" /> : moneyK(cashK)}</b>
        </li>
        {laterK > 0 && <li><span>{t("mesa.lever.laterK")}</span><b>{t("mesa.paper.thrice", { value: moneyK(Math.floor(laterK / 3)) })}</b></li>}
        {sellOnPct > 0 && <li><span>{t("mesa.lever.sellOnPct")}</span><b>{sellOnPct}%</b></li>}
      </ul>
      <div className="fm-choices">
        <a className="action" href={fmHref("mercado")}>{t("mesa.findNext")}</a>
        <a className="fm-goto" href={fmHref("elenco")}>{t("mesa.seeSquad")}</a>
      </div>
    </div>
  );
}
