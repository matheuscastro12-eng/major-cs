// O único lugar do jogo que diz "isto pede conta vitalícia".
import { useAccount } from "../../../state/account";
import { useExtraSeasons } from "../../../state/invite";
import { usePaywallGate } from "../../../state/paywallGate";
import { useOffer } from "./offer";

export type GateAt = "temporada-2" | "solo-semana-4" | "online";
/** Onde o jogo para. Enquanto ninguém escolher, ele não para em lugar nenhum, mesmo com a chave do servidor ligada. */
const CHOSEN: GateAt | null = null;

export interface Whereabouts {
  mode: string;
  tab: string;
  manager: { season: number } | null;
  solo: { season: number; week: number } | null;
}
const STOPS: Record<GateAt, (at: Whereabouts) => boolean> = {
  "temporada-2": ({ mode, manager }) => mode === "carreira" && !!manager && manager.season > 1,
  "solo-semana-4": ({ mode, solo }) => mode === "solo" && !!solo && (solo.season > 1 || solo.week > 3),
  online: ({ mode, tab }) => mode === "ut" && tab === "online",
};
/** Nunca no meio de uma partida: ela termina antes. */
export const stopsAt = (gate: GateAt | null, at: Whereabouts): boolean => !!gate && at.tab !== "partida" && STOPS[gate](at);

/** Os amigos que compraram abriram esta temporada: a carreira anda até onde eles liberaram. */
export const friendsOpened = (gate: GateAt | null, at: Whereabouts, extra: number): boolean => gate === "temporada-2" && !!at.manager && at.manager.season <= 1 + extra;

/** ?pwat=temporada-2 mostra a trava de um lugar que ainda não foi escolhido, nesta aba. */
function place(): GateAt | null {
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
