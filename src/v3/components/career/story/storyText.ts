// As frases das histórias. O motor guarda códigos e números; a chave do texto sai da cena, da versão e da escolha.
import { CATALOGS, formatNumber, t, td } from "../../../i18n";
import type { TranslationKey, TranslationParams } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import type { Deed, NextStep, StoryLetter, StoryParams, Trait, Who } from "../../../engine/career/types";
import { ppText } from "../deal/dealText";
import { signed } from "../fmText";
import { mapName, moneyK } from "../fmWeek";
import { cash } from "../spotText";

const has = (key: string): key is TranslationKey => key in CATALOGS["pt-BR"];
/** Do texto mais específico ao mais geral: vale o primeiro que existe. */
const first = (...keys: string[]): TranslationKey => (keys.find(has) ?? keys[0]) as TranslationKey;

type Line = Pick<StoryLetter, "kind" | "scene">;
export const sceneKey = ({ kind, scene }: Line, v?: string | number) => first(`story.${kind}.${scene}_${v}`, `story.${kind}.${scene}`);
export const choiceKey = ({ kind, scene }: Line, choice: string) => first(`story.${kind}.${scene}.${choice}`, `story.${kind}.${choice}`);
export const endingKey = ({ kind, scene }: Line) => first(`story.${kind}.fim.${scene}`, `story.fim.${scene}`);
export const warningKey = (pledge: string | number | undefined) => first(`story.cobra.${pledge}`);

const RATING = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
const rating = (n: number) => formatNumber(n, RATING);
/** Dinheiro, mapa e rating no formato do idioma de agora. */
const shown = (params: StoryParams): TranslationParams => Object.fromEntries(Object.entries(params).map(([k, v]) => [
  k, typeof v === "string" ? (k === "map" ? mapName(v) : k === "city" ? td(v) : v) : k.endsWith("K") ? cash(v) : k === "rating" ? rating(v) : formatNumber(v),
]));

/** O que a pessoa escreveu: a cena, o final ou a cobrança. */
export function letterText(letter: StoryLetter): string {
  const { scene, end, params } = letter;
  return t(scene === F.WARNING ? warningKey(params.pledge) : end ? endingKey(letter) : sceneKey(letter, params.v), shown(params));
}
/** Por que a carta fechou sem resposta: alguém da conversa saiu do clube, ou a escalação resolveu o assunto antes. */
export const goneText = ({ kind, params }: StoryLetter, gone: NonNullable<StoryLetter["gone"]>): string =>
  t(gone !== "OTHER" ? `story.gone.${gone}` : kind === "VAGA" ? "story.gone.VAGA" : "story.gone.BRIGA", shown(params));
/** O que o técnico pode dizer, ou disse. `params` são os nomes e números da mesma conversa. */
export const choiceText = (said: Line, choice: string, params: StoryParams = {}): string => t(choiceKey(said, choice), shown(params));

export const temperText = (temper: F.Temper) => t(`story.temper.${temper}`);
export const personaText = ({ temper, ambition, nerve }: F.Person): string[] => [temperText(temper), t(`story.ambition.${ambition}`), t(`story.nerve.${nerve}`)];
/** Por que quem não estava na conversa gostou ou não. */
export const traitText = (trait: Trait): string => t(first(`story.temper.${trait}`, `story.ambition.${trait}`, `story.nerve.${trait}`));

const VOICES = 2;
/** Como esta pessoa abre a conversa. A mesma carta começa sempre igual. */
export const openerText = (letterId: string, temper: F.Temper): string => t(`story.voice.${temper}.${F.voiceOf(letterId, VOICES) === 0 ? 1 : 2}`);
export const reactionText = (who: F.Temper | "CONSELHO" | "IMPRENSA" | "RIVAL", good: boolean): string => t(`story.react.${who}.${good ? "good" : "bad"}`);

/** Quem é quem na conversa, e o clube do outro lado. */
export type Names = Partial<Record<Who | "CLUB", string>>;
export type Tone = "gain" | "cost" | "change" | "breaks" | "promise" | "goal" | "stake" | "risk" | "then";
/** Na ordem em que se lê: o que vem, o que vai, o que fica devendo e o que pode dar errado. */
const TONES: Tone[] = ["gain", "cost", "change", "breaks", "promise", "goal", "stake", "risk", "then"];
/** Linhas com o mesmo rótulo, juntas. */
export interface DeedGroup { tone: Tone; label: string; lines: string[] }

const factor = (n: number) => formatNumber(n, { maximumFractionDigits: 1 });
const side = (good: boolean): Tone => (good ? "gain" : "cost");

