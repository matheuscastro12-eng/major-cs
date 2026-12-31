// Leva os saves para a conta e traz de volta. A regra que manda nas outras: nenhum save some sem a pessoa responder, e o
// que ela trocar fica guardado. Só mexe na conta quem descende do que está lá (o servidor confere pela versão).
import { decide, untouched } from "./cloudRules";
import type { Base, Mark, Version } from "./cloudRules";
import { CloudError, print, SAVE_LIMIT, sizeOf, unwrap, wrap } from "./cloudWire";
import type { Head, Pulled } from "./cloudWire";

/** manager é a vaga 1 da Carreira, com o nome de quando só havia ela. */
export const SLOTS = ["profile", "manager", "manager-2", "manager-3", "manager-4", "manager-5", "solo", "ut"] as const;
export type SlotId = (typeof SLOTS)[number];

export type Phase =
  /** Sem conta: o save mora só neste aparelho. */
  | "off"
  | "checking"
  /** Não há save deste modo em lugar nenhum. */
  | "none"
  | "saved"
  /** Mudou aqui e sobe daqui a pouco. */
  | "waiting"
  | "sending"
  /** A conta não respondeu. Tenta de novo sozinho. */
  | "offline"
  /** Dois saves diferentes: esperando a escolha. */
  | "ask"
  /** Está na conta e saiu deste aparelho. */
  | "rest"
  /** O da conta não coube neste navegador. */
  | "space"
  /** Passou do limite do servidor. */
  | "big"
  /** O da conta foi gravado por um jogo mais novo. */
  | "newer";

/** O save da conta, inteiro, para a pessoa ver e escolher. */
export interface There extends Version, Head {
  at: number;
  text: string;
}
export interface SlotView {
  phase: Phase;
  /** Quando a conta e este aparelho ficaram iguais pela última vez, no relógio daqui. */
  up: number | null;
  there?: There;
  /** Este save acabou de chegar de outro aparelho. */
  brought?: Head;
}
export type Views = Record<SlotId, SlotView>;

export interface SlotIo {
  /** O texto gravado neste aparelho. */
  read(): string | null;
  /** Troca o save no disco e na memória do jogo. false: não coube, e nada mudou. */
  adopt(text: string): boolean;
  /** null: este jogo não abre o save. */
  mark(text: string): Mark | null;
  /** Tira o save do disco e da memória do jogo. Só para o modo em que a pessoa apaga saves. */
  clear?(): void;
  /** O texto que o jogo grava assim que abre este save, sem ninguém tocar em nada. Só para quem regrava ao abrir. */
  opened?(text: string): string;
  /** O perfil não pergunta: junta os dois. */
  join?: {
    /** Ainda do jeito que o jogo cria: não conta como save. */
    blank(text: string): boolean;
    /** O que a próxima junção precisa saber da versão em que os dois estavam iguais. */
    note(text: string): unknown;
    merge(here: string, there: string, note: unknown): string;
  };
}

export interface CloudIo {
  slots: Record<SlotId, SlotIo>;
  /** Memória deste aparelho sobre cada save da conta. */
  ledger: { read(slot: SlotId): string | null; write(slot: SlotId, text: string): void };
  pull(slot: SlotId, since: number): Promise<Pulled>;
  /** from: o save na versão base, para mandar só o que mudou. */
  push(slot: SlotId, data: string, base: number, leaving: boolean, from?: string): Promise<number>;
  /** Guarda uma cópia antes da troca. false: não deu, e a troca não acontece. */
  keep(slot: SlotId, text: string, head: Head): Promise<boolean>;
  /** Uma aba por vez em cada save. */
  lock<T>(slot: SlotId, run: () => Promise<T>): Promise<T>;
  device(): string;
  now(): number;
  later(run: () => void, ms: number): () => void;
  /** A conta recusou o acesso: 401 é sessão encerrada, 403 é conta sem a vitalícia. */
  refused(status: number): void;
}

interface Entry {
  owner: string;
  base?: Base & { up: number; note?: unknown };
  /** Envios sem resposta: a conta pode estar com um deles. */
  sent?: Version[];
  /** A pessoa apagou o save neste aparelho quando a conta estava nesta versão. Sai de lá também, se ninguém jogou depois. */
  gone?: number;
}
/** O que a conta tem: at vale mesmo sem save, para o próximo envio. */
interface Look {
  at: number;
  version: Version | null;
  full?: There;
}

