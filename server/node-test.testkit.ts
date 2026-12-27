// Os testes do servidor nasceram no executor do Node (`node:test`) e são a régua da conta e do dinheiro.
// O vite.config troca `node:test` por este arquivo: eles rodam no vitest sem mudar uma linha.
import { afterEach, beforeEach, describe, it, test } from 'vitest';

export { afterEach, beforeEach, describe, it, test };
export default test;
