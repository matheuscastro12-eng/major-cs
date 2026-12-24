// O recibo de cada ação da carreira solo: o que mudou, de quanto para quanto e por quê.
import { useEffect, useState } from "react";
import { useI18n, td, formatDecimal } from "../../i18n";
import * as S from "../../engine/solo/soloCareer";
import { mapName } from "../career/fmWeek";
import NumberShift from "../motion/NumberShift";
import { byText, causeName, digitsOf, fallsGood, gaugeName, gaugeText, noteText, receiptText, toneOf } from "./soloText";
import "./solo.css";

/** Recibos que já rolaram os números nesta visita: voltar à tela não repete a animação. */
const shown = new Set<string>();
function useFresh(key: string): boolean {
  const [fresh] = useState(() => !shown.has(key));
  useEffect(() => void shown.add(key), [key]);
  return fresh;
}

/** Efeito de cada número, previsto ou acontecido: "Moral +8". */
export function SoloEffects({ rows }: { rows: S.SoloReceiptRow[] }) {
  useI18n();
  return rows.length > 0 && (
    <span className="fm-effects">
      {rows.map((r) => (
        <span key={r.gauge + (r.at ?? "")} data-tone={toneOf(r)}>
          {gaugeName(r)} {byText(r)}
        </span>
      ))}
    </span>
  );
}

function Moved({ rows, fresh }: { rows: S.SoloReceiptRow[]; fresh: boolean }) {
  return rows.length > 0 && (
    <dl className="rc-rows">
      {rows.map((r, i) => (
        <div key={r.gauge + (r.at ?? "")}>
          <dt>{gaugeName(r)}</dt>
          <dd>
            {fresh && r.from !== undefined ? (
              <NumberShift value={r.to} from={r.from} digits={digitsOf(r)} format={(n) => gaugeText(r, n)} good={fallsGood(r.gauge) ? "down" : "up"} rank={r.gauge === "RANKING"} delay={i * 50} />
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

const Notes = ({ list }: { list?: S.SoloReceiptNote[] }) => !!list?.length && (
  <ul className="rc-notes">
    {list.map((n, i) => (
      <li key={i}>
        {noteText(n)}
      </li>
    ))}
  </ul>
);

function Receipt({ r, seed, lead }: { r: S.SoloReceipt; seed: number; lead: boolean }) {
  const { t } = useI18n();
  const fresh = useFresh(`${seed}-${r.n}`),
    { title, why } = receiptText(r);
  return (
    <li data-lead={lead || undefined} data-tone={r.kind === "NEGOCIOU_PERDEU" ? "bad" : undefined}>
      <div className="rc-head">
        <strong>{title}</strong>
        {r.kind !== "SEMANA" && <small>{t("solo.rc.when", { week: r.week })}</small>}
      </div>
      {why && <p>{why}</p>}
      {lead ? <Moved rows={r.rows} fresh={fresh} /> : <SoloEffects rows={r.rows} />}
      <Notes list={r.notes} />
      {r.kind === "CELULAR" && !r.rows.length && !r.notes?.length && <p>{t("backstage.nadaMudou")}</p>}
    </li>
  );
}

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
      <h2>{t("solo.rc.title")}</h2>
      {!list.length && <p>{empty}</p>}
      <ul className="rc-list" aria-live="polite">
        {list.slice(0, 4).map((r, i) => <Receipt key={r.n} r={r} seed={s.seed} lead={!i} />)}
      </ul>
    </section>
  );
}

/** A última partida: placar, rating, o que mexeu e de onde veio cada parcela. */
export function SoloMatchReceipt({ s, r }: { s: S.SoloCareerState; r: S.SoloReceipt }) {
  const { t } = useI18n();
  const fresh = useFresh(`${s.seed}-${r.n}`),
    m = s.history.find((h) => h.id === r.matchId);
  if (!m) return null;
  const won = m.result === "V";
  return (
    <section className="solo-match" data-tone={won ? "good" : "bad"}>
      <div className="solo-match-head">
        <div>
          <small>{[td(m.fixture.tournamentName), mapName(m.mapId), ...(m.playedLive ? [] : [t("solo.rc.simulated")])].join(" · ")}</small>
          <h2>{t(won ? "solo.rc.won" : "solo.rc.lost", { us: m.scoreUser, them: m.scoreOpponent, name: td(m.fixture.opponentName) })}</h2>
          <p>
            {t("solo.rc.line", { kills: m.kills, deaths: m.deaths, adr: formatDecimal(m.adr, 1) })}
            {m.mvp && ` · ${t("solo.rc.mvp")}`}
          </p>
        </div>
        <b>
          {formatDecimal(m.rating, 2)} <small>{t("solo.rc.rating")}</small>
        </b>
      </div>
      <Moved rows={r.rows} fresh={fresh} />
      <Notes list={r.notes} />
      {!!r.causes?.length && (
        <ul className="rc-causes" aria-label={t("solo.rc.why")}>
          {r.causes.map((c) => (
            <li key={c.key}>
              <b>{causeName(c)}</b>
              <SoloEffects rows={c.rows} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
