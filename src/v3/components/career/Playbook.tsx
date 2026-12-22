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
  const b = F.getMapPlaybook(s, map),
    plan = F.getActiveAntiStrat(s),
    op = F.getNextFmOpponent(s);
  function field<K extends string>(
    label: string,
    options: Record<K, string | { label: string }>,
    value: K,
    change: (k: K) => Partial<typeof b>,
  ) {
    return (
      <label>
        {label}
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
                {typeof o === "string" ? o : o.label}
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
        <h2>Livro de táticas · Familiaridade</h2>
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
        <div className="dline">
          {field("Setup CT", F.CT_SETUPS, b.ctSetup, (ctSetup) => ({
            ctSetup,
          }))}
          {field("Setup TR", F.TR_SETUPS, b.trSetup, (trSetup) => ({
            trSetup,
          }))}
          {(["CT", "TR"] as const).map((side) => (
            <div key={side}>
              {field(
                "Pistol " + side,
                F.PISTOL_PROTOCOLS,
                b.pistol[side],
                (k) => ({ pistol: { ...b.pistol, [side]: k } }),
              )}
            </div>
          ))}
          {field("Anti-eco", F.ANTI_ECO_PROTOCOLS, b.antiEco, (antiEco) => ({
            antiEco,
          }))}
        </div>
        <h2>Anti-strat · {op?.name ?? "Sem adversário definido"}</h2>
        {plan && (
          <p>
            <b>
              {mapName(plan.mapId)} · CT +{plan.bonusPct.CT} / TR +
              {plan.bonusPct.TR} p.p. por round
            </b>{" "}
            · {plan.description}
          </p>
        )}
        {op && plan?.mapId !== map && (
          <button
            disabled={F.prepareAntiStrat(s, map) === s}
            onClick={() => set(F.prepareAntiStrat(s, map))}
          >
            {plan ? "Substituir plano" : "Analisar demos"} · {mapName(map)} · 1
            sessão ({F.demoSessionsLeft(s)} restantes)
          </button>
        )}
      </section>
    </div>
  );
}
