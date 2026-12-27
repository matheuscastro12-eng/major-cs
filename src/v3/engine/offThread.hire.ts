// Liga offThread.ts ao worker. Só a tela importa isto: se as tarefas alcançassem este arquivo, o worker empacotaria a si mesmo.
import { hireWith } from './offThread.ts';

hireWith({
  worker: () => new Worker(new URL('./offThread.worker.ts', import.meta.url), { type: 'module' }),
  jobs: () => import('./offThread.jobs.ts'),
});
