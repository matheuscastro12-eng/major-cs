import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as F from "../../engine/career/fmCareer";
import { career, quiet } from "../../engine/career/depth/testKit";
import { AdvanceController, DAY_MS, MAX_DAYS, NOTE_MS, TURN_MS } from "./advanceController";
import { ManagerSave } from "./managerSave";

type State = F.FmCareerState;
const dayOf = (s: State | null) => F.getDayContext(s!).absDay;

function setup(start: State = quiet(career())) {
  const disk = { state: start as State | null, ok: true, writes: 0 },
    save = new ManagerSave({
      load: () => disk.state,
      save: (s) => {
        disk.writes++;
        if (disk.ok) disk.state = s;
        return disk.ok;
      },
    }),
    go = vi.fn(),
    block = { on: false },
    ctl = new AdvanceController(save, go, () => block.on);
  return { disk, save, go, block, ctl, day: () => dayOf(save.read().state) };
}

describe("Avançar", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("passa um dia por vez, com uma gravação por dia, e para no assunto", () => {
    const { ctl, go, day, disk } = setup();
    const first = day();
    ctl.start();
    expect(day()).toBe(first + 1);
    expect(disk.writes).toBe(1);
    vi.runAllTimers();
    const view = ctl.read();
    expect(view.running).toBe(false);
    expect(view.halt).toBe("STOP");
    expect(day()).toBe(first + view.days);
    expect(go).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cliques repetidos não abrem uma segunda sequência", () => {
    const { ctl, day } = setup();
    const first = day();
    ctl.start();
    ctl.start();
    ctl.start();
    expect(day()).toBe(first + 1);
    expect(vi.getTimerCount()).toBe(1);
  });
  it("com algo a resolver, abre o assunto e o dia não anda", () => {
    const { ctl, go, day } = setup();
    ctl.start();
    vi.runAllTimers();
    const stopped = day();
    ctl.start();
    vi.runAllTimers();
    expect(day()).toBe(stopped);
    expect(go).toHaveBeenCalledTimes(2);
  });
  it("pausa no último dia confirmado", () => {
    const { ctl, day } = setup();
    ctl.start();
    const at = day();
    ctl.pause();
    vi.runAllTimers();
    expect(day()).toBe(at);
    expect(ctl.read()).toMatchObject({ running: false, halt: "PAUSED", days: 1 });
  });
  it("para quando a gravação falha e a nova tentativa não repete o dia", () => {
    const { ctl, save, disk, day } = setup();
    disk.ok = false;
    ctl.start();
    const at = day();
    vi.runAllTimers();
    expect(day()).toBe(at);
    expect(ctl.read().halt).toBe("SAVE");
    ctl.start();
    expect(day()).toBe(at);
    disk.ok = true;
    expect(save.retry()).toBe(true);
    expect(dayOf(disk.state)).toBe(at);
    ctl.start();
    expect(day()).toBe(at + 1);
  });
  it("uma edição no meio encerra a sequência antes do dia seguinte", () => {
    const { ctl, save, day } = setup();
    ctl.start();
    const at = day();
    save.commit((s) => ({ ...s!, managerName: "outro" }) as State);
    vi.runAllTimers();
    expect(day()).toBe(at);
    expect(ctl.read().halt).toBe("PAUSED");
  });
  it("não começa nem continua com a aba escondida ou um diálogo aberto", () => {
    const { ctl, block, day } = setup();
    const first = day();
    block.on = true;
    ctl.start();
    expect(day()).toBe(first);
    block.on = false;
    ctl.start();
    block.on = true;
    vi.runAllTimers();
    expect(day()).toBe(first + 1);
    expect(ctl.read().halt).toBe("PAUSED");
  });
  describe("o dia vira antes de a tela mudar", () => {
    /** Anda até o dia que parou o tempo, com o salto ainda por vir. */
    const halted = () => {
      const all = setup();
      all.ctl.start();
      while (all.ctl.read().running) vi.advanceTimersToNextTimer();
      expect(all.ctl.read().halt).toBe("STOP");
      expect(all.go).not.toHaveBeenCalled();
      return all;
    };
    it("a parada espera a régua chegar", () => {
      const { ctl, go } = halted();
      vi.advanceTimersByTime(TURN_MS - 1);
      expect(go).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(go).toHaveBeenCalledTimes(1);
      expect(ctl.read().halt).toBe("STOP");
    });
    it("quem trocou de tela, saiu ou mexeu no save nesse meio tempo não é levado", () => {
      for (const act of [
        (x: ReturnType<typeof setup>) => x.ctl.pause(),
        (x: ReturnType<typeof setup>) => x.ctl.reset(),
        (x: ReturnType<typeof setup>) => void (x.block.on = true),
        (x: ReturnType<typeof setup>) => void x.save.commit((s) => ({ ...s!, managerName: "outro" }) as State),
      ]) {
        const all = halted();
        act(all);
        vi.runAllTimers();
        expect(all.go).not.toHaveBeenCalled();
      }
    });
    it("apertar de novo vai na hora, uma vez só", () => {
      const { ctl, go } = halted();
      ctl.start();
      expect(go).toHaveBeenCalledTimes(1);
      vi.runAllTimers();
      expect(go).toHaveBeenCalledTimes(1);
    });
  });
  it("reset mata o timer pendente", () => {
    const { ctl, day } = setup();
    ctl.start();
    const at = day();
    ctl.reset();
    vi.runAllTimers();
    expect(day()).toBe(at);
    expect(ctl.read()).toMatchObject({ running: false, days: 0, halt: null });
  });
  it("um erro no motor não muda a carreira", () => {
    const { ctl, day, disk } = setup();
    const first = day();
    vi.spyOn(F, "stepCareerDay").mockImplementation(() => {
      throw new Error("falhou");
    });
    ctl.start();
    expect(day()).toBe(first);
    expect(disk.writes).toBe(0);
    expect(ctl.read().halt).toBe("ERROR");
  });
  it("descansa depois de sete dias sem parada e dá mais tempo a dia com nota", () => {
    const { ctl } = setup();
    const waits: number[] = [];
    let n = 0;
    vi.spyOn(F, "getAdvanceStops").mockReturnValue([]);
    vi.spyOn(F, "stepCareerDay").mockImplementation((s) => ({
      state: { ...s, managerRep: ++n } as unknown as State,
      moved: true,
      notes: n === 1 ? [{ id: "n" }] : [],
    }) as unknown as F.DayStep);
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms: number) => {
      waits.push(ms);
      return real(fn, ms);
    }) as typeof setTimeout);
    ctl.start();
    vi.runAllTimers();
    expect(ctl.read()).toMatchObject({ days: MAX_DAYS, halt: "LIMIT" });
    expect(waits).toEqual([NOTE_MS, ...Array(MAX_DAYS - 2).fill(DAY_MS)]);
  });
});

