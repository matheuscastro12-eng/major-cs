import { formatNumber } from "../i18n";
import type { CallText } from "../engine/callStory";
import type { Climax } from "../engine/climax";
import { getOpponentScore, getUserScore } from "../engine/liveMatch";
import type { LiveMatchState, LiveUnit, Side } from "../types";

/** Quem fez o lance e o que ele foi. Siglas e números são os do jogo em qualquer idioma. */
export interface Feat {
  nick: string;
  side: Side;
  big: string;
  line: CallText;
}

export function featOf(m: LiveMatchState, climax: Climax): Feat | null {
  const unit = m.units.find((u) => u.id === climax.unitId);
  if (!unit) return null;
  const { nick, side } = unit;
  if (climax.kind === "MAP") return { nick, side, big: `${getUserScore(m)}–${getOpponentScore(m)}`, line: { key: "feat.map" } };
  if (climax.kind === "DEFUSE") return { nick, side, big: `${formatNumber(Math.round(m.c4TimerSec * 10) / 10)} s`, line: { key: "feat.defuse" } };
  return { nick, side, big: climax.kind === "CLUTCH" ? `1v${climax.against ?? 1}` : climax.kind, line: { key: "feat.kills", params: { count: unit.kills } } };
}

/** Sobrou um contra vários: o instante antes de a pessoa decidir por ele. */
export const aloneFeat = ({ nick, side }: LiveUnit, against: number): Feat => ({ nick, side, big: `1v${against}`, line: { key: "feat.turn", params: { nick } } });
