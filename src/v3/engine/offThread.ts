// Conta pesada fora da thread da tela: um punhado de workers pega a tarefa pelo nome e devolve os vetores sem cópia.
// Sem Worker ou com qualquer falha dele, a mesma função roda aqui: o resultado é igual, só prende a tela enquanto conta.
import { assetUrl } from '../assets.ts';
import type { JOBS } from './offThread.jobs.ts';

type Jobs = typeof JOBS;
type Args<K extends keyof Jobs> = Parameters<Jobs[K]>;
type Result<K extends keyof Jobs> = Awaited<ReturnType<Jobs[K]>>;
type Answer = { result: unknown } | { error: string };

interface Ticket { name: keyof Jobs; args: unknown[]; done: (result: unknown) => void; fail: (error: unknown) => void }
interface Hand {
  worker: Worker;
  ticket: Ticket | null;
  rest: ReturnType<typeof setTimeout> | undefined;
  /** Já desenhou imagem: o navegador abriu para ele uma linha com a placa de vídeo, e fechá-la espera a placa com a página parada. */
  drew: boolean;
}

/** Quem cria o worker e quem traz as tarefas para rodar aqui. Vem de fora (offThread.hire.ts) para o worker não importar a si mesmo. */
let hire: { worker: () => Worker; jobs: () => Promise<{ JOBS: Jobs }> } | null = null;
export const hireWith = (terms: typeof hire): void => { hire = terms; };

/** Sobram um núcleo para a tela e um para o navegador. */
const LIMIT = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency ?? 2) - 2));
/** Parado por este tempo, o worker sai e devolve a memória. Quem desenhou imagem só sai por `letGo`. */
const REST_MS = 6000;
const hands: Hand[] = [];
const queue: Ticket[] = [];
let broken = typeof Worker === 'undefined';

function dismiss(hand: Hand): void {
  clearTimeout(hand.rest);
  hand.worker.terminate();
  hands.splice(hands.indexOf(hand), 1);
}

/** Solta já quem está parado. Para chamar com a tela coberta: pelo relógio isto caía no começo da partida e a parava por quase meio segundo. */
export function letGo(): void {
  for (const hand of hands.filter((h) => !h.ticket)) dismiss(hand);
}

function open(): Hand {
  const hand: Hand = { worker: hire!.worker(), ticket: null, rest: undefined, drew: false };
  hand.worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    const ticket = hand.ticket;
    hand.ticket = null;
    if ('result' in data) ticket?.done(data.result); else ticket?.fail(data.error);
    if (!hand.drew) hand.rest = setTimeout(() => dismiss(hand), REST_MS);
    deal();
  };
  // O arquivo do worker não carregou (ou ele morreu): daqui em diante tudo roda na tela.
  hand.worker.onerror = (event) => {
    broken = true;
    dismiss(hand);
    for (const ticket of [hand.ticket, ...queue.splice(0)]) ticket?.fail(event.message);
  };
  hands.push(hand);
  return hand;
}

function deal(): void {
  while (queue.length) {
    const hand = hands.find((h) => !h.ticket) ?? (hands.length < LIMIT ? open() : null);
    if (!hand) return;
    clearTimeout(hand.rest);
    const ticket = hand.ticket = queue.shift()!;
    hand.drew ||= ticket.name === 'photos';
    try {
      hand.worker.postMessage({ name: ticket.name, args: ticket.args });
    } catch (error) {
      hand.ticket = null;
      ticket.fail(error);
    }
  }
}

/** Roda a tarefa num worker. Os vetores de `args` são copiados: quem chama continua com os seus. */
export async function offThread<K extends keyof Jobs>(name: K, ...args: Args<K>): Promise<Result<K>> {
  if (!hire) throw new Error('offThread sem offThread.hire.ts');
  if (!broken) {
    try {
      return await new Promise<unknown>((done, fail) => {
        queue.push({ name, args, done, fail });
        deal();
      }) as Result<K>;
    } catch (error) {
      console.warn(`Tarefa ${name} falhou no worker, vai na tela:`, error);
    }
  }
  const { JOBS } = await hire.jobs();
  return (JOBS[name] as (...a: Args<K>) => unknown)(...args) as Result<K>;
}

/** Endereço completo de um arquivo público: dentro do worker o relativo partiria de outro lugar. */
export const publicUrl = (path: string): string => new URL(assetUrl(path), document.baseURI).href;
