import * as H from "../../engine/ut/home";
import {
  hydrateUtStateFromServer,
  syncUtClubClaimReward,
  syncUtClubClaimRivalsCheckpoint,
  syncUtClubClaimRivalsWeekly,
  syncUtClubPassClaimAll,
  isUtAuthenticated,
  type ClubActionResponse,
  type ServerClubSnapshot,
} from "../../engine/ut/clubSync";
import type { UtCard, UtResult, UtState } from "../../engine/ut/types";
import type { Run } from "./adapters";

/**
 * Executa uma ação do Ultimate usando o servidor como fonte única de verdade quando há sessão ativa,
 * ou o engine local quando não há conta logada. Em falha do servidor, exibe o erro sem forjar ganho local.
 */
export async function runAuthoritativeAction<T extends Record<string, unknown>>(
  s: UtState,
  run: Run,
  onSync: ((club: ServerClubSnapshot) => void) | undefined,
  opts: {
    local: () => UtResult<{ cards?: UtCard[]; rewardCards?: UtCard[]; card?: UtCard | null }>;
    server: () => Promise<ClubActionResponse<T>>;
    revealTitle?: string;
    onSuccess?: (next: UtState, res: Extract<ClubActionResponse<T>, { ok: true }>) => void;
  },
): Promise<boolean> {
  if (!isUtAuthenticated()) {
    const r = opts.local();
    run(r, opts.revealTitle);
    return r.ok;
  }
  const res = await opts.server();
  if (!res.ok) {
    run({ state: s, ok: false, message: res.error });
    return false;
  }
  const next = hydrateUtStateFromServer(s, res.club);
  onSync?.(res.club);
  opts.onSuccess?.(next, res);
  run(
    {
      state: next,
      ok: true,
      ...(res.cards ? { cards: res.cards } : {}),
      message: res.message ?? "",
    },
    opts.revealTitle,
  );
  return true;
}

/**
 * Prêmios esperando na Casa e em Jogar (Rivals semanal, checkpoint, Weekend Major, Draft, Passe): com conta, o resgate
 * vai para o servidor e a resposta dele é o clube. Mesas da Arena não têm ação no servidor e seguem locais.
 */
export async function claimDueAuthoritative(
  s: UtState,
  run: Run,
  onSync: ((club: ServerClubSnapshot) => void) | undefined,
  due: H.UtDue,
): Promise<boolean> {
  const server = (): Promise<ClubActionResponse> | null => {
    switch (due.id) {
      case "RIVALS":
        return syncUtClubClaimRivalsWeekly();
      case "CHECKPOINT":
        return syncUtClubClaimRivalsCheckpoint(due.division);
      case "WEEKEND":
        return syncUtClubClaimReward("weekend");
      case "DRAFT":
        return syncUtClubClaimReward("draft");
      case "PASS":
        return syncUtClubPassClaimAll();
      default:
        return null;
    }
  };
  const call = server();
  if (!call) {
    const r = H.claimDue(s, due);
    run(r);
    return r.ok;
  }
  return runAuthoritativeAction(s, run, onSync, { local: () => H.claimDue(s, due), server: () => call });
}