/** Acima disto o save ainda sobe, mas alguém precisa olhar o que está crescendo antes de o servidor recusar. */
export const SAVE_NEAR = 1_500_000;
/** Da primeira mudança até o envio, e entre dois envios do mesmo save. */
const QUIET = 2_500,
  GAP = 60_000;
const RETRY = [15_000, 30_000, 60_000, 120_000, 300_000];
/** A conta mudou de novo no meio da passada: confere outra vez, até este tanto. */
const TURNS = 6;

const each = <T>(of: (slot: SlotId) => T) => Object.fromEntries(SLOTS.map((slot) => [slot, of(slot)])) as Record<SlotId, T>;

export class CloudSync {
  private readonly io: CloudIo;
  private readonly tell: (views: Views) => void;
  private owner: string | null = null;
  /** Partida aberta: nada é trocado nem perguntado até ela acabar. */
  private held = false;
  private views: Views = each(() => ({ phase: "off", up: null }));
  /** Saves que já foram conferidos na conta desde que o jogo abriu. */
  private known = new Set<SlotId>();
  private timers: Partial<Record<SlotId, () => void>> = {};
  private tries: Partial<Record<SlotId, number>> = {};
  private sentAt: Partial<Record<SlotId, number>> = {};
  private queue: Partial<Record<SlotId, Promise<unknown>>> = {};
  private next: Partial<Record<SlotId, { look: boolean; leaving: boolean; done: Promise<void> }>> = {};
  /** O save da conta que veio junto da recusa: a volta seguinte decide com ele, sem baixar de novo. */
  private told: Partial<Record<SlotId, Pulled>> = {};
  /** O texto que a conta tem, e em que versão. Só na memória: sem ele, o próximo envio vai inteiro. */
  private texts: Partial<Record<SlotId, { at: number; text: string }>> = {};

  constructor(io: CloudIo, tell: (views: Views) => void = () => {}) {
    this.io = io;
    this.tell = tell;
  }

  read = () => this.views;

  /** Antes de o jogo regravar os saves que acabou de abrir: completar campo de save antigo não é a pessoa jogando. */
  woke(): void {
    for (const slot of SLOTS) {
      const { read, opened } = this.io.slots[slot],
        entry = this.parse(slot);
      if (!opened || !entry?.base) continue;
      const text = read();
      if (text && print(text) === entry.base.print) this.write(slot, { ...entry, base: { ...entry.base, opened: print(opened(text)) } });
    }
  }

  /** Entrou na conta. owner diferencia uma conta da outra: o que se sabe de uma não vale para a outra. */
  start(owner: string): Promise<void> {
    if (this.owner !== owner) {
      this.owner = owner;
      this.known.clear();
      this.texts = {};
      for (const slot of SLOTS) this.show(slot, { phase: "checking" });
    }
    return this.check();
  }

  /** Saiu da conta. Os saves ficam no aparelho. */
  stop(): void {
    this.owner = null;
    this.texts = {};
    for (const slot of SLOTS) {
      this.unplan(slot);
      this.show(slot, { phase: "off" });
    }
  }

  /** Confere todos com a conta: ao abrir, ao entrar, quando a rede volta e quando a pessoa volta para a aba. */
  async check(): Promise<void> {
    if (this.owner) await Promise.all(SLOTS.map((slot) => this.sync(slot, true)));
  }

  /** O save mudou neste aparelho. */
  touch(slot: SlotId): void {
    const { phase } = this.views[slot];
    if (!this.owner || phase === "ask" || phase === "newer") return;
    if (phase !== "sending" && phase !== "checking") this.show(slot, { phase: "waiting" });
    this.plan(slot);
  }

  hold(on: boolean): void {
    if (this.held === on) return;
    this.held = on;
    for (const slot of SLOTS) {
      if (on) this.unplan(slot);
      // Acabou a partida: é o que a pessoa menos quer perder, e não espera o intervalo entre dois envios.
      else if (this.views[slot].phase === "waiting") this.plan(slot, QUIET);
    }
  }

  /** Manda agora o que estava esperando. leaving: a aba está saindo da frente. */
  async flush(leaving = false): Promise<void> {
    if (this.owner) await Promise.all(SLOTS.filter((slot) => ["waiting", "offline"].includes(this.views[slot].phase)).map((slot) => this.sync(slot, false, leaving)));
  }