/** O que uma resposta ou um final faz, na mesma lista que o motor aplica. Quem é quem vem de fora: depois da troca, o banco já mudou. */
export function deedGroups(deeds: Deed[], names: Names, next?: NextStep, fates?: F.StoryOption["fates"]): DeedGroup[] {
  const nameOf = (who: Who) => names[who] ?? "—";
  const fate = (key: "story.deed.FALLS" | "story.deed.LANDS" | "story.deed.WIN" | "story.deed.LOSE", list?: Deed[], tone: Tone = "risk"): [Tone, string][] =>
    (list?.length ? [[tone, t(key, { what: deedGroups(list, names).flatMap((g) => g.lines).join(" · ") })]] : []);
  const lines = deeds.flatMap((d): [Tone, string][] => {
    switch (d.do) {
      // A folga começa a contar na semana seguinte. A lista de promessas mostra a mesma palavra já correndo, sem isso.
      case "PLEDGE": return [["promise", d.kind === "FOLGA" ? t("story.deed.FOLGA", { target: d.target ?? 0, weeks: d.weeks }) : pledgeText(d.kind, nameOf(d.who), d.weeks, d.target)]];
      case "BREAK": return [["breaks", t("story.deed.BREAK", { nick: nameOf(d.who) })]];
      case "GOAL": return [["goal", goalText(d)], ["stake", t("story.deed.STAKE", { reward: d.reward, penalty: d.penalty, moneyK: cash(d.moneyK) })]];
      case "STRETCH": return [[d.money > 1 ? "goal" : "gain", t("story.deed.STRETCH", { from: d.from, to: d.to, money: factor(d.money) })]];
      case "FIELD": return [[side(d.pp > 0), d.vs ? t("story.deed.FIELD_VS", { mood: moodText(d.code), pp: ppText(d.pp), club: names.CLUB ?? "—" }) : t("story.deed.FIELD", { mood: moodText(d.code, d.who && nameOf(d.who)), pp: ppText(d.pp), weeks: d.weeks })]];
      case "MARKET": return [["change", t(d.factor > 1 ? "story.deed.MARKET_UP" : "story.deed.MARKET_DOWN", { nick: nameOf(d.who), factor: factor(d.factor), weeks: d.weeks })]];
      case "GROWTH": return [["gain", t("story.deed.GROWTH", { nick: nameOf(d.who), factor: factor(d.factor), weeks: d.weeks })]];
      case "ASK": return [[side(d.pct < 0), t(d.pct < 0 ? "story.deed.ASK_LESS" : "story.deed.ASK_MORE", { nick: nameOf(d.who), pct: Math.round(Math.abs(d.pct) * 100) })]];
      case "SWAP": return [["change", t("story.deed.SWAP", { up: nameOf(d.up), down: nameOf(d.down) })]];
      case "RENEW": return [["change", t("story.deed.RENEW", { nick: nameOf(d.who), salaryK: cash(d.salaryK), months: d.months })]];
      case "OFFER": return [["change", t(d.when ? `story.deed.OFFER_${d.when}` : "story.deed.OFFER", { nick: nameOf(d.who), priceK: cash(d.priceK) })]];
      case "PAIR": return [[side(d.by > 0), t("story.deed.PAIR", { nick: nameOf("SELF"), other: nameOf("OTHER"), by: signed(d.by) })]];
      case "BOND": return [[side(d.by > 0), t("story.deed.BOND", { nick: nameOf(d.who), by: signed(d.by) })]];
      case "MORALE": return [[side(d.by > 0), t("fm.note.morale", { nick: nameOf(d.who), delta: signed(d.by) })]];
      case "BOOK": return [[side(d.by > 0), t("story.deed.BOOK", { by: signed(d.by) })]];
      case "REST": return [["cost", d.days === 0 ? t("story.deed.REST_0") : d.days === 1 ? t("story.deed.REST_1") : t("story.deed.REST", { days: d.days })]];
      case "BODY": {
        const load = { fatigue: signed(d.fatigue), burnout: signed(d.burnout) };
        return [[side(d.fatigue < 0), d.who === "SQUAD" ? t("story.deed.BODY_SQUAD", load) : t("story.deed.BODY", { nick: nameOf(d.who), ...load })]];
      }
      case "BOARD": return [[side(d.by > 0), t("story.deed.BOARD", { by: signed(d.by) })]];
      case "FANS": return [[side(d.by > 0), t("story.deed.FANS", { by: signed(d.by) })]];
      case "RIVAL": return [["change", t("story.deed.RIVAL", { club: names.CLUB ?? "—", by: signed(d.by) })]];
      case "MONEY": return [d.k < 0 ? ["cost", t("story.deed.PAY", { k: cash(-d.k) })] : ["gain", t("story.deed.MONEY", { k: cash(d.k) })]];
      case "ADAPT": return [["gain", t("story.deed.ADAPT", { nick: nameOf(d.who), weeks: d.weeks })]];
      case "RISK": return [["risk", t("story.deed.RISK", { pct: d.pct })], ...fate("story.deed.FALLS", fates?.bad), ...fate("story.deed.LANDS", fates?.good)];
      case "FORM": return [["stake", t("story.deed.FORM", { nick: nameOf("SELF"), rating: rating(d.rating), weeks: d.weeks })]];
      case "RETIRE": return [["change", t(d.staff ? "story.deed.RETIRE_STAFF" : "story.deed.RETIRE", { nick: nameOf(d.who) })]];
    }
  });
  if (next && "rematch" in next) lines.push(["then", t("story.deed.REMATCH", { club: names.CLUB ?? "—" })], ...fate("story.deed.WIN", fates?.good, "stake"), ...fate("story.deed.LOSE", fates?.bad, "stake"));
  if (next && "scene" in next) lines.push(["then", t("story.deed.NEXT", { weeks: next.weeks })]);
  return TONES.flatMap((tone) => {
    const mine = lines.filter(([x]) => x === tone).map(([, text]) => text);
    return mine.length ? [{ tone, label: t(`story.ui.${tone}`), lines: mine }] : [];
  });
}

