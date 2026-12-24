import { Fragment } from "react";
import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { Meter, type Props } from "./Depth";
import { fmHref, RIVAL } from "./fmRoutes";
import { keys } from "./fmText";
import { mapName } from "./fmWeek";
import type { MapId, PrepCard } from "../../types";
import { cardName, pp, whenText } from "./prepText";
import { ROLE } from "./roles";
import "./prep.css";

/** Quem já segura o outro bomb troca de lugar com quem estava neste. */
const ownersWith = (now: F.MapPlaybook["ctAnchors"], site: "A" | "B", id: string): F.MapPlaybook["ctAnchors"] => {
  const other = site === "A" ? "B" : "A";
  return { ...now, [site]: id, ...(now[other] === id && { [other]: now[site] }) };
};

export default function Playbook({
  s,
  set,
  map,
  view,
}: Props & { map: MapId; view: (id: MapId) => void }) {
  const { t } = useI18n();
  const b = F.getMapPlaybook(s, map),
    five = F.orderedStarters(s),
    op = F.getNextFmOpponent(s),
    now = op && F.bookValues(s, op, map),
    answer = op && F.chosenAnswer(s, op, map);
  /** Cada escolha diz o que rende contra este adversário, já com a familiaridade que ela custa. */
  function field<K extends string>(
    label: string,
    options: Record<K, string | { label: string }>,
    value: K,
    change: (k: K) => Partial<typeof b>,
    when: Pick<PrepCard, "when" | "side">,
    of: (v: F.BookValues) => number,
  ) {
    return (
      <label>
        {td(label)}
        <br />
        <select value={value} onChange={(e) => set(F.setMapPlaybook(s, map, change(e.target.value as K)))}>
          {keys(options).map((k) => {
            const o = options[k],
              cost = F.playbookChangeCost(b, { ...b, ...change(k) });
            return (
              <option key={k} value={k}>
                {td(typeof o === "string" ? o : o.label)}
                {op && ` ${pp(of(F.bookValues(F.setMapPlaybook(s, map, change(k)), op, map)))}`}
                {cost > 0 && ` (${t("playbook.cost", { n: cost, pp: pp(-cost * F.FAMILIARITY_PP) })})`}
              </option>
            );
          })}
        </select>
        {now && (
          <small className="book-worth" data-bad={of(now) < 0 || undefined}>
            <b>{pp(of(now))}</b> {whenText(when)}
          </small>
        )}
      </label>
    );
  }
  return (
    <div className="depth">
      <section>
        <h2>{t("playbook.livroDeTaticasFamiliaridade")}</h2>
        <div className="dline">
          {F.getPlaybooks(s).map((m) => (
            <button
              key={m.mapId}
              className="map-choice"
              aria-pressed={map === m.mapId}
              onClick={() => view(m.mapId)}
            >
              {mapName(m.mapId)} · {Math.round(m.familiarity)}%
              <progress
                aria-label={mapName(m.mapId)}
                value={m.familiarity}
                max={100}
              />
            </button>
          ))}
        </div>
        <Meter label={mapName(map)} value={b.familiarity} />
        <p className="fm-note">{t("playbook.emCampo")}</p>
        <div className="book-setups">
          {field(t("playbook.setupCt"), F.CT_SETUPS, b.ctSetup, (ctSetup) => ({ ctSetup }), { when: "CT" }, (v) => v.side.CT)}
          {field(t("playbook.setupTr"), F.TR_SETUPS, b.trSetup, (trSetup) => ({ trSetup }), { when: "TR" }, (v) => v.side.TR)}
          {(["A", "B"] as const).map((site) => (
            <label key={site}>
              {t("playbook.owner", { site })}
              <br />
              <select value={b.ctAnchors[site] ?? ""} onChange={(e) => set(F.setMapPlaybook(s, map, { ctAnchors: ownersWith(b.ctAnchors, site, e.target.value) }))}>
                {five.map((p) => {
                  const cost = F.playbookChangeCost(b, { ...b, ctAnchors: ownersWith(b.ctAnchors, site, p.id) });
                  return <option key={p.id} value={p.id}>{p.nick} · {td(ROLE[p.role])}{cost > 0 && ` (${t("playbook.cost", { n: cost, pp: pp(-cost * F.FAMILIARITY_PP) })})`}</option>;
                })}
              </select>
            </label>
          ))}
          {(["CT", "TR"] as const).map((side) => (
            <Fragment key={side}>
              {field(
                t("playbook.pistol", { side }), F.PISTOL_PROTOCOLS, b.pistol[side],
                (k) => ({ pistol: { ...b.pistol, [side]: k } }), { when: "PISTOL", side }, (v) => v.pistol[side],
              )}
            </Fragment>
          ))}
          {field(t("tactics.antiEco"), F.ANTI_ECO_PROTOCOLS, b.antiEco, (antiEco) => ({ antiEco }), { when: "ANTI_ECO" }, (v) => v.antiEco)}
        </div>
        <p className="fm-note">{t("playbook.ownerNote")}</p>
        {op && (
          <p className="fm-note">
            {answer
              ? t("playbook.studied", { tag: op.tag, answer: cardName(answer.card), pp: pp(answer.card.pp), when: whenText(answer.card) })
              : t("playbook.notStudied", { tag: op.tag })}{" "}
            <a href={fmHref("sala", RIVAL)}>{t("fm.overview.study", { tag: op.tag })}</a>
          </p>
        )}
      </section>
    </div>
  );
}
