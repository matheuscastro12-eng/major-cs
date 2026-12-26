import { useI18n } from "../i18n";
import { NewShirt } from "./ClubShirt";
import type { Feat } from "./featOf";
import { Face } from "./GotvHud";
import type { ClubBadge } from "../engine/render3d/clubKit";

/** Tarja de baixo da transmissão: a foto de quem fez, o nome e o lance em letras enormes. */
export function RoundFeat({ feat, photo, kit, clubId, hold, onBad, onGone }: {
  feat: Feat;
  photo?: string;
  kit?: ClubBadge;
  /** Quem veio de outro clube mostra a camisa deste. */
  clubId?: string;
  /** Fica até alguém tirar. */
  hold?: boolean;
  onBad: (url: string) => void;
  onGone?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className={"gotv-feat " + feat.side}
      data-hold={hold || undefined}
      role="status"
      onAnimationEnd={(e) => {
        if (e.animationName === "gotv-feat-out") onGone?.();
      }}
    >
      <Face nick={feat.nick} url={photo} kit={kit} clubId={clubId} onBad={onBad} />
      <NewShirt nick={feat.nick} clubId={clubId} club={kit} />
      <span>
        <b>{feat.nick}</b>
        <small>{t(feat.line.key, feat.line.params)}</small>
      </span>
      <strong>{feat.big}</strong>
    </div>
  );
}
