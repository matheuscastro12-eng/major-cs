import { t } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { ProfileMatch } from "../../engine/profile";
import { connectArena } from "../../engine/ut/onlineClient";
import type { UtArenaClient } from "../../engine/ut/onlineClient";
import * as U from "../../engine/ut/utEngine";
import { swissProfileMatch } from "./adapters";

export interface ArenaLink {
  mode: "CONECTANDO" | "SEM_CONTA" | "ONLINE" | "LOCAL" | "OFFLINE";
  note: string;
  client: UtArenaClient | null;
  ranking: U.ArenaRanking | null;
  opponents: U.ArenaOpponent[];
  defenses: U.ArenaDefense[];
  swiss: U.SwissState | null;
}
const EMPTY: ArenaLink = {
  mode: "CONECTANDO",
  note: "",
  client: null,
  ranking: null,
  opponents: [],
  defenses: [],
  swiss: null,
};
/**
 * Conversa com o servidor da Arena enquanto a aba está aberta. A sonda é curta: sem servidor, a tela cai no treino
 * offline em poucos segundos em vez de travar.
 */
export function useArena(
  s: U.UtState,
  set: Dispatch<SetStateAction<U.UtState | null>>,
  record: (m: ProfileMatch) => void,
) {
  const [link, setLink] = useState<ArenaLink>(EMPTY),
    [attempt, retry] = useState(0),
    latest = useRef({ s, record });
  useEffect(() => {
    latest.current = { s, record };
  });
  useEffect(() => {
    let gone = false;
    const client = connectArena({
      credentials: latest.current.s.arena?.credentials,
      timeoutMs: 4000,
      retries: 0,
    });
    // A sonda inicial só descobre a disponibilidade. Erro apenas após ação explícita.
    function unavailable(message: string) {
      setLink(
        attempt === 0
          ? { ...EMPTY, mode: "LOCAL" }
          : { ...EMPTY, mode: "OFFLINE", note: message },
      );
    }
    async function open() {
      const ranking = await client.ranking();
      if (gone) return;
      if (!ranking.ok) return unavailable(ranking.message);
      const seen = { ...EMPTY, client, ranking: ranking.data };
      if (!client.credentials) return setLink({ ...seen, mode: "SEM_CONTA" });
      const [profile, opponents, defenses, swiss] = await Promise.all([
        client.profile(),
        client.opponents(),
        client.defenses(0),
        client.swiss(),
      ]);
      if (gone) return;
      if (!profile.ok) {
        if (profile.code !== "BAD_ACCOUNT") return unavailable(profile.message);
        return setLink({
          ...seen,
          mode: "SEM_CONTA",
          note: "O servidor não reconhece mais esta conta. Crie outra para voltar ao ranking.",
        });
      }
      let next = U.linkArena(
          latest.current.s,
          client.credentials,
          profile.data.profile,
        ),
        note = "";
      if (defenses.ok) {
        const paid = U.applyArenaDefenses(
          next,
          defenses.data.defenses,
          defenses.data.elo,
        );
        next = paid.state;
        if (paid.ok) note = paid.message;
      }
      if (swiss.ok && swiss.data.run) {
        const synced = U.syncSwissRun(next, swiss.data.run);
        next = synced.state;
        const won = swissProfileMatch(next, swiss.data.run, synced.trophy);
        if (won) {
          note = synced.message;
          latest.current.record(won);
        }
      }
      set(next);
      setLink({
        ...seen,
        mode: "ONLINE",
        note,
        opponents: opponents.ok ? opponents.data.opponents : [],
        defenses: defenses.ok
          ? [...defenses.data.defenses].sort((a, b) => b.seq - a.seq)
          : [],
        swiss: swiss.ok ? swiss.data : null,
      });
    }
    void open();
    return () => {
      gone = true;
    };
  }, [attempt, set]);
  return {
    link,
    setLink,
    reconnect: () => {
      setLink(EMPTY);
      retry((n) => n + 1);
    },
    /** Cria a conta e já publica o quinteto como defesa. */
    register: async () => {
      const club = U.toOnlineClub(s);
      if (!club || !link.client) return t("ut.completeOQuintetoAntesDeEntrar");
      const answer = await link.client.register(club);
      if (!answer.ok) return answer.message;
      const { credentials, profile } = answer.data;
      latest.current.s = U.linkArena(latest.current.s, credentials, profile);
      // A senha da conta só vem uma vez: entra no clube de agora, mesmo que a pessoa tenha saído da aba.
      set((now) => now && U.linkArena(now, credentials, profile));
      setLink(EMPTY);
      retry((n) => n + 1);
      return t("ut.contaCriadaOSeuQuintetoJa");
    },
  };
}
