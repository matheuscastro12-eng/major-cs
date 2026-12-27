// Trocar um titular: a tela diz antes quem entra, quem sai e quanto custa, e o clique faz exatamente aquilo.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { atDesk, career, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, setLocale, t, td } from "../../i18n";
import RosterScreen from "../RosterScreen";
import { decimal } from "./fmWeek";
import { lineupSwap } from "./lineupSwap";
import PlayerFile from "./PlayerFile";
import { ROLE } from "./roles";

vi.stubGlobal("innerWidth", 1280);
const locale = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(locale));

const noop = () => {},
  html = (page: React.ReactNode) => renderToStaticMarkup(page),
  read = (page: React.ReactNode) => html(page).replace(/<[^>]*>/g, " ").replace(/\s+/g, " "),
  file = (s: F.FmCareerState, id: string) => read(<PlayerFile s={s} set={noop} id={id} />);
const start = atDesk(career()),
  s = F.promoteAcademyProspect(start, start.academy[0].id),
  five = starters(s),
  alone = { ...s, clubs: s.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => p.isStarter) } : c)) };

describe("trocar um titular", () => {
  it("a ficha mostra a conta inteira, e a troca faz aquela conta", () => {
    for (const p of [five[0], F.getUserClub(s).players.find((x) => !x.isStarter)!]) {
      const x = lineupSwap(s, p.id)!,
        page = file(s, p.id);
      expect([x.up, x.down].map((y) => five.some((z) => z.id === y.id))).toEqual([false, true]);
      expect(starters(x.next).map((y) => y.id).sort()).toEqual([...five.filter((y) => y.id !== x.down.id), x.up].map((y) => y.id).sort());
      expect(page).toContain(`${decimal(F.computeFmTeamRating(s), 1)} → ${decimal(F.computeFmTeamRating(x.next), 1)}`);
      expect(page).toContain(`${Math.round(s.chemistry)} → ${Math.round(x.next.chemistry)}`);
      expect(page).toContain(t("roster.colocar", { nick: x.up.nick, nick2: x.down.nick }));
    }
  });

  it("avisa a função que o time deixa de ter, e só ela", () => {
    for (const p of five) {
      const { gap, up } = lineupSwap(s, p.id)!,
        left = five.some((x) => x.id !== p.id && x.role === p.role) || up.role === p.role;
      expect([p.role, gap]).toEqual([p.role, left ? null : p.role]);
      expect(file(s, p.id).includes(t("roster.semFuncao", { role: td(ROLE[p.role]) }))).toBe(!left);
    }
  });

  it("sem banco não há troca, e a ficha diz por quê", () => {
    expect(lineupSwap(alone, five[0].id)).toBeNull();
    expect(file(alone, five[0].id)).toContain(t("roster.semReservaParaEntrar2"));
  });

  it("na tabela, o botão diz com quem é a troca, e o alto não repete o menu", () => {
    const page = html(<RosterScreen s={s} set={noop} />);
    for (const p of five) expect(page).toContain(`<small>${t("roster.entraNick", { nick: lineupSwap(s, p.id)!.up.nick })}</small>`);
    expect(page).toContain(`<small>${t("roster.saiNick", { nick: lineupSwap(s, F.getUserClub(s).players.find((x) => !x.isStarter)!.id)!.down.nick })}</small>`);
    expect(page).not.toMatch(/href="#carreira\/(mercado|tatica)"/);
  });
});
