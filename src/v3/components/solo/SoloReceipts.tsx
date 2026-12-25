// O recibo de cada ação da carreira solo: o que mudou, de quanto para quanto e por quê.
import { useI18n, td, formatDecimal, formatPercent } from "../../i18n";
import * as S from "../../engine/solo/soloCareer";
import { mapName } from "../career/fmWeek";
import NumberShift from "../motion/NumberShift";
import { byText, causeName, digitsOf, effectTags, fallsGood, gaugeName, gaugeText, matchOf, noteText, partName, receiptText, signedPoints, toneOf } from "./soloText";
import { useFresh } from "./useFresh";
import "./solo.css";

/** O nome da escolha e, na ponta, quanto ela põe na chance do jogo da semana. */
export function ChoiceHead({ label, points = 0 }: { label: string; points?: number }) {
  const { t } = useI18n();
  return (
    <span className="solo-choice">
      <span>{label}</span>
      {points !== 0 && <b data-bad={points < 0 || undefined}>{signedPoints(points)} <small>{t("solo.pts.unit")}</small></b>}
    </span>
  );
}

/** Efeito de cada número, previsto ou acontecido: "Moral +8". `points` é o que entra na chance do próximo jogo. */
export function SoloEffects({ rows, points = 0 }: { rows: S.SoloReceiptRow[]; points?: number }) {
  useI18n();
  const tags = effectTags(rows, points);
  return tags.length > 0 && (
    <span className="fm-effects">
      {tags.map(({ text, tone }) => <span key={text} data-tone={tone}>{text}</span>)}
    </span>
  );
}

