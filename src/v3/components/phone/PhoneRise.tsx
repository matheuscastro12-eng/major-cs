// O celular que sobe sozinho: uma ligação tocando ou o assunto que está rodando a rede. Fechar deixa para depois.
import { useEffect, useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import { playPhoneRing } from "../../audio/soundEngine";
import { usePhoneText } from "../../i18n/phone";
import { afterExit } from "../motion/afterExit";
import { CallScreen, Device, PostThread } from "./StoryPhone";

const RINGS = 4;
const RING_MS = 2600;
/** Se há algo por cima da tela, tenta de novo até o dia passar. */
const RETRY_MS = 700;

export default function PhoneRise({ s, set, busy }: { s: F.FmCareerState; set: (s: F.FmCareerState) => void; /** Partida, veto, negociação ou decisão do dia: agora não. */ busy: boolean }) {
  const T = usePhoneText(),
    rising = F.risingNow(s),
    now = rising && `${rising}@${F.absDay(s)}`,
    // O que já tocava quando a tela abriu fica no contador do menu: recarregar não é motivo para o celular subir.
    seen = useRef(now),
    [shown, show] = useState<string | null>(null),
    sheet = useRef<HTMLDialogElement>(null);
  const ready = !!T && !busy && !shown;
  useEffect(() => {
    if (!now || !ready || seen.current === now) return;
    const rise = () => {
      if (document.hidden || document.querySelector("dialog[open], :popover-open")) return false;
      seen.current = now;
      show(rising);
      return true;
    };
    if (rise()) return;
    const timer = window.setInterval(() => rise() && window.clearInterval(timer), RETRY_MS);
    return () => window.clearInterval(timer);
  }, [now, rising, ready]);
  const call = shown?.startsWith("c") ? F.storyOf(s).calls.find((c) => `c${c.id}` === shown) : undefined,
    post = s.immersion.phone.posts.find((p) => p.id === shown),
    ringing = call?.status === "TOCANDO";
  useEffect(() => {
    const el = sheet.current;
    if (!shown || !el || el.open) return;
    el.showModal();
    // Quem vinha apertando Espaço para avançar não atende sem querer.
    el.querySelector<HTMLElement>("[data-fm-focus]")?.focus({ preventScroll: true });
  }, [shown]);
  useEffect(() => {
    if (!shown || !ringing) return;
    playPhoneRing();
    let left = RINGS - 1;
    const timer = window.setInterval(() => {
      if (left-- > 0) playPhoneRing();
      else window.clearInterval(timer);
    }, RING_MS);
    return () => window.clearInterval(timer);
  }, [shown, ringing]);
  if (!shown || !T || !(call || post)) return null;
  const close = () => sheet.current?.close();
  return (
    <dialog ref={sheet} className="sheet phone-rise" aria-label={call ? T.ui.incoming : T.ui.hot} onClose={afterExit(() => show(null))} onClick={(e) => e.target === sheet.current && close()}>
      <Device label={call ? T.ui.incoming : T.ui.hot}>
        {call ? <CallScreen s={s} set={set} T={T} call={call} later={close} /> : (
          <div className="feed rise-feed">
            <h3 tabIndex={-1} data-fm-focus>{T.ui.hot}</h3>
            <PostThread s={s} set={set} T={T} post={post!} focus />
          </div>
        )}
        {!ringing && <button className="dial-later" onClick={close}>{call && F.callChoices(s, call.id).length ? T.ui.later : T.ui.close}</button>}
      </Device>
    </dialog>
  );
}
