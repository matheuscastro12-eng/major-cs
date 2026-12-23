import { useI18n, td } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import { keys, Meter, type Props } from "./Depth";
import { mapName } from "./fmWeek";
import type { MapId } from "../../types";
export default function Playbook({
  s,
  set,
  map,
  view,
}: Props & { map: MapId; view: (id: MapId) => void }) {
  const { t } = useI18n();
  const b = F.getMapPlaybook(s, map),
    op = F.getNextFmOpponent(s),
    plan = op && F.antiStratFor(s, op.id, map);
  function field<K extends string>(
    label: string,
    options: Record<K, string | { label: string }>,
    value: K,
    change: (k: K) => Partial<typeof b>,
  ) {
    return (
      <label>
        {td(label)}
        <br />
        <select
          value={value}
          onChange={(e) =>
            set(F.setMapPlaybook(s, map, change(e.target.value as K)))
          }
        >
          {keys(options).map((k) => {
            const o = options[k],
              cost = F.playbookChangeCost(b, { ...b, ...change(k) });
            return (
              <option key={k} value={k}>
                {td(typeof o === "string" ? o : o.label)}
                {cost ? " (−" + cost + " p.p.)" : ""}
              </option>
            );
          })}
        </select>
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
        <div className="dline">
          {field(t("playbook.setupCt"), F.CT_SETUPS, b.ctSetup, (ctSetup) => ({
            ctSetup,
          }))}
          {field(t("playbook.setupTr"), F.TR_SETUPS, b.trSetup, (trSetup) => ({
            trSetup,
          }))}
          {(["CT", "TR"] as const).map((side) => (
            <div key={side}>
              {field(
                t("playbook.pistol", { side }),
                F.PISTOL_PROTOCOLS,
                b.pistol[side],
                (k) => ({ pistol: { ...b.pistol, [side]: k } }),
              )}
            </div>
          ))}
          {field(t("tactics.antiEco"), F.ANTI_ECO_PROTOCOLS, b.antiEco, (antiEco) => ({
            antiEco,
          }))}
        </div>
        {op && (
          <p className="fm-note">
            {plan ? t("playbook.studied", { tag: op.tag, map: mapName(map), ct: plan.bonusPct.CT, tr: plan.bonusPct.TR }) : t("playbook.notStudied", { tag: op.tag })}{" "}
            <a href="#carreira/sala">{t("fm.overview.study", { tag: op.tag })}</a>
          </p>
        )}
      </section>
    </div>
  );
}
