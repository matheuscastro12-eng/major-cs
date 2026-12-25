import { useState } from "react";
import { isEventPhoto, isWholePhoto, playerPhoto } from "../data/playerPhotos";
import AcademyPortraitSvg from "./AcademyPortraitSvg";
import { ClubCrest } from "./CsIcons";
import { keepsOwnPhoto, shirtClub, shirtPhoto } from "./jersey";
import { getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";
/** Escudos brancos: num quadro claro eles somem, então o quadro escurece. */
const LIGHT_LOGO = /\/(astral|b8|bestia|bountyhunters|eyeballers|fluxo|hotu|phantom|state|voca)\./;
/** clubs traz os clubes do save: é onde vive a org própria. Clube sem escudo ganha o desenhado com as cores dele. */
export function Logo({ id, clubs }: { id: string; clubs?: RealClub[] }) {
  const c = getClubById(id, clubs) ?? getClubById(id);
  if (c?.logoUrl) return <img className="crest" data-light={LIGHT_LOGO.test(c.logoUrl) || undefined} src={c.logoUrl} alt={c.tag} />;
  return c ? <ClubCrest club={c} /> : <b>{id.slice(0, 3).toUpperCase()}</b>;
}
/** Busto neutro: a carta sem foto e quem ainda espera a sua. Desenhar um rosto que depois vira outro confunde quem está vendo. */
function Bust({ color, late }: { color?: string; late?: boolean }) {
  return (
    <svg className="drawn" data-late={late || undefined} viewBox="0 0 120 120" aria-hidden="true">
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
        stroke={color || "var(--accent)"}
        strokeWidth="3"
        opacity=".6"
        d="M15 88l27-12q18 21 36 0l27 12"
      />
    </svg>
  );
}
/** Passou disto, a foto veio da rede: entra suave. Do cache, ela já aparece pronta. */
const FROM_NETWORK_MS = 120;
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
    [ready, load] = useState<string[]>([]),
    [born] = useState(() => performance.now()),
    [soft, soften] = useState(false);
  const club = getClubById(displayClubId, clubs) ?? getClubById(displayClubId),
    own = playerPhoto(nick, ut, bad),
    donor = ut ? undefined : shirtPhoto(displayClubId, bad);
  const full =
    own &&
    (ut ||
      isWholePhoto(own) ||
      !displayClubId ||
      keepsOwnPhoto(nick, displayClubId) ||
      (originalClubId ?? shirtClub(nick)) === displayClubId ||
      displayClubId === "free-agent");
  // Rosto próprio de outro clube só entra se houver um corpo com a camisa atual.
  const layers = !own ? [] : full ? [own] : donor ? [donor, own] : [],
    shown = layers.length > 0 && layers.every((url) => ready.includes(url));
  const layer = (url: string, cls = "") => (
    <img
      className={cls}
      data-soft={soft || undefined}
      loading={ut ? "eager" : "lazy"}
      // Opacidade, não display:none: escondida, a imagem lazy nunca carregaria.
      style={shown ? undefined : { opacity: 0 }}
      onLoad={({ currentTarget: img }) => {
        img.dataset.crop =
          img.naturalWidth > img.naturalHeight
            ? "wide"
            : img.naturalHeight > img.naturalWidth * 1.15
              ? "tall"
              : "square";
        if (performance.now() - born > FROM_NETWORK_MS) soften(true);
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
        (layers.length > 0 ? (
          <Bust color={club?.primaryColor} late />
        ) : ut ? (
          <Bust color={club?.primaryColor} />
        ) : (
          <AcademyPortraitSvg
            nick={nick}
            playerId={playerId}
            club={club}
            small={size === "sm"}
          />
        ))}
      {full
        ? layer(own!, !ut && isEventPhoto(own!) ? "event" : "")
        : layers.length > 0 && (
            <>
              {layer(donor!, "torso")}
              {layer(own!, "face")}
            </>
          )}
      {/* Carta de org sem escudo no acervo fica sem selo: a sigla cortada por cima da foto não dizia nada. */}
      {showOrgBadge && (ut ? !!own && !!club?.logoUrl : !!club) && (
        <Logo id={displayClubId} />
      )}
    </span>
  );
}
export default PlayerJerseyPortrait;
