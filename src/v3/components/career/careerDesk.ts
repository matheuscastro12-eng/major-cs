// A mesa das carreiras: qual vaga está aberta e a troca de uma para outra. Cada vaga aberta tem o próprio ManagerSave, que só
// conhece a chave dela. Um passo atrasado da carreira que saiu (o relógio, a partida) encontra a gravação dela já fechada.
import { useSyncExternalStore } from "react";
import * as C from "../../engine/career/careerSlots";
import type { SlotDisk, SlotInfo, SlotNo, UnreadCopy } from "../../engine/career/careerSlots";
import * as F from "../../engine/career/fmCareer";
import { ManagerSave } from "./managerSave";

export interface DeskView {
  /** A vaga aberta. Sem carreira nenhuma, é onde a primeira entra. */
  slot: SlotNo;
  save: ManagerSave;
  slots: SlotInfo[];
  copies: UnreadCopy[];
}
interface Hooks {
  disk?: SlotDisk;
  tab?: SlotDisk | null;
  /** Grava tirando sobras quando falta espaço. */
  room?: (write: () => boolean) => boolean;
  /** O save desta vaga mudou fora do ManagerSave: a conta precisa saber. */
  touched?: (n: SlotNo) => void;
  /** A pessoa apagou a carreira desta vaga. */
  erased?: (n: SlotNo) => void;
}
/** full: o plano não comporta outra carreira. unsaved: a aberta tem mudança que não coube no aparelho, e trocar a perderia. */
export type Refused = "full" | "unsaved" | "gone" | "space";

export class CareerDesk {
  private readonly io: Required<Omit<Hooks, "tab">> & { tab?: SlotDisk | null };
  private view: DeskView;
  private listeners = new Set<() => void>();

  constructor({ disk = C.localDisk(), tab, room = (write) => write(), touched = () => {}, erased = () => {} }: Hooks = {}) {
    this.io = { disk, tab, room, touched, erased };
    const slot = C.openedSlot(disk, tab);
    const save = this.saveOf(slot);
    this.visited(slot, save);
    this.view = { slot, save, ...this.look() };
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  read = () => this.view;

  private saveOf = (n: SlotNo) =>
    new ManagerSave({ load: () => C.openSlot(n, this.io.disk), save: (s) => this.io.room(() => C.saveSlot(n, s, this.io.disk)) });
  private look = () => {
    const slots = C.listSlots(this.io.disk);
    // Save que não abre, numa vaga que ninguém abriu ainda: a cópia nasce aqui, antes de outra carreira entrar no lugar.
    for (const { n, status } of slots) if (status === "unread" && !C.copyText(n, this.io.disk)) C.openSlot(n, this.io.disk);
    return { slots, copies: C.unreadCopies(this.io.disk) };
  };
  private publish(change: Partial<DeskView> = {}) {
    this.view = { ...this.view, ...change, ...this.look() };
    for (const fn of this.listeners) fn();
  }
  /** O que está gravado mudou por fora: outra aba, a conta. Sem carreira aberta, a que chegou abre. */
  refresh = () => {
    if (this.view.save.read().state) return this.publish();
    const slot = C.openedSlot(this.io.disk, this.io.tab);
    this.publish(slot === this.view.slot ? {} : { slot, save: this.saveOf(slot) });
  };

  /** Dá para sair da carreira aberta sem perder nada. */
  private safe(): boolean {
    const { save } = this.view;
    // Nesta sessão ou depois de uma falha, a última versão está só na memória.
    if (["FAILED", "SESSION"].includes(save.read().status) && !save.retry()) return false;
    return true;
  }
  /** Fecha a gravação da vaga aberta antes de outra tomar o lugar. */
  private leave(): boolean {
    const { save, slot } = this.view;
    if (!this.safe()) return false;
    save.retire();
    C.parkSlot(slot, this.io.disk);
    return true;
  }
  /** Abrir conta como acesso, mesmo que nada mude no save. */
  private visited(slot: SlotNo, save: ManagerSave) {
    const { state, status } = save.read();
    if (state && status === "SAVED") C.stampSlot(slot, state, this.io.disk);
  }
  private enter(slot: SlotNo, save = this.saveOf(slot)) {
    this.visited(slot, save);
    C.rememberSlot(slot, this.io.disk, this.io.tab);
    this.publish({ slot, save });
  }

  /** O que impede abrir esta vaga. A tela pergunta antes de sair do lugar. */
  whyNotOpen = (n: SlotNo): Refused | null =>
    n === this.view.slot ? null : C.slotInfo(n, this.io.disk).status !== "save" ? "gone" : this.safe() ? null : "unsaved";
  /** O que impede começar outra. */
  whyNotCreate = (limit: number, over = false): Refused | null => {
    if (over && this.view.save.read().state) return null;
    const to = C.freeSlot(limit, this.io.disk);
    return !to ? "full" : to === this.view.slot || this.safe() ? null : "unsaved";
  };

  open = (n: SlotNo): Refused | null => {
    if (n === this.view.slot) return null;
    if (C.slotInfo(n, this.io.disk).status !== "save") {
      this.publish();
      return "gone";
    }
    if (!this.leave()) return "unsaved";
    this.enter(n);
    return null;
  };

  /**
   * Começa uma carreira. Entra na primeira vaga livre, e as outras ficam como estão. over: a pessoa confirmou que esta toma o
   * lugar da que está aberta.
   */
  create = (state: F.FmCareerState, limit: number, over = false): Refused | null => {
    const { slot, save } = this.view;
    // A mesma carreira pedida de novo, por um clique repetido, é a que já está aberta.
    if (state.seed && save.read().state?.seed === state.seed) return null;
    const to = over && save.read().state ? slot : C.freeSlot(limit, this.io.disk);
    if (!to) return "full";
    if (to !== slot && !this.leave()) return "unsaved";
    if (to === slot) save.retire();
    const next = this.saveOf(to);
    // Sem espaço, ela segue na memória e o aviso de gravação do jogo cuida do resto.
    next.begin(state);
    this.enter(to, next);
    this.io.touched(to);
    return null;
  };

  rename = (n: SlotNo, name: string): boolean => {
    const { slot, save } = this.view;
    let ok: boolean;
    if (n === slot) ok = save.commit((s) => s && C.named(s, name));
    else {
      ok = this.io.room(() => C.renameSlot(n, name, this.io.disk));
      if (ok) this.io.touched(n);
    }
    this.publish();
    return ok;
  };

  /** Apaga só esta vaga. Se era a aberta, abre a que foi jogada há menos tempo. */
  erase = (n: SlotNo): void => {
    const { slot, save } = this.view;
    if (n === slot) save.retire();
    C.clearSlot(n, this.io.disk);
    this.io.erased(n);
    if (n === slot) this.enter(C.openedSlot(this.io.disk, this.io.tab));
    else this.publish();
  };

  restore = (n: SlotNo, limit: number): ReturnType<typeof C.restoreCopy> => {
    let out: ReturnType<typeof C.restoreCopy> = "space";
    this.io.room(() => (out = C.restoreCopy(n, limit, this.io.disk)) !== "space");
    if (typeof out === "number") {
      this.io.touched(out);
      if (!this.view.save.read().state) this.enter(out);
    }
    this.publish();
    return out;
  };
  discard = (n: SlotNo): void => {
    C.discardCopy(n, this.io.disk);
    this.publish();
  };
}

export const useCareerDesk = (desk: CareerDesk): DeskView => useSyncExternalStore(desk.subscribe, desk.read, desk.read);
