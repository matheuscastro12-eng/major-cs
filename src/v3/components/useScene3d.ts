// A cena 3D de uma partida: abre, cai e volta. Enquanto ela não está de pé, o minimapa segue o jogo.
import { useEffect, useReducer } from "react";
import { readGpu } from "../engine/render3d/device";
import type { Quality } from "../engine/render3d/environment";
import { noteTrouble } from "./report/trouble";
import { noteFall, noteHeavy, sceneQuality } from "./viewPrefs";

export type ScenePhase =
  /** Desenhando, ou abrindo atrás da tela de carregamento. */
  | "ON"
  /** Montando escondida, com o minimapa na frente. */
  | "BACK"
  /** O navegador recusou: daqui a pouco pergunta de novo. */
  | "WAIT"
  /** Desistiu. Só volta se a pessoa pedir. */
  | "OFF";
export interface SceneState {
  phase: ScenePhase;
  quality: Quality;
  /** Sobe a cada montagem: é a key do viewport. */
  build: number;
}
export type SceneEvent =
  /** A placa largou a cena. `opening` = ainda atrás da tela de carregamento, que continua na frente. */
  | { kind: "FELL"; opening: boolean }
  /** Medida antes de aparecer, a placa não dá conta do gráfico alto. */
  | { kind: "HEAVY" }
  | { kind: "REFUSED" }
  | { kind: "ALLOWED" }
  | { kind: "GAVE_UP" }
  | { kind: "UP" }
  /** A pessoa pediu, ou trocou o gráfico. */
  | { kind: "ASK"; quality: Quality };

/** Navegador que aceita e recusa em seguida não monta a cena para sempre: cada montagem ocupa a máquina por segundos. */
const MAX_BUILDS = 5;

export function nextScene(s: SceneState, e: SceneEvent): SceneState {
  const build = s.build + 1;
  switch (e.kind) {
    case "FELL":
      // Caiu até no leve: insistir só repete a queda.
      return s.quality === "high" ? { phase: e.opening ? "ON" : "BACK", quality: "low", build } : { ...s, phase: "OFF" };
    case "HEAVY":
      return s.quality === "high" ? { ...s, quality: "low", build } : s;
    case "REFUSED":
      return { ...s, phase: s.build < MAX_BUILDS ? "WAIT" : "OFF" };
    case "ALLOWED":
      return { ...s, phase: "BACK", build };
    case "GAVE_UP":
      return { ...s, phase: "OFF" };
    case "UP":
      return s.phase === "ON" ? s : { ...s, phase: "ON" };
    case "ASK":
      return { phase: "BACK", quality: e.quality, build };
  }
}

/** Depois de duas quedas seguidas o Chrome fecha o WebGL da página por uns dois minutos. */
const FIRST_MS = 1000;
const EVERY_MS = 20_000;
const MAX_ASKS = 15;

export function useScene3d(): [SceneState, (e: SceneEvent) => void] {
  const [state, send] = useReducer(nextScene, null, (): SceneState => ({ phase: "ON", quality: sceneQuality(), build: 0 }));
  const { phase, quality } = state;
  useEffect(() => {
    if (phase !== "WAIT") return;
    let asks = 0;
    const ask = () => {
      if (readGpu(true).ok) return send({ kind: "ALLOWED" });
      if (++asks >= MAX_ASKS) return send({ kind: "GAVE_UP" });
      id = window.setTimeout(ask, EVERY_MS);
    };
    let id = window.setTimeout(ask, FIRST_MS);
    return () => clearTimeout(id);
  }, [phase]);
  return [
    state,
    (e) => {
      if (e.kind === "FELL") {
        noteTrouble(`A cena 3D caiu no gráfico ${quality === "high" ? "alto" : "leve"}`);
        noteFall();
      }
      if (quality === "high" && (e.kind === "FELL" || e.kind === "HEAVY")) noteHeavy();
      send(e);
    },
  ];
}
