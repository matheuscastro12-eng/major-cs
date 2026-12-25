// Toda gravação do jogo passa por aqui: primeiro neste aparelho, depois na conta.
import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as P from "../../engine/profile";
import * as S from "../../engine/solo/soloCareer";
import * as U from "../../engine/ut/utEngine";
import type { ManagerSave } from "../career/managerSave";
import { cloud, connect, touched, writeLocal } from "./cloud";

type Set<T> = Dispatch<SetStateAction<T>>;

export function useSaves({ save, p, s, u, profile, solo, ut, playing }: {
  save: ManagerSave;
  p: P.UserProfile;
  s: S.SoloCareerState | null;
  u: U.UtState | null;
  profile: Set<P.UserProfile>;
  solo: Set<S.SoloCareerState | null>;
  ut: Set<U.UtState | null>;
  /** Com a partida na tela, nenhum save é trocado. */
  playing: boolean;
}) {
  // No primeiro desenho, antes de os efeitos abaixo regravarem o que acabou de ser aberto.
  useState(() => cloud.woke());
  useEffect(() => writeLocal("profile", p, () => P.saveProfile(p)), [p]);
  useEffect(() => {
    if (s) writeLocal("solo", s, () => S.saveSoloCareer(s));
  }, [s]);
  useEffect(() => {
    if (u) writeLocal("ut", u, () => U.saveUtState(u));
  }, [u]);
  useEffect(() => {
    let { revision } = save.read();
    return save.subscribe(() => {
      const now = save.read();
      if (now.revision !== revision) touched("manager");
      ({ revision } = now);
    });
  }, [save]);
  useEffect(
    () =>
      connect({
        profile: () => profile(P.loadProfile()),
        manager: save.reload,
        solo: () => solo(S.loadSoloCareer()),
        ut: () => ut(U.loadUtState()),
        loose: () => {
          const { state, status } = save.read();
          return state && (status === "FAILED" || status === "SESSION") ? JSON.stringify(state) : null;
        },
      }),
    [save, profile, solo, ut],
  );
  useEffect(() => cloud.hold(playing), [playing]);
}
