// O celular da Carreira: ligação tocando, conversa em balões, lista de conversas e a rede com comentários. Só baixa quando a Carreira abre.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as F from "../../engine/career/fmCareer";
import type { PhoneCall, StoryFacts, StoryFx } from "../../engine/career/fmCareer";
import { wordsNow } from "../../engine/career/phone/phone";
import type { PhoneWord } from "../../engine/career/phone/types";
import { formatMoneyK, formatNumber, td, useI18n } from "../../i18n";
import { fillPhone, phoneLine, usePhoneText } from "../../i18n/phone";
import type { PhoneText } from "../../i18n/phone";
import { Chat } from "../BackstageOverlays";
import { Icon } from "../CsIcons";
import { fmHref } from "../career/fmRoutes";
import { mapName } from "../career/fmWeek";
import { pageName } from "../career/pageName";
import type { PortalLife } from "../portal/worlds";
import { partnerLogo } from "../../data/partners";
import { playerPhoto, staffPhoto } from "../../data/playerPhotos";
import { getClubById } from "../../data/realTeams";
import "../marks.css";
import "./phone.css";

type Career = { s: F.FmCareerState; set: (s: F.FmCareerState) => void };
type Post = PortalLife["immersion"]["phone"]["posts"][number];
const TONES = ["PAZ", "IRONIA", "XINGA"] as const;

/** Fala do catálogo com os fatos do save. */
function useSay(s: F.FmCareerState) {
  const { locale } = useI18n(),
    us = F.getUserClub(s).name;
  return (text: string, f: StoryFacts = {}, more: Record<string, string | number> = {}) =>
    fillPhone(locale, text, { ...f, us, them: f.rival, event: td(f.event), map: f.map && mapName(f.map), cash: f.cashK === undefined ? undefined : formatMoneyK(f.cashK), pay: f.payK === undefined ? undefined : formatMoneyK(f.payK),
      pledge: f.pledge && td(F.PROMISE_CATALOG[f.pledge].label), ...more });
}
type Say = ReturnType<typeof useSay>;

const weekOf = (absWeek: number) => ((absWeek - 1) % 26) + 1;
/** O fato que fez a pessoa ligar. Ligação de save antigo, sem o fato guardado, fica sem a linha. */
function whyOf(T: PhoneText, say: Say, call: PhoneCall): string | null {
  if (call.back) return call.script.endsWith("_cumpriu") ? T.ui.whyKept : T.ui.whyBroke;
  if (call.end !== undefined || /_[ab]$/.test(call.script)) return T.ui.whyArc;
  const line = (T.why as Record<string, string>)[call.script],
    said = line && say(line, call.facts);
  return said && !/\{\w+\}/.test(said) ? said : null;
}
/** A condição que o jogo vai conferir. */
const termOf = (T: PhoneText, say: Say, w: PhoneWord) =>
  say(T.word[w.pledge ? (w.pledge as "FOLGA") : w.kind === "META" || w.kind === "VITORIAS" ? (w.n === 1 ? "META1" : "META") : (w.kind as "DUELO")], w.facts, { n: w.n ?? 0, ...(w.kind === "CAIXA" && { cash: formatMoneyK(w.n ?? 0) }) });
/** Onde a conta desta pessoa aparece no jogo. */
const SEEN: Partial<Record<PhoneCall["who"], string>> = { PRES: "diretoria", PATRO: "diretoria", JOG: "vestiario", AGENTE: "elenco", JORN: "hltv", TORC: "hltv", RIV: "hltv" };
function SeeIn({ s, T, say, who, onGo }: { s: F.FmCareerState; T: PhoneText; say: Say; who: PhoneCall["who"]; onGo?: () => void }) {
  const page = SEEN[who];
  return page ? <a className="dial-see" href={fmHref(page)} onClick={onGo}>{say(T.ui.seeIn, {}, { place: pageName(s, fmHref(page)) })}</a> : null;
}
/** Os dois finais de um combinado, antes de escolher e enquanto ele corre. */
const Ends = ({ T, w }: { T: PhoneText; w: PhoneWord }) => (
  <>
    <span className="pact-end">{T.ui.kept} <Fx T={T} fx={w.win} facts={w.facts} none /></span>
    <span className="pact-end">{T.ui.broke} <Fx T={T} fx={w.lose} facts={w.facts} none /></span>
  </>
);

