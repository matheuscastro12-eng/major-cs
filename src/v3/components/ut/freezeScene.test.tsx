// O começo do round do PvP: a chamada de abertura, a compra, a pausa e o pronto, no clique e no teclado.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAP_IDS, MAP_TACTICAL_PLANS } from "../../data/maps";
import { LOCALES, setLocale } from "../../i18n";
import ptBR from "../../i18n/locales/pt-BR";
import { mount, tinyDom } from "../tinyDom.testkit";
import type { El } from "../tinyDom.testkit";
import FreezeScene from "./FreezeScene";
import type { OnlineRoom } from "./onlineText";

const noop = () => {};
const freeze = { type: "FREEZE_START", round: 2, mapId: "de_mirage", side: "TR", secondsLeft: 15, scoreYou: 1, scoreOpponent: 0,
  duel: { round: 1, won: true, opening: { you: "VAI_A", opponent: "STACK_B" } } } as const;
const room: OnlineRoom = {
  phase: "FREEZE", secondsLeft: 15, opponentConnected: true, timeoutsLeft: { you: 4, opponent: 4 }, pauseNext: { you: false, opponent: false },
  pause: null, resumeIn: 0, opening: "DEFAULT", sent: null,
};
type Props = Parameters<typeof FreezeScene>[0];
const scene = (props: Partial<Props> = {}) => mount(
  <FreezeScene freeze={freeze} sec={15} room={room} choice={{ opening: "DEFAULT", buy: "FULL" }} sent={false} rivalReady={false} onChoice={noop} onReady={noop} onPause={noop} onResume={noop} {...props} />,
);
const line = () => document.body.querySelectorAll(".call-head p")[1].textContent!;
let keys: ((e: unknown) => void)[] = [];
const press = (key: string) => act(() => keys.forEach((run) => run({ key, target: null, preventDefault: noop, stopPropagation: noop, stopImmediatePropagation: noop })));
/** A cena mora no `body`: é lá que o React escuta. */
const click = (target: Element) => act(() => {
  const event = { type: "click", target, bubbles: true, cancelable: true, timeStamp: 0, preventDefault: noop, stopPropagation: noop };
  for (const capture of [true, false]) for (const l of (document.body as unknown as El).listeners) if (l.type === "click" && l.capture === capture) l.run(event);
});

beforeEach(() => {
  tinyDom();
  keys = [];
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("addEventListener", (type: string, run: (e: unknown) => void) => { if (type === "keydown") keys.push(run); });
  vi.stubGlobal("removeEventListener", (_: string, run: (e: unknown) => void) => { keys = keys.filter((k) => k !== run); });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await setLocale("pt-BR");
});

