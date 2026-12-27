import { useState } from "react";
import { framing, isEventPhoto, isWholePhoto, playerPhoto } from "../data/playerPhotos";
import { ClubCrest } from "./CsIcons";
import NoPhoto from "./NoPhoto";
import DressedPortrait from "./DressedPortrait";
import { fits } from "./fitFace";
import { shirtClub, shirtPhoto } from "./jersey";
import { useOwn } from "./ownFace";
import { useClubs } from "./saveClubs";
import { getClubById } from "../data/realTeams";
import { LIGHT_LOGO } from "../data/crest";
import type { RealClub } from "../data/realTeams";
/** clubs traz os clubes do save: é onde vive a org própria. Clube sem escudo ganha o desenhado com as cores dele. */
export function Logo({ id, clubs }: { id: string; clubs?: RealClub[] }) {
  const c = useClubs(clubs)(id),
    // Save de antes de o escudo entrar no jogo traz o clube sem ele.
    logo = c?.crest ? undefined : (c?.logoUrl ?? getClubById(id)?.logoUrl);
  if (c && logo) return <img className="crest" data-light={LIGHT_LOGO.test(logo) || undefined} src={logo} alt={c.tag} />;
  return c ? <ClubCrest club={c} /> : <b>{id.slice(0, 3).toUpperCase()}</b>;
}
/** Passou disto, a foto veio da rede: entra suave. Do cache, ela já aparece pronta. */
const FROM_NETWORK_MS = 120;
const cameLate = (born: number) => performance.now() - born > FROM_NETWORK_MS;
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
  const club = useClubs(clubs)(displayClubId),
    // Quem a pessoa criou tem o rosto que ela escolheu, mesmo com o nick de um profissional.
    mine = useOwn(nick, playerId),
    own = mine ? undefined : playerPhoto(nick, bad),
    donor = ut ? undefined : shirtPhoto(displayClubId, bad);
  const full =
    own &&
    (ut ||
      isWholePhoto(own) ||
      !displayClubId ||
      !donor ||
      // Foto que ninguém mediu não entra em montagem.
      !fits(donor, own) ||
      (originalClubId ?? shirtClub(nick)) === displayClubId ||
      displayClubId === "free-agent");
  // Rosto próprio de outro clube só entra se houver um corpo com a camisa atual.
  const layers = !own ? [] : full ? [own] : donor ? [donor, own] : [],
    shown = layers.length > 0 && layers.every((url) => ready.includes(url));
  const arrive = (url: string) => {
    if (cameLate(born)) soften(true);
    load((a) => (a.includes(url) ? a : [...a, url]));
  };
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
        arrive(url);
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
      {!shown && (
        <NoPhoto nick={nick} playerId={playerId} club={club} clubId={displayClubId} look={mine?.look} small={size === "sm"} late={layers.length > 0} faceless={mine ? false : ut || layers.length > 0 || undefined} />
      )}
      {full
        ? layer(own!, !ut && isEventPhoto(own!) ? "event" : "")
        : layers.length > 0 && (
            <DressedPortrait
              body={donor!}
              face={own!}
              shown={shown}
              soft={soft}
              load={arrive}
              fail={(url) => fail((a) => [...a, url])}
            />
          )}
      {showOrgBadge && club && <Logo id={displayClubId} />}
    </span>
  );
}
export default PlayerJerseyPortrait;
