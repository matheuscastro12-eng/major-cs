// Roteiros de ligação: quem liga, com que motivo e o que cada resposta mexe. As frases ficam no catálogo do celular, na mesma posição.
import type { StoryFx, Caller } from './types.ts';

/** m moral, p pressão, h hype, f torcida, b diretoria, $ caixa, r rivalidade, o moral do jogador, l relação com ele, w força em campo. */
const KEYS = { m: 'morale', p: 'pressure', h: 'hype', f: 'fans', b: 'board', $: 'moneyK', r: 'rivalry', o: 'one', l: 'bond', w: 'field' } as const;
export const readFx = (text: string): StoryFx =>
  Object.fromEntries(text.split(' ').filter(Boolean).map((x) => [KEYS[x[0] as keyof typeof KEYS], Number(x.slice(1))]));

type Row = readonly [who: Caller, ...fx: string[]];
/** Curta: três respostas. Longa: as duas primeiras seguem, e cada uma abre mais duas. */
export const SCRIPTS = {
  pres_queda: ['PRES', 'b2 m2 p2', 'p-2 b-1', 'b-3 m-4 p-3', 'p2 m1', 'm2 b-1', 'b2 p3', 'b-2 h3 p-1'],
  pres_seca: ['PRES', 'p-5 b-2', 'p3 m2', 'b-4 p-3 h2'],
  pres_taca: ['PRES', 'm4 $-1', 'b3', 'h3 p2'],
  pres_caixa: ['PRES', 'm-1 b1', '$1 p3 f1', 'b-2 p-2'],
  pres_treta: ['PRES', 'b1 p1', 'b-3 m2 h2', 'b-4 h2 p-2', 'b3 f-2 h-2', 'p-3 h-3', 'f2 b-1', 'm2 b-1'],
  patro_treta: ['PATRO', 'p2 h-1', '$-2 p-2', 'h4 $-1 b-1'],
  patro_boa: ['PATRO', 'm2 p1', '$1 p1', 'p-2 m1 b-1', '$1 f1', '$1 p2 m-1', '$2 p1', '$3 h4 b-1 m-1'],
  agente_contrato: ['AGENTE', 'o3 l2', 'b1 o-3 l-2', 'b1 o-6 l-6'],
  agente_oferta: ['AGENTE', 'o3 l2 b-1', 'h2 o-2 p1', 'h3 o1 p2', 'o2 l1', 'p-2 b1', 'h1 b1 l-2', 'p-1 h1'],
  jorn_vespera: ['JORN', 'h2 p1', 'h3 r3 p2', 'p-2 h-1', 'h3 p2 m1', 'f1 p-1', 'h3 r5 p1 w-1', 'f1 r-2'],
  jorn_queda: ['JORN', 'm3 p3 b-1', 'h2 m-1', 'm-4 h2 p-3'],
  jorn_treta: ['JORN', 'b2 h-2 p1', 'h2 p-1', 'h5 f1 p3 b-2'],
  jorn_vaza: ['JORN', 'h1 p-1', 'b1 p2', 'h3 b-1'],
  torc_queda: ['TORC', 'f2 p2', 'f1 p-1', 'f-4 p-2', 'f3 $-1', 'f2 p2', 'f2 h2 p1', 'm2 f1 p-2'],
  torc_virada: ['TORC', 'f3 $-1', 'm2 f1', 'h3 f1 b-1'],
  torc_vespera: ['TORC', 'h2 p2', 'f1 p-2', 'p-1 f-1'],
  riv_vespera: ['RIV', 'r-4 p-1', 'h3 r5 p1', 'h4 r9 m2 w-1'],
  riv_depois: ['RIV', 'r-3 f1', 'h3 r4', 'r3 p-1', 'b1 r-3', 'h2 r-1', 'h2 r3 p1', 'h1 r4 m1'],
  jog_insone: ['JOG', 'l2 p1', 'o2', 'p-1 o-4 l-4', 'o4 l3 b-1', 'l2 b1 o-1', 'o2 l1', 'm1 o1 l1'],
  jog_promessa: ['JOG', 'o3 l3 p2', 'l2 o-2 p-1', 'p-2 o-5 l-6'],
  jog_banco: ['JOG', 'o4 l1', 'l4 p2', 'm1 o-4 l-3'],
  jog_moral: ['JOG', 'o4 l3 p2', 'o4', 'p-1 o-4 l-3'],
  ex_reencontro: ['EX', 'l2 h1', 'l2 h3 r2 p1', 'p-1 m1 l-4'],
  ami_calma: ['AMI', 'p-4 h-1', 'p-2', 'p1'],
  ami_taca: ['AMI', 'f1 m1', 'p-3', 'b1 p1'],
  ami_queda: ['AMI', 'p-5 h-1', 'm1 p-2', 'b1 p2'],
  torc_calma: ['TORC', 'f3 p2', 'f1', 'p-1 f-1'],
  jorn_calma: ['JORN', 'h2 p1', 'b1 p1', 'm2 h-1', 'h2 f1', 'b1 m1', 'b2 p1', 'h3 b-1'],
  faixa: ['TORC', 'f2 p2', 'm2', 'p-1 f-2'],
  faixa_a: ['TORC', 'h3 p2', 'f2 p2', 'm1 p-2 f-1'],
  faixa_b: ['TORC', 'm2', 'm3 p1', 'p-1 f-1'],
  comercial: ['PATRO', 'h1 p1', '$1 p1', 'p-2 b-1'],
  comercial_a: ['PATRO', 'h3 p1', '$1', 'p-3 $-1'],
  comercial_b: ['PATRO', 'm2', 'f2 p1', 'p-2 $-1'],
  aposta: ['RIV', 'h3 r5 p2', 'm1 r3', 'p-1 r-2'],
  aposta_a: ['RIV', 'h4 r3 p3', 'h1 p1', 'p-2 h-3 f-1'],
  aposta_b: ['RIV', 'm2 r2 p1', 'r1 p1', 'r-3 b1'],
  vazador: ['CLUBE', 'b1 p1', 'h2 p1', 'p-2 b-1'],
  vazador_a: ['CLUBE', 'm1 p1', 'b1 m-1', 'p-1 b-1'],
  vazador_b: ['CLUBE', 'h3 p1', 'm3 b-1', 'p-1 h-1'],
  // Depois de comprar ou vender uma line inteira.
  pres_line: ['PRES', 'p2 h1', 'm2 b-1', 'b-2 h2'],
  riv_line: ['RIV', 'r-4 p-1', 'h3 r6 w-1', 'h2 r2 f1'],
  jog_line: ['JOG', 'o4 l1', 'b1 o-2', 'o-5 l-5 p-1'],
  torc_line: ['TORC', 'f1 p1', 'b1 f-2', 'f-4 h1'],
  lan: ['AMI', 'f2 p1', 'f1', 'p-1 f-1'],
  lan_a: ['AMI', 'f3 m1 $-1', 'f2 $-1', 'p-1'],
  lan_b: ['AMI', 'f1 p-1', 'f2 p1', 'h1 f-1'],
  // Quem ouviu uma garantia liga de volta quando ela fecha. A segunda resposta garante de novo.
  pres_cumpriu: ['PRES', 'b2', 'h1 p2', '$2 b-1'],
  pres_quebrou: ['PRES', 'b3 p3 h-2', 'p3 m1', 'b-3 p-3'],
  patro_cumpriu: ['PATRO', '$1', 'h2 p1', 'm2 h-1'],
  patro_quebrou: ['PATRO', '$-1 b2', 'p2 h1', '$-2 p-3'],
  agente_cumpriu: ['AGENTE', 'l3', 'o2 p1', 'h2 l-1'],
  agente_quebrou: ['AGENTE', 'l2 p2', 'o2 p2', 'h2 l-3'],
  jorn_cumpriu: ['JORN', 'm3 h-1', 'h3 p2', 'f2'],
  jorn_quebrou: ['JORN', 'f3 h-2 p1', 'h3 p2', 'm1 f-2 p-2'],
  torc_cumpriu: ['TORC', 'f2', 'h2 p2', 'm3'],
  torc_quebrou: ['TORC', 'f3 p2', 'h2 p2', 'f-3 p-3'],
  riv_cumpriu: ['RIV', 'r-4 b1', 'h3 r5 w-1', 'm2 r2'],
  riv_quebrou: ['RIV', 'r-4 f1', 'h2 r4 w-1', 'r2 p-2'],
  jog_cumpriu: ['JOG', 'l2 o1', 'o2 p1', 'm2'],
  jog_quebrou: ['JOG', 'l5 p2', 'o3 l1', 'l-3 b1 p-1'],
  ex_cumpriu: ['EX', 'l3', 'h3 l-1', 'f2'],
  ex_quebrou: ['EX', 'l3', 'm2 p1', 'p-2 l-2'],
} as const satisfies Record<string, Row>;
export type ScriptId = keyof typeof SCRIPTS;
/** Conversa que não nascia de fato nenhum. Ninguém mais liga assim; fica aqui para o save que já tinha uma delas. */
export const RETIRED: ReadonlySet<ScriptId> = new Set<ScriptId>(['ami_calma', 'torc_calma', 'jorn_calma', 'comercial', 'comercial_a', 'comercial_b', 'vazador', 'vazador_a', 'vazador_b', 'lan', 'lan_a', 'lan_b']);

