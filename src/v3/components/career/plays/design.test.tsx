// O desenho da jogada na tela: o que o editor mostra, as frases do assistente nos dez idiomas, e a jogada própria com nome em todo lugar.
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { playsOf } from "../../../data/plays";
import type { Play } from "../../../data/plays";
import { career, quiet } from "../../../engine/career/depth/testKit";
import * as F from "../../../engine/career/fmCareer";
import { blankPlay, NADE_KINDS, studyPlay } from "../../../engine/playDesign";
import type { IssueId } from "../../../engine/playDesign";
import { getLocale, LOCALES, setLocale } from "../../../i18n";
import PlayRecap from "../../PlayRecap";
import { pageName } from "../pageName";
import { fmWeek } from "../fmWeek";
import { craftText, issueText } from "./designText";
import PlayDesigner from "./PlayDesigner";
import PlaysScreen from "./PlaysScreen";
import { throwsOf } from "./ways";

const noop = () => {};
const read = (html: string) => html.replace(/<[^>]*>/g, " ").replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"').replace(/\s+/g, " ");
const HOLE = /\{\w+\}|undefined|NaN|design\.\w|plays\.\w|\[object/;
const before = getLocale();
beforeEach(() => {
  setLocale("pt-BR");
  vi.stubGlobal("innerWidth", 1280);
});
afterAll(() => {
  setLocale(before);
  vi.unstubAllGlobals();
});

const s = quiet(career("mibr")),
  palace = playsOf("de_mirage", "TR")[1],
  mine = F.saveDesign(s, { ...F.drawnNow(s, palace), name: "Palácio do Zé" }, { edit: palace.id }),
  own = F.ownPlays(mine)[0];
const editor = (state: F.FmCareerState, start: Play, base: F.DesignBase = {}) => renderToStaticMarkup(<PlayDesigner s={state} w={fmWeek(state)} design={{ start, base }} onSave={noop} onLeave={noop} />);

describe("o desenho da jogada", () => {
  it("em branco pede lugar para os cinco e não deixa salvar; pronta mostra quanto vale", () => {
    const blank = read(editor(s, blankPlay("de_mirage", "TR")));
    expect(HOLE.exec(blank)?.[0]).toBeUndefined();
    expect(blank.match(/ainda não tem lugar/g)).toHaveLength(5);
    expect(blank).toContain("Falta corrigir antes de salvar");
    const ready = read(editor(s, { ...F.drawnNow(s, palace), name: "Cópia" }, { copy: palace.id }));
    expect(ready).toContain("Salvar jogada");
    expect(ready).toMatch(/chance no round/);
  });

  it("lado que já tem o limite de jogadas não deixa salvar outra, e diz por quê", () => {
    let full = s;
    for (let i = 0; i < 4; i++) full = F.saveDesign(full, { ...F.drawnNow(full, palace), name: `Cópia ${i}` }, { copy: palace.id });
    expect(F.designsLeft(full, "de_mirage", "TR")).toBe(0);
    const html = editor(full, { ...F.drawnNow(full, palace), name: "A quinta" }, { copy: palace.id });
    expect(read(html)).toContain("Você já tem 4 jogadas suas neste lado");
    expect(html).toMatch(/class="fm-cta" disabled/);
  });

  it("todo aviso do assistente tem frase inteira nos dez idiomas", () => {
    const ids: IssueId[] = ["NAME", "SPOT", "START", "HOP", "LONG", "NADES", "OUT", "NO_ENTRY", "NO_BAIT", "NO_PUSH", "FEW", "NO_C4", "NO_ENTRY_MAN", "APART", "SOLO", "ALONE", "ONE_DOOR", "BARE", "NO_SMOKE", "BLIND", "SELF_FIRE",
      "DETOUR", "FAR_POST", "BUNCHED", "OPEN", "THIN", "SLOW_BACK", "COSTLY", "TOGETHER", "TWO_DOORS", "COVERED", "SMOKED"];
    for (const { code } of LOCALES) {
      setLocale(code);
      for (const id of ids) expect([code, id, HOLE.exec(issueText(palace, { id, pp: 0, tone: "warn", role: "AWP", site: "A", n: 3, from: "TRamp", to: "Connector", nade: 0 }, () => "Zé"))?.[0]]).toEqual([code, id, undefined]);
      for (const side of ["TR", "CT"] as const) for (const mastery of ["RAW", "DRILLED", "SHARP"] as const) expect(Object.values(craftText(side, mastery)).join(" ")).not.toMatch(HOLE);
      expect([code, HOLE.exec(read(editor(mine, own, { edit: own.id })))?.[0]]).toEqual([code, undefined]);
      expect([code, HOLE.exec(read(renderToStaticMarkup(<PlaysScreen s={mine} set={noop} w={fmWeek(mine)} initialMap="de_mirage" initialPane={own.id} />)))?.[0]]).toEqual([code, undefined]);
    }
  });

  it("a jogada do técnico aparece com o nome dele na lista, no endereço e no resultado; a apagada também", () => {
    const page = (state: F.FmCareerState) => read(renderToStaticMarkup(<PlaysScreen s={state} set={noop} w={fmWeek(state)} initialMap="de_mirage" initialPane={own.id} />));
    expect(page(mine)).toContain("Palácio do Zé");
    expect(page(mine)).toContain("Voltar à original");
    expect(pageName(mine, `#carreira/tatica/de_mirage/${own.id}`)).toBe("Palácio do Zé");
    const gone = F.dropPlay(mine, own.id), rows = [{ id: own.id, won: 2, total: 3, asked: 0, out: 0, late: 0 }];
    expect(page(gone)).toContain("Trazer Palácio do Zé de volta");
    expect(renderToStaticMarkup(<PlayRecap rows={rows} s={gone} />)).toContain("Palácio do Zé");
  });

  it("o desenho usa o ensaio de cada granada, e sem ele parte de quem joga", () => {
    const spots = Object.fromEntries(Object.entries(own.men).map(([slot, [at]]) => [slot, at])) as Parameters<typeof throwsOf>[1];
    expect(throwsOf(own, spots, "DRILLED")).toHaveLength(own.nades.length);
    expect(NADE_KINDS).toHaveLength(4);
    expect(studyPlay(own).blocked).toBe(false);
  });
});
