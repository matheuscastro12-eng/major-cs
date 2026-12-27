// A tela da química e o registro dos minigames.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { career, quiet } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale, t } from "../../../i18n";
import { LockerRoomPanel } from "../Depth";
import { noteText } from "../fmText";
import { itemMissing, parseFmHash } from "../fmRoutes";
import { gameOf, hasGame } from "../offgame/registry";
import ChemScreen, { Night } from "./ChemScreen";
import { chemHref, outName } from "./chemText";

vi.stubGlobal("innerWidth", 1280);
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => { setLocale(before); vi.unstubAllGlobals(); });
const plain = (node: React.ReactNode) => renderToStaticMarkup(node).replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const s = quiet(career()), five = F.getUserClub(s).players.filter((p) => p.isStarter).map((p) => p.id);
const page = (x: F.FmCareerState) => plain(<ChemScreen s={x} set={() => {}} />);

describe("química na tela", () => {
  it("mostra o número, as dez duplas, as nove atividades e o preço", () => {
    const text = page(s);
    expect(F.readPairs(s)).toHaveLength(10);
    for (const id of F.OUTING_IDS) expect(text).toContain(outName(id));
    expect(text).toContain(t("chem.plan.cost"));
    expect(text).toContain(t("chem.taste.none"));
  });
  it("noite marcada com gente que saiu diz o motivo no lugar do jogar", () => {
    const booked = F.planOuting(s, "cartas", five, F.getDiary(s).day as F.OutingDay);
    expect(page(booked)).toContain(t("chem.plan.play"));
    const sold = { ...booked, clubs: booked.clubs.map((c) => (c.id === s.userClubId ? { ...c, players: c.players.filter((p) => !five.slice(0, 3).includes(p.id)) } : c)) };
    expect(page(sold)).not.toContain(t("chem.plan.play"));
  });
  it("apertar o rótulo de uma dupla não o tira do lugar", () => {
    // O afundar geral dos botões troca o translate inteiro; sem esta regra o rótulo pula e o clique se perde.
    const css = readFileSync(new URL("./chem.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.ch-star button:active:enabled \{ translate: -50% /);
  });
  it("a noite conta o que rendeu", () => {
    const next = F.runOuting(s, { absWeek: F.absWeek(s), day: 0, what: "cartas", ids: five }, { score: 0.9 }), [n] = F.chemOf(next).nights;
    const text = plain(<Night n={n} nick={(id) => F.getUserClub(s).players.find((p) => p.id === id)!.nick} />);
    expect(text).toContain(t("chem.byYou", { score: 90 }));
    expect(text).toContain("→");
    expect(noteText(next, { at: 0, code: "OUTING", refId: "cartas" } as never)).toBe(t("fm.note.outing", { what: outName("cartas") }));
    expect(page(next)).toContain(t("chem.nights"));
  });
  it("o endereço existe, e o Vestiário leva até ele", () => {
    expect(itemMissing(s, parseFmHash(chemHref))).toBe(false);
    expect(renderToStaticMarkup(<LockerRoomPanel s={s} set={() => {}} />)).toContain(chemHref);
  });
  it.each(LOCALES.map((l) => l.code))("%s: nada em código nem marcador solto", async (code) => {
    await setLocale(code);
    const text = page(F.runOuting(s, { absWeek: F.absWeek(s), day: 0, what: "karaoke", ids: five.slice(0, 2) }, null));
    expect(text).not.toMatch(/chem\.|\{\w+\}|undefined|NaN/);
  });
  it("jogo sem arquivo fica com a comissão; os quatro desta frente existem", () => {
    for (const id of ["jogos", "quem", "karaoke", "cartas"] as const) { expect(hasGame(id)).toBe(true); expect(gameOf(id)).toBe(gameOf(id)); }
    expect(hasGame("inventado")).toBe(false);
    expect(gameOf("inventado" as F.OutingId)).toBeNull();
  });
});
