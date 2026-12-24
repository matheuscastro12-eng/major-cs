// O lado de lá de offThread.ts: roda uma tarefa por vez e devolve os vetores sem cópia.
import { JOBS } from './offThread.jobs.ts';

const port = self as unknown as { onmessage: (event: MessageEvent<{ name: keyof typeof JOBS; args: never[] }>) => void; postMessage: (message: unknown, transfer: Transferable[]) => void };

/** Os vetores do resultado, cada bloco de memória uma vez. */
function buffers(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) found.add(value.buffer as ArrayBuffer);
  else if (value instanceof Map) value.forEach((v) => buffers(v, found));
  else if (Array.isArray(value) ? typeof value[0] === 'object' : value?.constructor === Object) Object.values(value as object).forEach((v) => buffers(v, found));
  return found;
}

port.onmessage = async ({ data: { name, args } }) => {
  try {
    const result = await (JOBS[name] as (...a: never[]) => unknown)(...args);
    port.postMessage({ result }, [...buffers(result)]);
  } catch (error) {
    port.postMessage({ error: String(error) }, []);
  }
};
