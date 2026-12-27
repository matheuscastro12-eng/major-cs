// Antes de sentar: criar a sala, ou aceitar o convite. Nos dois casos, apelido e clube.
import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { REAL_CLUBS } from "../../data/realTeams";
import { Logo } from "../PlayerJerseyPortrait";
import { CODE } from "./address";
import { call } from "./roomClient";
import type { Failure } from "./roomClient";
import { failText, useRoomText } from "./roomText";

interface Peek { host: string; full: boolean; taken: string[] }
const CLUBS = [...REAL_CLUBS].sort((a, b) => a.vrsRank - b.vrsRank);

export default function RoomEntry({ code, nick: known, enter, open, tools }: { code: string; nick: string; enter: (code: string, token: string) => void; open: (code: string) => void; tools: ReactNode }) {
  const t = useRoomText();
  const [peek, setPeek] = useState<Peek | null>(null),
    [failure, fail] = useState<Failure | null>(null),
    [nick, setNick] = useState(known.slice(0, 16)),
    [clubId, pick] = useState(""),
    [query, search] = useState(""),
    [typed, type] = useState(""),
    [busy, work] = useState(false);
  useEffect(() => {
    if (!code) return;
    let stopped = false;
    void call<Peek>({ action: "espiar", code }).then((out) => { if (stopped) return; if ("ok" in out) setPeek(out.ok); else fail(out.fail); });
    return () => { stopped = true; };
  }, [code]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CLUBS.filter((c) => !q || c.name.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q));
  }, [query]);
  const chosen = CLUBS.find((c) => c.id === clubId), taken = peek?.taken ?? [];
  const lost = !!code && (peek?.full || failure?.error === "SALA_NAO_EXISTE");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!clubId || busy) return;
    work(true);
    fail(null);
    const out = await call<{ code: string; token: string }>({ action: code ? "entrar" : "criar", nick, clubId, ...(code && { code }) });
    work(false);
    if ("ok" in out) return enter(out.ok.code, out.ok.token);
    fail(out.fail);
    if (out.fail.error === "CLUBE_OCUPADO") pick("");
  }

  if (lost) return (
    <>
      <div className="sala-bar"><b>{t.room} {code}</b>{tools}</div>
      <main className="sala-body sala-alone"><h1>{peek?.full ? t.errors.SALA_CHEIA : t.gone.SALA_NAO_EXISTE}</h1><p>{t.gone.ASSENTO}</p><a className="fm-cta" href="/online?sala=nova">{t.entry.create}</a></main>
    </>
  );
  return (
    <form className="sala-entry" onSubmit={submit}>
      <div className="sala-bar"><b>{code ? `${t.room} ${code}` : t.entry.createTitle}</b>{tools}</div>
      <main className="sala-body">
        <div className="sala-entry-head">
          <div>
            <h1>{code && peek ? t.entry.joinTitle(peek.host) : t.entry.createTitle}</h1>
            <p>{code ? t.entry.joinLead : t.entry.createLead}</p>
          </div>
          <label className="sala-field">
            <span>{t.entry.nick}</span>
            <input value={nick} onChange={(e) => setNick(e.target.value)} minLength={3} maxLength={16} required autoComplete="nickname" aria-describedby="sala-nick" />
            <small id="sala-nick">{t.entry.nickHint}</small>
          </label>
        </div>
        {!code && (
          <div className="sala-code">
            <label className="sala-field"><span>{t.entry.codeLabel}</span><input value={typed} onChange={(e) => type(e.target.value.toUpperCase().slice(0, 6))} autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
            <button type="button" className="fm-choice" disabled={!CODE.test(typed)} onClick={() => open(typed)}>{t.entry.codeGo}</button>
          </div>
        )}
        <div className="sala-row-head">
          <h2>{t.entry.club}</h2>
          <input type="search" value={query} onChange={(e) => search(e.target.value)} placeholder={t.entry.search} aria-label={t.entry.search} />
        </div>
        <ul className="sala-clubs">
          {shown.map((c) => {
            const off = taken.includes(c.id);
            return (
              <li key={c.id}>
                <button type="button" aria-pressed={c.id === clubId} disabled={off} onClick={() => pick(c.id)}>
                  <small>{c.vrsRank}</small><span className="sala-crest"><Logo id={c.id} /></span><b>{c.name}</b>{off && <em>{t.entry.taken}</em>}
                </button>
              </li>
            );
          })}
          {!shown.length && <li className="sala-empty">{t.entry.none}</li>}
        </ul>
      </main>
      <div className="sala-foot">
        <p role={failure ? "alert" : undefined} data-tone={failure ? "bad" : undefined}>{failure ? failText(t, failure) : chosen ? chosen.name : t.entry.pick}</p>
        <button className="fm-cta" disabled={!clubId || busy}>{code ? t.entry.join : t.entry.create}</button>
      </div>
    </form>
  );
}
