// O convite dentro de Sua conta, para quem já é vitalício.
import { useInvite } from "../../../state/invite";
import { useI18n } from "../../i18n";
import InvitePanel from "./InvitePanel";

export default function InviteSection() {
  const { t } = useI18n(),
    { mine, on } = useInvite();
  return (
    <section hidden={!on && !mine}>
      <h3>{t("invite.title")}</h3>
      <p>{t("invite.textPaid", { max: mine?.gifts.max ?? 5 })}</p>
      <InvitePanel src="conta" />
    </section>
  );
}
