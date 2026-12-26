// O celular: uma conversa por pessoa, com o que ela já disse e o que ele respondeu, e a rede embaixo.
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { REAL_CLUBS } from "../../../data/realTeams";
import { SEASON_WEEKS } from "../../../data/tournaments";
import { getSoloAsks, soloAskOptions } from "../../../engine/solo/asks";
import * as S from "../../../engine/solo/soloCareer";
import { formatNumber, td, useI18n } from "../../../i18n";
import { SoloOption } from "../SoloPick";
import { SoloEffects } from "../SoloReceipts";
import { signedPoints } from "../soloText";
import type { SoloPanel } from "../SoloWeek";
import { Bar } from "../../ui";
import { Face } from "./LifeParts";
import { sayKey, sayText, whoName } from "./lifeText";
import "../../career/overview.css";
import "../solo.css";
import "./life.css";

type Message = S.SoloCareerState["immersion"]["phone"]["messages"][number];
type Item = { key: string; at: number; message?: Message; note?: S.SoloLifeNote };
type Thread = { name: string; clubId?: string; items: Item[]; waits: boolean; unread: boolean };
const SHOWN = 8;
const POSTS = 8;

/** O cargo depois da vírgula não faz outra pessoa: "Otávio Prado, agente" é quem liga nas cenas. */
const nameOf = (sender: string) => td(sender).split(",")[0];

/** A torcida de um clube, pelo nome com que ela assina. */
const fansOf = (list: Item[]) => {
  const from = list.find(({ message: m }) => m?.from === "RIVAL")?.message?.senderName;
  return from && REAL_CLUBS.find((c) => from.endsWith(` ${c.name}`))?.id;
};

/** Uma conversa por pessoa, a de assunto mais novo na frente. Ligação atendida e papo de rede ficam na mesma lista. */
function threadsOf(s: S.SoloCareerState): Thread[] {
  const items: (Item & { name: string })[] = [
    ...s.immersion.phone.messages.map((message) => ({ key: message.id, at: (message.season - 1) * SEASON_WEEKS + message.week, name: nameOf(message.senderName), message })),
    ...S.lifeOf(s).notes.filter((n) => n.place === "LIGACAO" || n.place === "TIMELINE").map((note) => ({ key: note.id, at: note.absWeek, name: whoName(note), note })),
  ].sort((a, b) => b.at - a.at);
  const by = new Map<string, Item[]>();
  for (const { name, ...item } of items) by.set(name, [...(by.get(name) ?? []), item]);
  return [...by].map(([name, list]) => ({
    name, clubId: fansOf(list), items: list, waits: list.some(({ message: m }) => m && !m.answeredId && m.replies.length > 0), unread: list.some(({ message: m }) => m && !m.read),
  }));
}

const lineOf = ({ message, note }: Item) => (message ? td(message.body) : note ? sayText(note) : "");

/** O que a pessoa disse, a resposta e o que veio dela. */
function Exchange({ s, set, item }: SoloPanel & { item: Item }) {
  const { t } = useI18n(),
    { message: m, note } = item,
    reply = m?.replies.find((r) => r.id === m.answeredId),
    mine = reply ? td(reply.label) : note?.choice ? t(sayKey(note.script, note.choice)) : null,
    after = reply ? td(reply.outcome) : note?.choice ? t(sayKey(note.script, `${note.choice}.out`)) : null;
  return (
    <li>
      <small>{t("rp.week.title", { n: ((item.at - 1) % SEASON_WEEKS) + 1 })}</small>
      <p className="rp-bubble">{lineOf(item)}</p>
      {mine && <p className="rp-bubble" data-mine>{mine}</p>}
      {after && <p className="rp-after">{after}</p>}
      {note && !note.choice && <p className="rp-after">{t("rp.life.silent")}</p>}
      {m && !reply && m.replies.length > 0 && (
        <div className="solo-picks">
          {soloAskOptions(s, { kind: "CELULAR", id: m.id, message: m }).map((o) => <SoloOption key={o.id} s={s} option={o} choose={() => set(o.after)} />)}
        </div>
      )}
      {m && !m.replies.length && <p className="rp-after">{t("backstage.soParaVoceSaberNaoPede")}</p>}
    </li>
  );
}

