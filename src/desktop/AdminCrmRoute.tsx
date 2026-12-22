import { useEffect } from "react";
import { AdminGate } from "../components/AdminGate";
import { RevenueCRM } from "../components/RevenueCRM";
import { refreshAccount, useAccountStore } from "../state/account";

// Entrada do CRM redesenhado (#224) na v3: /admin, /admin/receita, /admin/acessos e
// /admin/financeiro (rewrite no vercel.json). Mesmo portão por conta admin da produção.
export default function AdminCrmRoute() {
  const account = useAccountStore((s) => s.account);
  const ready = useAccountStore((s) => s.ready);
  useEffect(() => {
    void refreshAccount();
  }, []);
  const exit = () => {
    location.href = "/";
  };
  return (
    <AdminGate account={account} ready={ready} onExit={exit}>
      <RevenueCRM onExit={exit} />
    </AdminGate>
  );
}
