import { Fragment } from "react";
import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { playName } from "../../engine/plays";
import { type Props } from "./Depth";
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
    op = F.getNextFmOpponent(s) ?? null,
    plays = F.playsAgainst(s, op, map),
    now = op && F.cheapValues(s, op, map),
    answer = op && F.chosenAnswer(s, op, map);
  /** Cada escolha diz o que rende contra este adversário. */
  function field<K extends string>(
    label: string,
    options: Record<K, string>,
    value: K,
    change: (k: K) => Partial<typeof b>,
    when: Pick<PrepCard, "when" | "side">,
    of: (v: F.CheapValues) => number,
  ) {
    return (
      <label>
        {td(label)}
        <br />
        <select value={value} onChange={(e) => set(F.setMapPlaybook(s, map, change(e.target.value as K)))}>
          {keys(options).map((k) => (
            <option key={k} value={k}>
              {td(options[k])}
              {op && ` ${pp(of(F.cheapValues(F.setMapPlaybook(s, map, change(k)), op, map)))}`}
            </option>
          ))}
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
        {(["TR", "CT"] as const).map((side) => (
          <div key={side} className="dline" role="group" aria-label={side}>
            {plays.filter((p) => p.play.side === side).map(({ play, inBook, level, pp: worth }) => (
              <button key={play.id} aria-pressed={inBook} disabled={F.togglePlay(s, play.id) === s} onClick={() => set(F.togglePlay(s, play.id))}>
                {t(playName(play.id))} · {Math.round(level)}% · {pp(worth)}
              </button>
            ))}
          </div>
        ))}
        <div className="book-setups">
          {(["A", "B"] as const).map((site) => (
            <label key={site}>
              {t("playbook.owner", { site })}
              <br />
              <select value={b.ctAnchors[site] ?? ""} onChange={(e) => set(F.setMapPlaybook(s, map, { ctAnchors: ownersWith(b.ctAnchors, site, e.target.value) }))}>
                {five.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nick} · {td(ROLE[p.role])} {pp(F.ownerValues(s, map, ownersWith(b.ctAnchors, site, p.id))[site])}
                  </option>
                ))}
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
