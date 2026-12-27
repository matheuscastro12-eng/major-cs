// A segunda saída da trava: em vez de comprar, chamar dois amigos. Sem a indicação ligada, a trava fica como sempre foi.
import { useInvite } from "../../../state/invite";
import { useI18n } from "../../i18n";
import type { GateAt } from "../account/gate";
import InvitePanel from "./InvitePanel";

export default function InviteStop({ at }: { at: GateAt }) {
  const { t } = useI18n(),
    { mine, on } = useInvite();
  // Só a trava da temporada abre com amigos.
  if (at !== "temporada-2") return null;
  return (
    <section className="invite-stop" hidden={!on && !mine}>
      <h2>{t("invite.or")}</h2>
      <p>{t("invite.text")}</p>
      <InvitePanel src="trava" />
    </section>
  );
}
