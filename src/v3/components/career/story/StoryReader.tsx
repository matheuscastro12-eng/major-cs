// A conversa: quem fala, o que dá para responder, quem vai gostar e, depois, o que mudou e com quem.
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as F from "../../../engine/career/fmCareer";
import type { ArcVoice, InboxMessage, Reaction, StoryLetter } from "../../../engine/career/types";
import { td, useI18n } from "../../../i18n";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import { findPlayer, saleReason, signed } from "../fmText";
import { weekOf } from "../fmWeek";
import { ROLE } from "../roles";
import { Bond, Deeds, Face } from "./parts";
import { choiceText, deedGroups, goneText, letterText, openerText, personaText, reactionText, traitText } from "./storyText";
import type { DeedGroup, Names } from "./storyText";

type Props = {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  m: InboxMessage;
  letter: StoryLetter;
  /** Volta à lista e a linha do dia parado. */
  top: ReactNode;
  /** Rodapé da caixa: seguir sem responder, ficha do jogador e próxima carta. */
  foot: ReactNode;
};
const text = (v: string | number | undefined) => (v === undefined ? undefined : String(v));

export default function StoryReader({ s, set, m, letter, top, foot }: Props) {
  const { t } = useI18n(),
    [fresh, answered] = useState(false),
    arc = F.getDepth(s).arcs.find((a) => a.id === letter.arcId),
    who = arc?.playerId ? findPlayer(s, arc.playerId) : undefined,
    voice = F.voiceOfArc(letter.kind),
    // Quem fala pelo outro lado pode já ter trocado de time: o rosto fica, o clube da conversa também.
    rival = voice === "RIVAL" ? findPlayer(s, String(letter.params.rivalId)) : undefined,
    mine = who && F.getUserClub(s).players.some((p) => p.id === who.id),
    person = who && F.personOf(who),
    options = F.storyOptions(s, m),
    gone = F.storyGone(s, m),
    names: Names = {
      SELF: text(letter.params.nick), OTHER: text(letter.params.other), BENCH: letter.reply?.bench ?? (arc && F.whoOf(s, arc, "BENCH")?.nick), CLUB: text(letter.params.club),
    },
    // Final e cobrança não abrem conversa: vão direto ao que aconteceu.
    asks = !letter.end && letter.scene !== F.WARNING;
  function choose(id: string) {
    const next = F.answerInboxMessage(s, m.id, id);
    if (next === s) return;
    set(next);
    answered(true);
  }
  return (
    <article className="fm-reader st-reader" id="fm-reader" aria-labelledby="fm-subject" data-category={m.from}>
      <div className="fm-reader-scroll" tabIndex={0} aria-label={t("inbox.mensagem")}>
        {top}
        <div className="st-head">
          {who ? (
            <Portrait nick={who.nick} playerId={who.id} displayClubId={mine ? s.userClubId : (who.clubId ?? "free-agent")} clubs={s.clubs} size="md" />
          ) : rival ? (
            <Portrait nick={rival.nick} playerId={rival.id} displayClubId={String(letter.params.clubId)} clubs={s.clubs} size="md" />
          ) : (
            <span className="fm-crest"><Logo id={s.userClubId} clubs={s.clubs} /></span>
          )}
          <div>
            <b>{td(m.senderName)}</b>
            {who && person && <p>{[td(ROLE[who.role]), ...personaText(person)].join(" · ")}</p>}
            {mine && <Bond value={F.bondOf(s, who.id)} />}
            {voice === "IMPRENSA" && <p>{t("story.ui.press")}</p>}
            {voice === "RIVAL" && <p>{[text(letter.params.club), rival && td(ROLE[rival.role])].filter(Boolean).join(" · ")}</p>}
            {voice === "DIRETORIA" && <p>{t("career.confiancaDaDiretoria")} <strong>{Math.round(s.board.confidence)}</strong></p>}
          </div>
        </div>
        <h2 id="fm-subject" tabIndex={-1} data-fm-focus>{td(m.subject)}</h2>
        {!asks && <Said letter={letter} />}
        <div className="st-words">
          {asks && person && mine && <p>{openerText(m.id, person.temper)}</p>}
          <p>{letterText(letter)}</p>
        </div>
        {asks && <Said letter={letter} />}
        {gone && <p className="st-gone" role="status">{goneText(letter, gone)}</p>}
        {options.length > 0 && (
          <div className="st-ask" role="group" aria-labelledby="st-ask">
            <h3 id="st-ask">{t("story.ui.answer")}</h3>
            <ul data-fm-answers>
              {options.map((o) => (
                <Option key={o.id} s={s} option={o} quote={choiceText(letter, o.id, letter.params)}
                  groups={withBroken(deedGroups(o.choice.deeds, names, o.choice.next, o.fates), o.breaks.map((p) => p.playerNick), t)} onPick={() => choose(o.id)} />
              ))}
            </ul>
            <p className="st-silence">{t("story.ui.silence", { quote: choiceText(letter, options.find((o) => o.silent)?.id ?? options[0].id, letter.params) })}</p>
          </div>
        )}
        {letter.reply && <Answer s={s} letter={letter} fresh={fresh} names={names} from={td(m.senderName)} temper={person?.temper} voice={voice} self={arc?.playerId ?? ""} />}
        {!!letter.deeds?.length && (
          <div className="st-left">
            <h3>{t("story.ui.left")}</h3>
            <Deeds groups={deedGroups(letter.deeds, names)} />
          </div>
        )}
      </div>
      <div className="fm-reader-actions">{foot}</div>
    </article>
  );
}

