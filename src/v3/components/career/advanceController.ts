// Conduz o Avançar: um dia por vez, um timer por vez, sempre sobre a última versão gravada.
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import type { FmDiaryNote } from "../../engine/career/types";
import type { ManagerSave } from "./managerSave";

export const DAY_MS = 420;
export const NOTE_MS = 800;
/** O dia vira na régua antes de a tela mudar para o assunto que parou o tempo. */
export const TURN_MS = 320;
export const MAX_DAYS = 7;

export type HaltReason = "STOP" | "PAUSED" | "LIMIT" | "SAVE" | "ERROR";
export interface AdvanceView {
  running: boolean;
  /** Dias passados na sequência atual ou na última. */
  days: number;
  /** Notas da sequência, da mais antiga à mais nova. */
  notes: FmDiaryNote[];
  halt: HaltReason | null;
}
const IDLE: AdvanceView = { running: false, days: 0, notes: [], halt: null };

export class AdvanceController {
  private readonly save: ManagerSave;
  private go: (stop: FmStop, state: F.FmCareerState) => void;
  /** Aba escondida ou diálogo aberto: o próximo dia não vem. */
  private readonly blocked: () => boolean;
  private view = IDLE;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private revision = -1;
  private listeners = new Set<() => void>();
  constructor(
    save: ManagerSave,
    go: (stop: FmStop, state: F.FmCareerState) => void,
    blocked: () => boolean = () => false,
  ) {
    this.blocked = blocked;
    this.save = save;
    this.go = go;
  }
  /** Quem leva até a parada. A tela liga depois de montar. */
  connect = (go: (stop: FmStop, state: F.FmCareerState) => void) => {
    this.go = go;
  };
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  read = () => this.view;
  private publish(change: Partial<AdvanceView>) {
    this.view = { ...this.view, ...change };
    for (const fn of this.listeners) fn();
  }
  private still() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private halt(reason: HaltReason) {
    this.still();
    this.publish({ running: false, halt: reason });
  }
  /** Começa uma sequência. Com algo a resolver, abre o assunto e o dia não anda. */
  start = () => {
    if (this.view.running || this.blocked()) return;
    const { state } = this.save.read();
    if (!state || !this.save.canGoOn()) return;
    const [stop] = F.getAdvanceStops(state);
    if (stop) {
      this.still();
      this.publish({ halt: "STOP" });
      this.go(stop, state);
      return;
    }
    this.publish({ ...IDLE, running: true });
    this.step();
  };
  /** Fica no último dia confirmado. Se o tempo já parou, quem mexeu na tela não é levado ao assunto. */
  pause = () => {
    if (this.view.running) this.halt("PAUSED");
    else this.still();
  };
  /** Esquece a sequência: outro save, ou a tela saiu. */
  reset = () => {
    this.still();
    if (this.view !== IDLE) this.publish(IDLE);
  };
  private step = () => {
    this.timer = null;
    const { state } = this.save.read();
    if (!this.view.running || !state) return;
    let result: F.DayStep;
    try {
      result = F.stepCareerDay(state);
    } catch {
      return this.halt("ERROR");
    }
    if (result.failed || (!result.moved && !result.stop)) return this.halt("ERROR");
    const saved = this.save.commit(result.state);
    this.revision = this.save.read().revision;
    const days = this.view.days + Number(result.moved);
    this.publish({ days, notes: [...this.view.notes, ...result.notes] });
    if (!saved) return this.halt("SAVE");
    if (result.stop) {
      const { stop, state: today } = result;
      this.halt("STOP");
      if (!result.moved) return this.go(stop, today);
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.blocked() && this.save.read().revision === this.revision) this.go(stop, today);
      }, TURN_MS);
      return;
    }
    if (days >= MAX_DAYS) return this.halt("LIMIT");
    this.timer = setTimeout(() => {
      // Qualquer edição no meio do caminho encerra a sequência.
      if (this.blocked() || this.save.read().revision !== this.revision) return this.halt("PAUSED");
      this.step();
    }, result.notes.length ? NOTE_MS : DAY_MS);
  };
}