function Fx({ T, fx, facts, next, risk, breaks, none }: { T: PhoneText; fx: StoryFx; facts?: StoryFacts; next?: boolean; risk?: number; breaks?: boolean; none?: boolean }) {
  const { locale } = useI18n(),
    nick = facts?.nick ?? "",
    rows: [string, number | undefined, number][] = [
      [fillPhone(locale, T.ui.moraleOf, { nick }), fx.one, 1], [fillPhone(locale, T.ui.bond, { nick }), fx.bond, 1], [T.ui.morale, fx.morale, 1], [T.ui.pressure, fx.pressure, -1], [T.ui.hype, fx.hype, 1],
      [T.ui.fans, fx.fans, 1], [T.ui.board, fx.board, 1], [T.ui.money, fx.moneyK, 1], [T.ui.rivalry, fx.rivalry, 0],
    ],
    tags = rows.filter(([, by]) => by);
  return (
    <span className="fm-effects">
      {tags.map(([label, by, good]) => (
        <span key={label} data-tone={good ? (by! * good > 0 ? "up" : "down") : "flat"}>
          {label} {by! > 0 ? "+" : "−"}{label === T.ui.money ? formatMoneyK(Math.abs(by!)) : Math.abs(by!)}
        </span>
      ))}
      {!!fx.field && <span data-tone={fx.field > 0 ? "up" : "down"}>{T.ui.field} {fx.field > 0 ? "+" : "−"}{formatNumber(Math.abs(fx.field))} pp</span>}
      {breaks && <span data-tone="down">{T.ui.breaks}</span>}
      {!!risk && <span data-tone="down">{fillPhone(locale, T.ui.risk, { pct: risk })}</span>}
      {next && <span data-tone="flat">{T.ui.next}</span>}
      {none && !tags.length && !fx.field && !breaks && !risk && !next && T.ui.nothing}
    </span>
  );
}