  /**
   * A pessoa escolheu. O outro save é guardado antes; se não der para guardar, nada muda e a resposta é false: ofereça o
   * arquivo e chame de novo com force.
   */
  async answer(slot: SlotId, side: "here" | "there", force = false): Promise<boolean> {
    const owner = this.owner,
      { there } = this.views[slot],
      io = this.io.slots[slot];
    if (!owner || !there) return true;
    const done = await this.io.lock(slot, async () => {
      for (;;) {
        const text = io.read(),
          mark = text ? io.mark(text) : null;
        if (side === "here") {
          if (!text || !mark) return true;
          if (!(await this.io.keep(slot, there.text, there)) && !force) return false;
          // Deste ponto em diante a história daqui é a que continua a versão da conta.
          this.write(slot, { owner, base: { ...mark, print: there.print, at: there.at, up: this.views[slot].up ?? 0, note: io.join?.note(there.text) } });
          return true;
        }
        if (text && !(await this.io.keep(slot, text, this.head())) && !force) return false;
        // Mudou enquanto a cópia era guardada: guarda a de agora.
        if (io.read() !== text) continue;
        if (!io.adopt(there.text)) return false;
        this.same(slot, owner, there);
        return true;
      }
    });
    if (done) await this.sync(slot, true);
    return done;
  }

  /** Volta a um save guardado. O que está no lugar dele também é guardado. */
  async restore(slot: SlotId, text: string): Promise<boolean> {
    const io = this.io.slots[slot],
      mark = io.mark(text);
    if (!mark) return false;
    const done = await this.io.lock(slot, async () => {
      const now = io.read();
      if (now && !(await this.io.keep(slot, now, this.head()))) return false;
      if (io.read() !== now || !io.adopt(text)) return false;
      const entry = this.parse(slot);
      if (entry?.base) this.write(slot, { ...entry, base: { ...entry.base, ...mark, opened: undefined } });
      return true;
    });
    if (done && this.owner) await this.sync(slot, true);
    return done;
  }

  /**
   * A pessoa apagou este save. O da conta sai junto, agora ou quando a rede voltar. Espera a passada que está andando: a
   * resposta de um envio não pode desfazer o pedido.
   */
  async forget(slot: SlotId): Promise<void> {
    const at = this.views[slot].there?.at,
      job = (this.queue[slot] ?? Promise.resolve()).catch(() => {}).then(() =>
        this.io.lock(slot, async () => {
          const entry = this.parse(slot),
            owner = entry?.owner ?? this.owner,
            gone = entry?.base?.at ?? at;
          if (owner && (gone !== undefined || entry?.sent?.length)) this.write(slot, { owner, gone: gone ?? -1, sent: entry?.sent });
        }),
      );
    this.queue[slot] = job;
    await job;
    if (this.owner) await this.sync(slot, true);
  }

  // ─── Uma passada ───────────────────────────────────────────────────────────

  /** Uma por vez em cada save. Quem chega com outra na fila entra de carona nela. */
  private sync(slot: SlotId, look: boolean, leaving = false): Promise<void> {
    const waiting = this.next[slot];
    if (waiting) {
      waiting.look ||= look;
      waiting.leaving ||= leaving;
      return waiting.done;
    }
    this.unplan(slot);
    const job = { look, leaving, done: Promise.resolve() };
    job.done = (this.queue[slot] ?? Promise.resolve())
      .catch(() => {})
      .then(() => {
        delete this.next[slot];
        return this.io.lock(slot, () => this.pass(slot, job.look, job.leaving));
      });
    this.next[slot] = job;
    this.queue[slot] = job.done;
    return job.done;
  }

  private async pass(slot: SlotId, look: boolean, leaving: boolean): Promise<void> {
    delete this.told[slot];
    try {
      for (let turn = 0; turn < TURNS; turn++) if (await this.step(slot, look || turn > 0, leaving)) return;
      throw new CloudError(409);
    } catch (e) {
      const { status, wait } = e instanceof CloudError ? e : new CloudError(0);
      // Defeito nosso não derruba o jogo: aparece no console, e o save segue neste aparelho.
      if (!(e instanceof CloudError)) console.error(e);
      if (!this.owner) return;
      this.show(slot, { phase: "offline" });
      if (status === 401 || status === 403) return this.io.refused(status);
      const tries = (this.tries[slot] = (this.tries[slot] ?? 0) + 1);
      this.plan(slot, Math.max(wait, RETRY[Math.min(tries, RETRY.length) - 1]));
    }
  }

