// Sua conta, por cima de onde a pessoa está: quem ela é, onde os saves moram, o que ela pagou e como sair.
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { accountSummary, exportAccountData, setNick, useAccount } from "../../../state/account";
import type { Account, AccountSummary } from "../../../state/account";
import { keptSaves } from "../../../state/saveKept";
import type { KeptSave } from "../../../state/saveKept";
import { tk, useI18n } from "../../i18n";
import { Icon } from "../CsIcons";
import InviteSection from "../invite/InviteSection";
import LanguageSelector from "../LanguageSelector";
import { afterExit } from "../motion/afterExit";
import { watchSpot } from "../motion/over";
import { saveBlob } from "../shareCard";
import { cloud, eraseAccount, leaveAccount, useCloud } from "./cloud";
import Field from "./Field";
import { shownModes } from "./names";
import { isOldSlot, oldSavesFile, oldSavesHere } from "./oldSaves";
import Refusal from "./Refusal";
import SaveFace from "./SaveFace";
import { saysOf } from "./saveSays";
import Seal, { SupporterMark } from "./Seal";
import { isSupporter } from "./support";
import { cardOf } from "./slots";
import SupporterSection from "./SupporterSection";
import type { Cards } from "./slots";
import { day, stamp, useNow } from "./time";
import { closeAccount, say, useUi } from "./ui";
import type { ModeSlot } from "./ui";
import { useAsk } from "./useAsk";
import "./account.css";

const PAID = { pix: tk("account.byPix"), card: tk("account.byCard"), gift: tk("account.byGift") },
  ITEM = { account: tk("account.forLife"), coins: tk("account.itemCoins"), pass: tk("account.itemPass") };

function Nick({ account, renamed }: { account: Account; renamed: (nick: string) => void }) {
  const { t } = useI18n(),
    [draft, write] = useState<string | null>(null),
    box = useRef<HTMLFormElement>(null),
    { busy, trouble, tell, ask } = useAsk(box);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const nick = draft!.trim();
    if (nick.length < 3 || nick.length > 24) return tell({ text: "account.badNick", field: "nick" });
    if (nick !== account.nick && !(await ask("nick", "nick", () => setNick(nick)))) return;
    renamed(nick);
    write(null);
  }
  if (draft === null)
    return (
      <div className="acct-name">
        <h2 id="acct-title">{account.nick || t("account.noNick")}</h2>
        <button className="link" onClick={() => write(account.nick)}>{t("account.changeNick")}</button>
      </div>
    );
  return (
    <form ref={box} className="acct-rename" noValidate onSubmit={(e) => void submit(e)}>
      <Field
        label={t("account.nick")}
        name="nick"
        autoComplete="nickname"
        autoFocus
        spellCheck={false}
        maxLength={24}
        value={draft}
        write={write}
        note={t("account.nickRule")}
        wrong={trouble && <Refusal trouble={trouble} />}
      />
      <button className="action" aria-busy={!!busy || undefined}>{t(busy ? "account.wait" : "account.save")}</button>
      <button type="button" className="link" onClick={() => write(null)}>{t("account.cancel")}</button>
    </form>
  );
}

function Saves({ cards }: { cards: Cards }) {
  const { t } = useI18n(),
    { views, stuck } = useCloud(),
    now = useNow(15_000),
    [kept, list] = useState<KeptSave[]>([]),
    [failed, fail] = useState(false);
  useEffect(() => void keptSaves().then(list), []);
  async function restore({ slot, text }: KeptSave) {
    fail(!(await cloud.restore(slot as ModeSlot, text)));
    list(await keptSaves());
  }
  return (
    <section>
      <h3>{t("account.saves")}</h3>
      <ul className="acct-saves">
        {shownModes(cards, views).map((slot) => {
          const view = views[slot],
            says = saysOf(slot, view, stuck.includes(slot), now, t),
            away = view.phase === "rest" || view.phase === "space" ? cardOf(slot, view.there!.text) : null;
          return (
            <li key={slot}>
              <SaveFace slot={slot} card={away ?? cards[slot]} />
              <p data-loud={says.loud}>{says.text}</p>
              {says.act && <button className={says.loud ? "action" : "second"} onClick={says.act.run}>{t(says.act.name)}</button>}
            </li>
          );
        })}
      </ul>
      {kept.length > 0 && (
        <details>
          <summary>{t("account.kept", { count: kept.length })}</summary>
          <ul className="acct-saves">
            {kept.map((k) => (
              <li key={k.id}>
                <SaveFace slot={k.slot as ModeSlot} card={cardOf(k.slot as ModeSlot, k.text)} />
                <p>{k.device}, {stamp(k.when)}</p>
                <button className="second" onClick={() => void restore(k)}>{t("account.restore")}</button>
              </li>
            ))}
          </ul>
          {failed && <p className="acct-wrong" role="alert">{t("account.noRoom")}</p>}
        </details>
      )}
    </section>
  );
}

