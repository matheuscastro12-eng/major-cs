import { useMemo } from "react";
import * as F from "../../../engine/career/fmCareer";
import { playTitle } from "./playTitle";
import { td, useI18n } from "../../../i18n";
import type { MapId } from "../../../types";
import { Icon } from "../../CsIcons";
import { dayFull, keys, signed } from "../fmText";
import { decimal, mapName, moneyK } from "../fmWeek";
import { pp, tenths } from "../prepText";
import { BLOCK_ICON } from "./weekIcons";

type Block = F.TrainingBlock;
const KINDS = keys(F.TRAINING_BLOCKS).filter((k) => k !== "UTILITARIO");
const tone = (n: number | undefined) => (n === undefined || Math.abs(n) < 0.05 ? undefined : n > 0 ? "good" : "bad");

/** O que dá para fazer num dia: as jogadas do livro e os outros treinos, cada um com o que muda na semana e o que cansa. */
export default function DayOptions({ s, set, day, map }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; day: F.FmWorkday; map: MapId }) {
  const { t } = useI18n(),
    block = F.getWeeklySchedule(s).blocks[day],
    club = F.getUserClub(s),
    put = (next: Block) => F.setTrainingBlock(s, day, next),
    { plays, others } = useMemo(() => {
      /** Quanto a semana anda com esta troca. Sem jogo marcado, ou com ela fechada, não há número. */
      const now = F.isWeekClosed(s) ? null : F.weekWorth(s),
        gain = (next: Block) => (now ? F.weekChange(now, F.weekWorth(F.setTrainingBlock(s, day, next))!) : undefined),
        book = F.getMapPlaybook(s, map).plays;
      return {
        plays: [...book.TR, ...book.CT].map((playId) => {
          const next: Block = { kind: "UTILITARIO", mapId: map, playId };
          return { playId, next, lesson: F.playLessons(F.setTrainingBlock(s, day, next)).find((l) => l.day === day), gain: gain(next) };
        }),
        others: KINDS.map((kind) => {
          const next: Block = kind === "SCRIM" || kind === "BOOTCAMP" ? { kind, mapId: map } : { kind };
          return { kind, next, gain: gain(next) };
        }),
      };
    }, [s, day, map]),
    /** O plano contra o favorito, quando este dia ainda vai ensaiá-lo. */
    plan = useMemo(() => F.planWeek(s), [s]),
    reserved = plan?.days.some((d) => d.day === day && d.state === "BOOKED") ? plan : null,
    /** Chance de subir um ponto no fim da semana, com este treino no dia. */
    odds = (p: Parameters<typeof F.growthOdds>[1], playerId?: string) =>
      `${decimal(F.growthOdds(s, p, F.weekBlocks(s).map((d) => (d.day === day ? { ...block, playerId } : d.block))).chance * 100, 0)}%`,
    solo = block.playerId ? club.players.find((p) => p.id === block.playerId) : undefined,
    /** A jogada do dia: a escolhida, ou a que o assistente deu. */
    current = block.kind === "UTILITARIO" ? (block.playId ?? F.playLessons(s).find((l) => l.day === day)?.playId) : undefined,
    name = dayFull(day),
    figure = (gain: number | undefined) => gain !== undefined && <b data-tone={tone(gain)}>{tenths(gain)}</b>;
  return (
    <div className="pl-day">
      <h3>{name.charAt(0).toLocaleUpperCase() + name.slice(1)}</h3>
      {reserved && <p className="pl-day-plan">{t(block.kind === "UTILITARIO" ? "plays.plan.dayPlay" : "plays.plan.day", { tag: reserved.opponent.tag })}</p>}
      <div>
        <h4>{t("plays.day.plays", { map: mapName(map) })}</h4>
        {plays.map(({ playId, next, lesson, gain }) => (
          <button key={playId} type="button" className="pl-option" aria-pressed={playId === current} onClick={() => set(put(next))}>
            <span>
              {playTitle(playId, F.ownPlays(s))}
              {lesson && <small>{t("playbook.level", { from: lesson.from, to: lesson.to })}</small>}
            </span>
            {figure(gain)}
          </button>
        ))}
      </div>
      <div>
        <h4>{t("plays.day.other")}</h4>
        {others.map(({ kind, next, gain }) => (
          <button key={kind} type="button" className="pl-option" aria-pressed={kind === block.kind} onClick={() => set(put(next))}>
            <span className="pl-icon" aria-hidden="true"><Icon name={BLOCK_ICON[kind]} size={18} /></span>
            <span>
              {td(F.TRAINING_BLOCKS[kind].label)}
              <small>
                {t("training.focus.cost", { value: F.TRAINING_BLOCKS[kind].fatigue ? pp(F.TRAINING_BLOCKS[kind].fatigue) : "0" })}
                {kind === "MEDIA_DAY" && ` · ${moneyK(F.mediaDayK(s))}`}
              </small>
            </span>
            {figure(gain)}
          </button>
        ))}
      </div>
      <div className="pl-day-foot">
        <p>
          {solo
            ? t("training.focusShare", { nick: solo.nick, odds: odds(solo, solo.id), without: odds(solo), others: decimal(F.FOCUS_SHARE.others, 1) })
            : block.kind === "MEDIA_DAY"
              ? t("training.mediaDay", { money: moneyK(F.mediaDayK(s)), fans: signed(F.MEDIA_DAY.fans), morale: signed(F.MEDIA_DAY.morale) })
              : td(F.TRAINING_BLOCKS[block.kind].effect)}
        </p>
        {block.kind === "SCRIM" && (
          <label>
            {t("staff.adversario")}
            <select value={block.opponentId ?? ""} onChange={(e) => set(put({ kind: "SCRIM", mapId: block.mapId, ...(e.target.value && { opponentId: e.target.value }) }))}>
              <option value="">{t("training.internal")}</option>
              {s.clubs.filter((c) => F.canScrimAgainst(s, c.id).ok).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        {(block.kind === "AIM_DM" || block.kind === "UTILITARIO") && (
          <label>
            {t("roster.jogador")}
            <select value={block.playerId ?? ""} onChange={(e) => set(put({ ...block, playerId: e.target.value || undefined }))}>
              <option value="">{t("training.everyone")}</option>
              {club.players.map((p) => <option key={p.id} value={p.id}>{t("training.focusOn", { nick: p.nick, odds: odds(p, p.id) })}</option>)}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}
