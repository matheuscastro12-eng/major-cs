// Antes da partida contra a casa: a chance, como eles jogam e o que cada técnico faz dela. Depois, o que ele entregou.
import { useId, useState } from "react";
import type { ReactNode } from "react";
import * as U from "../../engine/ut/utEngine";
import { formatPercent, td, tk, useI18n } from "../../i18n";
import type { TranslationKey } from "../../i18n";
import type { MapId, TeamStyle } from "../../types";
import { STYLE_LABEL } from "../coachText";
import { mapName, signed, type Run } from "./adapters";
import { Message } from "./UtParts";
import "./matchRead.css";

type Club = { s: U.UtState; run: Run };

const LEAD: Record<TeamStyle, TranslationKey> = {
  PADRAO: tk("ut.read.lead.PADRAO"), AGRESSIVO: tk("ut.read.lead.AGRESSIVO"), LENTO: tk("ut.read.lead.LENTO"), ANTI_STRAT: tk("ut.read.lead.ANTI_STRAT"),
};
const points = (n: number) => signed(Math.round(n) + 0);

/** O estilo do técnico contra o deles, em palavras. */
export function StyleEdge({ style, pp }: { style: TeamStyle; pp: number }) {
  const { t } = useI18n();
  return (
    <small data-tone={pp > 0 ? "up" : pp < 0 ? "down" : undefined}>
      {t(pp > 0 ? "ut.read.beats" : pp < 0 ? "ut.read.loses" : "ut.read.even", { style: t(STYLE_LABEL[style]) })}
    </small>
  );
}

/** A chance em cima e, ao lado, como eles jogam. */
export function Reading({ chance, map, coachId, rival, children }: {
  chance: number;
  /** Sem ele, o veto ainda vai decidir. */
  map?: MapId;
  coachId: string | null | undefined;
  rival: U.UtRival;
  children?: ReactNode;
}) {
  const { t } = useI18n(),
    { style, lead } = U.readSquad(rival.squad),
    coach = U.findCoach(coachId);
  return (
    <div className="ut-read">
      <p>
        <b>{formatPercent(chance)}</b>
        <small>{map ? t("ut.read.chanceMap", { map: mapName(map) }) : t("ut.read.chance")}</small>
        <small>{coach ? t("ut.read.with", { coach: coach.nick }) : t("ut.read.alone")}</small>
      </p>
      <div>
        <strong>{t("ut.read.style", { style: t(STYLE_LABEL[style]) })}</strong>
        <p>{t(LEAD[style], { nick: lead?.nick ?? "" })}</p>
        {children}
      </div>
    </div>
  );
}

/** Diferença que vale uma troca de técnico na frente de quem só quer jogar. */
const WORTH = 0.01;

/** A leitura de uma partida do clube. `wide` abre o banco inteiro; sem ele, só a troca que mais ajuda. */
export default function MatchRead({ s, run, rival, map, wide }: Club & { rival: U.UtRival; map?: MapId; wide?: boolean }) {
  const { t } = useI18n(),
    title = useId(),
    [now] = useState(() => Date.now()),
    options = U.coachOptions(U.clubFixture(s, rival, map, now), [...U.coachesOf(s), null]),
    current = U.findCoach(s.coachId)?.id,
    mine = options.find((o) => o.coach?.id === current);
  if (!mine) return null;
  const best = options.reduce((a, b) => (b.chance > a.chance ? b : a)),
    call = (coach: U.UtCoach | null) => run(U.setCoach(s, coach?.id ?? null));
  if (!wide)
    return (
      <Reading chance={mine.chance} map={map} coachId={current} rival={rival}>
        {best.coach && best.chance - mine.chance >= WORTH ? (
          <button onClick={() => call(best.coach)}>{t("ut.read.call", { coach: best.coach.nick, chance: formatPercent(best.chance) })}</button>
        ) : (
          mine.coach && <StyleEdge style={mine.coach.style} pp={mine.pp} />
        )}
      </Reading>
    );
  return (
    <>
      <Reading chance={mine.chance} map={map} coachId={current} rival={rival} />
      <div className="ut-bench" role="group" aria-labelledby={title}>
        <h3 id={title}>{t("ut.read.pick")}</h3>
        {options.map(({ coach, chance, pp }) => (
          <button key={coach?.id ?? ""} aria-pressed={coach?.id === current} onClick={() => call(coach)}>
            <b>{coach?.nick ?? t("ut.read.none")}</b>
            <strong>{formatPercent(chance)}</strong>
            {coach ? <StyleEdge style={coach.style} pp={pp} /> : <small>{t("ut.read.noneNote")}</small>}
          </button>
        ))}
      </div>
    </>
  );
}

