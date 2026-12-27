// O Road to Pro: criar o jogador, assinar o primeiro contrato e viver a carreira na casca dele.
import { useState } from "react";
import { flushSync } from "react-dom";
import type * as S from "../engine/solo/soloCareer";
import { arrive, travel } from "./motion/screen";
import { titleOf } from "./motion/title";
import Creation from "./solo/create/Creation";
import Signing from "./solo/create/Signing";
import SoloShell from "./solo/shell/SoloShell";
import type { SoloTools } from "./solo/shell/SoloShell";

/** Do contrato para a primeira semana: o escudo vai para o menu, e a semana entra em ordem. */
function enterWeek(change: () => void) {
  const main = () => document.querySelector("main");
  travel(main(), main, () => {
    flushSync(change);
    window.scrollTo(0, 0);
    const week = document.querySelector("[data-screen-in]");
    arrive(week, "in");
    titleOf(week)?.focus({ preventScroll: true });
  });
}

/**
 * A carreira que acabou de nascer já está gravada, e a tela mostra o contrato até a pessoa começar.
 * Mora na raiz: é ela que tira o cabeçalho do jogo quando a casca entra.
 */
export type SoloBirth = { signing: number | null; hold: (seed: number | null) => void };

export default function Solo({ s, set, nick, tab, sub, item, birth, ...tools }: SoloTools & {
  s: S.SoloCareerState | null;
  set: (s: S.SoloCareerState) => void;
  nick: string;
  tab: string;
  /** Seção do portal e o que ela abre: #solo/hltv/<sub>/<item>. */
  sub: string;
  item?: string;
  birth?: SoloBirth;
}) {
  const [own, keep] = useState<number | null>(null),
    { signing, hold } = birth ?? { signing: own, hold: keep };
  if (!s) return <Creation nick={nick} sign={(born) => { hold(born.seed); set(born); }} />;
  if (signing === s.seed) return <Signing s={s} begin={() => enterWeek(() => hold(null))} />;
  return <SoloShell s={s} set={set} tab={tab} sub={sub} item={item} {...tools} />;
}
