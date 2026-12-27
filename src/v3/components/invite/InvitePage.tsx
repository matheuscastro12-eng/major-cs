// A tela do convite (#convite): é onde quem ainda não tem conta cria o link e acompanha os amigos.
import { useAccount } from "../../../state/account";
import { useInvite } from "../../../state/invite";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import Stage from "../account/Stage";
import type { Cards } from "../account/slots";
import "../account/account.css";
import "../motion/wayBack.css";
import InvitePanel from "./InvitePanel";

export default function InvitePage({ back, cards }: { back: string; cards: Cards }) {
  const { t } = useI18n(),
    { account } = useAccount(),
    { mine, on } = useInvite(),
    home = back === "#hub",
    name = t(home ? "app.central" : "account.game");
  return (
    <main className="enter" data-shell-in>
      <div className="enter-form" data-screen-in>
        <a className="way-back" data-up href={back} aria-label={t("app.voltarPara", { name })}>
          <Icon name="Voltar" size={18} />
          <span>{name}</span>
        </a>
        <h1 data-fm-focus tabIndex={-1}>{t("invite.title")}</h1>
        <p>{on === false && !mine ? t("invite.off") : account?.paid ? t("invite.textPaid", { max: mine?.gifts.max ?? 5 }) : t("invite.text")}</p>
        <InvitePanel src="tela" />
      </div>
      <Stage cards={cards} />
    </main>
  );
}