const callerOf = (T: PhoneText, say: Say, call: PhoneCall) => (call.name ? td(call.name) : say(T.ui.rivalCoach, call.facts));
const initials = (name: string) => name.replace(/[@("“]/g, "").split(/\s+/).slice(0, 2).map((x) => [...x][0] ?? "").join("");
const openerOf = (T: PhoneText, say: Say, call: PhoneCall) => (call.end !== undefined ? say(T.e[call.script as "lan"][call.end], call.facts) : say(T.s[call.script][call.v], call.facts));

/** Quem liga: a marca, o jogador, o técnico rival. Sem retrato, as iniciais. */
function Face({ call, name }: { call: PhoneCall; name: string }) {
  const { nick, rivalId } = call.facts,
    brand = call.who === "PATRO" ? partnerLogo(call.name) : undefined,
    person = call.who === "JOG" || call.who === "EX" ? nick && playerPhoto(nick) : call.who === "RIV" ? staffPhoto(getClubById(rivalId ?? "")?.coach) : undefined,
    src = brand ?? person;
  return <span className="dial-face" data-face={person ? "person" : undefined} aria-hidden="true">{src ? <img alt="" src={src} /> : initials(name)}</span>;
}

/** Segundos no ar, como em qualquer ligação. */
function Clock() {
  const [n, tick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="dial-clock" aria-hidden="true">{String(Math.floor(n / 60)).padStart(2, "0")}:{String(n % 60).padStart(2, "0")}</span>;
}

/** Uma ligação, do toque ao fim. `later`: o celular subiu sozinho, e dá para deixar para depois. */
export function CallScreen({ s, set, T, call, later }: Career & { T: PhoneText; call: PhoneCall; later?: () => void }) {
  const say = useSay(s),
    name = callerOf(T, say, call),
    lines = T.s[call.script] as readonly string[],
    end = useRef<HTMLDivElement>(null),
    steps = call.path.length;
  useEffect(() => {
    if (steps) end.current?.scrollIntoView({ block: "nearest" });
  }, [steps]);
  const why = whyOf(T, say, call),
    stake = say(T.stake[call.who], call.facts),
    choices = F.callChoices(s, call.id),
    given = F.storyOf(s).words?.find((w) => w.id === call.id);
  const facts = why && (
    <dl className="dial-why">
      <div><dt>{T.ui.why}</dt><dd>{why}</dd></div>
      {(call.status === "TOCANDO" || choices.length > 0) && !/\{\w+\}/.test(stake) && <div><dt>{T.ui.stake}</dt><dd>{stake}</dd></div>}
    </dl>
  );
  const head = (
    <div className="dial-head">
      <Face call={call} name={name} />
      <h3 tabIndex={-1} data-fm-focus>{name}</h3>
      <small>{T.ui[call.who]}</small>
    </div>
  );
  if (call.status === "TOCANDO")
    return (
      <div className="dial" data-ringing>
        <p className="dial-state">{call.again !== undefined ? T.ui.again : T.ui.incoming}</p>
        {head}
        {facts}
        <p className="dial-cost">{T.ui.ifMissed} <Fx T={T} fx={F.missCost(s, call)} facts={call.facts} none /></p>
        <div className="dial-keys">
          <button className="dial-no" onClick={() => set(F.declineCall(s, call.id))}><Icon name="Fechar" size={22} />{T.ui.decline}</button>
          <button className="dial-yes action" onClick={() => set(F.answerCall(s, call.id))}><Icon name="Celular" size={22} />{T.ui.answer}</button>
        </div>
        {later && <button className="dial-later" onClick={later}>{T.ui.later}</button>}
      </div>
    );
  const lost = call.status === "PERDIDA" || call.status === "RECUSADA";
  return (
    <div className="dial">
      {head}
      {call.status === "ABERTA" && call.wrote === undefined && <p className="dial-state"><Clock /></p>}
      {call.cost && <p className="dial-cost">{T.ui.missed} <Fx T={T} fx={call.cost} facts={call.facts} none /></p>}
      {!lost && facts}
      {!lost && (
        <div className="dial-talk" role="log">
          {call.back && (
            <div className="dial-turn">
              <small className="dial-said">{say(T.ui.said, {}, { week: call.back.week })}</small>
              <p className="bubble mineSide" data-old>{say(T.s[call.back.script][F.lineAt(call.back.choice).mine], call.facts)}</p>
              <span className="dial-moved"><Fx T={T} fx={call.back.moved} facts={call.facts} /></span>
            </div>
          )}
          {call.wrote !== undefined ? <p className="bubble">{T.wrote[call.wrote]}</p> : call.again !== undefined && call.again >= 0 && <p className="bubble">{T.back[call.again]}</p>}
          <p className="bubble">{openerOf(T, say, call)}</p>
          {call.path.map((choice, i) => {
            const at = F.lineAt(choice);
            return (
              <div key={choice} className="dial-turn">
                <p className="bubble mineSide">{say(lines[at.mine], call.facts)}</p>
                <span className="dial-moved"><Fx T={T} fx={call.moved[i] ?? {}} facts={call.facts} none /></span>
                <p className="bubble">{say(lines[at.theirs], call.facts)}</p>
                {given?.choice === choice && <p className="dial-pact"><b>{T.ui[given.status]}</b> {termOf(T, say, given)}, {say(T.ui.until, {}, { week: weekOf(given.until) })}</p>}
              </div>
            );
          })}
          {call.end !== undefined && <span className="dial-turn"><Fx T={T} fx={call.moved[0] ?? {}} facts={call.facts} /></span>}
          <div ref={end} />
        </div>
      )}
      {choices.length > 0 ? (
        <div className="choices">
          {choices.map((c) => (
            <button key={c.choice} onClick={() => set(F.replyCall(s, call.id, c.choice))}>
              {say(lines[F.lineAt(c.choice).mine], call.facts)}
              <Fx T={T} fx={c.fx} facts={call.facts} next={c.next} none={!c.word} />
              {c.word && (
                <span className="pact">
                  <span><b>{T.ui.pact}</b> {termOf(T, say, c.word)}, {say(T.ui.until, {}, { week: weekOf(c.word.until) })}</span>
                  <Ends T={T} w={c.word} />
                </span>
              )}
            </button>
          ))}
        </div>
      ) : (
        <>
          {!lost && steps > 0 && <SeeIn s={s} T={T} say={say} who={call.who} onGo={later} />}
          <p className="dial-state">{call.status === "VENCIDA" ? T.ui.noAnswer : call.end !== undefined ? T.ui.end : lost ? T.ui.missed : call.wrote === undefined ? T.ui.ended : null}</p>
        </>
      )}
    </div>
  );
}

/** Uma postagem com os comentários dela. `focus`: já abre as respostas do primeiro que espera. */
export function PostThread({ s, set, T, post, focus }: Career & { T: PhoneText; post: Post; focus?: boolean }) {
  const { t, locale } = useI18n(),
    say = useSay(s),
    story = F.storyOf(s),
    thread = story.threads.find((x) => x.post === post.id),
    waits = thread?.comments.findIndex((_, i) => F.netChoices(s, post.id, i)) ?? -1,
    [picked, pick] = useState<number | null>(focus && waits >= 0 ? waits : null);
  return (
    <article className="net-post">
      <span className="avatar" aria-hidden="true">{post.handle.replace("@", "").slice(0, 2)}</span>
      <b>{post.handle}</b>{" "}
      <small> {t("backstage.semana2", { kind: td(post.kind), week: post.week })}</small>
      <p>{td(post.body)}</p>
      <div className="reactions">
        <span>{t("backstage.curtidas", { likes: formatNumber(post.likes) })}</span>
        <span>{t("backstage.reposts", { reposts: formatNumber(post.reposts) })}</span>
        {thread && <span>{fillPhone(locale, T.ui.comments, { n: thread.comments.length + (thread.pile?.length ?? 0) })}</span>}
      </div>
      {thread && (
        <ol className="net">
          {thread.comments.map((c, i) => {
            const who = F.HANDLES[c.by],
              side = F.commentSide(c),
              person = story.people[c.by],
              turned = c.k === "m.fan" ? T.ui.turnedF : c.k === "m.hate" ? T.ui.turnedH : c.k === "m.print" ? T.ui.keeps : side === "R" ? T.ui.R : side === "F" ? T.ui.F : T.ui.H,
              open = F.netChoices(s, post.id, i);
            return (
              <li key={i} data-side={side}>
                <span className="net-face" aria-hidden="true">{who.slice(1, 3)}</span>
                <b>{who}</b> <small>{turned}{person && person.n > 0 && ` · ${fillPhone(locale, T.ui.known, { n: person.n })}`}</small>
                <p>{say(phoneLine(T, c.k, c.i), thread.facts, { week: person?.print ? ((person.print - 1) % 26) + 1 : s.week })}</p>
                {open && picked !== i && <button className="net-open" aria-expanded={false} onClick={() => pick(i)}>{fillPhone(locale, T.ui.replyTo, { who })}</button>}
                {open && picked === i && (
                  <div className="choices" role="group" aria-label={fillPhone(locale, T.ui.replyTo, { who })}>
                    {open.map((o) => (
                      <button key={o.tone} data-tone-of={o.tone} onClick={() => { pick(null); set(F.replyNet(s, post.id, i, o.tone)); }}>
                        <small>{T.ui[o.tone]}</small>
                        {phoneLine(T, `a.${o.tone}_${side === "F" ? "F" : "H"}`, o.line)}
                        <Fx T={T} fx={o.fx} facts={thread.facts} risk={o.riskPct} breaks={o.breaks} none />
                      </button>
                    ))}
                    <small className="net-ignore">{T.ui.ignore}</small>
                  </div>
                )}
                {c.a && c.o && (
                  <div className="net-answer">
                    <p><b>{T.ui.you}</b> {phoneLine(T, `a.${c.a}_${side === "F" ? "F" : "H"}`, c.o[TONES.indexOf(c.a)])}</p>
                    {c.back && <p><b>{who}</b> {phoneLine(T, ...c.back)}</p>}
                    <span className="fm-effects">
                      {c.got === "PRINT" ? <span data-tone="down">{T.ui.printed}</span> : c.a === "XINGA" && (c.got === "BEM" ? <span data-tone="up">{T.ui.loved}</span> : !c.back && <span data-tone="flat">{T.ui.flat}</span>)}
                    </span>
                    <Fx T={T} fx={c.moved ?? {}} facts={thread.facts} />
                  </div>
                )}
              </li>
            );
          })}
          {thread.pile?.map(([by, line], i) => (
            <li key={`p${i}`} data-pile>
              <span className="net-face" aria-hidden="true">{F.HANDLES[by].slice(1, 3)}</span>
              <b>{F.HANDLES[by]}</b>
              <p>{T.pile[line]}</p>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

/** A moldura do aparelho. */
export const Device = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="phone story-phone" aria-label={label}>
    <div className="phoneTop" aria-hidden="true"><span>RTM</span><span />5G</div>
    {children}
  </section>
);

/** O que ficou combinado, com quem, até quando e como está. */
function Pacts({ s, T }: { s: F.FmCareerState; T: PhoneText }) {
  const say = useSay(s);
  return (
    <ul className="phone-pacts">
      {wordsNow(s).map(({ word: w, now }) => {
        const open = now.status === "ABERTA",
          count = open && now.got !== undefined && (w.kind === "CAIXA" ? formatMoneyK(now.got) : w.n && w.n > 1 ? say(T.ui.got, {}, { got: Math.min(now.got, w.n), n: w.n }) : null);
        return (
          <li key={w.id} data-status={now.status}>
            <b>{termOf(T, say, w)}</b>
            <span className="pact-mark" data-status={now.status}>{T.ui[now.status]}</span>
            <small>{w.name ? td(w.name) : say(T.ui.rivalCoach, w.facts)} · {say(T.ui.until, {}, { week: weekOf(now.until) })}{count && ` · ${count}`}</small>
            {open ? <Ends T={T} w={w} /> : <Fx T={T} fx={w.moved ?? {}} facts={w.facts} />}
            <SeeIn s={s} T={T} say={say} who={w.who} />
          </li>
        );
      })}
    </ul>
  );
}

interface Row { id: string; name: string; role: string; line: string; day: number; waits: boolean; call?: PhoneCall }

export default function StoryPhone({ life, s, set, focusId }: Career & { life: PortalLife; focusId?: string }) {
  const { t, locale } = useI18n(),
    T = usePhoneText(),
    say = useSay(s),
    phone = s.immersion.phone,
    story = F.storyOf(s),
    [tab, turn] = useState<"chats" | "calls" | "pacts">(focusId?.startsWith("c") ? "calls" : "chats"),
    [picked, open] = useState<string | null>(focusId && !focusId.startsWith("x-") ? focusId : null);
  const rows = useMemo((): Record<"chats" | "calls", Row[]> => {
    if (!T) return { chats: [], calls: [] };
    const calls = story.calls.map((c): Row => ({
      id: `c${c.id}`, name: callerOf(T, say, c), role: T.ui[c.who], day: c.day, waits: c.status === "TOCANDO" || c.status === "ABERTA" || c.status === "ESCRITA", call: c,
      line: c.status === "TOCANDO" ? T.ui.incoming : c.status === "PERDIDA" ? T.ui.missed : c.status === "VENCIDA" ? T.ui.noAnswer : openerOf(T, say, c),
    }));
    // O que chegou escrito mora nas conversas; o que foi falado, nas ligações.
    const written = (r: Row) => r.call!.wrote !== undefined || r.call!.end !== undefined || r.call!.status === "ESCRITA";
    const mail = phone.messages.map((m): Row => ({ id: m.id, name: td(m.senderName), role: "", line: td(m.body), day: ((m.season - 1) * 26 + m.week - 1) * 7, waits: !m.read }));
    return { calls: calls.filter((r) => !written(r)), chats: [...calls.filter(written), ...mail].sort((a, b) => Number(b.waits) - Number(a.waits) || b.day - a.day) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `say` nasce a cada desenho; o que muda o texto é o save e o idioma
  }, [T, story, phone.messages, locale]);
  if (!T) return <div className="story-wait" aria-busy="true" />;
  const call = picked?.startsWith("c") ? story.calls.find((c) => `c${c.id}` === picked) : undefined,
    message = phone.messages.find((m) => m.id === picked),
    words = story.words ?? [],
    list = tab === "pacts" ? [] : rows[tab];
  return (
    <div className="split backstage">
      <Device label={t("backstage.mensagens")}>
        {call || message ? (
          <>
            <button className="phone-back" onClick={() => open(null)}><Icon name="Voltar" size={18} />{T.ui.back2}</button>
            {call ? <CallScreen s={s} set={set} T={T} call={call} /> : <Chat life={life} chat={message!} onAct={open} />}
          </>
        ) : (
          <>
            <div className="phone-tabs">
              {(["chats", "calls"] as const).map((x) => (
                <button key={x} aria-pressed={tab === x} className={tab === x ? "on" : ""} onClick={() => turn(x)}>
                  {T.ui[x]}{rows[x].some((r) => r.waits) && <span className="fm-count">{rows[x].filter((r) => r.waits).length}</span>}
                </button>
              ))}
              {words.length > 0 && <button aria-pressed={tab === "pacts"} className={tab === "pacts" ? "on" : ""} onClick={() => turn("pacts")}>{T.ui.agreed}</button>}
            </div>
            {tab === "pacts" ? <Pacts s={s} T={T} /> : <ul className="phone-list">
              {list.map((r) => (
                <li key={r.id}>
                  <button data-waits={r.waits || undefined} onClick={() => { open(r.id); if (!r.call && r.waits) life.readPhone(r.id); }}>
                    <span className="net-face" aria-hidden="true">{initials(r.name)}</span>
                    <b>{r.name}</b>
                    <small>{fillPhone(locale, T.ui.week, { week: (Math.floor(r.day / 7) % 26) + 1 })}</small>
                    <span className="phone-line">{r.line}</span>
                  </button>
                </li>
              ))}
              {!list.length && <li className="phone-none">{tab === "calls" ? T.ui.noCalls : T.ui.list}</li>}
            </ul>}
            <label className="phone-quiet">
              <input type="checkbox" checked={!!story.quiet} onChange={(e) => set(F.setQuiet(s, e.target.checked))} />
              <span><b>{T.ui.quiet}</b><small>{T.ui.quietNote}</small></span>
            </label>
          </>
        )}
      </Device>
      <section className="feed" aria-label={t("backstage.feedX")}>
        <h2>{t("backstage.feedX")} <small>{t("backstage.paraVoce")}</small></h2>
        {phone.posts.map((p) => <PostThread key={p.id} s={s} set={set} T={T} post={p} focus={p.id === focusId} />)}
      </section>
    </div>
  );
}
