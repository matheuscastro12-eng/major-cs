// O que o servidor enxerga do motor da sala. O conteúdo é do motor: aqui só passa de um lado para o outro.
// Escrito à mão, para a conferência de tipos de api/ não puxar o motor inteiro. room-engine.test.ts confere os nomes.
export interface RoomOffer { id: string; week: number; seat: number; playerId: string | null; kind: string; terms: object; status: string; note?: string }
export interface RoomDuel {
  id: string; week: number; seatA: number; seatB: number; kind: string; status: string; bestOf: number;
  orders: object | null; result: object | null; season: number; seasonWeek: number; event: string | null;
}
export interface Table { room: { world: object; seats: object[] }; offers: RoomOffer[]; duels: RoomDuel[]; last: object | null; past?: object }
export type Outcome = { table: Table } | { refusal: string };
export declare const ENGINE_REV: number;
export declare function isClub(id: unknown): id is string;
export declare function openTable(seed: string, clubIds: readonly string[]): Table;
export declare function weekOf(table: Table): { season: number; week: number; absWeek: number };
export declare function panel(table: Table, seat: number): object;
export declare function market(table: Table, seat: number): object[];
export declare function command(table: Table, seat: number, raw: unknown): Outcome;
export declare function propose(table: Table, seat: number, raw: unknown, id: string): Outcome;
export declare function withdraw(table: Table, seat: number, id: unknown): Outcome;
export declare function answer(table: Table, seat: number, id: unknown, reply: unknown, raw: unknown, newId: string): Outcome;
export declare function challenge(table: Table, seat: number, bestOf: unknown, orders: unknown, id: string): Outcome;
export declare function answerChallenge(table: Table, seat: number, id: unknown, reply: unknown, orders: unknown): Outcome;
export declare function turnWeek(table: Table, assisted: readonly number[], newId: () => string): Table;
