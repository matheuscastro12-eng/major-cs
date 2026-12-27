import { useI18n } from "../i18n";
import { useState } from "react";
import type { LiveMatchState, Side, TeamBuy } from "../types";
import type { CallText } from "../engine/callStory";
import { readOpening, readRound, readVerdict } from "../engine/roundRead";
import type { LeapRead, RoundRead, RoundVerdict } from "../engine/roundRead";
import * as G from "./GearIcons";
import { Face } from "./GotvHud";
import type { ClubBadge } from "../engine/render3d/clubKit";
import { Frozen } from "./HudFreeze";

/** Segundos de tela da abertura do round e do resumo do que foi pulado. */
const OPENING_SEC = 3;
const RECAP_SEC = 3;
/** O mínimo que uma frase fica antes de dar lugar a outra que pode esperar. */
const LEAST_SEC = 1.2;
/** Estas não esperam: mão na bomba e o último de um lado são o round. */
const URGENT: readonly string[] = ["read.plant", "read.foeDefuse", "read.guard", "read.retake", "read.lastFoe", "read.bombDecides", "read.justDefuse"];
const FIVE = [0, 1, 2, 3, 4];

/** A leitura do round sem piscar: quem está lendo termina a frase. */
function useSteadyRead(m: LiveMatchState): RoundRead {
  const now = readRound(m),
    name = now.head.key + JSON.stringify(now.head.params ?? 0),
    [held, hold] = useState({ round: m.round, at: m.roundElapsedSec, name, read: now });
  if (held.round === m.round && held.name === name) return now;
  const since = m.roundElapsedSec - held.at;
  if (held.round === m.round && since >= 0 && since < LEAST_SEC * m.speed && now.tone !== "edge" && !URGENT.includes(now.head.key)) return held.read;
  hold({ round: m.round, at: m.roundElapsedSec, name, read: now });
  return now;
}

export interface Leap {
  round: number;
  /** Segundo do round em que a tela voltou. */
  at: number;
  read: LeapRead;
}

/**
 * O round em uma frase, colado no placar e sempre no mesmo lugar: como ele abre, o que está acontecendo agora, o que
 * se passou no trecho que a tela pulou e por que acabou assim. Dos lados, quantos restam de cada time.
 */
export function RoundPanel({ m, leap, work, photoOf, movedTo, kits, onBad }: {
  m: LiveMatchState;
  leap: Leap | null;
  /** Plant ou defuse em andamento, de 0 a 1. */
  work: number | null;
  photoOf: (nick: string) => string | undefined;
  /** O clube de agora de quem chegou de outro. */
  movedTo: (unit: LiveMatchState["units"][number]) => string | undefined;
  /** As camisas dos dois times. */
  kits: { home: ClubBadge; rival: ClubBadge };
  onBad: (url: string) => void;
}) {
  const { t } = useI18n(),
    read = useSteadyRead(m),
    end = readVerdict(m),
    opening = !end && m.roundPhase === "setup" && m.roundElapsedSec < OPENING_SEC * m.speed ? readOpening(m) : null,
    recap = !end && !opening && leap?.round === m.round && m.roundElapsedSec - leap.at < RECAP_SEC * m.speed && m.roundElapsedSec >= leap.at ? leap.read : null,
    say = (x: CallText | null | undefined) => (x ? t(x.key, x.params) : ""),
    head = end ? t(m.finished ? (end.mine ? "read.mapWon" : "read.mapLost") : end.mine ? "live.callWon" : "live.callLost") : say(opening ? (opening.plan ?? read.head) : read.head),
    sub = end ? say(end.why) : opening ? say(opening.stake) : say(read.sub),
    tone = end ? (end.mine ? "good" : "bad") : opening ? "flat" : read.tone,
    star = end?.star ? { ...end.star, unit: m.units.find((u) => u.id === end.star!.unitId) } : null,
    photo = star?.unit && photoOf(star.unit.nick);
  const [ours, theirs] = read.alive;
  return (
    <Frozen
      deps={[t, m.userSide, head, sub, tone, ours, theirs, opening?.buys?.ours, opening?.buys?.theirs, recap, star?.unitId, star?.kind, photo, kits, work]}
      render={() => {
        const cell = (side: Side) => {
          const own = side === m.userSide;
          return (
            <Corner side={side} own={own} alive={own ? ours : theirs} buy={opening?.buys?.[own ? "ours" : "theirs"]} star={star?.unit?.side === side ? { nick: star.unit.nick, photo, movedTo: movedTo(star.unit), kit: own ? kits.home : kits.rival, kind: star.kind, against: star.against } : null} onBad={onBad} />
          );
        };
        return (
          <div className="gotv-read" data-tone={tone} data-end={!!end || undefined} role="group" aria-label={t("read.alive", { ours, theirs })}>
            {cell("TR")}
            <p aria-live="polite">
              <strong key={head}>{head}</strong>
              {recap ? (
                <small className="gotv-recap" key="recap">
                  <b>{t("read.later", { sec: recap.sec })}</b>
                  {recap.planted && <span>{t("read.c4", { site: recap.planted })}</span>}
                  {recap.lost.length > 0 && <span data-tone="bad">{t("read.lost", { who: recap.lost.join(", ") })}</span>}
                  {recap.got.length > 0 && <span data-tone="good">{t("read.got", { who: recap.got.join(", ") })}</span>}
                  {!recap.lost.length && !recap.got.length && !recap.planted && <span>{t("read.quiet")}</span>}
                </small>
              ) : sub && <small>{sub}</small>}
            </p>
            {cell("CT")}
            <i aria-hidden="true" style={work === null ? undefined : { transform: `scaleX(${work})` }} />
          </div>
        );
      }}
    />
  );
}

const BUY = { pistol: "read.buy.pistol", eco: "read.buy.eco", force: "read.buy.force", gun: "read.buy.gun" } as const satisfies Record<TeamBuy, string>;

/** A ponta de cada lado: a compra quando o round abre, quantos restam no meio e quem decidiu no fim. */
function Corner({ side, own, alive, buy, star, onBad }: {
  side: Side;
  own: boolean;
  alive: number;
  buy?: TeamBuy;
  star: { nick: string; photo?: string; movedTo?: string; kit: ClubBadge; kind: NonNullable<RoundVerdict["star"]>["kind"]; against?: number } | null;
  onBad: (url: string) => void;
}) {
  const { t } = useI18n();
  return (
    <span className={"gotv-read-side " + side} data-own={own || undefined} data-star={!!star || undefined} aria-hidden="true">
      {star ? (
        <>
          <Face nick={star.nick} url={star.photo} kit={star.kit} movedTo={star.movedTo} onBad={onBad} />
          {star.kind === "DEFUSE" ? <G.DefuseKitIcon size={18} /> : <b>{star.kind === "CLUTCH" ? `1v${star.against ?? 1}` : star.kind}</b>}
        </>
      ) : buy ? (
        <>
          <small>{t(side === "TR" ? "read.attack" : "read.defend")}</small>
          <b>{t(BUY[buy])}</b>
        </>
      ) : (
        <>
          <b>{alive}</b>
          <span className="gotv-pips">{FIVE.map((i) => <em key={i} data-on={i < alive || undefined} />)}</span>
        </>
      )}
    </span>
  );
}
