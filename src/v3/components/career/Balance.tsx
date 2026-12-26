// O balanço no alto da página: a semana que fechou e o ano que acabou. O desenho é o do recibo do preparo.
import * as F from "../../engine/career/fmCareer";
import type { FmHonour, FmLevelChange } from "../../engine/career/types";
import { td, useI18n } from "../../i18n";
import { fmHref } from "./fmRoutes";
import { placeText, signed } from "./fmText";
import { moneyK } from "./fmWeek";
import { MoraleWeek } from "./MoraleWeek";
import { campaignSpotLines, cash } from "./spotText";
import "./advance.css";
import "./prep.css";

/** Linhas à vista: o resto fica recolhido. */
const TOP = 3;
/** Entradas do caixa que cabem no balanço, da maior à menor. */
const MONEY_ROWS = 5;

/** "Séries: 3 de 3 · +45 no VRS · US$ 25 mil": a campanha inteira, e não só o último jogo. */
export function CampaignLine({ c }: { c: F.FmCampaign }) {
  const { t } = useI18n();
  const paid = c.prizeK + c.stickersK;
  return <>{[t("week.campaign", { won: c.wins, total: c.series }), t("fm.overview.vrs", { delta: signed(c.vrs) }), paid ? cash(paid) : ""].filter(Boolean).join(" · ")}</>;
}

/** A semana: os campeonatos, com o título primeiro, e o que mexeu no caixa. */
export function WeekBalance({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n();
  const { income, spentK } = F.weekMoney(s),
    rows = [...income].sort((a, b) => b.amountK - a.amountK).slice(0, MONEY_ROWS);
  return (
    <section className="prep prep-fired week-balance">
      <h3>{t("week.campaigns")}</h3>
      <ul className="prep-list">
        {F.weekCampaigns(s).map((c) => (
          <li key={c.id} data-verdict={F.isTitle(c) ? "WORKED" : undefined}>
            <b>{c.place ? placeText(c.place) : `${c.wins}–${c.series - c.wins}`}</b>
            <span>
              <strong>{td(c.name)}</strong>
              <small><CampaignLine c={c} /></small>
              {campaignSpotLines(s, c.id).map((x) => <small key={x.text}>{x.text}</small>)}
            </span>
            <em>{t(F.isTitle(c) ? "fm.status.champion" : c.place?.[1] === 2 ? "fm.status.runnerUp" : c.place ? "fm.status.eliminated" : "fm.status.qualified")}</em>
          </li>
        ))}
      </ul>
      {(rows.length > 0 || spentK < 0) && (
        <>
          <h3>{t("week.money")}</h3>
          <dl className="fm-facts">
            {rows.map((l) => (
              <div key={l.id}><dt>{td(l.label)}</dt><dd className="good">{moneyK(l.amountK)}</dd></div>
            ))}
            {spentK < 0 && <div><dt>{t("week.spent")}</dt><dd className="bad">−{moneyK(-spentK)}</dd></div>}
          </dl>
        </>
      )}
      <h3>{t("morale.title")}</h3>
      <MoraleWeek s={s} />
    </section>
  );
}

function Honour({ h }: { h: FmHonour }) {
  const { t } = useI18n();
  return (
    <li data-verdict={F.isTitle(h) ? "WORKED" : undefined}>
      <b>{placeText(h.place!)}</b>
      <span>
        <strong><a href={fmHref("torneio", h.id)}>{td(h.name)}</a></strong>
        <small>{t("calendar.semana2", { week: h.week })}</small>
      </span>
      <em>{F.isTitle(h) ? t("fm.status.champion") : ""}</em>
    </li>
  );
}

/** "yuurih 84 → 86, KSCERATO 85 → 86" */
const levelsText = (list: FmLevelChange[]) => list.map((x) => `${x.nick} ${x.from} → ${x.to}`).join(", ");

/** O ano: posição, taças, Major, dinheiro e o nível do elenco, contra o que a diretoria pediu. */
export function SeasonBalance({ s, r }: { s: F.FmCareerState; r: F.FmSeasonReview }) {
  const { t } = useI18n();
  const titles = F.seasonTitles(s, r.season),
    runs = [...F.seasonMajors(s, r.season).filter((h) => !F.isTitle(h)), ...titles],
    [before, now] = r.sponsorK,
    // Balanço de save antigo não guardou o elenco.
    { up, down } = r.levels ?? { up: [], down: [] },
    facts: [string, string | number][] = [
      ["VRS", `#${r.fromRank} → #${r.toRank}`],
      [t("season.series"), `${r.wins}/${r.series}`],
      [t("season.titles"), titles.length],
      [t("season.prizes"), moneyK(r.prizeK)],
      ...(r.stickersK ? [[t("season.stickers"), moneyK(r.stickersK)] as [string, string]] : []),
      [t("career.confiancaDaDiretoria"), r.trust && r.trust[0] !== r.trust[1] ? `${r.trust[0]} → ${r.trust[1]}` : Math.round(s.board.confidence)],
      [t("season.sponsor"), before === now ? moneyK(now) : `${moneyK(before)} → ${moneyK(now)}`],
    ];
  return (
    <>
      <dl className="fm-facts">
        {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      {up.length + down.length > 0 && (
        <section className="prep prep-fired week-balance">
          <h3>{t("season.levels")}</h3>
          <dl className="fm-terms">
            {up.length > 0 && <div><dt>{t("season.up")}</dt><dd>{levelsText(up)}</dd></div>}
            {down.length > 0 && <div><dt>{t("season.down")}</dt><dd>{levelsText(down)}<br />{t("season.downWhy", { age: F.DECLINE.age })}</dd></div>}
          </dl>
        </section>
      )}
      {runs.length > 0 && (
        <section className="prep prep-fired week-balance">
          <h3>{t("season.campaigns")}</h3>
          <ul className="prep-list">{runs.slice(0, TOP).map((h) => <Honour key={h.id} h={h} />)}</ul>
          {runs.length > TOP && (
            <details className="prep-more">
              <summary>{t("season.more", { n: runs.length - TOP })}</summary>
              <ul className="prep-list">{runs.slice(TOP).map((h) => <Honour key={h.id} h={h} />)}</ul>
            </details>
          )}
        </section>
      )}
    </>
  );
}
