import type { ComponentProps } from "react";
import type { UserProfile } from "../engine/profile";
import { xpForLevel } from "../engine/profile";
import Portrait from "./PlayerJerseyPortrait";
import HubScreen from "./HubScreen";
export function Identity({ p, link }: { p: UserProfile; link?: boolean }) {
  const s = p.stats;
  return (
    <section className="flex identity">
      <Portrait
        nick={p.nick}
        displayClubId={p.favoriteClubId || "furia"}
        showOrgBadge
      />
      <div>
        <small>{p.equippedTitle}</small>
        <strong>{p.nick}</strong>Nível {p.level} · {p.xp} XP{" "}
        <progress
          aria-label="Experiência neste nível"
          value={p.xp - xpForLevel(p.level)}
          max={xpForLevel(p.level + 1) - xpForLevel(p.level)}
        />
      </div>
      <div>
        <strong>
          {s.wins} V / {s.matchesPlayed - s.wins} D
        </strong>
        Rating 2.1 · {s.highestRating.toFixed(2)}
      </div>
      <div>
        <strong>{p.trophies.length} troféus</strong>Melhor VRS #
        {s.bestVrsRank ?? "—"}
      </div>
      {link && <a href="#perfil">Ver perfil completo ↗</a>}
    </section>
  );
}
export default function CentralHub({
  p,
  ...saves
}: { p: UserProfile } & ComponentProps<typeof HubScreen>) {
  return (
    <main className="hub">
      <h1>Central de jogo</h1>
      <Identity link p={p} />
      <HubScreen {...saves} />
    </main>
  );
}
