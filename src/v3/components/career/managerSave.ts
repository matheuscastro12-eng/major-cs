// Dono do save do Manager: uma versão em memória, uma escrita por mudança confirmada.
import { useSyncExternalStore } from "react";
import * as F from "../../engine/career/fmCareer";

type State = F.FmCareerState | null;
export type SaveStatus =
  | "SAVED"
  /** A última versão está só na memória. */
  | "FAILED"
  /** A pessoa escolheu seguir sem gravar. Cada mudança ainda tenta. */
  | "SESSION"
  /** Outra aba escreveu na mesma chave: nada é gravado até a escolha. */
  | "CONFLICT";
export interface SaveSnapshot {
  state: State;
  /** Cresce a cada versão nova, gravada ou não. */
  revision: number;
  status: SaveStatus;
}
export interface SaveIo {
  load: () => State;
  save: (s: F.FmCareerState) => boolean;
}
export type SaveUpdate = State | ((old: State) => State);

const DISK: SaveIo = { load: () => F.openFmCareer(), save: (s) => F.saveFmCareer(s) };

export class ManagerSave {
  private readonly io: SaveIo;
  private snap: SaveSnapshot;
  private listeners = new Set<() => void>();
  /** Outra carreira tomou o lugar desta: o que ainda chegar atrasado não grava nem muda nada. */
  private retired = false;
  constructor(io: SaveIo = DISK) {
    this.io = io;
    this.snap = { state: io.load(), revision: 0, status: "SAVED" };
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  read = () => this.snap;
  private publish(change: Partial<SaveSnapshot>) {
    this.snap = { ...this.snap, ...change };
    for (const fn of this.listeners) fn();
  }
  private write(state: State): SaveStatus {
    const { status } = this.snap;
    if (status === "CONFLICT") return status;
    if (!state || this.io.save(state)) return "SAVED";
    return status === "SESSION" ? "SESSION" : "FAILED";
  }
  /** true quando dá para seguir: gravou, ou a pessoa aceitou jogar só nesta sessão. */
  commit = (update: SaveUpdate): boolean => {
    if (this.retired) return false;
    const state = typeof update === "function" ? update(this.snap.state) : update;
    if (state === this.snap.state) return this.canGoOn();
    this.publish({ state, revision: this.snap.revision + 1, status: this.write(state) });
    return this.canGoOn();
  };
  canGoOn = () => this.snap.status === "SAVED" || this.snap.status === "SESSION";
  /** Grava de novo a mesma versão. Nenhum passo se repete. */
  retry = (): boolean => {
    if (this.retired) return false;
    if (this.snap.status !== "CONFLICT") this.publish({ status: this.write(this.snap.state) });
    return this.snap.status === "SAVED";
  };
  retire = () => void (this.retired = true);
  /** Põe uma carreira nova no lugar do que esta vaga tinha. */
  begin = (state: F.FmCareerState) => this.publish({ state, revision: this.snap.revision + 1, status: this.write(state) });
  /** Segue sem gravar. */
  keepSession = () => this.publish({ status: "SESSION" });
  /** Outra aba mudou o save. */
  external = () => this.publish({ status: "CONFLICT" });
  reload = () =>
    !this.retired && this.publish({ state: this.io.load(), revision: this.snap.revision + 1, status: "SAVED" });
  /** Fica com a versão desta aba e grava por cima. */
  keepMine = () => {
    if (this.retired) return;
    this.snap = { ...this.snap, status: "SAVED" };
    this.publish({ status: this.write(this.snap.state) });
  };
}

export const useManagerSave = (save: ManagerSave) =>
  useSyncExternalStore(save.subscribe, save.read, save.read);

/** A confirmação vale só para o confronto e a versão que abriram a pergunta. */
export function confirmQuickMatch(save: ManagerSave, shown: F.FmCareerState, key: string) {
  const { state, status } = save.read();
  if (!state || state !== shown || status === "CONFLICT" || status === "FAILED") return null;
  const next = F.delegateCurrentFixture(state, key);
  if (next === state || !next.quickMatch) return null;
  // Em falha, o resultado fica em memória para o aviso de gravação e a tentativa seguinte.
  return save.commit(F.syncDecisions(next)) ? next.quickMatch.matchId : null;
}
