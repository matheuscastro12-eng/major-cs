import type { CallText } from "../../engine/callStory";
import { tk } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import { isPistolRound } from "../../engine/overtime";
import type { BuyType, LiveUnit, OpeningCall, Side, UtilityId, WeaponId } from "../../types";
import type { ServerMessage } from "../../engine/ut/protocol";

const NAMES = { VAI: tk("open.go"), SPLIT: tk("open.split"), RUSH: tk("open.rush"), STACK: tk("open.stack") } as const;
const WHOLE = { DEFAULT: tk("open.default"), MEIO: tk("open.mid"), AGRESSIVO: tk("open.push"), RECUADO: tk("open.back") } as const;
const NOTES = {
  VAI: tk("open.note.go"), SPLIT: tk("open.note.split"), RUSH: tk("open.note.rush"), STACK: tk("open.note.stack"),
  DEFAULT: tk("open.note.default"), MEIO: tk("open.note.mid"), AGRESSIVO: tk("open.note.push"), RECUADO: tk("open.note.back"),
} as const;
const partsOf = (call: OpeningCall) => /^(VAI|SPLIT|RUSH|STACK)_([AB])$/.exec(call);

/** "Vai B", "Split A", "Recuado": o nome que o jogador grita. */
export function openingName(call: OpeningCall): CallText {
  const at = partsOf(call);
  return at ? { key: NAMES[at[1] as keyof typeof NAMES], params: { site: at[2] } } : { key: WHOLE[call as keyof typeof WHOLE] };
}
/** O que o time faz com ela. */
export const openingNote = (call: OpeningCall): TranslationKey => NOTES[(partsOf(call)?.[1] ?? call) as keyof typeof NOTES];

export interface OnlineBuyOption {
  buy: BuyType;
  guns: WeaponId[];
  /** O que vem além da arma, no pistol. */
  gear?: { armor?: LiveUnit["armor"]; utilities?: UtilityId[]; kit?: boolean };
  name: TranslationKey;
  note: TranslationKey;
  /** Quanto cada jogador gasta. Só onde o valor é fixo: forçar e meia compra dependem do bolso. */
  cost?: number;
}

export const ONLINE_BUYS: readonly OnlineBuyOption[] = [
  { buy: "FULL", guns: ["AK-47", "AWP"], name: tk("freeze.full"), note: tk("freeze.fullNote") },
  { buy: "FORCE", guns: ["Galil", "MP9"], name: tk("coach.buyForce"), note: tk("freeze.forceNote") },
  { buy: "HALF", guns: ["MP9", "Desert Eagle"], name: tk("freeze.half"), note: tk("freeze.halfNote") },
  { buy: "ECO", guns: ["Glock-18"], name: tk("coach.buyEco"), note: tk("freeze.ecoNote") },
];

export function buysForRound(round: number, side: Side): readonly OnlineBuyOption[] {
  if (!isPistolRound(round)) return ONLINE_BUYS;
  const pistol: WeaponId = side === "CT" ? "USP-S" : "Glock-18";
  return [
    { buy: "FORCE", guns: [pistol], gear: { armor: "kevlar" }, name: tk("freeze.pistolArmor"), note: tk("freeze.pistolArmorNote"), cost: 650 },
    // Com $800, o kit de $400 deixa o CT com dinheiro para uma smoke; o TR leva as três granadas.
    side === "CT"
      ? { buy: "HALF", guns: [], gear: { kit: true, utilities: ["smoke"] }, name: tk("freeze.pistolUtil"), note: tk("freeze.pistolUtilNoteCt"), cost: 700 }
      : { buy: "HALF", guns: [], gear: { utilities: ["smoke", "flash", "he"] }, name: tk("freeze.pistolUtil"), note: tk("freeze.pistolUtilNote"), cost: 800 },
    { buy: "ECO", guns: [pistol], name: tk("freeze.pistolSave"), note: tk("freeze.pistolSaveNote"), cost: 0 },
  ];
}

/** O que o servidor diz da sala, fora a partida em si, e a última chamada que ele aceitou. */
export type OnlineRoom = Omit<Extract<ServerMessage, { type: "MATCH_STATE" }>, "type" | "seq" | "match" | "tape"> & {
  sent: { round: number; at: number; name: CallText } | null;
};

/** Dá para pedir pausa: sobrou alguma, e nenhuma minha está na fila nem correndo. */
export const canPause = (room: OnlineRoom): boolean => room.timeoutsLeft.you > 0 && !room.pauseNext.you && room.pause?.by !== "YOU";