function Sheet({ asked, account, cards, renamed }: { asked: number; account: Account; cards: Cards; renamed: (nick: string) => void }) {
  const { t, formatCurrency } = useI18n(),
    sheet = useRef<HTMLDialogElement>(null),
    box = useRef<HTMLFormElement>(null),
    { busy, trouble, ask } = useAsk(box),
    /** undefined: perguntando. null: o servidor não respondeu. */
    [facts, learn] = useState<AccountSummary | null | undefined>(),
    [old] = useState(oldSavesHere),
    [erasing, erase] = useState(false),
    [password, write] = useState("");
  // Pediram de novo enquanto ele ainda saía da tela: volta.
  useEffect(() => {
    if (!sheet.current!.open) sheet.current!.showModal();
  }, [asked]);
  useEffect(() => {
    void accountSummary().then(learn);
    // Um link daqui de dentro leva a outra tela: o painel sai da frente.
    return watchSpot(() => sheet.current?.close());
  }, []);
  const out = async () => {
    await ask("export", "out", leaveAccount);
    say("left");
  };
  async function end(e: FormEvent) {
    e.preventDefault();
    if (await ask("delete", "erase", () => eraseAccount(password))) say("erased");
  }
  return (
    <dialog ref={sheet} className="sheet acct" aria-labelledby="acct-title" onClose={afterExit(closeAccount)} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div>
        <button className="acct-close" aria-label={t("backstage.fechar")} onClick={() => sheet.current?.close()}><Icon name="Fechar" /></button>
        <div className="acct-who">
          <div className="seal-row"><Seal of={account} big />{isSupporter(account) && <SupporterMark />}</div>
          <Nick account={account} renamed={renamed} />
          <p>{account.email}</p>
          <p>{facts?.createdAt ? t("account.since", { date: day(facts.createdAt, "long") }) : t("account.forLife")}</p>
        </div>
        <Saves cards={cards} />
        <SupporterSection account={account} />
        <InviteSection />
        {(old || facts?.saves.some((x) => isOldSlot(x.slot))) && (
          <section>
            <h3>{t("account.oldTitle")}</h3>
            <p>{t("account.oldSaves")}</p>
            {old && <button className="second" onClick={() => saveBlob(oldSavesFile(), "road-to-major-anterior.json")}>{t("account.download")}</button>}
          </section>
        )}
        {(facts === undefined || !!facts?.payments.length) && (
          <section aria-busy={!facts || undefined}>
            <h3>{t("account.purchases")}</h3>
            <ul className="acct-paid">
              {!facts && <li><span>{t("account.wait")}</span></li>}
              {facts?.payments.map((p) => (
                <li key={p.reference}>
                  <span>{t(PAID[p.method], { item: t(ITEM[p.item]) })}</span>
                  <span>{day(p.at, "medium")}</span>
                  <b>{p.cents !== null && formatCurrency(p.cents / 100, "BRL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="acct-foot">
          <LanguageSelector />
          {account.admin && <a className="second" href="/admin">{t("account.openCrm")}</a>}
          <a className="second" href={account.needsPassword ? "#entrar" : "#entrar/senha"}>{t(account.needsPassword ? "account.makePassword" : "account.changePassword")}</a>
          <button
            className="second"
            aria-busy={busy === "export" || undefined}
            onClick={() => void ask("export", "export", async () => saveBlob(new Blob([JSON.stringify(await exportAccountData(), null, 1)], { type: "application/json" }), "road-to-major-conta.json"))}
          >
            {t(busy === "export" ? "account.wait" : "account.exportData")}
          </button>
          <button className="second" aria-busy={busy === "out" || undefined} onClick={() => void out()}>{t(busy === "out" ? "account.wait" : "account.signOut")}</button>
          {!erasing && <button className="link" onClick={() => erase(true)}>{t("account.delete")}</button>}
        </div>
        {trouble && !trouble.field && <p className="acct-wrong" role="alert"><Refusal trouble={trouble} /></p>}
        {erasing && (
          <form ref={box} className="acct-erase" noValidate onSubmit={(e) => void end(e)}>
            <h3>{t("account.deleteTitle")}</h3>
            <p>{t("account.deleteText")}</p>
            {account.needsPassword ? (
              <p>{t("account.deleteNeeds")}</p>
            ) : (
              <Field
                label={t("account.password")}
                secret
                autoFocus
                name="password"
                autoComplete="current-password"
                value={password}
                write={write}
                wrong={trouble?.field === "password" && <Refusal trouble={trouble} />}
              />
            )}
            <div className="enter-acts">
              <button type="button" className="second" onClick={() => erase(false)}>{t("account.cancel")}</button>
              {!account.needsPassword && <button className="acct-end" disabled={!password} aria-busy={busy === "erase" || undefined}>{t(busy === "erase" ? "account.wait" : "account.deleteForever")}</button>}
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

export default function AccountDialog({ cards, renamed }: {
  cards: Cards;
  /** A conta ganhou outro nome: o jogo passa a usar o mesmo. */
  renamed: (nick: string) => void;
}) {
  const asked = useUi((u) => u.panel),
    { account } = useAccount(),
    paid = !!account?.paid;
  useEffect(() => {
    // Saiu da conta com o painel aberto: ele não reaparece na próxima entrada.
    if (asked && !paid) closeAccount();
  }, [asked, paid]);
  return asked && paid ? <Sheet asked={asked} account={account!} cards={cards} renamed={renamed} /> : null;
}
