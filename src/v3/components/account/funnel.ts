// O que o jogo conta para o painel de quem cuida dele: os mesmos eventos da versão anterior, e nada que diga quem é a pessoa.
import { useEffect, useRef } from "react";
import { useAccount } from "../../../state/account";
import { track, trackFirstMatchDone, trackRtpDemo, trackUltFunnel, trackVisit } from "../../../state/track";
import type { ProfileMatch } from "../../engine/profile";
import type { SoloCareerState } from "../../engine/solo/soloCareer";
import type { UtState } from "../../engine/ut/types";
import type { LiveMatchState } from "../../types";
import { useOffer } from "./offer";

/** As semanas que o painel acompanha no modo de atleta de quem ainda não tem conta. */
const WEEKS = 4;
const started = new Set<string>();

export function useFunnel({ mode, solo, ut, match }: {
  mode: string;
  solo: SoloCareerState | null;
  ut: UtState | null;
  /** A partida que está na tela. */
  match: LiveMatchState | null;
}): void {
  const { account, ready } = useAccount(),
    // Endereço sem banco não tem onde guardar evento.
    up = !!useOffer((o) => o.up),
    guest = up && ready && !account?.paid,
    had = useRef({ solo, ut }),
    fresh = match && match.round <= 1 ? match.id : null;
  useEffect(() => {
    if (up) trackVisit();
  }, [up]);
  useEffect(() => {
    const { current } = had;
    if (guest && mode === "solo") trackRtpDemo("open");
    if (guest && solo && !current.solo) trackRtpDemo("created");
    if (guest && solo && current.solo && solo.season === 1 && solo.week > current.solo.week && solo.week <= WEEKS) trackRtpDemo("week", solo.week);
    if (up && ready && mode === "ut") trackUltFunnel("enter", { guest: !account });
    if (up && ut && !current.ut) trackUltFunnel("starter_claimed");
    had.current = { solo, ut };
  }, [mode, solo, ut, guest, up, ready, account]);
  useEffect(() => {
    if (!up || !fresh || started.has(fresh)) return;
    started.add(fresh);
    track("game_start", { mode });
    if (mode === "ut") trackUltFunnel(count("ut") > 1 ? "second_match_started" : "match_started", { mode: "arena" });
  }, [fresh, mode, up]);
}

const counts = new Map<string, number>();
const count = (mode: string) => {
  const n = (counts.get(mode) ?? 0) + 1;
  counts.set(mode, n);
  return n;
};

const MODE = { MANAGER: "manager", SOLO: "solo", UT_PVP: "ultimate", UT_SQUAD_BATTLE: "ultimate" } as const;
/** Uma partida acabou e entrou no perfil. */
export function played({ mode, won, trophy }: ProfileMatch): void {
  if (!useOffer.getState().up) return;
  track("game_end", { mode: MODE[mode], won, champion: !!trophy });
  if (MODE[mode] === "ultimate") trackUltFunnel("match_completed", { mode: mode === "UT_PVP" ? "pvp" : "arena", won });
  else trackFirstMatchDone(MODE[mode]);
}
