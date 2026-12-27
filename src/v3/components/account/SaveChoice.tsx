// Dois saves do mesmo modo que não vêm um do outro. A pessoa vê os dois, escolhe, e o outro fica guardado.
import { useEffect, useRef, useState } from "react";
import type { There } from "../../../state/cloudSync";
import { useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import { afterExit } from "../motion/afterExit";
import { browserName } from "../report/reportText";
import { cloud, saveText, useCloud } from "./cloud";
import { modeName, MODES } from "./names";
import { playedAt } from "./played";
import SaveFace from "./SaveFace";
import { fileOf } from "./saveSays";
import { cardOf } from "./slots";
import type { Cards, SaveCard } from "./slots";
import { stamp } from "./time";
import { choose, useUi } from "./ui";
import type { ModeSlot } from "./ui";
import "./account.css";

type Side = "here" | "there";

function Sheet({ slot, there, card }: { slot: ModeSlot; there: There; card: SaveCard | null }) {
  const { t } = useI18n(),
    sheet = useRef<HTMLDialogElement>(null),
    title = useRef<HTMLHeadingElement>(null),
    [busy, hold] = useState<Side | null>(null),
    /** O outro save não pôde ser guardado: a troca espera a pessoa decidir. */
    [risky, risk] = useState<Side | null>(null),
    [failed, fail] = useState(false),
    sides = [
      { side: "here", name: t("account.here"), card, device: browserName(navigator.userAgent), at: playedAt(slot) },
      { side: "there", name: t("account.there"), card: cardOf(slot, there.text), device: there.device, at: there.when },
    ] as const;
  useEffect(() => {
    if (!sheet.current!.open) sheet.current!.showModal();
    // Ele abre sozinho: a leitura começa pelo título, e não pelo botão de fechar.
    title.current!.focus();
  }, []);
  async function pick(side: Side, force = false) {
    if (busy) return;
    hold(side);
    const done = await cloud.answer(slot, side, force);
    hold(null);
    if (!done) return force ? fail(true) : risk(side);
    // Outro modo pode ter ficado na mesma situação.
    const { views } = useCloud.getState();
    choose(MODES.find((m) => m !== slot && views[m].phase === "ask") ?? null);
  }
  return (
    <dialog ref={sheet} className="sheet acct choice" aria-labelledby="choice-title" onClose={afterExit(() => useUi.getState().choice === slot && choose(null))}>
      <div>
        <button className="acct-close" aria-label={t("backstage.fechar")} onClick={() => sheet.current?.close()}><Icon name="Fechar" /></button>
        <h2 id="choice-title" ref={title} tabIndex={-1}>{t("account.choiceTitle", { mode: modeName(slot, t) })}</h2>
        <p>{t("account.choiceText")}</p>
        <div className="choice-sides">
          {sides.map((x) => (
            <section key={x.side}>
              <h3>{x.name}</h3>
              <SaveFace slot={slot} card={x.card} />
              <p>
                {!!x.card?.titles && <span>{t("account.titles", { count: x.card.titles })}</span>}
                {!!x.card?.cards && <span>{t("account.cards", { count: x.card.cards })}</span>}
                {x.at !== null && <span>{t("account.playedAt", { date: stamp(x.at) })}</span>}
                <span>{x.device}</span>
              </p>
              <button className="action" aria-busy={busy === x.side || undefined} onClick={() => void pick(x.side)}>{t(busy === x.side ? "account.wait" : "account.choiceTake")}</button>
            </section>
          ))}
        </div>
        {risky && (
          <div className="choice-risk" role="alert">
            <p>{t(failed ? "account.noRoom" : "account.notKept")}</p>
            <button className="second" onClick={() => fileOf(slot, (risky === "here" ? there.text : saveText(slot)) ?? "")}>{t("account.download")}</button>
            <button className="second" onClick={() => void pick(risky, true)}>{t("account.swapAnyway")}</button>
          </div>
        )}
        <button className="link" onClick={() => sheet.current?.close()}>{t("account.decideLater")}</button>
      </div>
    </dialog>
  );
}

export default function SaveChoice({ cards, playing }: { cards: Cards; playing: boolean }) {
  const views = useCloud((c) => c.views),
    choice = useUi((u) => u.choice),
    was = useRef(views);
  // Ao abrir o jogo ou entrar na conta, a escolha vem antes de a pessoa seguir no save errado. Com o jogo andando, só o aviso.
  // A decisão que a carreira abre sozinha fica por baixo: ela é do save que talvez nem continue.
  useEffect(() => {
    const before = was.current;
    was.current = views;
    if (playing || document.querySelector("dialog.acct[open]")) return;
    const slot = MODES.find((m) => before[m].phase === "checking" && views[m].phase === "ask");
    if (slot) choose(slot);
  }, [views, playing]);
  const there = choice && !playing && views[choice].phase === "ask" ? views[choice].there : null;
  return choice && there ? <Sheet key={choice} slot={choice} there={there} card={cards[choice]} /> : null;
}
