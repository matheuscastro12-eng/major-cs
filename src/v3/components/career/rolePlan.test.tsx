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
import { noteText, signed } from "./fmText";
import { pageName } from "./pageName";
import PlayerFile from "./PlayerFile";
import { RoleForm, Stop } from "./RolePlan";
import { ROLE } from "./roles";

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
  /** O elenco com a resposta pedida: a relação muda até alguém reagir assim à função que a tela abre. */
  reacting = (stance: F.RoleStance) => {
    for (const bond of [0, -20, -40, -60, -100]) for (const x of squad) {
      const s = F.shiftBonds(base, { [x.id]: bond }, { code: "FUNCAO" }),
        opens = PLAYER_ROLES.filter((r) => r !== x.role).reduce((a, b) => (F.roleAffinity(x, b) > F.roleAffinity(x, a) ? b : a));
      if (F.roleStance(s, x, opens).stance === stance) return { s, x };
    }
    throw new Error(`ninguém reage assim: ${stance}`);
  },
  form = (s: F.FmCareerState, x: typeof p) => renderToStaticMarkup(<RoleForm s={s} set={() => {}} p={x} />),
  plain = (html: string) => html.replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "),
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

  it("antes do clique, diz o que muda se der certo, se não der e quanto ele espera depois", () => {
    const { done, failed } = F.ROLE_END, text = plain(form(base, p)), start = text.indexOf("Treinar para "),
      before = [
        `Química ${signed(done.chemistry)}`, `Domínio das jogadas ${signed(done.book)}`, `Moral ${signed(done.morale)}`, `Relação com você ${signed(done.bond)}`,
        `Ele segue de ${td(ROLE[p.role])}. Moral ${signed(failed.morale)}`, `${F.ROLE_REST} semanas até ele poder treinar outra função`, "de força",
      ];
    for (const line of before) {
      expect(text).toContain(line);
      expect(text.indexOf(line), line).toBeLessThan(start);
    }
    // Reserva não mexe na química nem nas jogadas do time.
    const bench = plain(form(base, { ...p, isStarter: false }));
    expect(bench).not.toContain("Química");
    expect(bench).not.toContain("Domínio das jogadas");
  });

  it("a função que o time perde e a força que cai saem na cor de má notícia", () => {
    const best = (x: typeof p) => PLAYER_ROLES.filter((r) => r !== x.role).reduce((a, b) => (F.roleAffinity(x, b) > F.roleAffinity(x, a) ? b : a)),
      x = squad.find((y) => { const o = F.roleOffer(base, y, best(y)); return o.gap && o.strength[1] < o.strength[0] - 0.1; })!,
      html = form(base, x);
    expect(html).toContain(`<strong>O time perde o único ${td(ROLE[x.role])}.</strong>`);
    expect(html).toMatch(/Força do time depois<\/dt><dd>[\d,]+ → <b data-bad="true">/);
  });

  it("quem só vai obrigado mostra a relação que cai; quem recusa não tem botão que valha", () => {
    const { s, x } = reacting("CONTRARIADO"), text = plain(form(s, x)), toll = F.ROLE_TOLL.CONTRARIADO;
    expect(text).toContain(`Moral ao começar ${signed(toll.morale)}`);
    expect(text).toContain(`Relação ao começar ${signed(toll.bond)}`);
    expect(plain(form(base, p))).not.toContain("Relação ao começar");
    const no = reacting("RECUSA"), html = form(no.s, no.x);
    expect(html).toMatch(/<button class="action" disabled="">/);
    expect(html).toContain(t("funcao.block.REFUSES"));
  });

  it("parar mostra a perda antes do botão e pergunta antes de valer", () => {
    const cost = t("funcao.stopCost", { morale: -F.ROLE_END.stopped.morale }),
      stop = (sure: boolean) => renderToStaticMarkup(<Stop s={running} set={() => {}} p={p} to={to} sure={sure} />);
    for (const html of [screen(running), file(running), stop(false)]) {
      expect(html.indexOf(cost)).toBeGreaterThan(-1);
      expect(html.indexOf(cost)).toBeLessThan(html.indexOf(t("funcao.stop") + "<"));
      expect(html).not.toContain(t("funcao.stopYes"));
    }
    const asked = stop(true);
    expect(asked).toContain('role="alert"');
    expect(asked.indexOf(cost)).toBeLessThan(asked.indexOf(t("funcao.keep")));
    expect(asked.indexOf(t("funcao.keep"))).toBeLessThan(asked.indexOf(t("funcao.stopYes")));
  });

  it("o painel diz a função de hoje e a que ele aprende, e a ficha avisa que é um treino por vez", () => {
    const head = plain(screen(running).split('class="cl-who"')[1].split('role="progressbar"')[0]);
    expect(head).toMatch(new RegExp(`${p.nick} ${td(ROLE[p.role])} → ${td(ROLE[to])}: faltam \\d+ sem\\.`));
    // Nas duas seções da ficha: em cada uma, antes do botão dela.
    expect(file(base).split(t("funcao.one"))).toHaveLength(3);
    expect(file(running)).not.toContain(t("funcao.one"));
    expect(pageName(base, fmHref("staff", ROLES_SUB))).toBe(t("funcao.tab"));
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
      for (const stance of ["CONTRARIADO", "RECUSA"] as const) {
        const { s, x } = reacting(stance);
        expect(form(s, x) + renderToStaticMarkup(<Stop s={running} set={() => {}} p={p} to={to} sure />), locale).not.toMatch(/funcao\.|\{\w+\}|undefined|NaN/);
      }
      expect(noteText(end(0), F.getDiary(end(0)).log[0]), locale).toContain(p.nick);
      if (!locale.startsWith("pt")) expect(told.filter((x) => td(x!) === x), locale).toEqual([]);
    }
  });
});
