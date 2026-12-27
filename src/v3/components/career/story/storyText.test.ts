import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATALOGS, getLocale, setLocale } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import { career } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import type { FmCareerState } from "../../../engine/career/fmCareer";
import { ARCS } from "../../../engine/career/story/scenes";
import { ARC_NAME } from "../../../engine/career/story/story";
import type { ArcKind, InboxMessage, StoryArc } from "../../../engine/career/types";
import type { Names } from "./storyText";
import { choiceKey, choiceText, deedGroups, endingKey, letterText, moodText, sceneKey, warningKey } from "./storyText";

const pt = CATALOGS["pt-BR"];
/** O motivo da conversa troca o texto. Cena fora daqui tem um texto só. */
const VERSIONS: Record<string, string[]> = {
  "CHAMADA.ABRE": ["ESTREIA", "NOVO", "DE_NOVO"], "CHAMADA.PEDIDO": ["BEM", "MAL"], "VAGA.ABRE": ["NIVEL", "JOVEM", "BANCO"], "CONTRATO.ABRE": ["CURTO", "LONGO"], "META.SPLIT": ["BEM", "MAL"],
  "SAIDA.ABRE": ["FASE", "RELACAO", "TITULO", "NOTICIA"], "BRIGA.ABRE": ["CALL", "ATRASO", "RECURSO"], "CORPO.ABRE": ["PUNHO", "CABECA"],
  "TITULO.ABRE": ["PRIMEIRO", "MAJOR", "DE_NOVO1", "DE_NOVO2", "DE_NOVO3"], "QUEDA.ABRE": ["FINAL", "HUMILHADO", "CEDO"], "PROVOCA.ABRE": ["HUMILHOU", "CLASSICO", "INVEJA", "ANTES"],
  "TRETA.ABRE": ["ROUND", "MICROFONE", "PLACAR", "UTILITARIA"], "VAZOU.ABRE": ["VIDEO", "TREINO"], "POST.ABRE": ["INDIRETA", "RECLAMA", "MEME"], "TORCIDA.ABRE": ["FESTA", "COBRANCA"],
  "MANIA.ABRE": ["CADEIRA", "MUSICA", "LANCHE"], "MADRUGADA.ABRE": ["LIVE", "FACEIT"], "MESTRE.ABRE": ["PEDIU", "VIU"], "CONVITE.ABRE": ["SHOW", "CRIADORES"],
};
const kinds = Object.keys(ARCS) as ArcKind[];

describe("toda história tem texto", () => {
  const before = getLocale();
  beforeAll(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));
  const s = career();
  const [self, other] = F.orderedStarters(s);
  const arcAt = (kind: ArcKind, scene: string): StoryArc => ({ id: "x", kind, playerId: self.id, otherId: other.id, openedAbsWeek: 1, scene, dueAbsWeek: 1, path: [], status: "ATIVA", facts: { clubId: "g2", priceK: 100, rating: 1.3 } });

  it("cena, versão, resposta, final e cobrança", () => {
    const missing: string[] = [];
    const need = (key: TranslationKey) => { if (!pt[key]) missing.push(key); };
    for (const kind of kinds) {
      for (const [scene, spec] of Object.entries(ARCS[kind].scenes)) {
        for (const v of VERSIONS[`${kind}.${scene}`] ?? [""]) need(sceneKey({ kind, scene }, v));
        for (const choice of Object.keys(spec.choices({ state: s, arc: arcAt(kind, scene), self, other }))) need(choiceKey({ kind, scene }, choice));
      }
      for (const scene of Object.keys(ARCS[kind].endings)) need(endingKey({ kind, scene }));
    }
    for (const pledge of ["TITULAR_FIXO", "RENOVAR", "VAGA_MAJOR", "VOLTA"]) need(warningKey(pledge));
    expect(missing).toEqual([]);
  });

  it("o assunto da lista e o nome da ficha saem iguais no motor e na tela", () => {
    for (const kind of kinds) expect(pt[`story.${kind}.nome`]).toBe(ARC_NAME[kind]);
    for (const code of ["CHAMADA", "ESTRELA_CHAMA", "PROTAGONISTA", "VITRINE", "MAGOADO", "UNIDO", "RACHADO", "DUPLA", "DOR", "DESPEDIDA", "FECHADO", "CONTRARIADO", "EMBALO", "REVANCHE", "LIDO"] as const) {
      expect(moodText(code, "Zé")).toBe(F.moodName(code, "Zé"));
    }
  });

  it("nenhuma frase chega à tela com buraco, em meia temporada", () => {
    let state: FmCareerState = career("pain");
    const seen = new Set<string>();
    const lines: string[] = [];
    const read = (m: InboxMessage) => {
      const letter = m.story!;
      const names: Names = { SELF: String(letter.params.nick), OTHER: String(letter.params.other), BENCH: "reserva", CLUB: letter.params.club ? String(letter.params.club) : undefined };
      lines.push(letterText(letter), ...deedGroups(letter.deeds ?? [], names).flatMap((g) => [g.label, ...g.lines]));
      if (letter.recall) lines.push(choiceText(letter.recall, letter.recall.choice, letter.params));
      for (const o of F.storyOptions(state, m)) lines.push(choiceText(letter, o.id, letter.params), ...deedGroups(o.choice.deeds, names, o.choice.next, o.fates).flatMap((g) => [g.label, ...g.lines]));
    };
    for (let day = 0; day < 91; day++) {
      for (const m of state.inbox) if (m.story && !seen.has(m.id)) { seen.add(m.id); read(m); }
      for (const m of state.inbox) if (!m.answered && m.choices.length) state = F.answerInboxMessage(state, m.id, m.choices[day % m.choices.length].id);
      for (let i = 0; i < 12; i++) {
        const step = F.stepCareerDay(state);
        state = step.state;
        if (step.moved) break;
        const stop = step.stop!;
        if (stop.kind === "FIXTURE") state = F.delegateCurrentFixture(state, F.getDayContext(state).fixture!.key);
        else if (stop.kind === "LINEUP") state = F.completeLineup(state);
        else state = F.resolveDecision(state, stop.id, stop.kind === "SALE" ? "DECLINE" : F.getDecisionChoices(state, stop.id).at(-1)!).state;
      }
    }
    expect(seen.size).toBeGreaterThan(8);
    expect(lines.filter((x) => /[{}]|undefined|NaN/.test(x) || !x.trim())).toEqual([]);
  }, 30000);
});
