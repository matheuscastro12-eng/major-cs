// O elenco como gente: como cada um está com você, o que você deve, o que já disse e quanto disso entra em campo.
import type { ReactNode } from "react";
import { SEASON_WEEKS } from "../../../data/tournaments";
import * as F from "../../../engine/career/fmCareer";
import { t as text, td, useI18n } from "../../../i18n";
import Portrait from "../../PlayerJerseyPortrait";
import { ppText } from "../deal/dealText";
import { languageText } from "../fmText";
import { weekOf } from "../fmWeek";
import { ROLE } from "../roles";
import { Bond, Face } from "./parts";
import { choiceText, featText, moodText, personaText, pledgeText, whyText } from "./storyText";

/** Quantas frases ficam à vista. As outras continuam no save e voltam citadas nas cartas. */
const SHOWN = 6;
/** "até a semana 3", e a temporada só quando o prazo cai na que vem. */
const untilText = (s: F.FmCareerState, abs: number) => {
  const season = Math.ceil(abs / SEASON_WEEKS);
  return text(season > s.season ? "story.ui.untilSeason" : "story.ui.until", { week: weekOf(abs), season });
};
/** Promessas que andam aos poucos. As outras são de uma vez só, e uma barra vazia não diria nada. */
const COUNTED = new Set<F.PlayerPromiseKind>(["TITULAR_FIXO", "TITULAR_AWP", "TREINO_INDIVIDUAL", "AUMENTO_SALARIAL"]);

/** Do mais influente ao menos: rosto, jeito, relação e moral. */
export function People({ s, focusId }: { s: F.FmCareerState; focusId: string }) {
  const { t } = useI18n(),
    { members } = F.getLockerRoomSnapshot(s),
    team = F.getUserClub(s).players;
  return (
    <div className="st-people" role="group" aria-labelledby="st-people">
      <h2 id="st-people">{t("story.ui.people")}</h2>
      <ul>
        {members.map((m) => {
          const p = team.find((x) => x.id === m.playerId),
            notes = F.bondNotes(s, m.playerId),
            // Da última semana com motivo, o que mais pesou.
            [why] = notes.filter((n) => n.absWeek === notes[0].absWeek).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)),
            feat = F.featOf(s, m.playerId);
          return p && (
            <li key={m.playerId} data-decide={m.playerId === focusId || undefined}>
              <span aria-hidden="true">
                <Portrait nick={m.nick} playerId={m.playerId} displayClubId={s.userClubId} clubs={s.clubs} size="sm" />
              </span>
              <div>
                <b>{m.nick}</b> <span>{td(ROLE[p.role])}</span>
                <p>{personaText(F.personOf(p)).join(" · ")}</p>
                {m.languageAdaptation < 100 && <p>{td(F.LANGUAGE_LABEL[m.nativeLanguage])}. {languageText(s, p)}</p>}
                {(why || feat) && <p className="st-why">{[why && whyText(why), feat && featText(feat)].filter(Boolean).join(" · ")}</p>}
              </div>
              <Bond value={F.bondOf(s, m.playerId)} bare />
              <span className="st-morale">{t("career.moral")} <strong>{Math.round(m.morale)}</strong></span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A conta aberta: promessas com prazo, o peso do vestiário no próximo jogo e as últimas frases. */
export function Ledger({ s }: { s: F.FmCareerState }) {
  const { t } = useI18n(),
    { promises, said, arcs } = F.getDepth(s),
    team = F.getUserClub(s).players,
    nick = (id?: string) => team.find((p) => p.id === id)?.nick,
    owed = promises.filter((p) => p.status === "ATIVA"),
    chips = F.storyChips(s),
    duoPp = F.duoAverage(s),
    duo = Math.abs(duoPp) >= 0.05 && { pp: ppText(duoPp) },
    // Só o que foi dito, e só enquanto a conversa ainda tem os nomes e números da época.
    lines = said.flatMap((line) => {
      const arc = line.choice === "SILENCIO" ? undefined : arcs.find((a) => a.id === line.arcId);
      return arc ? [{ line, arc }] : [];
    }).slice(0, SHOWN);
  return (
    <div className="st-ledger">
      <Block id="st-owed" title={t("story.ui.owed")} none={owed.length ? undefined : t("story.ui.owedNone")}>
        {owed.map((p) => (
          <li key={p.id}>
            <Face s={s} id={p.playerId} nick={p.playerNick} />
            <small>{untilText(s, p.deadlineAbsWeek)}</small>
            <p>{pledgeText(p.kind, p.playerNick, p.weeks, p.target)}</p>
            {COUNTED.has(p.kind) && <progress aria-label={p.playerNick} max={100} value={F.promiseProgressPct(p)} />}
          </li>
        ))}
      </Block>
      <Block id="st-field" title={t("story.ui.field")} none={chips.length ? undefined : duo ? t("story.ui.fieldDuoOnly", duo) : t("story.ui.fieldNone")}
        foot={chips.length ? [t("story.ui.fieldSum", { pp: ppText(F.storyPp(s)), cap: F.STORY_CAP_PP }), duo && t("story.ui.fieldDuo", duo)].filter(Boolean).join(" ") : undefined}>
        {chips.map((c) => (
          <li key={c.id}>
            <b>{moodText(c.code, nick(c.playerId))}</b>
            <strong data-tone={c.pp > 0 ? "up" : "down"}>{ppText(c.pp)}</strong>
            {(c.until || c.rounds) && (
              <p>
                {[c.until && untilText(s, c.until), c.rounds && t("story.ui.fieldRecord", { won: c.rounds[0], total: c.rounds[0] + c.rounds[1] })]
                  .filter(Boolean).join(" · ")}
              </p>
            )}
          </li>
        ))}
      </Block>
      <Block id="st-lines" title={t("story.ui.saidTitle")} none={lines.length ? undefined : t("story.ui.saidNone")}>
        {lines.map(({ line, arc }) => (
          <li key={line.id} data-outcome={line.outcome}>
            <p className="st-quote">{choiceText(line, line.choice, arc.facts)}</p>
            <small>
              {[nick(line.playerId) ?? (line.playerId ? String(arc.facts.nick ?? "") : t("hltv.diretoria")), t("story.ui.saidIn", { week: weekOf(line.absWeek) })].filter(Boolean).join(" · ")}
            </small>
            {line.outcome && <em>{t(line.outcome === "CUMPRIU" ? "story.ui.kept" : "story.ui.broken")}</em>}
          </li>
        ))}
      </Block>
    </div>
  );
}

function Block({ id, title, none, foot, children }: { id: string; title: string; none?: string; foot?: string; children: ReactNode }) {
  return (
    <div role="group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {none ? <p className="st-none">{none}</p> : <ul>{children}</ul>}
      {foot && <p className="st-none">{foot}</p>}
    </div>
  );
}
