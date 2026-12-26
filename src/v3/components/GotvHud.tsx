import { useI18n, formatNumber } from "../i18n";
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import type { KillFeedEvent, LiveUnit } from "../types";
import { framing, isEventPhoto } from "../data/playerPhotos";
import type { ClubBadge } from "../engine/render3d/clubKit";
import * as G from "./GearIcons";
import { NewShirt } from "./ClubShirt";
import { shirtColors, wearsOld } from "./jersey";
import NoPhoto from "./NoPhoto";
import { useOwn } from "./ownFace";
import { Logo } from "./PlayerJerseyPortrait";

/** Foto de quem joga ou, sem ela, o mesmo retrato do elenco, com a camisa de `kit`. `movedTo`: o clube de quem chegou de outro, em escudo. */
export function Face({ nick, url: photo, kit, movedTo, clubId, onBad }: { nick: string; url?: string; kit?: ClubBadge; movedTo?: string; clubId?: string; onBad: (url: string) => void }) {
  const mine = useOwn(nick),
    url = mine ? undefined : photo,
    // A camisa da foto é de outro clube: o quadro fecha no rosto, e a cor em volta é a do clube de agora.
    close = !!url && !!kit && wearsOld(nick, movedTo ?? clubId);
  return (
    <span className="gotv-face" data-event={(url && isEventPhoto(url)) || undefined} data-close={close || undefined} style={close ? ({ ...framing(url, 1), "--club": shirtColors(kit)[0] } as CSSProperties) : undefined} aria-hidden="true">
      {url ? <img src={url} alt="" draggable={false} onError={() => onBad(url)} /> : <NoPhoto nick={nick} playerId={mine?.id} club={kit ?? mine?.club} look={mine?.look} faceless={mine ? false : undefined} small />}
      {movedTo && <Logo id={movedTo} />}
    </span>
  );
}

/**
 * Vida como faixa cheia na cor do lado. O texto vai duas vezes, claro no vazio e escuro no cheio, cada um cortado
 * onde a vida acaba: assim dá para ler com 100, com 40 e com 3.
 */
export function HpBar({ unit, scale }: { unit: LiveUnit; scale: number }) {
  const hp = Math.max(0, Math.min(100, Math.round(unit.hp))),
    row = (
      <>
        <b>{hp}</b>
        <G.ArmorIcon armor={unit.armor} size={12} />
        <G.WeaponIcon weapon={unit.weapon} scale={scale} />
      </>
    );
  return (
    <span className="gotv-hp" data-low={hp <= 25 || undefined} style={{ "--hp": hp / 100 } as CSSProperties}>
      <i />
      <i />
      <span>{row}</span>
      <span aria-hidden="true">{row}</span>
    </span>
  );
}

const FEED_LINES = 5;
/** Quanto um abate fica na lista, em ms. */
const FEED_MS = 11_000;

function KillLine({ k, still, you, onGone }: { k: KillFeedEvent; still: boolean; you: boolean; onGone: (id: string) => void }) {
  const [old, age] = useState(false);
  useEffect(() => {
    if (still) return;
    const id = window.setTimeout(() => (old ? onGone(k.id) : age(true)), old ? 260 : FEED_MS);
    return () => window.clearTimeout(id);
  }, [k.id, old, onGone, still]);
  return (
    <li data-old={old || undefined} data-you={you || undefined}>
      {!k.bomb && <b className={k.killerSide}>{k.killer}</b>}
      {k.bomb ? <G.C4Icon size={18} /> : k.nade ? <G.UtilityIcon type={k.nade} size={18} /> : <G.WeaponIcon weapon={k.weapon} scale={0.46} />}
      {k.throughSmoke && <G.Mark name="smoke" />}
      {k.wallbang && <G.Mark name="wall" />}
      {k.headshot && <G.Mark name="head" />}
      <b className={k.victimSide}>{k.victim}</b>
    </li>
  );
}

/** Abates do round na ordem em que aconteceram: o mais novo entra embaixo e os velhos saem por cima. */
export function KillFeed({ feed, round, still, you }: { feed: readonly KillFeedEvent[]; round: number; still: boolean; you?: string }) {
  const [gone, drop] = useState<readonly string[]>([]),
    [onGone] = useState(() => (id: string) => drop((ids) => [...ids.slice(-20), id])),
    lines = feed.filter((k) => k.round === round && !gone.includes(k.id)).slice(0, FEED_LINES).reverse();
  return (
    <ol className="gotv-kills">
      {lines.map((k) => (
        <KillLine key={k.id} k={k} still={still} you={!!you && (k.killer === you || k.victim === you)} onGone={onGone} />
      ))}
    </ol>
  );
}