  /** true quando não há mais o que fazer agora; false para olhar tudo de novo. */
  private async step(slot: SlotId, look: boolean, leaving: boolean): Promise<boolean> {
    const io = this.io.slots[slot],
      owner = this.owner;
    if (!owner) return true;
    const left = () => this.owner !== owner;
    let entry = this.entry(slot, owner),
      cloud: Look;
    // Sem motivo para duvidar, vale a última versão conhecida: se a conta andou, o envio volta recusado.
    if (entry.base && !look && !entry.sent?.length && this.known.has(slot)) cloud = { at: entry.base.at, version: entry.base };
    else {
      const seen = await this.look(slot, entry.base);
      if (left()) return true;
      if (seen === "newer") return this.show(slot, { phase: "newer" });
      cloud = seen;
      this.known.add(slot);
      // O envio chegou e a resposta se perdeu.
      const mine = entry.sent?.find((v) => v.print === cloud.version?.print);
      if (mine && cloud.at !== entry.base?.at) this.write(slot, (entry = { owner, base: { ...mine, at: cloud.at, up: this.io.now(), note: this.note(slot, cloud.full) } }));
    }
    const text = io.read();
    if (entry.gone !== undefined) {
      const { gone, sent } = entry,
        mine = !!cloud.version && (cloud.at === gone || !!sent?.some((v) => v.print === cloud.version!.print));
      if (mine && !text) {
        this.show(slot, { phase: "sending" });
        try {
          await this.io.push(slot, "", cloud.at, leaving);
        } catch (e) {
          if (!(e instanceof CloudError && e.status === 409)) throw e;
          this.told[slot] = e.there;
          return false;
        }
        if (left()) return true;
        this.write(slot, { owner });
        return this.show(slot, { phase: "none" });
      }
      // Já começou outra carreira na vaga: ela sobe no lugar da apagada. Se a conta andou em outro aparelho, vale a regra de sempre.
      this.write(slot, (entry = { owner }));
      if (mine) cloud = { at: cloud.at, version: null };
    }
    const { base } = entry,
      mark = text ? io.mark(text) : null,
      blank = !!text && !!io.join?.blank(text),
      here = text && mark && !blank ? { ...mark, print: print(text) } : null,
      there = cloud.version && { ...cloud.version, at: cloud.at },
      move = decide(here, base ?? null, there);

    // Apagado em outro aparelho, e ninguém jogou neste desde então: sai daqui também, com a cópia guardada.
    if (!there && here && base && io.clear && cloud.at > base.at && untouched(here, base)) {
      if (this.held) {
        this.known.delete(slot);
        return this.show(slot, { phase: "waiting" });
      }
      if (await this.io.keep(slot, text!, this.head())) {
        if (left()) return true;
        if (io.read() !== text || this.held) return false;
        io.clear();
        this.write(slot, { owner });
        return this.show(slot, { phase: "none" });
      }
    }

    if (move === "none") return this.show(slot, { phase: "none" });
    if (move === "same") {
      if (here!.print === there!.print) this.texts[slot] = { at: cloud.at, text: text! };
      if (base?.at === cloud.at) this.write(slot, { ...entry, base: { ...base, up: this.io.now() } });
      else this.write(slot, { owner, base: { ...here!, at: cloud.at, up: this.io.now(), note: io.join?.note(text!) } });
      return this.show(slot, { phase: "saved" });
    }
    if (move === "up") return this.send(slot, entry, text!, here!, cloud.at, leaving);

    const full = cloud.full ?? (await this.look(slot))!;
    if (left()) return true;
    if (full === "newer") return this.show(slot, { phase: "newer" });
    // A conta mudou entre uma leitura e outra.
    const side = "text" in full ? full : full.full;
    if (!side || side.at !== cloud.at) return false;
    // Quem sabe juntar não pergunta, e o que voltou ao começo recebe o da conta.
    if (!io.join && (move === "rest" || move === "ask")) return this.show(slot, { phase: move, there: side });

    // Daqui para baixo o save do aparelho é trocado, e nunca no meio de uma partida.
    if (this.held) {
      // Quando a partida acabar, a conta é consultada de novo.
      this.known.delete(slot);
      return this.show(slot, { phase: "waiting" });
    }
    // Um save que o jogo não abre também é guardado: alguém pode conseguir consertar.
    if (text && !mark && !(await this.io.keep(slot, text, this.head()))) return this.show(slot, { phase: "space", there: side });
    if (io.read() !== text || this.held) return false;
    if (move === "ask") {
      if (!io.adopt(io.join!.merge(text!, side.text, base?.note))) return this.show(slot, { phase: "space", there: side });
      this.same(slot, owner, side);
      // Os dois juntos descendem do que está na conta: a próxima volta manda.
      return false;
    }
    if (!io.adopt(side.text)) return this.show(slot, { phase: "space", there: side });
    this.same(slot, owner, side);
    return this.show(slot, { phase: "saved", brought: { device: side.device, when: side.when } });
  }

