// O treino de função na tela: a aba, a ficha e o elenco contam a mesma coisa, em todos os idiomas.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { PLAYER_ROLES } from "../../data/realTeams";
import { career, patch, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { setLocale, t, td } from "../../i18n";
import { LOCALES } from "../../i18n/types";
import RolesScreen from "./calls/RolesScreen";
import { fmHref, itemMissing, parseFmHash, ROLES_SUB } from "./fmRoutes";
import { noteText } from "./fmText";
import PlayerFile from "./PlayerFile";

const base = quiet(career("furia")),
  squad = F.getUserClub(base).players,
  find = () => {
    for (const p of squad) for (const to of PLAYER_ROLES) if (p.isStarter && F.roleBlocker(base, p.id, to) === null) return { p, to };
    throw new Error("ninguém pode treinar");
  },
  { p, to } = find(),
  running = F.startRolePlan(base, p.id, to),
  end = (risk: number) => {
    let s = patch(running, { rolePlans: F.rolePlans(running).map((x) => ({ ...x, risk })) });
    while (F.rolePlans(s).length) s = F.advanceRolePlans(s);
    return s;
  },
  screen = (s: F.FmCareerState) => renderToStaticMarkup(<RolesScreen s={s} set={() => {}} initial={p.id} />),
  file = (s: F.FmCareerState) => renderToStaticMarkup(<PlayerFile s={s} set={() => {}} id={p.id} />);

beforeEach(() => setLocale("pt-BR"));

describe("treino de função na tela", () => {
  it("antes de começar mostra prazo, chance, reação e o botão; durante, a função de hoje e o que falta", () => {
    for (const html of [screen(base), file(base)]) {
      expect(html).toContain(t("funcao.chance"));
      expect(html).toMatch(/Treinar para /);
      expect(html).not.toContain("A função dele não muda");
    }
    for (const html of [screen(running), file(running)]) {
      expect(html).toContain("Ele ainda joga de");
      expect(html).toContain(t("funcao.stop"));
      expect(html).toContain("fm-role-next");
    }
    expect(file(running)).toContain(t("funcao.growing"));
  });

  it("a aba tem endereço próprio", () => {
    const route = parseFmHash(fmHref("staff", ROLES_SUB));
    expect(route).toMatchObject({ page: "staff", sub: ROLES_SUB, broken: false });
    expect(itemMissing(base, route)).toBe(false);
  });

  it("tela, notícia, carta e diário saem traduzidos em todos os idiomas", async () => {
    const states = [running, end(0), end(100)],
      fresh = new Set(base.inbox.map((m) => m.id)),
      mails = states.flatMap((s) => s.inbox.filter((m) => !fresh.has(m.id))),
      told = [...new Set([
        ...mails.flatMap((m) => [m.subject, m.body, ...m.choices.flatMap((c) => [c.label, c.responseSummary])]),
        ...states.flatMap((s) => s.news.filter((n) => !base.news.some((b) => b.id === n.id)).flatMap((n) => [n.title, n.body])),
      ])].filter(Boolean);
    expect(told.length).toBeGreaterThan(12);
    for (const { code: locale } of LOCALES) {
      await setLocale(locale);
      for (const s of [base, ...states]) expect(screen(s) + file(s), locale).not.toMatch(/funcao\.|\{\w+\}|undefined|NaN/);
      expect(noteText(end(0), F.getDiary(end(0)).log[0]), locale).toContain(p.nick);
      if (!locale.startsWith("pt")) expect(told.filter((x) => td(x!) === x), locale).toEqual([]);
    }
  });
});
