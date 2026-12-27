// O pulso do painel: os números que quase toda aba usa, carregados uma vez e renovados sozinhos.
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AccountsList,
  FinanceData,
  RevenueData,
} from '../../state/adminAccounts';
import type { BetaRequest } from '../../state/beta';
import type { live } from './api';
export interface PulseData {
  /** cadastros mais novos, com os totais do painel */
  accounts?: AccountsList;
  /** quem comprou depois do lançamento */
  buyers?: AccountsList;
  revenue?: RevenueData;
  finance?: FinanceData;
  beta?: BetaRequest[];
}
export interface Pulse extends PulseData {
  /** quando chegou a última leva completa */
  at?: Date;
  busy: boolean;
  /** a última tentativa falhou: o que está na tela é da leva anterior */
  failed: boolean;
  /** sobe a cada pedido de atualização, para as listas buscarem de novo */
  version: number;
  /** vendas que entraram com o painel aberto */
  sold?: { count: number; cents: number; id: number };
  refresh: () => void;
}
const EVERY = 60_000;
const quiet = <T,>(ask: Promise<T | null>) => ask.catch(() => null);
export function usePulse(api: typeof live | null): Pulse {
  const [state, set] = useState<Omit<Pulse, 'refresh'>>({
      busy: true,
      failed: false,
      version: 0,
    }),
    asking = useRef(false);
  const load = useCallback(async () => {
    if (!api || asking.current) return;
    asking.current = true;
    set((s) => ({ ...s, busy: true }));
    const key = api.password(),
      newest = { sort: 'created_at', dir: 'desc', page: 1, pageSize: 12 } as const;
    // Os totais vão na frente: sessão vencida gasta uma tentativa, e não cinco das dez que trancam o IP.
    const accounts = await quiet(api.listAccounts(key, newest));
    const [buyers, revenue, finance, beta] = accounts
      ? await Promise.all([
          quiet(api.listAccounts(key, { ...newest, filter: 'pos_lancamento' })),
          quiet(api.getRevenue(key)),
          quiet(api.getFinance(key)),
          quiet(api.listRequests(key)),
        ])
      : [null, null, null, null];
    asking.current = false;
    set((s) => {
      const before = s.accounts?.kpis.posLancamento,
        now = accounts?.kpis.posLancamento,
        fresh = before && now ? now.compras - before.compras : 0,
        failed = !accounts || !revenue || !finance;
      return {
        ...s,
        accounts: accounts ?? s.accounts,
        buyers: buyers ?? s.buyers,
        revenue: revenue ?? s.revenue,
        finance: finance ?? s.finance,
        beta: beta ?? s.beta,
        busy: false,
        failed,
        at: failed ? s.at : new Date(),
        sold:
          fresh > 0 && before && now
            ? { count: fresh, cents: now.cents - before.cents, id: now.compras }
            : s.sold,
      };
    });
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  // Só com a aba à vista, e nunca depois de uma falha: sessão vencida repetida tranca o IP do admin.
  useEffect(() => {
    if (state.failed || state.busy) return;
    const next = () => {
      if (!document.hidden) void load();
    };
    const timer = setTimeout(next, EVERY),
      back = () => {
        if (state.at && Date.now() - state.at.getTime() >= EVERY) next();
      };
    document.addEventListener('visibilitychange', back);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [load, state.failed, state.busy, state.at]);
  const refresh = useCallback(() => {
    set((s) => ({ ...s, version: s.version + 1 }));
    void load();
  }, [load]);
  return { ...state, refresh };
}
