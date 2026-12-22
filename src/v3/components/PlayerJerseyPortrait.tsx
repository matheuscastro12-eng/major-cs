import { useState } from "react";
import photos from "../../data/bo3-photos.json";
import AcademyPortraitSvg from "./AcademyPortraitSvg";
import { REAL_CLUBS, getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";
const key = (s: string) => s.trim().toLowerCase();
const urls = new Map(Object.entries(photos).map(([k, v]) => [key(k), v]));
const cached = new Set(
  Object.keys(import.meta.glob("/public/players/*.webp")).map((path) =>
    path.slice(7),
  ),
);
// Prefer portraits with a confirmed shirt when a starter's photo predates a move.
const preferred: Record<string, string> = {
  spirit: "donk",
  furia: "fallen",
  vitality: "zywoo",
  navi: "aleksib",
};
const origin = new Map(
  REAL_CLUBS.flatMap((c) => c.players.map((p) => [key(p.nick), c.id] as const)),
);
/** clubs traz os clubes do save: é onde vive a org própria. */
export function Logo({ id, clubs }: { id: string; clubs?: RealClub[] }) {
  const c = getClubById(id, clubs) ?? getClubById(id);
  return c?.logoUrl ? (
    <img className="crest" src={c.logoUrl} alt={c.tag} />
  ) : (
    <b>{c?.tag || id.slice(0, 3).toUpperCase()}</b>
  );
}
export function PlayerJerseyPortrait({
  nick,
  originalClubId,
  displayClubId,
  size = "md",
  showOrgBadge = false,
  playerId,
  clubs,
}: {
  nick: string;
  originalClubId?: string;
  displayClubId: string;
  size?: "sm" | "md" | "lg";
  showOrgBadge?: boolean;
  /** Só serve de chave do retrato quando o nick vem vazio. */
  playerId?: string;
  /** Clubes do save: dão o uniforme da org própria. */
  clubs?: RealClub[];
}) {
  const [bad, fail] = useState<string[]>([]),
    [ready, load] = useState<string[]>([]);
  const photo = (n: string) => {
    const url = urls.get(key(n));
    if (!url) return;
    const local = "/players/" + url.split("/").pop();
    if (cached.has(local) && !bad.includes(local)) return local;
    return bad.includes(url) ? undefined : url;
  };
  const own = photo(nick),
    donor = getClubById(displayClubId)
      ?.players.filter((p) => p.isStarter)
      .sort(
        (a, b) =>
          Number(key(b.nick) === preferred[displayClubId]) -
          Number(key(a.nick) === preferred[displayClubId]),
      )
      .map((p) => photo(p.nick))
      .sort(
        (a, b) => Number(!!b?.startsWith("/")) - Number(!!a?.startsWith("/")),
      )
      .find(Boolean);
  const full =
    own &&
    (!displayClubId ||
      (originalClubId ?? origin.get(key(nick))) === displayClubId ||
      displayClubId === "free-agent");
  // Rosto próprio de outro clube só entra se houver um corpo com a camisa atual.
  const layers = !own ? [] : full ? [own] : donor ? [donor, own] : [],
    shown = layers.length > 0 && layers.every((url) => ready.includes(url));
  const layer = (url: string, cls = "") => (
    <img
      className={cls}
      loading="lazy"
      // Opacidade, não display:none: escondida, a imagem lazy nunca carregaria.
      style={shown ? undefined : { opacity: 0 }}
      onLoad={({ currentTarget: img }) => {
        img.dataset.crop =
          img.naturalWidth > img.naturalHeight
            ? "wide"
            : img.naturalHeight > img.naturalWidth * 1.15
              ? "tall"
              : "square";
        load((a) => (a.includes(url) ? a : [...a, url]));
      }}
      alt=""
      src={url}
      onError={() => fail((a) => [...a, url])}
    />
  );
  return (
    <span className={"portrait " + size} role="img" aria-label={nick}>
      {!shown && (
        <AcademyPortraitSvg
          nick={nick}
          playerId={playerId}
          club={
            getClubById(displayClubId, clubs) ?? getClubById(displayClubId)
          }
          small={size === "sm"}
        />
      )}
      {full
        ? layer(own!)
        : layers.length > 0 && (
            <>
              {layer(donor!, "torso")}
              {layer(own!, "face")}
            </>
          )}
      {showOrgBadge && <Logo id={displayClubId} />}
    </span>
  );
}
export default PlayerJerseyPortrait;
