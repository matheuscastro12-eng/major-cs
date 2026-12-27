import { useI18n, td, formatDecimal } from "../i18n";
import type { ComponentProps } from "react";
import type { UserProfile } from "../engine/profile";
import { xpForLevel } from "../engine/profile";
import Portrait from "./PlayerJerseyPortrait";
import HubScreen from "./HubScreen";
import { useAccount } from "../../state/account";
import { SupporterMark } from "./account/Seal";
import { isSupporter } from "./account/support";
import "./account/account.css";
import { BUILD } from "../build";
import { openReport } from "./report/trouble";
export function Identity({ p, link }: { p: UserProfile; link?: boolean }) {
  const { t } = useI18n();
  const { account } = useAccount();
  const s = p.stats;
  return (
    <section className="flex identity">
      <Portrait
        nick={p.nick}
        displayClubId={p.favoriteClubId || "furia"}
        showOrgBadge
      />
      <div>
        <small>{td(p.equippedTitle)}</small>
        <strong>{p.nick} {account?.paid && isSupporter(account) && <SupporterMark />}</strong>{t("hub.nivelXp", { level: p.level, xp: p.xp })}{" "}<progress
          aria-label={t("hub.experienciaNesteNivel")}
          value={p.xp - xpForLevel(p.level)}
          max={xpForLevel(p.level + 1) - xpForLevel(p.level)}
        />
      </div>
      <div>
        <strong>
          {t("hub.recorde", { wins: s.wins, losses: s.matchesPlayed - s.wins })}
        </strong>{t("hub.rating21", { highestRating: formatDecimal(s.highestRating, 2) })}</div>
      <div>
        <strong>{t("hub.trofeus", { count: p.trophies.length })}</strong>{t("hub.melhorVrs", { bestVrsRank: s.bestVrsRank ?? "—" })}</div>
      {link && <a href="#perfil">{t("hub.verPerfilCompleto")}</a>}
    </section>
  );
}
export default function CentralHub({
  p,
  ...saves
}: { p: UserProfile } & ComponentProps<typeof HubScreen>) {
  const { t } = useI18n();
  return (
    <main className="hub" data-screen-in>
      {BUILD.alpha && (
        <p className="alpha-note">
          <b>{t("alpha.tag")}</b>
          <span>{t("alpha.text")}</span>
          <button onClick={openReport}>{t("report.open")}</button>
        </p>
      )}
      <h1>{t("hub.centralDeJogo")}</h1>
      <Identity link p={p} />
      <HubScreen {...saves} />
    </main>
  );
}
