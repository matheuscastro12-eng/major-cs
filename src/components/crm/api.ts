import * as accounts from '../../state/adminAccounts';
import { listRequests, decideAccess } from '../../state/beta';
import { createContext, useContext, useEffect, useState } from 'react';
import { adminPassword } from '../AdminGate';
export const live = {
  ...accounts,
  listRequests,
  decideAccess,
  password: adminPassword,
};
export const Api = createContext(live);
export const useApi = () => useContext(Api);
export const money = (n: number) =>
  (n / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const date = (v: string | null) =>
  v ? new Date(v).toLocaleString('pt-BR') : '—';
export function useLoad<T>(load: () => Promise<T | null>) {
  const [result, set] = useState<{ load: typeof load; value: T | null }>();
  useEffect(() => {
    let active = true;
    load().then((value) => {
      if (active) set({ load, value });
    });
    return () => {
      active = false;
    };
  }, [load]);
  return result?.load === load ? result.value : undefined;
}
/** Como useLoad, mas a lista anterior fica na tela, apagada, até a próxima chegar. */
export function useList<T>(load: () => Promise<T | null>) {
  const now = useLoad(load),
    [shown, keep] = useState<T | null>();
  if (now !== undefined && now !== shown) keep(now);
  return { data: now === undefined ? shown : now, busy: now === undefined };
}
export const loading = (v: unknown) =>
  v === null
    ? 'Falha ao carregar. Verifique sua sessão e atualize.'
    : 'Carregando…';
