// O que o jogo conta para o painel de quem cuida dele: os mesmos eventos da versão anterior, e nada que diga quem é a pessoa.
import { useEffect, useRef } from "react";
import { useAccount } from "../../../state/account";
import { track, trackCareerMilestone, trackCareerStep, trackFirstMatchDone, trackRtpDemo, trackUltFunnel, trackVisit } from "../../../state/track";
import { SEASON_WEEKS } from "../../data/tournaments";
import type { FmCareerState } from "../../engine/career/fmCareer";
import type { ProfileMatch } from "../../engine/profile";
import type { SoloCareerState } from "../../engine/solo/soloCareer";
import type { UtState } from "../../engine/ut/types";
import type { LiveMatchState } from "../../types";
import type { CareerMilestone } from "../../../state/track";
import { useOffer } from "./offer";

/** As semanas que o painel acompanha no modo de atleta de quem ainda não tem conta. */
const WEEKS = 4;
const started = new Set<string>();
/** As semanas da Carreira que o painel acompanha: de perto no começo, onde mais gente para. */
const MARKS = [2, 3, 4, 6, 8, 10, 13, 17, 20, 26];
type Clock = Pick<FmCareerState, "season" | "week">;
/** O que não muda na carreira do começo ao fim, e difere entre duas. */
const same = (a: FmCareerState | null, b: FmCareerState): a is FmCareerState => !!a && a.matchSalt === b.matchSalt && a.seed === b.seed;
const run = (s: Clock) => (s.season - 1) * SEASON_WEEKS + s.week;
/** O marco que esta virada de semana alcançou, em semanas corridas. O calendário pode pular semanas: vale o mais longe. */
export function careerMark(from: Clock, to: Clock): number | null {
  const a = run(from), b = run(to);
  for (let far = b; far > a; far--) {
    const week = ((far - 1) % SEASON_WEEKS) + 1;
    if (MARKS.includes(week) || (week === 1 && far > 1)) return far;
  }
  return null;
}

type Told = Pick<FmCareerState, "season" | "week" | "liveMatch"> & { matchHistory: Pick<FmCareerState["matchHistory"][number], "result">[] };
/** Os primeiros passos que esta tela ou esta mudança do save acabou de alcançar. from null: a carreira acabou de abrir. */
export function firstSteps(from: Told | null, to: Told, at: { hub: boolean; playing: boolean }): CareerMilestone[] {
  const fresh = !to.matchHistory.length,
    start = to.season === 1 && to.week === 1;
  return [
    // Carreira que já andou não volta a ser nova só porque este registro nasceu depois dela.
    ...(at.hub && start && fresh ? (["career_hub_opened"] as const) : []),
    ...(at.playing && to.liveMatch && fresh ? (["first_match_started"] as const) : []),
    ...(from && !from.matchHistory.length && !fresh ? (["first_match_finished"] as const) : []),
    ...(from && run(from) < 2 && run(to) >= 2 ? (["week_2_reached"] as const) : []),
  ];
}

export function useFunnel({ mode, tab, career, solo, ut, match }: {
  mode: string;
  tab: string;
  career: FmCareerState | null;
  solo: SoloCareerState | null;
  ut: UtState | null;
  /** A partida que está na tela. */
  match: LiveMatchState | null;
}): void {
  const { account, ready } = useAccount(),
    // Endereço sem banco não tem onde guardar evento.
    up = !!useOffer((o) => o.up),
    guest = up && ready && !account?.paid,
    had = useRef({ career, solo, ut }),
    fresh = match && match.round <= 1 ? match.id : null;
  useEffect(() => {
    if (up) trackVisit();
  }, [up]);
  useEffect(() => {
    const { current } = had;
    if (guest && mode === "solo") trackRtpDemo("open");
    if (guest && solo && !current.solo) trackRtpDemo("created");
    if (guest && solo && current.solo && solo.season === 1 && solo.week > current.solo.week && solo.week <= WEEKS) trackRtpDemo("week", solo.week);
    if (up && ready && career && current.career !== career) {
      const paid = !!account?.paid, far = same(current.career, career) ? careerMark(current.career, career) : null;
      if (far) trackCareerStep(far, paid);
      else if (!same(current.career, career) && career.season === 1 && career.week === 1) trackCareerStep(0, paid);
    }
    if (up && ready && career && mode === "carreira") {
      const from = same(current.career, career) ? current.career : null,
        first = career.matchHistory.at(-1);
      for (const step of firstSteps(from, career, { hub: tab === "hub" || tab === "", playing: !!fresh }))
        trackCareerMilestone(step, `${career.matchSalt ?? ""}${career.seed ?? ""}`, step === "first_match_finished" && first ? { won: first.result === "V", live: !!from?.liveMatch } : {});
    }
    if (up && ready && mode === "ut") trackUltFunnel("enter", { guest: !account });
    if (up && ut && !current.ut) trackUltFunnel("starter_claimed");
    had.current = { career, solo, ut };
  }, [mode, tab, fresh, career, solo, ut, guest, up, ready, account]);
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
