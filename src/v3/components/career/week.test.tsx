// A agenda com o preço à vista: a semana inteira, cada dia, cada semana pronta e quem pode subir.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { career, quiet, starters } from "../../engine/career/depth/testKit";
import * as F from "../../engine/career/fmCareer";
import type { FmTrainingFocus } from "../../engine/career/types";
import { getLocale, LOCALES, setLocale, t, td } from "../../i18n";
import DayOptions from "./plays/DayOptions";
import WeekStrip from "./plays/WeekStrip";
import { tenths } from "./prepText";
import { FocusWeeks } from "./WeekWorth";

const noop = () => {};
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replace(/\s+/g, " ");
const agenda = (s: F.FmCareerState) =>
  read(renderToStaticMarkup(<><WeekStrip s={s} set={noop} map={s.selectedMapId} total /><FocusWeeks s={s} set={noop} map={s.selectedMapId} /></>));
const before = getLocale();
beforeEach(() => setLocale("pt-BR"));
afterAll(() => setLocale(before));

const open = quiet(F.completeFmVeto(career("mibr"))),
  rival = F.getNextFmOpponent(open)!;

describe("a agenda diz quanto vale", () => {
  it("em dez idiomas: a semana, cada dia e cada semana pronta, com os números do motor", () => {
    const s = F.studyRival(open),
      w = F.weekWorth(s)!;
    for (const { code } of LOCALES) {
      setLocale(code);
      const text = agenda(s);
      expect([code, /\{\w+\}|undefined|NaN/.test(text), text.includes("\u0000")]).toEqual([code, false, false]);
      expect(text, code).toContain(rival.tag);
      for (const n of [w.points, w.theirs.points, ...w.days.map((d) => d.points)]) expect(text, code).toContain(tenths(n));
      for (const focus of ["MAPA", "UTILITARIO", "RETAKE", "MIRA", "ANTI_ECO", "DESCANSO"] satisfies FmTrainingFocus[])
        expect(text, `${code} ${focus}`).toContain(tenths(F.weekWorth(F.setTrainingFocus(s, focus))!.points));
    }
  });

  it("sem estudo não entrega o que eles treinaram; com estudo, diz a resposta e deixa marcar", () => {
    const answer = td(F.TRAINING_BLOCKS[F.TOPIC_BLOCK[F.rivalAsk(open, rival)]].label);
    expect(agenda(open)).toContain(t("plays.week.unknown", { tag: rival.tag }));
    expect(agenda(open)).not.toContain(td(F.rivalDrill(open, rival).label));
    const known = agenda(F.studyRival(open));
    expect(known).toContain(td(F.rivalDrill(open, rival).label));
    expect(known).toContain(t("plays.week.answer", { block: answer }));
  });

  it("a chance de subir na tela é a que decide o fim da semana", () => {
    const [p] = starters(open),
      solo = F.setTrainingBlock(open, 0, { kind: "AIM_DM", playerId: p.id }),
      { chance } = F.growthOdds(solo, p, F.weekBlocks(solo).map((d) => d.block));
    if (p.overall < p.potential) expect(read(renderToStaticMarkup(<DayOptions s={solo} set={noop} day={0} map={solo.selectedMapId} />))).toContain(`${p.nick}: ${Math.round(chance * 100)}%`);
  });

  it("semana encerrada ou sem jogo: a agenda abre sem número nenhum inventado", () => {
    const done = F.runWeeklySchedule(open),
      idle = { ...open, nextOpponentId: null as unknown as string };
    expect(agenda(done)).toContain(t("training.done"));
    expect(agenda(idle)).not.toMatch(/undefined|NaN/);
  });
});

it("a ficha de um candidato de save antigo não mostra o número que não muda nada", () => {
  const depth = F.getDepth(open),
    [first, ...rest] = depth.staffMarket.candidates,
    old: F.FmCareerState = { ...open, depth: { ...depth, staffMarket: { ...depth.staffMarket, candidates: [{ ...first, attributes: { ...first.attributes, disciplina: 87 } }, ...rest] } } };
  expect(agenda(old)).toBe(agenda(open));
});