describe("começo do round no PvP", () => {
  it.each(LOCALES.map((l) => l.code))("em %s, conta o que cada um chamou no round passado, sem deixar parâmetro solto", async (lang) => {
    await setLocale(lang);
    const page = await scene();
    expect(line()).toMatch(/A.*B|B.*A/);
    expect(document.body.textContent).not.toMatch(/[{}]/);
    await page.close();
  });

  it("de TR oferece as chamadas do ataque, de CT as da defesa, e a escolha vai inteira", async () => {
    const onChoice = vi.fn(), page = await scene({ onChoice });
    const names = () => [...document.body.querySelectorAll(".call-orders button")].map((b) => b.textContent!.slice(1));
    expect(names()).toEqual(["Default", "Vai A", "Vai B", "Split A", "Split B", "Rush A", "Rush B", "Domínio do meio"]);
    click(document.body.querySelectorAll(".call-orders button")[2]);
    expect(onChoice).toHaveBeenLastCalledWith({ opening: "VAI_B", buy: "FULL" });
    click(document.body.querySelectorAll(".call-options button")[3]);
    expect(onChoice).toHaveBeenLastCalledWith({ opening: "DEFAULT", buy: "ECO" });
    await page.close();
    const ct = await scene({ freeze: { ...freeze, side: "CT" } });
    expect(names()).toEqual(["Default", "Stack A", "Stack B", "Domínio do meio", "Agressivo", "Recuado"]);
    await ct.close();
  });

  it("pelo teclado: número é a chamada, letra é a compra, P pausa e Enter confirma", async () => {
    const [onChoice, onReady, onPause] = [vi.fn(), vi.fn(), vi.fn()], page = await scene({ onChoice, onReady, onPause });
    press("7");
    expect(onChoice).toHaveBeenLastCalledWith({ opening: "RUSH_B", buy: "FULL" });
    press("e");
    expect(onChoice).toHaveBeenLastCalledWith({ opening: "DEFAULT", buy: "HALF" });
    press("p");
    press("Enter");
    expect([onPause.mock.calls.length, onReady.mock.calls.length]).toEqual([1, 1]);
    await page.close();
    // Trancado: nada mais muda, e a pausa que acabou não se pede de novo.
    for (const mock of [onChoice, onReady, onPause]) mock.mockClear();
    const locked = await scene({ onChoice, onReady, onPause, sent: true, room: { ...room, timeoutsLeft: { you: 0, opponent: 4 } } });
    for (const key of ["1", "q", "p", "Enter"]) press(key);
    expect([onChoice, onReady, onPause].flatMap((mock) => mock.mock.calls)).toEqual([]);
    await locked.close();
  });

  it("em pausa, o botão passa a ser o de retomar e a jogada continua aberta", async () => {
    const [onResume, onReady, onChoice] = [vi.fn(), vi.fn(), vi.fn()];
    const paused = { ...room, phase: "TIMEOUT" as const, pause: { by: "OPPONENT" as const, ready: { you: false, opponent: false } } };
    const page = await scene({ room: paused, onResume, onReady, onChoice });
    expect(document.body.querySelector("h2")!.textContent).toBe("Pausa tática");
    expect(line()).toContain("Pedida pelo rival");
    press("Enter");
    press("2");
    expect([onResume.mock.calls.length, onReady.mock.calls.length, onChoice.mock.calls.length]).toEqual([1, 0, 1]);
    await page.close();
    const waiting = await scene({ room: { ...paused, pause: { by: "OPPONENT", ready: { you: true, opponent: false } } }, onResume });
    expect((document.body.querySelector(".freeze-go") as HTMLButtonElement).textContent).toContain("Esperando o rival");
    press("Enter");
    expect(onResume).toHaveBeenCalledTimes(1);
    await waiting.close();
  });

  it.each([1, 13])("round %i é pistol: nunca oferece rifle e mostra 3 opções de pistol com $800/jogador", async (round) => {
    const onChoice = vi.fn();
    const pistolFreeze = { ...freeze, round, duel: null };
    const page = await scene({ freeze: pistolFreeze, choice: { opening: "DEFAULT", buy: "FORCE" }, onChoice });
    const opts = [...document.body.querySelectorAll(".call-options button")];
    expect(opts).toHaveLength(3);
    const allText = document.body.textContent ?? "";
    expect(allText).toContain("PISTOL ROUND");
    expect(allText).not.toContain("Compra completa");
    expect(allText).toContain("$4.000");
    expect(allText).toContain("$800");
    click(opts[1]);
    expect(onChoice).toHaveBeenLastCalledWith({ opening: "DEFAULT", buy: "HALF" });
    click(opts[2]);
    expect(onChoice).toHaveBeenLastCalledWith({ opening: "DEFAULT", buy: "ECO" });
    await page.close();
  });

  it.each([[1, "$4.000"], [13, "$4.000"], [25, "$50.000"], [28, "$50.000"]])("round %i abre a metade com %s no time, não com a sobra do round anterior", async (round, bank) => {
    const units = Array.from({ length: 10 }, (_, i) => ({ id: "u" + i, nick: "p" + i, role: "IGL", money: 1_250 }));
    const page = await scene({ freeze: { ...freeze, round, duel: null }, match: { units } as unknown as Props["match"] });
    expect(document.body.querySelector(".call-bank strong")!.textContent).toContain(bank);
    await page.close();
  });

  it("todo plano tem nome nos dez idiomas", () => {
    const texts = new Set<string>(Object.values(ptBR));
    expect(MAP_IDS.flatMap((map) => MAP_TACTICAL_PLANS[map]).map((p) => p.name).filter((name) => !texts.has(name))).toEqual([]);
  });
});
