import { useEffect, useMemo, useRef } from "react";
import { MAP_IDS } from "../../../data/maps";
import * as F from "../../../engine/career/fmCareer";
import { useI18n } from "../../../i18n";
import type { MapId } from "../../../types";
import { Icon } from "../../CsIcons";
import Fill from "../../motion/Fill";
import NumberShift from "../../motion/NumberShift";
import { mapName } from "../fmWeek";
import type { FmWeek } from "../fmWeek";
import { vetoTurn } from "./playText";

/** Os sete mapas numa lista só: a chance contra o próximo rival, o domínio do livro e o veto. */
export default function MapStrip({ s, set, w, map, view }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; w: FmWeek; map: MapId; view: (id: MapId) => void }) {
  const { t } = useI18n(),
    strip = useRef<HTMLUListElement>(null),
    { veto: v } = s,
    rival = w.opponent,
    action = vetoTurn(s, w),
    chances = useMemo(() => MAP_IDS.map((id) => F.explainFmChance(s, id)?.chance), [s]),
    who = (by: string) => (by === "TR" ? w.club.tag : by === "CT" ? (rival?.tag ?? "") : "");
  // No telefone a lista anda de lado: o mapa da vez fica à vista.
  useEffect(() => {
    const [list, on] = [strip.current, strip.current?.querySelector<HTMLElement>("[data-on]")];
    if (list && on) list.scrollLeft = on.offsetLeft - (list.clientWidth - on.offsetWidth) / 2;
  }, [map]);
  return (
    <ul ref={strip} className="pl-maps" aria-label={t("tactics.mapPoolDoClube")}>
      {MAP_IDS.map((id, i) => {
        const step = rival && v.steps.find((x) => x.mapId === id),
          chance = chances[i],
          level = F.getMapPlaybook(s, id).familiarity;
        return (
          <li key={id} data-on={id === map || undefined} data-out={step?.action === "BAN" || undefined}>
            <button type="button" className="pl-map-tile" aria-pressed={id === map} onClick={() => view(id)}>
              <Icon name={id} size={20} />
              <b>{mapName(id)}</b>
              <span className="pl-map-figs">
                {chance !== undefined && (
                  <span>{t("tactics.chance")} <strong><NumberShift value={Math.round(chance * 100)} format={(n) => `${n}%`} bare /></strong></span>
                )}
                <span data-book>{t("plays.book")} <strong><NumberShift value={Math.round(level)} bare /></strong></span>
              </span>
              <Fill value={level} />
            </button>
            {action && v.available.includes(id) ? (
              <button type="button" className="pl-veto" onClick={() => set(F.stepFmVeto(s, id))} aria-label={`${action === "PICK" ? t("profile.escolher") : t("tactics.banir")} ${mapName(id)}`}>
                {action === "PICK" ? t("profile.escolher") : t("tactics.banir")}
              </button>
            ) : rival && id === w.mapId ? (
              <small className="pl-veto" data-step="NEXT">{t("tactics.proximo")}</small>
            ) : step && (
              <small className="pl-veto" data-step={step.action}>
                {step.action === "BAN" ? t("tactics.ban") : step.action === "PICK" ? t("tactics.pick") : t("tactics.decider")}
                {who(step.by) && <span> · {who(step.by)}</span>}
              </small>
            )}
          </li>
        );
      })}
    </ul>
  );
}