/** Quem pode sentar no banco, e o que cada um vale num jogo parelho. */
export function CoachList({ s, run }: Club) {
  const { t } = useI18n(),
    squad = U.getActiveSquad(s),
    signedUp = U.coachesOf(s),
    current = U.findCoach(s.coachId)?.id;
  const about = (coach: U.UtCoach) => {
    const { even, beats, loses, translates } = U.coachValue(coach, squad, U.chemistryContext(s));
    return (
      <>
        <b>{coach.nick}</b>
        <strong>{points(even)}</strong>
        <small>{t(STYLE_LABEL[coach.style])} · {coach.languages.map((l) => td(l)).join(", ")}</small>
        <small>{td(coach.work.label)}</small>
        <small data-tone="up">{t("ut.coach.against", { points: points(beats.points), style: t(STYLE_LABEL[beats.style]) })}</small>
        <small data-tone={loses.points < 0 ? "down" : undefined}>{t("ut.coach.against", { points: points(loses.points), style: t(STYLE_LABEL[loses.style]) })}</small>
        {translates && <small data-tone="up"><Message text={translates} /></small>}
      </>
    );
  };
  return (
    <section>
      <h2 className="division">{t("ut.coach.title")}</h2>
      <p>{t("ut.coach.note")}</p>
      <div className="ut-bench" data-full role="group" aria-label={t("ut.coach.title")}>
        {signedUp.map((coach) => (
          <button key={coach.id} aria-pressed={coach.id === current} onClick={() => run(U.setCoach(s, coach.id))}>{about(coach)}</button>
        ))}
        {U.UT_SPECIAL_COACHES.filter((c) => !signedUp.includes(c)).map((coach) => (
          <a key={coach.id} href="#ut/dmes">
            {about(coach)}
            <small>{t("ut.coach.locked")}</small>
          </a>
        ))}
        <button aria-pressed={!current} onClick={() => run(U.setCoach(s, null))}>
          <b>{t("ut.read.none")}</b>
          <strong>0</strong>
          <small>{t("ut.read.noneNote")}</small>
        </button>
      </div>
    </section>
  );
}

/** O que a carta põe num jogo parelho se jogar: a reserva no lugar do titular, ou a carta depois da evolução. */
export function CardPoints({ s, c }: { s: U.UtState; c: U.UtCard }) {
  const { t } = useI18n(),
    worth = U.cardPoints(s, c);
  if (!worth) return null;
  const n = points(worth.points),
    tone = worth.points >= 0.5 ? "up" : worth.points <= -0.5 ? "down" : undefined;
  return (
    <small className="ut-worth" data-tone={tone}>
      {worth.out ? t("ut.card.swap", { points: n, nick: worth.out.nick }) : t("ut.card.grown", { points: n })}
    </small>
  );
}

/** Depois do jogo: o que era do técnico na chance da largada, e os rounds em que o trabalho dele apareceu. */
export function BenchCount({ bench }: { bench: NonNullable<U.UtMatchRecord["bench"]> }) {
  const { t } = useI18n(),
    coach = U.findCoach(bench.coachId),
    [styleWon, styled] = bench.style,
    [workWon, worked] = bench.work;
  return (
    <>
      <span data-up={(coach && bench.points >= 0.5) || undefined}>
        {coach ? t("ut.receipt.coach", { coach: coach.nick, points: points(bench.points) }) : t("ut.receipt.noCoach")}
      </span>
      {styled > 0 && (
        <span>{t("ut.receipt.style", { mine: t(STYLE_LABEL[bench.mine]), rival: t(STYLE_LABEL[bench.rival]), won: styleWon, played: styled })}</span>
      )}
      {coach && worked > 0 && <span>{t("ut.receipt.work", { work: td(coach.work.label), won: workWon, played: worked })}</span>}
    </>
  );
}
