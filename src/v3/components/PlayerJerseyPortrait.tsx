import { useState } from "react";
import { framing, isEventPhoto, isWholePhoto, playerPhoto } from "../data/playerPhotos";
import AcademyPortraitSvg from "./AcademyPortraitSvg";
import Bust from "./Bust";
import { ClubCrest } from "./CsIcons";
import { keepsOwnPhoto, shirtClub, shirtPhoto } from "./jersey";
import { useOwn } from "./ownFace";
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
    [soft, soften] = useState(false),
    [ratio, measure] = useState(1);
  const club = getClubById(displayClubId, clubs) ?? getClubById(displayClubId),
    // Quem a pessoa criou tem o rosto que ela escolheu, mesmo com o nick de um profissional.
    mine = useOwn(nick, playerId),
    own = mine ? undefined : playerPhoto(nick, ut, bad),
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
        measure(img.naturalWidth / img.naturalHeight);
        if (performance.now() - born > FROM_NETWORK_MS) soften(true);
        load((a) => (a.includes(url) ? a : [...a, url]));
      }}
      alt=""
      src={url}
      onError={() => fail((a) => [...a, url])}
    />
  );
  return (
    <span
      className={"portrait " + size}
      role="img"
      aria-label={nick}
      // No Ultimate a foto é a carta: o rosto vai sempre para o mesmo lugar, seja recorte ou foto de evento.
      data-framed={ut && own ? (isEventPhoto(own) ? "scene" : "cut") : undefined}
      style={ut && own ? framing(own, ratio) : undefined}
    >
      {!shown &&
        ((layers.length > 0 || ut) && !mine ? (
          <Bust nick={nick} clubId={displayClubId} club={club} late={layers.length > 0} />
        ) : (
          <AcademyPortraitSvg
            nick={nick}
            playerId={playerId}
            club={club}
            look={mine?.look}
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
      {showOrgBadge && club && <Logo id={displayClubId} />}
    </span>
  );
}
export default PlayerJerseyPortrait;
