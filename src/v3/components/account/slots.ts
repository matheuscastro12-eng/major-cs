// O que é cada save: em que história está, até onde foi e o que a pessoa reconhece nele.
import type { Mark } from "../../../state/cloudRules";
import type { SlotId } from "../../../state/cloudSync";
import { isNewerSave } from "../../engine/career/diary";
import * as C from "../../engine/career/careerSlots";
import * as F from "../../engine/career/fmCareer";
import * as P from "../../engine/profile";
import * as S from "../../engine/solo/soloCareer";
import type { SaveStorage } from "../../engine/storage";
import * as U from "../../engine/ut/utEngine";
import type { RealClub } from "../../data/realTeams";
import type { DeskView } from "../career/careerDesk";
import { careerSlot, slotNoOf } from "./names";
import type { CareerSlot } from "./ui";

export const SAVE_KEYS: Record<SlotId, string> = {
  profile: P.PROFILE_SAVE_KEY,
  manager: C.slotKey(1),
  "manager-2": C.slotKey(2),
  "manager-3": C.slotKey(3),
  "manager-4": C.slotKey(4),
  "manager-5": C.slotKey(5),
  solo: S.SOLO_SAVE_KEY,
  ut: U.UT_SAVE_KEY,
};

/** Abre um texto com o carregador do próprio jogo, sem encostar no que está gravado. */
const from = (text: string): SaveStorage => ({ getItem: () => text, setItem() {} });
const loaders = {
  profile: (text: string) => P.loadProfile(from(text)),
  solo: (text: string) => S.loadSoloCareer(from(text)),
  ut: (text: string) => U.loadUtState(from(text)),
};
const career = (text: string) => F.loadFmCareer(from(text));
const open = { ...loaders, ...(Object.fromEntries(C.SLOTS.map((n) => [careerSlot(n), career])) as Record<CareerSlot, typeof career>) };
/** Um defeito no carregador é "este jogo não abre", nunca uma tela quebrada. */
function safe<T>(run: () => T): T | null {
  try {
    return run();
  } catch {
    return null;
  }
}
/** loadProfile devolve um perfil novo quando não entende o texto: aqui isso é "não abre". */
export const openProfile = (text: string) =>
  safe(() => {
    const raw = JSON.parse(text) as P.UserProfile,
      p = open.profile(text);
    return raw.version === p.version && raw.nick === p.nick && raw.xp === p.xp ? p : null;
  });

/** O texto que o jogo grava assim que abre o save. */
export const reopened = (slot: SlotId, text: string) => JSON.stringify(safe(() => open[slot](text)));

/** O último save lido em cada lugar. Conferir cinco carreiras com a conta não abre de novo as que não mudaram. */
const marked = new Map<SlotId, { text: string; mark: Mark | null }>();
export function markOf(slot: SlotId, text: string): Mark | null {
  const known = marked.get(slot);
  if (known?.text === text) return known.mark;
  const mark = readMark(slot, text);
  marked.set(slot, { text, mark });
  return mark;
}
function readMark(slot: SlotId, text: string): Mark | null {
  return safe((): Mark | null => {
    if (slot === "profile") {
      const p = openProfile(text);
      return p && { story: "perfil", reach: [p.xp, p.stats.matchesPlayed] };
    }
    if (slotNoOf(slot)) {
      const s = career(text);
      // Carreira de antes do sorteio próprio só tem o clube para se identificar. A de um jogo mais novo abre, mas este não a grava.
      return s && !isNewerSave(s) ? { story: s.matchSalt ?? `antes:${s.userClubId}`, reach: [s.season, s.week, s.diary?.day ?? 0, s.nextSerial] } : null;
    }
    if (slot === "solo") {
      const s = open.solo(text);
      return s && { story: String(s.seed), reach: [s.season, s.week, s.careerStats.maps, s.nextSerial] };
    }
    const u = open.ut(text);
    return u && { story: String(u.seed), reach: [u.record.wins + u.record.losses, u.nextSerial] };
  });
}

/** O que aparece na tela quando a pessoa precisa reconhecer um save. */
export interface SaveCard {
  /** Clube, ou o nick do jogador. */
  name: string;
  /** Escudo: o id e, no Manager, o elenco de clubes do próprio save. */
  crest?: { id: string; clubs?: F.FmCareerState["clubs"] };
  /** Solo: o clube em que o jogador está. */
  club?: string;
  season?: number;
  week?: number;
  /** Manager: dois saves da mesma semana só se distinguem pelo dia. */
  day?: number;
  titles?: number;
  /** Ultimate. */
  division?: U.UtState["division"];
  record?: { wins: number; losses: number };
  cards?: number;
}

export const managerCard = (s: F.FmCareerState): SaveCard => {
  const club = F.getUserClub(s);
  return { name: s.saveName ?? club.name, crest: { id: club.id, clubs: s.clubs }, season: s.season, week: s.week, day: s.diary?.day, titles: s.honours?.filter((h) => h.place?.[1] === 1).length ?? 0 };
};
export const soloCard = (s: S.SoloCareerState): SaveCard => {
  const club = S.getSoloClub(s);
  return { name: s.player.nick, crest: club ? { id: club.id } : undefined, club: club?.name, season: s.season, week: s.week, titles: s.awards.filter((a) => a.kind === "TROFEU").length };
};
export const utCard = (u: U.UtState): SaveCard => ({ name: u.clubName, division: u.division, record: u.record, cards: u.clubCards.length });

/** Os saves que estão abertos agora. */
export type Cards = Record<Exclude<SlotId, "profile">, SaveCard | null>;
/** A ficha de uma carreira estacionada, no mesmo formato da que está aberta. */
export const parkedCard = ({ club, label, season, week, day, titles }: C.SlotCard): SaveCard => ({ name: label ?? club.name, crest: { id: club.id, clubs: [club as RealClub] }, season, week, day, titles });
export function cardsOf({ slot, slots }: Pick<DeskView, "slot" | "slots">, f: F.FmCareerState | null, s: S.SoloCareerState | null, u: U.UtState | null): Cards {
  const careers = C.SLOTS.map((n) => [careerSlot(n), n === slot ? f && managerCard(f) : (({ card }) => card && parkedCard(card))(slots[n - 1])]);
  return { ...(Object.fromEntries(careers) as Record<CareerSlot, SaveCard | null>), solo: s && soloCard(s), ut: u && utCard(u) };
}

/** null para o perfil e para o que este jogo não abre. */
export function cardOf(slot: SlotId, text: string): SaveCard | null {
  return safe(() => {
    if (slotNoOf(slot)) {
      const s = career(text);
      return s && managerCard(s);
    }
    if (slot === "solo") {
      const s = open.solo(text);
      return s && soloCard(s);
    }
    const u = slot === "ut" ? open.ut(text) : null;
    return u && utCard(u);
  });
}
