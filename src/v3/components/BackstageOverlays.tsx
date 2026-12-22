import { useEffect, useRef, useState } from "react";
import type { PhoneSender } from "../engine/immersion/backstagePhone";
import type { PortalLife } from "./portal/worlds";
import { Icon } from "./CsIcons";
import { Bar } from "./ui";

const FROM: Record<PhoneSender, string> = {
  AGENTE: "Agente",
  INSIDER: "Insider",
  RIVAL: "Rival",
  AMIGO: "Amizade",
};
/** Celular de bastidor: conversas de um lado, a rede do outro. */
export function PhonePanel({ life }: { life: PortalLife }) {
  const phone = life.immersion.phone,
    [picked, open] = useState<string | null>(null),
    chat =
      phone.messages.find((m) => m.id === picked) ??
      phone.messages.find((m) => !m.read) ??
      phone.messages[0],
    answer = chat?.replies.find((r) => r.id === chat.answeredId);
  return (
    <>
      <div className="split">
        <Bar label="Hype na rede" value={phone.hype} />
        <Bar
          label="Pressão no vestiário"
          value={phone.pressure}
          tone={phone.pressure > 60 ? "bad" : undefined}
        />
      </div>
      <div className="split backstage">
        <section className="phone" aria-label="Mensagens">
          <div className="phoneTop" aria-hidden="true">
            <span>RTM</span>
            <span />
            5G
          </div>
          <h2>Mensagens</h2>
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
                {!m.read && <span className="badge">Nova</span>}
                {m.senderName}
              </button>
            ))}
          </div>
          {chat && (
            <div className="chat">
              <small>
                {chat.senderName} / {FROM[chat.from]} / semana {chat.week}
              </small>
              <p className="bubble">{chat.body}</p>
              {answer ? (
                <>
                  <p className="bubble mineSide">{answer.label}</p>
                  <p>{answer.outcome}</p>
                </>
              ) : chat.replies.length ? (
                <div className="choices">
                  {chat.replies.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => {
                        open(chat.id);
                        life.answerPhone(chat.id, r.id);
                      }}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              ) : (
                <small>Só para você saber. Não pede resposta.</small>
              )}
            </div>
          )}
        </section>
        <section className="feed" aria-label="Feed X">
          <h2>
            Feed X <small>Para você</small>
          </h2>
          {phone.posts.map((p) => (
            <article key={p.id}>
              <span className="avatar" aria-hidden="true">
                {p.handle.replace("@", "").slice(0, 2)}
              </span>
              <b>{p.handle}</b>{" "}
              <small>
                {" "}
                · {p.kind.toLowerCase()} · semana {p.week}
              </small>
              <p>{p.body}</p>
              <div className="reactions">
                <span>♡ {p.likes.toLocaleString("pt-BR")} curtidas</span>
                <span>⇄ {p.reposts.toLocaleString("pt-BR")} reposts</span>
              </div>
            </article>
          ))}
        </section>
      </div>
    </>
  );
}
/** O mesmo celular por cima de qualquer tela da carreira. */
export function BackstageButton({ life }: { life: PortalLife }) {
  const [shown, show] = useState(false),
    sheet = useRef<HTMLDialogElement>(null),
    unread = life.immersion.phone.messages.filter((m) => !m.read).length;
  useEffect(() => {
    if (shown) sheet.current?.showModal();
  }, [shown]);
  return (
    <>
      <button onClick={() => show(true)}>
        <Icon name="Celular" /> Celular{" "}
        {unread > 0 && <span className="badge">{unread}</span>}
      </button>
      {shown && (
        <dialog
          ref={sheet}
          className="sheet"
          aria-label="Celular de bastidor"
          onClose={() => show(false)}
        >
          <div className="row">
            <h2>Celular de bastidor</h2>
            <button onClick={() => sheet.current?.close()}>Fechar</button>
          </div>
          <PhonePanel life={life} />
        </dialog>
      )}
    </>
  );
}
