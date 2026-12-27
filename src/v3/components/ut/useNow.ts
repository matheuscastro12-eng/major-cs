import { useEffect, useState } from "react";
/** Hora corrente que anda sozinha. Um relógio por componente, no passo que ele precisar. */
export function useNow(stepMs = 1000): number {
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}