/** O que custa não atender, por quem ligou. */
export const MISS_COST: Record<Caller, string> = { PRES: 'b-2', PATRO: '$-1', AGENTE: 'p1', JORN: 'h-2', TORC: 'f-2', RIV: 'r3', JOG: 'o-3 l-3', EX: 'l-3', AMI: 'p1', CLUBE: 'p1' };

/** Finais das histórias: a-bom, a-ruim, b-bom, b-ruim. */
export const ENDINGS = {
  faixa: ['f4 h4', 'f-2 p3', 'm3 f3', 'f1 p-1'],
  comercial: ['h5 $3', 'h3 p4', 'f3 $2', '$1 h-2'],
  aposta: ['h5 f3 m2', 'h2 p5 m-2', 'm2 b1', 'p2 m-1'],
  vazador: ['b3 m2', 'm-3 p2', 'h4 m1', 'h2 p3'],
  lan: ['f4 h2', 'f2 p-2', 'f3 b1', 'f1 p-1'],
} as const;

/** Posição, no catálogo, da abertura, da resposta e do que a pessoa diz. Escolha 0 a 2 na raiz; 3 e 4 seguem a primeira, 5 e 6 a segunda. */
const LEAF = [8, 9, 12, 13];
export const lineAt = (choice: number): { mine: number; theirs: number } =>
  (choice < 3 ? { mine: 2 + choice, theirs: 5 + choice } : { mine: LEAF[choice - 3], theirs: LEAF[choice - 3] + 2 });

/** Escolhas à mão depois de um caminho. Vazio: a conversa acabou. */
export function choicesAfter(script: ScriptId, path: readonly number[]): number[] {
  if (!path.length) return [0, 1, 2];
  return path.length === 1 && path[0] < 2 && SCRIPTS[script].length > 4 ? [3 + path[0] * 2, 4 + path[0] * 2] : [];
}
export const fxOf = (script: ScriptId, choice: number): StoryFx => readFx((SCRIPTS[script] as Row)[choice + 1]);
