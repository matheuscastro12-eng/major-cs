// A carta na tela quando a resposta não pode ser dada: alguém saiu do clube, ou a venda não teria efeito.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { career, setPlayers, stage, starters } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import StoryReader from "./StoryReader";

const letter = (s: F.FmCareerState) => s.inbox.find((m) => m.story?.arcId === "arco")!;
const show = (s: F.FmCareerState) => renderToStaticMarkup(<StoryReader s={s} set={() => {}} m={letter(s)} letter={letter(s).story!} top={null} foot={null} />);
const without = (s: F.FmCareerState, id: string): F.FmCareerState =>
  ({ ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.id !== id) } : c)) });

describe("a carta", () => {
  const before = getLocale();
  beforeEach(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));
  const s0 = setPlayers(career(), () => ({ contractMonths: 4 })),
    bench = F.getUserClub(s0).players.find((p) => !p.isStarter)!,
    [one, two] = starters(s0);

  it.each(LOCALES.map((l) => l.code))("diz quem saiu e que a conversa acabou, em %s", (lang) => {
    setLocale(lang);
    for (const [kind, scene, self, other] of [["VAGA", "PROVA", bench, one], ["BRIGA", "ULTIMATO", one, two]] as const)
      for (const gone of [self, other]) {
        const page = show(without(stage(s0, kind, scene, self.id, other.id), gone.id));
        expect(page).toContain(t(gone === self ? "story.gone.SELF" : `story.gone.${kind}`, { nick: self.nick, other: other.nick }));
        expect(page).not.toContain("st-option");
      }
  });

  it("resposta que hoje não teria efeito fica apagada, com o motivo", () => {
    const s = stage(s0, "CONTRATO", "LIGARAM", bench.id),
      five = without(without(s, one.id), F.getUserClub(s).players.find((p) => !p.isStarter && p.id !== bench.id)?.id ?? "");
    expect(show(s)).not.toContain("data-blocked");
    expect(show(five).match(/data-blocked/g)).toHaveLength(1);
    expect(show(five)).toContain(t("fm.reason.noReplacement"));
  });

  it("proposta que só chega na segunda avisa antes do clique", () => {
    const s = stage(s0, "CONTRATO", "LIGARAM", bench.id);
    expect(show(s)).toContain("chega à sua mesa<");
    expect(show({ ...s, diary: { ...F.getDiary(s), day: 6 } })).toContain("chega à sua mesa na segunda");
  });

  it("folga pedida no fim de semana diz que não custa treino", () => {
    const s = stage(s0, "CORPO", "ABRE", one.id),
      on = (day: number) => show({ ...s, diary: { ...F.getDiary(s), day: day as 6 } });
    expect(on(6)).toContain(t("story.deed.REST_0"));
    expect(on(2)).not.toContain(t("story.deed.REST_0"));
  });
});
