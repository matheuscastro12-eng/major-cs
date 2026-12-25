import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { career } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import { LockerRoomPanel } from "../Depth";
import { choiceText } from "./storyText";

/** O que a conversa pôs no save. */
const NEW_LISTS = ["bonds", "effects", "arcs", "said", "ratings"];
const show = (s: F.FmCareerState) => renderToStaticMarkup(<LockerRoomPanel s={s} set={() => {}} />);

describe("vestiário", () => {
  const before = getLocale();
  beforeAll(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));

  it("a resposta vira conta com prazo, frase guardada e peso em campo", () => {
    const s = career();
    const mail = s.inbox.find((m) => m.story?.kind === "CHAMADA")!;
    expect(show(s)).toContain(t("story.ui.owedNone"));
    const html = show(F.answerInboxMessage(s, mail.id, "LIVRE"));
    expect(html).not.toContain(t("story.ui.owedNone"));
    expect(html).toContain("chamadas do banco por mapa");
    expect(html).toContain("até a semana");
    expect(html).toContain(choiceText(mail.story!, "LIVRE", mail.story!.params));
    expect(html).toContain("O teto é 4.");
  });

  it("o peso em campo sai na mesma unidade da mesa de negociação, em todo idioma", () => {
    const s = career(),
      after = F.answerInboxMessage(s, s.inbox.find((m) => m.story?.kind === "CHAMADA")!.id, "LIVRE");
    for (const { code } of LOCALES) {
      setLocale(code);
      const html = show(after),
        field = html.slice(html.indexOf('id="st-field"'), html.indexOf('id="st-lines"'));
      expect([code, field.includes(`\u00a0${t("solo.pts.unit")}`), field.includes("%")]).toEqual([code, true, false]);
    }
    setLocale("pt-BR");
  });

  it("prazo que cai na temporada que vem diz a temporada", () => {
    const s = { ...career(), week: 24 },
      { id } = F.getUserClub(s).players[0],
      due = (weeks: number) => show(F.makePlayerPromise(s, id, "RENOVAR", weeks));
    expect(due(3)).toContain(`<small>${t("story.ui.until", { week: 26 })}</small>`);
    expect(due(5)).toContain(`<small>${t("story.ui.untilSeason", { week: 2, season: 2 })}</small>`);
  });

  it("save de antes das conversas abre com o elenco e as contas vazias", () => {
    const s = career();
    const old = Object.fromEntries(Object.entries(F.getDepth(s)).filter(([key]) => !NEW_LISTS.includes(key)));
    const html = show(F.hydrateDepth({ ...s, depth: old as unknown as F.FmCareerState["depth"] }));
    expect(html).toContain("FalleN");
    expect(html).toContain(t("story.ui.owedNone"));
    expect(html).toContain(t("story.ui.saidNone"));
  });
});
