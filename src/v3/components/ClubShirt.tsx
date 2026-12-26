import type { RealClub } from "../data/realTeams";
import { getClubById } from "../data/realTeams";
import { useI18n } from "../i18n";
import { shirtClub, shirtColors, shirtInk } from "./jersey";
import { Logo } from "./PlayerJerseyPortrait";
import "./clubShirt.css";

const BACK = "M94 18c8 8 44 8 52 0l38 14c10 4 16 10 20 20l30 62-36 18-14-28v134H56V104l-14 28-36-18 30-62c4-10 10-16 20-20z";

type Badge = Pick<RealClub, "id" | "tag" | "primaryColor" | "secondaryColor" | "accentColor" | "logoUrl">;

/** As costas da camisa do clube, com o nick dele. É desenho: a foto da pessoa fica como foi tirada. */
export default function ClubShirt({ nick, club, label }: { nick: string; club: Badge; label: string }) {
  const [main, second] = shirtColors(club);
  return (
    <span className="club-shirt" role="img" aria-label={label}>
      <svg viewBox="0 0 240 250" aria-hidden="true">
        <path fill={main} d={BACK} />
        {/* Ombros, punhos e barra na segunda cor do clube. */}
        <path fill={second} d="M94 18l-38 14c-7 3-12 6-16 12 30 2 56 8 80 20 24-12 50-18 80-20-4-6-9-9-16-12l-38-14c-8 8-44 8-52 0zM229.200 104l4.800 10-36 18-4.900-9.800zM10.800 104L6 114l36 18 4.900-9.800zM56 226h128v12H56z" />
        <path fill="none" stroke="#0004" strokeWidth="1.500" d="M56 104c2 40 2 90 0 134M184 104c-2 40-2 90 0 134" />
        <path fill="#0002" d="M56 104c10 34 12 90 4 134h-4zM184 104c-10 34-12 90-4 134h4z" />
        <path fill="none" stroke="#0006" strokeWidth="3" d="M94 18c8 8 44 8 52 0" />
        <path fill="none" stroke="#fff" strokeOpacity=".22" strokeWidth="1.500" d={BACK} />
        <text x="120" y="104" textAnchor="middle" fill={shirtInk(main)} {...(nick.length > 6 && { textLength: 112, lengthAdjust: "spacingAndGlyphs" as const })}>{nick}</text>
      </svg>
      <span aria-hidden="true"><Logo id={club.id} clubs={[club as RealClub]} /></span>
    </span>
  );
}

/** A camisa do clube de agora, só para quem a foto mostra em outro. `club`: o do save, quando quem joga criou o próprio. */
export function NewShirt({ nick, clubId, club }: { nick: string; clubId?: string; club?: { id?: string } | null }) {
  const { t } = useI18n(),
    from = shirtClub(nick),
    now = club?.id && club.id === clubId ? (club as RealClub) : clubId ? getClubById(clubId) : undefined;
  if (!now || !from || from === now.id) return null;
  return <ClubShirt nick={nick} club={now} label={t("mesa.shirt", { club: now.name ?? now.tag, nick })} />;
}