/** De quanto para quanto foi cada medidor. */
export function Moved({ rows, fresh, points = 0 }: { rows: S.SoloReceiptRow[]; fresh: boolean; points?: number }) {
  const { t } = useI18n();
  return (rows.length > 0 || points !== 0) && (
    <dl className="rc-rows">
      {points !== 0 && (
        <div data-bad={points < 0 || undefined}>
          <dt>{t("solo.pts.next")}</dt>
          <dd>{signedPoints(points)} <small>{t("solo.pts.unit")}</small></dd>
        </div>
      )}
      {rows.map((r, i) => (
        <div key={r.gauge + (r.at ?? "")}>
          <dt>{gaugeName(r)}</dt>
          <dd>
            {fresh && r.from !== undefined ? (
              <NumberShift value={r.to} from={r.from} digits={digitsOf(r)} format={(n) => gaugeText(r, n)} good={r.gauge !== "RANKING" && fallsGood(r.gauge) ? "down" : "up"} rank={r.gauge === "RANKING"} delay={i * 50} />
            ) : (
              <>
                {gaugeText(r, r.to)}
                {r.from !== undefined && <span className="rc-by" data-tone={toneOf(r)}>{byText(r)}</span>}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const Notes = ({ list }: { list?: S.SoloReceiptNote[] }) => !!list?.length && (
  <ul className="rc-notes">
    {list.map((n, i) => (
      <li key={i}>
        {noteText(n)}
      </li>
    ))}
  </ul>
);

function Receipt({ r, seed, lead, dated = true }: {
  r: S.SoloReceipt;
  seed: number;
  lead: boolean;
  /** Na cena da semana todo recibo é dela: a data só repetiria. */
  dated?: boolean;
}) {
  const { t } = useI18n();
  const fresh = useFresh(`${seed}-${r.n}`),
    { title, why } = receiptText(r);
  return (
    <li data-lead={lead || undefined} data-tone={r.kind === "NEGOCIOU_PERDEU" ? "bad" : undefined}>
      <div className="rc-head">
        <strong>{title}</strong>
        {dated && r.kind !== "SEMANA" && <small>{t("solo.rc.when", { week: r.week })}</small>}
      </div>
      {why && <p>{why}</p>}
      {lead ? <Moved rows={r.rows} fresh={fresh} points={r.points} /> : <SoloEffects rows={r.rows} points={r.points} />}
      <Notes list={r.notes} />
      {r.kind === "CELULAR" && !r.rows.length && !r.notes?.length && <p>{t("backstage.nadaMudou")}</p>}
    </li>
  );
}

/** Recibos em lista, sem título: os da rotina, na cena da semana. */
export const ReceiptList = ({ s, list }: { s: S.SoloCareerState; list: S.SoloReceipt[] }) => (
  <ul className="rc-list">
    {list.map((r) => <Receipt key={r.n} r={r} seed={s.seed} lead={false} dated={false} />)}
  </ul>
);

/** Um recibo só, no lugar em que a pergunta estava. */
export const SoloAnswer = ({ s, r, lead = false }: { s: S.SoloCareerState; r: S.SoloReceipt; lead?: boolean }) => (
  <ul className="rc-list" role="status">
    <Receipt key={r.n} r={r} seed={s.seed} lead={lead} />
  </ul>
);

/** Os últimos recibos, o mais novo na frente e com os números rolando. */
export default function SoloReceipts({ s, list, empty }: { s: S.SoloCareerState; list: S.SoloReceipt[]; empty?: string }) {
  const { t } = useI18n();
  if (!list.length && !empty) return null;
  return (
    <section className="solo-receipts">
      <h2 tabIndex={-1}>{t("solo.rc.title")}</h2>
      {!list.length && <p>{empty}</p>}
      <ul className="rc-list" aria-live="polite">
        {list.slice(0, 4).map((r, i) => <Receipt key={r.n} r={r} seed={s.seed} lead={!i} />)}
      </ul>
    </section>
  );
}

/** Já estava dado antes da semana do atleta: aparece na chance, e não no que ele levou para o jogo. */
const GIVEN: S.SoloChanceKey[] = ["TIMES", "MAPA", "DELES"];

/** A chance antes do jogo e o que o atleta pôs nela. Treino que só vale em parte dos rounds diz em quantos deu certo. */
function Work({ r, rounds }: { r: S.SoloReceipt; rounds: number }) {
  const { t } = useI18n();
  const mine = (r.work ?? []).filter((w) => !GIVEN.includes(w.key));
  return r.odds !== undefined && (
    <>
      <span>{t("solo.rc.odds", { pct: formatPercent(r.odds) })}</span>
      {mine.map((w) => (
        <span key={w.key} className="rc-work" data-bad={w.points < 0 || undefined}>
          <b>{signedPoints(w.points)}</b> {partName(w.key)}
          {!!w.total && w.total < rounds && <small>{t("solo.rc.rounds", { won: w.won ?? 0, total: w.total })}</small>}
        </span>
      ))}
    </>
  );
}

/** A ficha do atleta no jogo, o que ele levou para o campo e o que cada medidor andou. */
export function MatchSheet({ s, r }: { s: S.SoloCareerState; r: S.SoloReceipt }) {
  const { t } = useI18n();
  const fresh = useFresh(`${s.seed}-${r.n}`),
    m = matchOf(s, r);
  return m && (
    <>
      <p>
        {t("solo.rc.line", { kills: m.kills, deaths: m.deaths, adr: formatDecimal(m.adr, 1) })}
        {m.mvp && ` · ${t("solo.rc.mvp")}`}
      </p>
      <p className="solo-match-work"><Work r={r} rounds={m.scoreUser + m.scoreOpponent} /></p>
      <Moved rows={r.rows} fresh={fresh} />
      <Notes list={r.notes} />
    </>
  );
}

/** De onde veio cada parte do que mexeu. */
export function MatchCauses({ r }: { r: S.SoloReceipt }) {
  const { t } = useI18n();
  return !!r.causes?.length && (
    <ul className="rc-causes" aria-label={t("solo.rc.why")}>
      {r.causes.map((c) => (
        <li key={c.key}>
          <b>{causeName(c)}</b>
          <SoloEffects rows={c.rows} />
        </li>
      ))}
    </ul>
  );
}

/** A partida da semana passada numa linha: o placar e o rating. Aberta, a conta inteira. */
export function SoloMatchReceipt({ s, r }: { s: S.SoloCareerState; r: S.SoloReceipt }) {
  const { t } = useI18n();
  const m = matchOf(s, r);
  if (!m) return null;
  const won = m.result === "V";
  return (
    <details className="solo-match" data-tone={won ? "good" : "bad"}>
      <summary>
        <small>{t("solo.wk.last")}</small>
        <strong>{t(won ? "solo.rc.won" : "solo.rc.lost", { us: m.scoreUser, them: m.scoreOpponent, name: td(m.fixture.opponentName) })}</strong>
        <span>{[td(m.fixture.tournamentName), mapName(m.mapId), ...(m.playedLive ? [] : [t("solo.rc.simulated")])].join(" · ")}</span>
        <b>{formatDecimal(m.rating, 2)} <small>{t("solo.rc.rating")}</small></b>
      </summary>
      <div>
        <div><MatchSheet s={s} r={r} /></div>
        <MatchCauses r={r} />
      </div>
    </details>
  );
}
