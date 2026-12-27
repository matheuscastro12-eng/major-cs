// O que os quatro jogos de mesa e palco têm em comum: a moldura, a abertura, o fim e o rosto de quem foi.
import { useEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { GameGuest, GameResult } from "../../../engine/career/offgame/games/types";
import { useI18n } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { PlayerJerseyPortrait } from "../../PlayerJerseyPortrait";
import { useEnded, useSay } from "./kitText";
import "./kit.css";

export type Phase = "ask" | "play" | "end";
export const Face = ({ guest }: { guest: Pick<GameGuest, "id" | "nick"> }) => (
  <span className="og-kit-face"><PlayerJerseyPortrait nick={guest.nick} playerId={guest.id} displayClubId="free-agent" size="sm" /></span>
);

export function Frame({ id, phase, level, begin, result, ended, done, foot, onKeyDown, children }: {
  id: string;
  phase: Phase;
  level: 0 | 1 | 2;
  begin: () => void;
  result: GameResult | null;
  ended: (r: GameResult) => void;
  done: () => void;
  /** Teclas e placar enquanto o jogo corre. */
  foot?: ReactNode;
  onKeyDown?: (e: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const say = useSay(id), kit = useSay("kit"), { t } = useI18n(), stage = useRef<HTMLDivElement>(null), next = useRef<HTMLButtonElement>(null);
  useEnded(phase === "end" ? result : null, ended);
  useEffect(() => {
    if (phase === "play") stage.current?.focus({ preventScroll: true });
    if (phase === "end") next.current?.focus({ preventScroll: true });
  }, [phase]);
  return (
    <div className={`og-kit og-${id}`} data-phase={phase} onKeyDown={onKeyDown}>
      <div className="og-kit-stage" ref={stage} tabIndex={-1}>{children}</div>
      <div className="og-kit-foot">
        {phase === "ask" && (
          <>
            <div>
              <h2>{say("title")}</h2>
              <p>{say("how")}</p>
              <p className="og-kit-level">{kit(`level${level}`)}</p>
            </div>
            <button type="button" className="og-kit-go" autoFocus onClick={begin}>{say("start")}</button>
          </>
        )}
        {phase === "play" && foot}
        {phase === "end" && result && (
          <>
            <div role="status">
              <h2>{kit(result.score >= 0.85 ? "great" : result.score >= 0.6 ? "good" : "soft")}</h2>
              {result.story && <p>{t(result.story.key as TranslationKey, result.story.params)}</p>}
            </div>
            <button type="button" ref={next} className="og-kit-go" onClick={(e) => { if (e.detail < 2) done(); }}>{kit("done")}</button>
          </>
        )}
      </div>
    </div>
  );
}
