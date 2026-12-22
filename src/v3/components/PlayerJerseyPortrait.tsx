import { useState } from "react";
import liquipediaLocal from "../data/liquipediaLocal";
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
  ut = false,
}: {
  ut?: boolean;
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
  // Sem foto bo3: usa a foto real da Liquipedia salva localmente (só nas cartas do UT).
  const local = ut && !urls.has(key(nick)) ? liquipediaLocal[key(nick)] : undefined;
  const secondary = local && cached.has(local) ? local : undefined;
  const own =
      photo(nick) ??
      (secondary && !bad.includes(secondary) ? secondary : undefined),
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
    (ut ||
      !displayClubId ||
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
      {!shown &&
        (ut ? (
          <svg className="drawn" viewBox="0 0 120 120" aria-hidden="true">
            <path
              fill="#394654"
              stroke="#8796a5"
              strokeWidth=".7"
              d="M4 120l4-25q1-7 10-11l26-11 2-13-6-12-3-1-3-13 3-1Q33 5 60 5t23 28l3 1-3 13-3 1-6 12 2 13 26 11q9 4 10 11l4 25"
            />
            <path
              fill="#1b2531"
              d="M46 59q14 14 28 0l2 14 26 11q9 4 10 11l4 25H4l4-25q1-7 10-11l26-11z"
            />
            <path
              fill="none"
              stroke={
                getClubById(displayClubId)?.primaryColor || "var(--accent)"
              }
              strokeWidth="3"
              opacity=".6"
              d="M15 88l27-12q18 21 36 0l27 12"
            />
          </svg>
        ) : (
          <AcademyPortraitSvg
            nick={nick}
            playerId={playerId}
            club={
              getClubById(displayClubId, clubs) ?? getClubById(displayClubId)
            }
            small={size === "sm"}
          />
        ))}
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
