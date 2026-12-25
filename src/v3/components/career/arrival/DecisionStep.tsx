// Etapa 3, a decisão: a chance no próximo jogo, o que as respostas mudam e o time contra cada rival do campeonato.
import type { CSSProperties } from "react";
import { td, useI18n } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import NumberShift from "../../motion/NumberShift";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { withUnit } from "../deal/dealText";
import { Effect } from "../deal/Effect";
import { arrivalHref, fmHref } from "../fmRoutes";
import { clubOf, signed } from "../fmText";
import { weekOf } from "../fmWeek";
import { moneyRange } from "../market/marketText";
import { ROLE } from "../roles";
import { answersFor, buyersText, glued, nextMatch } from "./arrivalText";

const pct = (chance: number) => Math.round(chance * 100);

/** Um rival por coluna, do mais fácil ao mais difícil. A linha marca o jogo igual, e a cor, só o próximo. */
function Field({ s, odds }: { s: F.FmCareerState; odds: F.EventOdds }) {
  const { t } = useI18n(),
    { rivals } = odds,
    wins = rivals.filter((x) => x.chance >= 0.5).length;
  return (
    <div className="arr-field">
      <h2>{wins ? t("chegada.favorito", { wins, total: rivals.length }) : t("chegada.azarao", { total: rivals.length })}</h2>
      <p>{t("chegada.campo", { event: td(odds.name) })}</p>
      <ol style={{ "--n": rivals.length } as CSSProperties}>
        {rivals.map(({ clubId, chance, next }) => (
          <li key={clubId} data-next={next || undefined} style={{ "--p": chance } as CSSProperties}>
            <a href={fmHref("hltv", "time", clubId)} aria-label={`${clubOf(s, clubId)?.name}, ${pct(chance)}%`}>
              <Logo id={clubId} clubs={s.clubs} />
              <span className="arr-col" />
              <span>{clubOf(s, clubId)?.tag}</span>
              <b>{pct(chance)}<small>%</small></b>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function DecisionStep({ s, calls, preview: { keep, close, sales, hunts, chance } }: { s: F.FmCareerState; calls: F.SquadCalls; preview: F.CallsPreview }) {
  const { t } = useI18n(),
    match = nextMatch(s),
    week = weekOf(keep.until),
    nothing = !keep.ids.length && !close && !sales.length && !hunts.length;
  return (
    <div className="arr-plan" data-alone={!match || undefined}>
      <div className="arr-now">
        <h1 data-fm-focus tabIndex={-1}>{match ? match.line : t("chegada.decisao")}</h1>
        {match && chance && (
          <p className="arr-chance">
            <span>{t("chegada.chance", { club: match.rival.name })}</span>
            <NumberShift key={pct(chance[1])} from={pct(chance[0])} value={pct(chance[1])} format={(n) => `${n}%`} formatDiff={withUnit} cause={t("chegada.comIsso")} />
          </p>
        )}
        <ul className="arr-faces">
          {F.getUserClub(s).players.filter((p) => p.isStarter || calls[p.id] !== "FICA").map((p) => {
            const call = answersFor(s, p).find((x) => x.call === calls[p.id])?.label ?? "";
            return (
              <li key={p.id} data-call={calls[p.id] === "FICA" ? undefined : calls[p.id]}>
                <a href={arrivalHref("elenco")} aria-label={t("chegada.mudar", { nick: p.nick, call })}>
                  <Portrait nick={p.nick} playerId={p.id} displayClubId={p.clubId} clubs={s.clubs} size="sm" />
                  <b>{p.nick}</b>
                  <span>{call}</span>
                </a>
              </li>
            );
          })}
        </ul>
        {nothing ? <p>{t("chegada.nadaMuda")}</p> : (
          <ul className="deal-effects">
            {keep.ids.length > 0 && <Effect label={t("career.moral")} value={signed(keep.morale)} tone="up" note={t("chegada.notaFica", { week })} />}
            {close && (
              <>
                <Effect label={t("career.quimica")} value={signed(close.chemistry)} tone="up" note={t("chegada.notaFecha")} />
                <Effect label={t("mesa.close.board")} value={signed(close.board)} tone="up" note={t("chegada.notaConselho")} />
              </>
            )}
            {sales.map(({ player, morale, clubs, lowK, highK }) => (
              <Effect key={player.id} label={t("chegada.venda")} value={`${player.nick}: ${glued(moneyRange([lowK, highK]))}`} note={[morale && t("mesa.close.morale", { value: signed(morale) }), buyersText(clubs)].filter(Boolean).join(" · ")} />
            ))}
            {hunts.map(({ player, names, best }) => (
              <Effect key={player.id} label={td(ROLE[player.role])} value={t("mkt.count", { count: names })}
                note={best && <a href={fmHref("mercado", best.player.id)}>{t("chegada.melhor", { nick: best.player.nick })}</a>} />
            ))}
          </ul>
        )}
      </div>
      {match && <Field s={s} odds={match.odds} />}
    </div>
  );
}
