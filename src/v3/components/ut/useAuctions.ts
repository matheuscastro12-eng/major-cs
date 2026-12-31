// O leilão anda sozinho, e andar não muda o save: a tela desenha o mercado na hora de agora, a partir do que está gravado. Só vira
// gravação o que aconteceu com a pessoa: vendeu, levou, cobriram o lance dela. E antes disso a conta é consultada, porque outro
// aparelho pode ter jogado: quem só abriu o jogo nunca escolhe entre dois saves.
import { useLayoutEffect, useReducer } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../../engine/ut/utEngine";
import { hydrateUtStateFromServer, isUtAuthenticated, syncUtClubMarketSync } from "../../engine/ut/clubSync";
import { cloud, useAnswer, useCloud } from "../account/cloud";

/** Até onde o mercado de cada save já andou nesta aba. `news`: algo aconteceu com a pessoa e ainda não está gravado. */
const walked = new WeakMap<U.UtState, { state: U.UtState; news: boolean }>();

/** O clube para desenhar: o que está gravado, com o mercado na hora de agora e o que já fechou para a pessoa. */
export function useAuctions(tab: string, saved: U.UtState | null, set: Dispatch<SetStateAction<U.UtState | null>>): U.UtState | null {
  const answer = useAnswer("ut"),
    // O álbum vende a carta que falta, se ela estiver no mercado agora.
    watching = tab === "mercado" || tab === "album",
    [, redraw] = useReducer((n: number) => n + 1, 0);
  // Antes de pintar: o mercado de duas horas atrás não chega a aparecer.
  useLayoutEffect(() => {
    // A Casa só quer saber do que fechou para a pessoa.
    if (!saved || !(watching || (tab === "hub" && answer === "clear" && U.inAuction(saved)))) return;
    let asked = false;
    const sync = () => {
      if (watching && document.hidden) return;
      // Save de antes de o mercado ter hora marca a hora, uma vez na vida.
      const at = walked.get(saved) ?? { state: saved, news: saved.market.syncedAt === undefined },
        { state, events } = U.resolveExpiredAuctions(at.state),
        news = at.news || events.length > 0;
      walked.set(saved, { state, news });
      redraw();
      if (!news || asked || answer !== "clear") return;
      asked = true;
      if (isUtAuthenticated()) {
        void syncUtClubMarketSync().then((res) => {
          // Resposta sem o clube do servidor (endpoint indisponível): segue a conferência da conta, como antes.
          if (!res.ok || !res.club) return checkAccount();
          if (res.changed) set((v) => (v ? hydrateUtStateFromServer(v, res.club) : v));
        });
      } else checkAccount();
    };
    const checkAccount = () => {
      void cloud.check().then(() => {
        if (useCloud.getState().views.ut.phase !== "offline") set((v) => (v === saved ? walked.get(saved)!.state : v));
      });
    };
    sync();
    if (!watching) return;
    const timer = setInterval(sync, 1000);
    return () => clearInterval(timer);
  }, [tab, watching, saved, set, answer]);
  const at = saved && walked.get(saved);
  return at && (watching || at.news) ? at.state : saved;
}
