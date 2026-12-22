import { useI18n, td, tk, formatNumber } from "../i18n";
import { useEffect, useRef, useState } from "react";
import type { PhoneSender } from "../engine/immersion/backstagePhone";
import type { PortalLife } from "./portal/worlds";
import { Icon } from "./CsIcons";
import { Bar } from "./ui";

const FROM: Record<PhoneSender, string> = {
  AGENTE: tk("backstage.agente"),
  INSIDER: tk("backstage.insider"),
  RIVAL: tk("backstage.rival"),
  AMIGO: tk("backstage.amizade"),
};
/** Celular de bastidor: conversas de um lado, a rede do outro. */
export function PhonePanel({ life, focusId }: { life: PortalLife; focusId?: string }) {
  const { t } = useI18n();
  const phone = life.immersion.phone,
    [picked, open] = useState<string | null>(focusId || null),
    chat =
      phone.messages.find((m) => m.id === picked) ??
      phone.messages.find((m) => !m.read) ??
      phone.messages[0],
    answer = chat?.replies.find((r) => r.id === chat.answeredId);
  return (
    <>
      <div className="split">
        <Bar label={t("backstage.hypeNaRede")} value={phone.hype} />
        <Bar
          label={t("backstage.pressaoNoVestiario")}
          value={phone.pressure}
          tone={phone.pressure > 60 ? "bad" : undefined}
        />
      </div>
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
            <div className="chat">
              <small>{t("backstage.semana", { senderName: td(chat.senderName), from: td(FROM[chat.from]), week: chat.week })}</small>
              <p className="bubble">{td(chat.body)}</p>
              {answer ? (
                <>
                  <p className="bubble mineSide">{td(answer.label)}</p>
                  <p>{td(answer.outcome)}</p>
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
                      {td(r.label)}
                    </button>
                  ))}
                </div>
              ) : (
                <small>{t("backstage.soParaVoceSaberNaoPede")}</small>
              )}
            </div>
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
      <button onClick={() => show(true)}>
        <Icon name="Celular" />{" "}{t("backstage.celular")}{" "}{unread > 0 && <span className="badge">{unread}</span>}
      </button>
      {shown && (
        <dialog
          ref={sheet}
          className="sheet"
          aria-label={t("backstage.celularDeBastidor")}
          onClose={() => show(false)}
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