export interface SeatTag {
  tone: string;
  text: string;
}
/** O cartão de cada um na lateral: foto, placar, bolso e granadas, e a vida com a arma na mão. */
export function Seat({ u, n, photo, kit, movedTo, onBad, on, you, target, tag, streak, adr, fell, off, onPick }: {
  u: LiveUnit;
  /** Tecla que leva a câmera para esta pessoa. */
  n: number;
  photo?: string;
  kit?: ClubBadge;
  movedTo?: string;
  onBad: (url: string) => void;
  on: boolean;
  you: boolean;
  /** O craque deles que o plano marca. */
  target: boolean;
  tag: SeatTag | null;
  /** Abates neste round. */
  streak: number;
  adr: number;
  /** Acabou de cair. */
  fell: boolean;
  off: boolean;
  onPick: (id: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="gotv-seat">
      <span className="gotv-slot-n" aria-hidden="true">{n}</span>
      <button
        className="gotv-unit"
        aria-pressed={on}
        aria-label={t("live.abatesEMortesVerCamera", { nick: u.nick, value: u.alive ? t("live.deVida", { hp: u.hp }) : t("live.eliminado"), kills: u.kills, deaths: u.deaths })}
        data-dead={!u.alive || undefined}
        data-fell={fell || undefined}
        disabled={off}
        onClick={() => onPick(u.id)}
      >
        <Face nick={u.nick} url={photo} kit={kit} movedTo={movedTo} onBad={onBad} />
        <span className="gotv-unit-top">
          <b data-you={you || undefined}>{u.nick}</b>
          {target && <span className="gotv-kd gotv-target"><G.Mark name="target" size={13} title={t("live.planTarget")} /></span>}
          <span className="gotv-kd"><G.Mark name="kill" size={11} />{u.kills}</span>
          <span className="gotv-kd"><G.Mark name="skull" size={11} />{u.deaths}</span>
        </span>
        <span className="gotv-unit-mid">
          {!u.alive ? <span className="gotv-money">ADR {adr}</span> : tag ? <em className="gotv-tag" data-tone={tag.tone}>{tag.text}</em> : <span className="gotv-money">${formatNumber(u.money)}</span>}
          {u.alive && (
            <span className="gotv-nades">
              {u.utilities.map((type, i) => <G.UtilityIcon key={i} type={type} size={13} />)}
              {u.hasKit && <G.DefuseKitIcon size={12} />}
              {u.hasC4 && <G.C4Icon size={15} />}
            </span>
          )}
        </span>
        {u.alive && <HpBar unit={u} scale={0.42} />}
      </button>
      {streak > 0 && <span className="gotv-streak" key={streak} aria-hidden="true"><G.Mark name="kill" size={11} />{streak}</span>}
    </div>
  );
}

/** Quem está na câmera, embaixo e no meio: rosto, vida, pente e arma, e o que a câmera foi buscar nele. */
export function Watched({ u, photo, kit, clubId, onBad, rival, line, note, bullets, reserve, streak }: {
  u: LiveUnit;
  photo?: string;
  kit?: ClubBadge;
  /** Quem veio de outro clube mostra a camisa deste. */
  clubId?: string;
  onBad: (url: string) => void;
  /** É do outro time. */
  rival: boolean;
  /** Por que a câmera está nele, ou o clube. */
  line: string;
  note?: string;
  bullets: number;
  reserve: number;
  streak: number;
}) {
  const { t } = useI18n();
  return (
    <div className={"gotv-card " + u.side} role="group" aria-label={t("live.naCamera", { nick: u.nick })}>
      <Face nick={u.nick} url={photo} kit={kit} clubId={clubId} onBad={onBad} />
      <NewShirt nick={u.nick} clubId={clubId} club={kit} />
      <span className="gotv-who">
        <strong>{u.nick}{rival && <em>{t("live.rival")}</em>}</strong>
        <small title={note}>{line}</small>
      </span>
      {streak > 0 && <span className="gotv-streak" key={streak} aria-hidden="true"><G.Mark name="kill" size={14} />{streak}</span>}
      <span className="gotv-ammo"><b>{bullets}</b><small>/ {reserve}</small></span>
      <HpBar unit={u} scale={0.56} />
    </div>
  );
}
