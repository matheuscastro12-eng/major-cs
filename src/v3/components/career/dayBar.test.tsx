// A barra da semana: a marca no dia certo, o caminho até o jogo e o que o último dia trouxe, em todo idioma.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { career, quiet } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import { getLocale, LOCALES, setLocale } from "../../i18n";
import type { AdvanceView } from "./advanceController";
import { DayNow, WeekRuler } from "./FmAdvanceStrip";
import { dayShort, noteText } from "./fmText";

const at = (s: F.FmCareerState, day: number) => ({ ...s, diary: { ...F.getDiary(s), day } }) as F.FmCareerState;
const view = (change: Partial<AdvanceView> = {}): AdvanceView => ({ running: false, days: 0, notes: [], halt: null, ...change });
const ruler = (s: F.FmCareerState, match?: string) => renderToStaticMarkup(<WeekRuler s={s} match={match} />);
const now = (s: F.FmCareerState, v: AdvanceView) => renderToStaticMarkup(<DayNow s={s} view={v} event="Torneio da semana" />);

describe("barra da semana", () => {
  const before = getLocale(),
    s = quiet(career()),
    rival = s.clubs.find((c) => c.id === F.getDayContext(s).fixture!.opponentId)!;
  beforeEach(() => setLocale("pt-BR"));
  afterAll(() => setLocale(before));

  it("a marca fica no dia de hoje, e só o que passou conta como passado", () => {
    for (const day of [0, 3, 6]) {
      const out = ruler(at(s, day));
      expect(out).toContain(`--day:${day}`);
      expect(out.match(/data-state="past"/g) ?? []).toHaveLength(day);
      expect(out.match(/data-state="now"/g)).toHaveLength(1);
    }
  });

  it("a casa do jogo diz o rival e só é caminho onde a página não fala dele", () => {
    const plain = ruler(s), open = ruler(s, "#carreira/pre-jogo/x");
    expect(plain).toContain(`<small>${rival.tag}</small>`);
    expect(plain).not.toContain("<a ");
    expect(plain).toMatch(/^<ol[^>]*aria-hidden="true"/);
    expect(open).toMatch(new RegExp(`<a href="#carreira/pre-jogo/x" aria-label="[^"]*: ${rival.name}"`));
    expect(open).not.toMatch(/^<ol[^>]*aria-hidden/);
  });

  it("os sete dias têm nome próprio em cada idioma", () => {
    for (const { code } of LOCALES) {
      setLocale(code);
      const days = [0, 1, 2, 3, 4, 5, 6].map(dayShort);
      expect([code, new Set(days).size]).toEqual([code, 7]);
      for (const day of days) expect(ruler(s)).toContain(`<span>${day}</span>`);
    }
  });

  it("sem novidade mostra o torneio; com novidade, a do último dia, no idioma de quem lê", () => {
    expect(now(s, view())).toContain("Torneio da semana");
    expect(now(s, view())).not.toMatch(/data-news|fm-day-news/);
    let after = s;
    const notes: AdvanceView["notes"] = [];
    while (new Set(notes.map((n) => n.at)).size < 2) {
      const step = F.stepCareerDay(after);
      expect(step.moved).toBe(true);
      after = step.state;
      notes.push(...step.notes);
    }
    const last = notes.filter((n) => n.at === notes.at(-1)!.at);
    for (const { code } of LOCALES) {
      setLocale(code);
      const out = now(after, view({ running: true, notes })).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
      expect(out).toContain('data-news="true"');
      expect(out.match(/<li/g)).toHaveLength(last.length);
      for (const n of last) expect(out).toContain(noteText(after, n));
    }
  });
});
