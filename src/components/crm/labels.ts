// O que o painel escreve no lugar dos códigos do banco.
export const num = (n: number) => n.toLocaleString('pt-BR');
export const count = (n: number, one: string, many: string) =>
  num(n) + ' ' + (n === 1 ? one : many);
const METHODS: Record<string, string> = {
  pix: 'Pix',
  stripe: 'Cartão (Stripe)',
  admin: 'Cortesia',
  legacy: 'Sem método',
  desconhecido: 'Sem método',
};
export const methodName = (m: string) => METHODS[m] ?? m;
