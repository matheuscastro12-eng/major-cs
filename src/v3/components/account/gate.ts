// O único lugar do jogo que diz "isto pede conta vitalícia".
import { useAccount } from "../../../state/account";
import { useExtraSeasons } from "../../../state/invite";
import { usePaywallGate } from "../../../state/paywallGate";
import { useOffer } from "./offer";
import { PLANS } from "./plan";

export type GateAt = "temporada-2" | "solo-semana-4" | "online";
/** Onde o jogo para quando a chave do servidor está ligada: quem não tem a conta joga uma temporada inteira do Manager. */
export const CHOSEN: GateAt | null = "temporada-2";
/** As carreiras salvas e o começo de outra continuam abertos: a trava é da carreira que passou do limite, não do modo. */
const FREE_TABS = ["saves", "novo", "brasil"];

export interface Whereabouts {
  mode: string;
  tab: string;
  manager: { season: number } | null;
  solo: { season: number; week: number } | null;
}
const STOPS: Record<GateAt, (at: Whereabouts) => boolean> = {
  "temporada-2": ({ mode, tab, manager }) => mode === "carreira" && !FREE_TABS.includes(tab) && !!manager && manager.season > PLANS.free.seasons,
  "solo-semana-4": ({ mode, solo }) => mode === "solo" && !!solo && (solo.season > 1 || solo.week > 3),
  online: ({ mode, tab }) => mode === "ut" && tab === "online",
};
/** Nunca no meio de uma partida: ela termina antes. */
export const stopsAt = (gate: GateAt | null, at: Whereabouts): boolean => !!gate && at.tab !== "partida" && STOPS[gate](at);

/** Os amigos que compraram abriram esta temporada: a carreira anda até onde eles liberaram. */
export const friendsOpened = (gate: GateAt | null, at: Whereabouts, extra: number): boolean => gate === "temporada-2" && !!at.manager && at.manager.season <= PLANS.free.seasons + extra;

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
