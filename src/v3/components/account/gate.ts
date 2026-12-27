// O único lugar do jogo que diz "isto pede conta vitalícia".
import { useAccount } from "../../../state/account";
import { useExtraSeasons } from "../../../state/invite";
import { usePaywallGate } from "../../../state/paywallGate";
import * as F from "../../engine/career/fmCareer";
import { useOffer } from "./offer";
import { PLANS } from "./plan";

export type GateAt = "campeonatos" | "solo-semana-4" | "online";
/** Onde o jogo para quando a chave do servidor está ligada: quem não tem a conta joga cinco campeonatos do Manager. */
export const CHOSEN: GateAt | null = "campeonatos";
/** As carreiras salvas e o começo de outra continuam abertos: a trava é da carreira que passou do limite, não do modo. */
const FREE_TABS = ["saves", "novo", "brasil"];
/** Onde o balanço do campeonato que acabou aparece: a pessoa vê como foi antes de a trava aparecer. */
const LAST_LOOK = ["", "hub", "balanco", "resultado"];

type Run = Pick<F.FmCareerState, "season"> & Partial<Pick<F.FmCareerState, "cupRuns" | "liveMatch">>;
/** Campeonatos que a carreira jogou até o fim, do mais novo ao mais velho. */
export const cupsPlayed = (s: Partial<Pick<F.FmCareerState, "cupRuns">>) => (s.cupRuns ?? []).filter((r) => r.done && !r.side);
/** O limite já passou? Save de antes dos balanços não tem a lista: nele vale a temporada. */
export const spent = (s: Run) => s.season > 1 || cupsPlayed(s).length >= PLANS.free.cups;

export interface Whereabouts {
  mode: string;
  tab: string;
  manager: Run | null;
  solo: { season: number; week: number } | null;
}
const STOPS: Record<GateAt, (at: Whereabouts) => boolean> = {
  campeonatos: ({ mode, tab, manager }) =>
    mode === "carreira" && !FREE_TABS.includes(tab) && !!manager && spent(manager) && !(LAST_LOOK.includes(tab) && F.cupWaits(manager as F.FmCareerState)),
  "solo-semana-4": ({ mode, solo }) => mode === "solo" && !!solo && (solo.season > 1 || solo.week > 3),
  online: ({ mode, tab }) => mode === "ut" && tab === "online",
};
/** Nunca no meio de uma partida: ela termina antes. */
export const stopsAt = (gate: GateAt | null, at: Whereabouts): boolean => !!gate && at.tab !== "partida" && STOPS[gate](at);

/** Os amigos que compraram abriram esta temporada: a carreira anda até onde eles liberaram. */
export const friendsOpened = (gate: GateAt | null, at: Whereabouts, extra: number): boolean => gate === "campeonatos" && extra > 0 && !!at.manager && at.manager.season <= 1 + extra;

/** ?pwat=solo-semana-4 mostra a trava de outro lugar nesta aba. Só em desenvolvimento: no ar, um endereço não muda a trava. */
function place(): GateAt | null {
  if (!import.meta.env.DEV) return CHOSEN;
  try {
    const q = new URLSearchParams(location.search).get("pwat");
    if (q) sessionStorage.setItem("rtm-pwat", q);
    const v = sessionStorage.getItem("rtm-pwat");
    return v && v in STOPS ? (v as GateAt) : CHOSEN;
  } catch {
    return CHOSEN;
  }
}

/** A trava em que a pessoa está, ou null. Sem conta no servidor, ou antes de saber quem ela é, nada trava. */
export function useGate(at: Whereabouts): GateAt | null {
  const gate = place(),
    on = usePaywallGate(!!gate),
    { account, ready } = useAccount(),
    up = useOffer((o) => o.up),
    extra = useExtraSeasons();
  return on && up && ready && !account?.paid && stopsAt(gate, at) && !friendsOpened(gate, at, extra) ? gate : null;
}