/** A palavra que a troca quebra entra junto das outras contas. */
function withBroken(groups: DeedGroup[], nicks: string[], t: ReturnType<typeof useI18n>["t"]): DeedGroup[] {
  if (!nicks.length) return groups;
  const lines = [...new Set(nicks)].map((nick) => t("story.deed.BREAK", { nick }));
  const at = groups.findIndex((g) => !["gain", "cost", "change"].includes(g.tone));
  const broken: DeedGroup = { tone: "breaks", label: t("story.ui.breaks"), lines };
  return at < 0 ? [...groups, broken] : [...groups.slice(0, at), broken, ...groups.slice(at)];
}

/** A partir daqui a pessoa não só gosta ou desgosta. */
const STRONG = 10;
const FEELINGS = [
  ["story.ui.loves", "up", (d: number) => d >= STRONG], ["story.ui.likes", "up", (d: number) => d > 0 && d < STRONG],
  ["story.ui.dislikes", "down", (d: number) => d < 0 && d > -STRONG], ["story.ui.hates", "down", (d: number) => d <= -STRONG],
] as const;

function Option({ s, option, quote, groups, onPick }: { s: F.FmCareerState; option: F.StoryOption; quote: string; groups: DeedGroup[]; onPick: () => void }) {
  const { t } = useI18n(),
    id = `st-${option.id}`;
  if (option.blocker) return (
    <li className="st-option" data-blocked>
      <button disabled aria-describedby={`${id}-nao`}>{quote}</button>
      <p id={`${id}-nao`}>{saleReason(option.blocker)}</p>
    </li>
  );
  return (
    <li className="st-option">
      <button onClick={onPick} aria-describedby={`${id}-faz ${id}-quem`}>{quote}</button>
      <Deeds id={`${id}-faz`} groups={groups} />
      <div className="st-crowd" id={`${id}-quem`}>
        {FEELINGS.map(([label, tone, felt]) => {
          const list = option.reactions.filter((r) => felt(r.delta));
          return list.length > 0 && (
            <p key={label} data-tone={tone}>
              <span>{t(label)}</span>
              <span>{list.map((r) => <Face key={r.playerId} s={s} id={r.playerId} nick={r.nick} />)}</span>
            </p>
          );
        })}
      </div>
    </li>
  );
}

/** O que o técnico disse antes, e como terminou. */
function Said({ letter }: { letter: StoryLetter }) {
  const { t } = useI18n(),
    { recall } = letter;
  if (!recall) return null;
  return (
    <blockquote className="st-said" data-outcome={recall.outcome}>
      <small>{t("story.ui.saidIn", { week: weekOf(recall.absWeek) })}</small>
      <p>{choiceText(recall, recall.choice, letter.params)}</p>
      {recall.outcome && <b>{t(recall.outcome === "CUMPRIU" ? "story.ui.kept" : "story.ui.broken")}</b>}
    </blockquote>
  );
}

/** A resposta dada: a frase, a reação de quem ouviu, o que mudou e quem mais reagiu. */
function Answer({ s, letter, fresh, names, from, temper, voice, self }: {
  s: F.FmCareerState; letter: StoryLetter; fresh: boolean; names: Names; from: string; temper: F.Temper | undefined; voice: ArcVoice; self: string;
}) {
  const { t } = useI18n(),
    box = useRef<HTMLDivElement>(null),
    reply = letter.reply!,
    groups = deedGroups(reply.deeds, names),
    told = reply.reactions.find((r) => r.playerId === self),
    // O conselho se irrita quando ninguém responde ou quando a resposta custa confiança.
    good = self ? (told?.delta ?? 0) >= 0 : !reply.silent && !reply.deeds.some((d) => d.do === "BOARD" && d.by < 0);
  // O botão clicado sumiu: o foco vai para a resposta, e a leitura continua dali.
  useEffect(() => {
    if (fresh) box.current?.focus();
  }, [fresh]);
  return (
    <div className="st-answer" ref={box} tabIndex={-1} data-fresh={fresh || undefined}>
      <div className="st-you">
        <small>{t(reply.silent ? "story.ui.silentDone" : "story.ui.you")}</small>
        <p>{choiceText(letter, reply.choice, letter.params)}</p>
      </div>
      {(temper || voice !== "JOGADOR") && (
        <p className="st-back" data-tone={good ? "up" : "down"}>
          <b>{from}</b> {reactionText(voice === "JOGADOR" ? temper! : voice === "DIRETORIA" ? "CONSELHO" : voice, good)}
        </p>
      )}
      {groups.length > 0 && (
        <>
          <h3>{t("story.ui.changed")}</h3>
          <Deeds groups={groups} />
        </>
      )}
      {reply.reactions.length > 0 && <Heard s={s} list={reply.reactions} />}
    </div>
  );
}

function Heard({ s, list }: { s: F.FmCareerState; list: Reaction[] }) {
  const { t } = useI18n();
  return (
    <>
      <h3 className="st-heard-title">{t("story.ui.heard")} <small>{t("story.ui.relation")}</small></h3>
      <ul className="st-heard">
        {list.map((r) => (
          <li key={r.playerId}>
            <Face s={s} id={r.playerId} nick={r.nick}>{r.trait && <small>{traitText(r.trait)}</small>}</Face>
            <strong data-tone={r.delta > 0 ? "up" : "down"}>{signed(r.delta)}</strong>
          </li>
        ))}
      </ul>
    </>
  );
}