const goalText = (d: Extract<Deed, { do: "GOAL" }>): string =>
  d.kind === "TITULOS" ? t("story.deed.GOAL_TITULOS")
    : d.kind === "JOVENS" ? t((d.young ?? 1) > 1 ? "story.deed.GOAL_JOVENS" : "story.deed.GOAL_JOVEM", { target: d.target, young: d.young ?? 1 })
      : t("story.deed.GOAL_VITORIAS", { target: d.target, weeks: d.weeks ?? 0 });

/** O que foi prometido, com nome, número e prazo. */
export const pledgeText = (kind: F.PlayerPromiseKind, nick: string, weeks: number, target?: number): string =>
  t(`story.pledge.${kind}`, { nick, weeks, target: kind === "AUMENTO_SALARIAL" ? moneyK(target ?? 0) : target ?? F.starterWeeks(weeks) });

const MOOD: Record<F.MoodCode, TranslationKey> = {
  CHAMADA: "data.mood.chamadaCom", ESTRELA_CHAMA: "data.mood.aEstrelaChama", PROTAGONISTA: "data.mood.comABola", VITRINE: "data.mood.naVitrine",
  MAGOADO: "data.mood.magoado", UNIDO: "data.mood.vestiarioFechado", RACHADO: "data.mood.vestiarioRachado", DUPLA: "data.mood.duplaReconciliada",
  DOR: "data.mood.jogaComDor", DESPEDIDA: "data.mood.ultimaTemporada", FECHADO: "data.mood.fechadoComVoce", CONTRARIADO: "data.mood.contrariado",
  EMBALO: "data.mood.embalo", REVANCHE: "data.mood.revanche", LIDO: "data.mood.lido",
};
export const moodText = (code: F.MoodCode, nick = ""): string => t(MOOD[code], { a: nick });

/** Por que a relação mudou: "Promessa quebrada: Renovar o contrato (−24)". */
export function whyText({ code, by, about = "" }: F.BondNote): string {
  const pledge = td(F.PROMISE_CATALOG[about as F.PlayerPromiseKind]?.label ?? "");
  return `${t(`story.why.${code}`, { pledge, nick: about, story: code === "CONVERSA" ? t(`story.${about}.nome` as TranslationKey) : "" })} (${signed(by)})`;
}
/** O lance que ainda é assunto: "1v3 contra MOUZ, semana 5". */
export const featText = ({ feat, n, rival, week }: NonNullable<ReturnType<typeof F.featOf>>): string => t(`story.feat.${feat}`, { n, rival, week });
/** O que a relação de hoje muda, em campo e na renovação. */
export function bondNow(s: F.FmCareerState, playerId: string): string {
  const pp = F.storyChips(s).find((c) => c.playerId === playerId && (c.code === "FECHADO" || c.code === "CONTRARIADO"))?.pp,
    level = F.bondLevel(F.bondOf(s, playerId)),
    // Só entra em campo quem é titular, e o vestiário conta até três a favor e dois contra.
    shown = pp || (level !== "FECHADO" && level !== "ROMPIDO") ? level : level === "FECHADO" ? "BEM" : "FRIO";
  return t(`story.now.${shown}`, { pp: ppText(pp ?? 0), pct: Math.abs(Math.round(F.bondAsk(s, playerId) * 100)) });
}