describe("save do Manager", () => {
  it("segue só na sessão quando a pessoa escolhe, e volta a gravar sozinho", () => {
    const { save, disk } = setup();
    const edit = () => save.commit((s) => ({ ...s! }));
    disk.ok = false;
    expect(edit()).toBe(false);
    expect(save.read().status).toBe("FAILED");
    save.keepSession();
    expect(edit()).toBe(true);
    expect(save.read().status).toBe("SESSION");
    disk.ok = true;
    expect(edit()).toBe(true);
    expect(save.read().status).toBe("SAVED");
  });
  it("com outra aba gravando, não escreve por cima até a escolha", () => {
    const { save, disk } = setup();
    const theirs = { ...disk.state! };
    disk.state = theirs;
    save.external();
    expect(save.commit((s) => ({ ...s! }))).toBe(false);
    expect(disk.state).toBe(theirs);
    expect(save.retry()).toBe(false);
    save.reload();
    expect(save.read()).toMatchObject({ state: theirs, status: "SAVED" });
    save.external();
    save.commit((s) => ({ ...s! }));
    save.keepMine();
    expect(disk.state).toBe(save.read().state);
    expect(save.read().status).toBe("SAVED");
  });
  it("não grava nem avisa quando nada mudou", () => {
    const { save, disk } = setup();
    const fn = vi.fn();
    save.subscribe(fn);
    expect(save.commit((s) => s)).toBe(true);
    expect(disk.writes).toBe(0);
    expect(fn).not.toHaveBeenCalled();
  });
});
