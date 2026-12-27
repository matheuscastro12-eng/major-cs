// Frases das jogadas: o domínio, o ritmo, de onde vem cada ponto e contra quem ela serve. O motor guarda números; o idioma entra só aqui.
import type { Play } from "../../../data/plays";
import { currentVetoAction } from "../../../engine/career";
import * as F from "../../../engine/career/fmCareer";
import { edgeLine } from "../../../engine/playRead";
import { playTitle } from "./playTitle";
import { t, td, tk } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import type { PlayMastery } from "../../../types";
import { callTitle, nickOf } from "../fmText";
import { mapName } from "../fmWeek";
import type { FmWeek } from "../fmWeek";
import { ROLE } from "../roles";
import { placeText } from "./places";

export const MASTERY: Record<PlayMastery, TranslationKey> = { RAW: "plays.mastery.RAW", DRILLED: "plays.mastery.DRILLED", SHARP: "plays.mastery.SHARP" };
export const TEMPO: Record<Play["tempo"], TranslationKey> = { fast: "plays.tempo.fast", mid: "plays.tempo.mid", late: "plays.tempo.late" };
export const PACES = [
  ["PADRAO", tk("tactics.padrao"), tk("tactics.temposNormaisDeExecucaoERotacao")],
  ["AGRESSIVO", tk("tactics.agressivo"), tk("tactics.antecipaAEntradaTrOuA")],
  ["LENTO", tk("tactics.lento"), tk("tactics.seguraAExecucaoTrOuEspera")],
  ["ANTI_STRAT", tk("tactics.antiStrat"), tk("tactics.jogaEmCimaDoRelatorioDe")],
] as const;

/** O que cabe ao técnico no veto do próximo jogo. null = fechado, já jogado, ou sem adversário. */
export const vetoTurn = ({ veto, liveMatch }: F.FmCareerState, { opponent, played }: FmWeek) =>
  (opponent && !veto.completed && !liveMatch && !played ? currentVetoAction(veto) : null);

/** O treino de um dia como a agenda o escreve: a jogada pelo nome, o resto pelo tipo. */
export const trainingName = (s: F.FmCareerState, { kind, callId }: F.TrainingBlock, lesson?: F.PlayLesson): string => (callId ? callTitle(callId) : lesson ? playTitle(lesson.playId, F.ownPlays(s)) : td(F.TRAINING_BLOCKS[kind].label));

/** O nome do plano contra o favorito, como a página do jogo o chama. */
export const planName = ({ path, star, mapId }: F.PlanWeek): string =>
  (path === "STAR" ? t("upset.STAR", { star: star!.nick }) : path === "HOME" ? t("upset.HOME", { map: mapName(mapId!) }) : t(`upset.${path}`));

const first = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
const share = (key: "plays.vs.share" | "plays.vs.aim", what: string, r: F.PlayReason) => first(t(key, { what, theirs: r.theirs ?? 0, usual: r.usual ?? 0 }));

/** O que eles fazem e esta jogada pune, ou alimenta: "defesa que roda cedo". */
export function edgeText(e: F.PlayEdge): string {
  const { key, params } = edgeLine(e);
  return t(key, params);
}
export const edgesText = (edges: readonly F.PlayEdge[]): string => first(edges.map(edgeText).join(", "));

/** O que ela fez da última vez: os rounds, as granadas e os atrasos. */
export const lastText = ({ won, total, asked, out, late }: { won: number; total: number; asked?: number; out?: number; late?: number }): string =>
  [t("plays.tallyOf", { won, total }), asked && t("live.run.nades", { out: out ?? 0, asked }), late && t("live.run.lateTimes", { n: late, total })].filter(Boolean).join(", ");

/** De onde vêm os pontos da jogada, uma parcela por linha. */
export function reasonText(s: F.FmCareerState, p: F.PlayOn, r: F.PlayReason): string {
  switch (r.of) {
    case "LEVEL":
      return t("plays.why.level", { level: Math.round(p.level) });
    case "STAR":
      return t("plays.why.star", { nick: r.playerId ? nickOf(s, r.playerId) : "—", role: td(ROLE[p.play.star]) });
    case "LIGHT":
      return share("plays.vs.share", t(r.pp < 0 ? "plays.vs.full" : "plays.vs.light", { site: r.site ?? "" }), r);
    case "LEAN":
      return share("plays.vs.aim", t("plays.vs.hits", { site: r.site ?? "" }), r);
    case "HABIT":
    case "STYLE":
      return first(edgeText({ of: r.of, habit: r.habit, style: r.style, pp: r.pp }));
    case "DESIGN":
      return t("design.why");
    case "FRESH":
      return t(r.pp > 0.3 ? "plays.why.fresh" : r.pp < -0.3 ? "plays.why.known" : "plays.why.seen");
    case "REPEAT":
      return r.site ? t("plays.why.crowded", { site: r.site }) : t("plays.why.repeat", { n: Math.max(1, Math.round(p.calls)) });
  }
}

/** O motivo que mais marca a jogada como boa contra este adversário, ou vazio. */
export function bestAgainst(p: F.PlayOn): F.PlayEdge | null {
  const edge = F.mainEdge(p.reasons);
  return edge && edge.pp > 0 ? edge : null;
}

/** "Rampa → Bomb A": de onde ele sai e onde ele chega. */
export const pathText = (play: Play, stops: readonly string[]): string =>
  [...new Set([stops[0], stops[stops.length - 1]].map((at) => placeText(play.mapId, at)))].join(" → ");
