import { useI18n, td, tk, formatNumber } from "../i18n";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { PhoneEffects, PhoneMessage, PhoneSender } from "../engine/immersion/backstagePhone";
import type { PortalLife } from "./portal/worlds";
import type { EffectTag } from "./solo/soloText";
import { Icon } from "./CsIcons";
import { afterExit } from "./motion/afterExit";
import { Bar } from "./ui";
import "./portal/portal.css";

/** O celular da Carreira tem ligações e comentários. O do Solo segue como é. */
const StoryPhone = lazy(() => import("./phone/StoryPhone"));

const FROM: Record<PhoneSender, string> = {
  AGENTE: tk("backstage.agente"),
  INSIDER: tk("backstage.insider"),
  RIVAL: tk("backstage.rival"),
  AMIGO: tk("backstage.amizade"),
};
/** Efeito de uma resposta, antes ou depois do clique. Pressão que cai é boa notícia; rivalidade não é boa nem ruim. */
function Moves({ moves, none, first = [] }: { moves: PhoneEffects; none: string; first?: EffectTag[] }) {
  const { t } = useI18n();
  const all: [label: string, by: number, good: number][] = [
      [t("career.moral"), moves.morale, 1],
      [t("backstage.pressao"), moves.pressure, -1],
      [t("solo.hype"), moves.hype, 1],
      [t("press.rivalidade"), moves.rivalry ?? 0, 0],
      [t("depth.conhecimento"), moves.scouted ?? 0, 1],
      [t("solo.confiancaDoCoach"), moves.trust ?? 0, 1],
    ],
    rows = all.filter(([, by]) => by);
  // Conversa sobre um jogador: o nome vai junto, para ninguém achar que foi o elenco inteiro.
  if (moves.one) rows.unshift(...([[t("backstage.moralOf", { nick: moves.one.nick }), moves.one.morale, 1], [t("backstage.bondWith", { nick: moves.one.nick }), moves.one.bond, 1]] as typeof all).filter(([, by]) => by));
  return (
    <span className="fm-effects">
      {first.map(({ text, tone }) => <span key={text} data-tone={tone}>{text}</span>)}
      {moves.one?.weeks && <span data-tone="flat">{t("backstage.renew", { nick: moves.one.nick, weeks: moves.one.weeks })}</span>}
      {rows.length ? rows.map(([label, by, good]) => (
        <span key={label} data-tone={good ? (by * good > 0 ? "up" : "down") : "flat"}>
          {label} {(by > 0 ? "+" : "−") + Math.abs(by)}
        </span>
      )) : none}
    </span>
  );
}
/** Uma conversa por mensagem: o que chegou, o que você disse e o que isso mexeu. */
export function Chat({ life, chat, onAct }: { life: PortalLife; chat: PhoneMessage; onAct: (id: string) => void }) {
  const { t } = useI18n();
  const answer = chat.replies.find((r) => r.id === chat.answeredId);
  return (
    <div className="chat">
      <small>{t("backstage.semana", { senderName: td(chat.senderName), from: td(FROM[chat.from]), week: chat.week })}</small>
      <p className="bubble">{td(chat.body)}</p>
      {answer ? (
        <>
          <p className="bubble mineSide">{td(answer.label)}</p>
          <p>{td(answer.outcome)}</p>
          {chat.moved && <Moves moves={chat.moved} none={t("backstage.nadaMudou")} />}
        </>
      ) : chat.replies.length ? (
        <div className="choices">
          {chat.replies.map((r) => {
            const weight = life.answerWeight?.(chat.id, r.id);
            return (
              <button
                key={r.id}
                onClick={() => {
                  onAct(chat.id);
                  life.answerPhone(chat.id, r.id);
                }}
              >
                {td(r.label)}
                <Moves moves={life.phoneMoves(chat.id, r)} first={weight?.tags} none={t("backstage.nadaMuda")} />
                {weight?.atStake && <small>{weight.atStake}</small>}
              </button>
            );
          })}
        </div>
      ) : (
        <small>{t("backstage.soParaVoceSaberNaoPede")}</small>
      )}
    </div>
  );
}
/** Celular de bastidor: conversas de um lado, a rede do outro. */
export function PhonePanel({ life, focusId }: { life: PortalLife; focusId?: string }) {
  const { t } = useI18n();
  const phone = life.immersion.phone,
    [picked, open] = useState<string | null>(focusId || null),
    chat =
      phone.messages.find((m) => m.id === picked) ??
      phone.messages.find((m) => !m.read) ??
      phone.messages[0],
    career = life.career;
  return (
    <>
      <div className="split">
        <Bar label={t("backstage.hypeNaRede")} value={phone.hype} />
        <div>
          <Bar
            label={t("backstage.pressaoNoVestiario")}
            value={phone.pressure}
            tone={phone.pressure > 60 ? "bad" : undefined}
          />
          <small className="bar-note">{life.pressureNote}</small>
        </div>
      </div>
      {career ? (
        <Suspense fallback={<div className="chat" aria-busy="true" />}>
          <StoryPhone key={career.s.userClubId} life={life} s={career.s} set={career.set} focusId={focusId} />
        </Suspense>
      ) : (
      <div className="split backstage">
        <section className="phone" aria-label={t("backstage.mensagens")}>
          <div className="phoneTop" aria-hidden="true">
            <span>RTM</span>
            <span />
            5G
          </div>
          <h2>{t("backstage.mensagens")}</h2>
          <div className="threads">
            {phone.messages.map((m) => (
              <button
                key={m.id}
                className={m.id === chat?.id ? "on" : ""}
                aria-pressed={m.id === chat?.id}
                onClick={() => {
                  open(m.id);
                  if (!m.read) life.readPhone(m.id);
                }}
              >
                {!m.read && <span className="badge">{t("backstage.nova")}</span>}
                {td(m.senderName)}
              </button>
            ))}
          </div>
          {chat && (
            <Chat life={life} chat={chat} onAct={open} />
          )}
        </section>
        <section className="feed" aria-label={t("backstage.feedX")}>
          <h2>{t("backstage.feedX")}{" "}<small>{t("backstage.paraVoce")}</small>
          </h2>
          {phone.posts.map((p) => (
            <article key={p.id}>
              <span className="avatar" aria-hidden="true">
                {p.handle.replace("@", "").slice(0, 2)}
              </span>
              <b>{p.handle}</b>{" "}
              <small>{" "}{t("backstage.semana2", { kind: td(p.kind), week: p.week })}</small>
              <p>{td(p.body)}</p>
              <div className="reactions">
                <span>{t("backstage.curtidas", { likes: formatNumber(p.likes) })}</span>
                <span>{t("backstage.reposts", { reposts: formatNumber(p.reposts) })}</span>
              </div>
            </article>
          ))}
        </section>
      </div>
      )}
    </>
  );
}
/** O mesmo celular por cima de qualquer tela da carreira. */
export function BackstageButton({ life }: { life: PortalLife }) {
  const { t } = useI18n();
  const [shown, show] = useState(false),
    sheet = useRef<HTMLDialogElement>(null),
    unread = life.immersion.phone.messages.filter((m) => !m.read).length;
  useEffect(() => {
    if (shown) sheet.current?.showModal();
  }, [shown]);
  return (
    <>
      <button
        onClick={() => {
          show(true);
          // Pedido enquanto ele ainda saía: volta do meio do caminho.
          sheet.current?.showModal();
        }}
      >
        <Icon name="Celular" />{" "}{t("backstage.celular")}{" "}{unread > 0 && <span className="badge">{unread}</span>}
      </button>
      {shown && (
        <dialog
          ref={sheet}
          className="sheet"
          aria-label={t("backstage.celularDeBastidor")}
          onClose={afterExit(() => show(false))}
        >
          <div className="row">
            <h2>{t("backstage.celularDeBastidor")}</h2>
            <button onClick={() => sheet.current?.close()}>{t("backstage.fechar")}</button>
          </div>
          <PhonePanel life={life} />
        </dialog>
      )}
    </>
  );
}