  private async send(slot: SlotId, entry: Entry, text: string, here: Version, base: number, leaving: boolean): Promise<boolean> {
    const io = this.io.slots[slot],
      data = wrap(this.head(), text),
      size = sizeOf(data);
    if (size > SAVE_NEAR) console.warn(`[save] ${slot} com ${Math.round(size / 1000)} KB. O servidor recusa acima de ${SAVE_LIMIT / 1000} KB: veja o que está crescendo.`);
    if (size > SAVE_LIMIT) return this.show(slot, { phase: "big" });
    this.write(slot, { ...entry, sent: [...(entry.sent ?? []), here].slice(-4) });
    this.show(slot, { phase: "sending" });
    let at: number;
    try {
      const known = this.texts[slot];
      at = await this.io.push(slot, data, base, leaving, known?.at === base ? known.text : undefined);
    } catch (e) {
      if (e instanceof CloudError && e.status === 409) {
        this.told[slot] = e.there;
        return false;
      }
      if (e instanceof CloudError && e.status === 413) return this.show(slot, { phase: "big" });
      throw e;
    }
    this.sentAt[slot] = this.io.now();
    if (this.owner !== entry.owner) return true;
    this.texts[slot] = { at, text };
    this.write(slot, { owner: entry.owner, base: { ...here, at, up: this.io.now(), note: io.join?.note(text) } });
    // Jogou durante o envio: o resto vai no próximo.
    if (io.read() !== text) {
      this.show(slot, { phase: "waiting" });
      this.plan(slot);
      return true;
    }
    return this.show(slot, { phase: "saved" });
  }

  private async look(slot: SlotId, base?: Base): Promise<Look | "newer"> {
    const io = this.io.slots[slot],
      told = this.told[slot];
    delete this.told[slot];
    const { at, data } = told ?? (await this.io.pull(slot, base?.at ?? 0));
    // Versão menor que a daqui: a conta foi refeita ou voltou de uma cópia. O que está lá não é o que este aparelho lembra.
    if (data === "same") return base?.at === at ? { at, version: base } : this.look(slot);
    if (data === null) return { at, version: null };
    const box = unwrap(data),
      mark = box && box !== "newer" ? io.mark(box.save) : null;
    if (!box || box === "newer" || !mark) return "newer";
    const version = { ...mark, print: print(box.save) };
    this.texts[slot] = { at, text: box.save };
    return { at, version, full: { ...version, ...box.head, at, text: box.save } };
  }

  // ─── Memória e aviso ───────────────────────────────────────────────────────

  private head = (): Head => ({ device: this.io.device(), when: this.io.now() });
  private note = (slot: SlotId, there?: There) => (there ? this.io.slots[slot].join?.note(there.text) : undefined);

  /** O aparelho acabou de receber exatamente o que está na conta. */
  private same(slot: SlotId, owner: string, { story, reach, print: mark, at, text }: There): void {
    const { opened } = this.io.slots[slot];
    this.write(slot, { owner, base: { story, reach, print: mark, at, opened: opened && print(opened(text)), up: this.io.now(), note: this.io.slots[slot].join?.note(text) } });
  }

  private parse(slot: SlotId): Entry | null {
    try {
      const entry = JSON.parse(this.io.ledger.read(slot) ?? "null") as Entry | null;
      return typeof entry?.owner === "string" ? entry : null;
    } catch {
      return null;
    }
  }
  private entry(slot: SlotId, owner: string): Entry {
    const entry = this.parse(slot);
    return entry?.owner === owner ? entry : { owner };
  }
  private write = (slot: SlotId, entry: Entry) => this.io.ledger.write(slot, JSON.stringify(entry));

  private plan(slot: SlotId, wait = Math.max(QUIET, (this.sentAt[slot] ?? -GAP) + GAP - this.io.now())): void {
    if (this.held || this.timers[slot]) return;
    this.timers[slot] = this.io.later(() => {
      delete this.timers[slot];
      void this.sync(slot, false);
    }, wait);
  }
  private unplan(slot: SlotId): void {
    this.timers[slot]?.();
    delete this.timers[slot];
  }

  private show(slot: SlotId, view: Omit<SlotView, "up">): true {
    if (view.phase === "saved" || view.phase === "none") this.tries[slot] = 0;
    this.views = { ...this.views, [slot]: { ...view, up: this.owner ? (this.entry(slot, this.owner).base?.up ?? null) : null } };
    this.tell(this.views);
    return true;
  }
}
