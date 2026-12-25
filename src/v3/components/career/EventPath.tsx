import { useEffect, useRef } from "react";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { pathOf } from "./bracket";
import { fmHref } from "./fmRoutes";
import { tagOf } from "./fmText";

/** O caminho do clube no evento: o que já jogou, o jogo de agora e o que falta até a taça. `next`: aonde leva o jogo de agora. */
export default function EventPath({ s, v, compact = false, next }: { s: F.FmCareerState; v: FmCompetitionView; compact?: boolean; next?: string }) {
  const { t } = useI18n();
  const rail = useRef<HTMLOListElement>(null),
    steps = pathOf(v, s.userClubId),
    won = v.status === "CHAMPION",
    alive = v.status === "UPCOMING" || v.status === "QUALIFIED",
    at = Math.max(0, steps.findLastIndex((x) => x.state !== "ahead"));
  // Campanha longa rola de lado: o jogo de agora fica à vista.
  useEffect(() => {
    const el = rail.current,
      li = el?.children[at] as HTMLElement | undefined;
    if (el && li) el.scrollLeft = li.offsetLeft - el.clientWidth / 2 + li.clientWidth / 2;
  }, [at]);
  if (!steps.length) return null;
  return (
    <ol ref={rail} className="cup-path" data-compact={compact || undefined} aria-label={t("fm.bracket.campaign")}>
      {steps.map((x) => {
        const to = x.matchId ? fmHref("resultado", x.matchId) : x.state === "next" ? next : undefined;
        const body = (
          <>
            <small>{x.label}</small>
            <span>
              {x.opponentId && <Logo id={x.opponentId} clubs={s.clubs} />}
              <b>{x.opponentId ? tagOf(s, x.opponentId) : t("fm.bracket.tbd")}</b>
            </span>
            {x.score ? <strong>{x.score.join("–")}</strong> : x.bestOf && <em>BO{x.bestOf}</em>}
          </>
        );
        return (
          <li key={x.key} data-state={x.state} aria-current={x.state === "next" ? "step" : undefined}>
            {to && !compact ? <a href={to}>{body}</a> : <div>{body}</div>}
          </li>
        );
      })}
      {(alive || won) && (
        <li className="cup-path-end" data-state={won ? "won" : "ahead"}>
          <Icon name="MAJOR" size={compact ? 22 : 30} />
          <span className="fm-sr">{t(won ? "fm.status.champion" : "fm.bracket.title")}</span>
        </li>
      )}
    </ol>
  );
}