export default function PhoneScreen({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const { phone } = s.immersion,
    threads = threadsOf(s),
    [picked, pick] = useState<string | null>(null),
    talk = useRef<HTMLHeadingElement>(null),
    list = useRef<HTMLHeadingElement>(null),
    now = threads.find((x) => x.name === picked) ?? threads.find((x) => x.waits) ?? threads[0],
    calling = getSoloAsks(s).find((a) => a.kind === "CENA"),
    points = S.soloPressurePoints(s),
    last = s.receipts?.find((r) => r.kind === "CELULAR" && S.soloAbsWeek(r) === S.soloAbsWeek(s) && nameOf(r.name ?? "") === now?.name);
  const open = (x: Thread) => {
    flushSync(() => {
      pick(x.name);
      const read = x.items.reduce((next, { message: m }) => (m && !m.read ? S.readSoloPhone(next, m.id) : next), s);
      if (read !== s) set(read);
    });
    talk.current?.focus({ preventScroll: true });
  };
  return (
    <div className="rp-phone" data-open={picked ? "" : undefined}>
      <div className="fm-ov-title"><h1 data-fm-focus tabIndex={-1}>{t("backstage.celular")}</h1></div>
      <div className="rp-mood">
        <Bar label={t("rp.phone.pressure")} value={phone.pressure} tone={phone.pressure > 60 ? "bad" : undefined} />
        <p>{Math.abs(points) < 0.05 ? t("backstage.naoPesa") : t("rp.phone.weighs", { value: signedPoints(points) })}</p>
      </div>
      {calling && <p className="rp-calling"><span>{t("rp.phone.calling")}</span> <a href="#solo/hub">{t("rp.shell.answer")}</a></p>}
      <div className="rp-inbox">
        <section className="rp-threads" aria-labelledby="rp-threads">
          <h2 id="rp-threads" ref={list} tabIndex={-1}>{t("rp.phone.threads")}</h2>
          {!threads.length && <p>{t("rp.phone.none")}</p>}
          <ul>
            {threads.map((x) => (
              <li key={x.name}>
                <button aria-current={x === now || undefined} data-unread={x.unread || undefined} onClick={() => open(x)}>
                  <Face name={x.name} crest={x.clubId} />
                  <b>{x.name}</b>
                  <span>{lineOf(x.items[0])}</span>
                  {x.waits && <em>{t("rp.phone.waits")}</em>}
                </button>
              </li>
            ))}
          </ul>
        </section>
        {now && (
          <section className="rp-talk" aria-labelledby="rp-talk">
            <button className="rp-back" onClick={() => { flushSync(() => pick(null)); list.current?.focus({ preventScroll: true }); }}>{t("rp.phone.back")}</button>
            <h2 id="rp-talk" ref={talk} tabIndex={-1}>{now.name}</h2>
            <ol>{now.items.slice(0, SHOWN).reverse().map((item) => <Exchange key={item.key} s={s} set={set} item={item} />)}</ol>
            {last && <div role="status"><SoloEffects rows={last.rows} points={last.points} /></div>}
          </section>
        )}
      </div>
      {phone.posts.length > 0 && (
        <section className="rp-feed" aria-labelledby="rp-feed">
          <h2 id="rp-feed">{t("rp.phone.feed")}</h2>
          <ul>
            {phone.posts.slice(0, POSTS).map((p) => (
              <li key={p.id}>
                <b>{p.handle}</b> <small>{t("rp.week.title", { n: p.week })}</small>
                <p>{td(p.body)}</p>
                <small>{t("backstage.curtidas", { likes: formatNumber(p.likes) })}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
