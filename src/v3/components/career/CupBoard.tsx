// A chave desenhada: uma coluna por rodada, o caminho do clube aceso e as vagas à espera de dono.
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import { Icon } from "../CsIcons";
import { Logo } from "../PlayerJerseyPortrait";
import { recordOf, stageName, stageSize } from "./bracket";
import { stageRecord } from "./cupLayout";
import type { Board, BoardCard, BoardEnd, BoardStage, Box, Seat } from "./cupLayout";
import { roundShort } from "./cupText";
import { fmHref } from "./fmRoutes";
import { clubOf, placeText, tagOf } from "./fmText";
import { moneyK } from "./fmWeek";
import "./cup.css";

type View = { s: F.FmCareerState; v: FmCompetitionView };

const at = ({ x, y, w }: Omit<Box, "h">, h?: number) => ({ "--x": x, "--y": y, "--w": w, ...(h !== undefined && { "--h": h }) }) as CSSProperties;

/** Fases do evento, com a campanha do clube em cada uma. */
export function StageTabs({ s, v, at: open, go }: View & { at: number; go: (i: number) => void }) {
  const { t } = useI18n();
  const move = (i: number) => {
    go(i);
    document.getElementById("cup-stage-" + i)?.focus();
  };
  return (
    <div
      className="cup-tabs"
      role="tablist"
      aria-label={t("hltv.torneios")}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        move((open + step + v.stages.length) % v.stages.length);
      }}
    >
      {v.stages.map((st, i) => {
        const run = stageRecord(st, s.userClubId);
        return (
          <button
            key={st.key}
            id={"cup-stage-" + i}
            role="tab"
            aria-selected={open === i}
            aria-controls="cup-stage"
            tabIndex={open === i ? 0 : -1}
            title={stageSize(st)}
            data-ahead={!st.nodes.length || undefined}
            onClick={() => go(i)}
          >
            {stageName(st)}
            {run && <small>{recordOf(run)}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** "2º do A": quem vai ocupar o lado quando a fase anterior acabar. */
function useSeat() {
  const { t } = useI18n();
  return ({ place, group }: Seat) => (group ? t("cup.seat.group", { place: placeText([place, place]), group }) : placeText([place, place]));
}

/** Um jogo: os dois lados, o placar e o destino do clique. */
function Match({ s, v, c, pair, big, style }: View & { c: BoardCard; pair?: boolean; big?: boolean; style?: CSSProperties }) {
  const { t } = useI18n();
  const seat = useSeat(),
    n = c.node,
    mine = n.slots.includes(s.userClubId),
    { fixture, record } = F.getDayContext(s),
    next = !record && fixture?.node?.id === n.id,
    match = n.matchId && s.matchHistory.some((m) => m.id === n.matchId) ? n.matchId : undefined,
    href = match ? fmHref("resultado", match) : next ? fmHref("pre-jogo", fixture!.key) : n.winnerId ? fmHref("torneio", v.id) : undefined,
    props = { className: pair ? "cup-duel" : "cup-game", style, "data-node": n.id, "data-mine": mine || undefined, "data-next": (mine && !n.winnerId) || undefined },
    sides = ([0, 1] as const).map((i) => {
      const id = n.slots[i],
        from = c.seats?.[i];
      return (
        <span key={i} data-won={(!!n.winnerId && id === n.winnerId) || undefined} data-lost={(!!n.winnerId && id !== n.winnerId) || undefined} data-me={id === s.userClubId || undefined}>
          {id ? <span aria-hidden="true"><Logo id={id} clubs={s.clubs} /></span> : <i />}
          {id ? <b>{big ? clubOf(s, id)?.name ?? tagOf(s, id) : tagOf(s, id)}</b> : <b data-tbd>{from ? seat(from) : <span className="fm-sr">{t("fm.bracket.tbd")}</span>}</b>}
          <em>{n.score?.[i] ?? ""}</em>
        </span>
      );
    });
  // Os outros resultados levam todos à página do evento, que já tem o link próprio no alto: o Tab não precisa parar em cada um.
  return href ? (
    <a {...props} href={href} tabIndex={mine ? undefined : -1}>
      {sides}
    </a>
  ) : (
    <div {...props}>{sides}</div>
  );
}

/** Quem fechou a fase: vagas com dono, vagas abertas e quem caiu. */
function End({ s, end, to }: { s: F.FmCareerState; end: BoardEnd; to?: string }) {
  const { t } = useI18n();
  const open = end.seats.filter((id) => !id).length;
  return (
    <section className="cup-end" data-tone={end.through ? "in" : "out"} style={at(end, end.h)}>
      <h5>
        {t(end.through ? "fm.bracket.qualified" : "fm.bracket.eliminated")} {end.through && to && <small>{to}</small>}
      </h5>
      <ul>
        {end.seats.map((id, i) => (id ? (
          <li key={id} data-seat={id} data-me={id === s.userClubId || undefined}>
            <span aria-hidden="true"><Logo id={id} clubs={s.clubs} /></span>
            <b>{tagOf(s, id)}</b>
          </li>
        ) : <li key={i} aria-hidden="true"><i /></li>))}
      </ul>
      {open > 0 && <span className="fm-sr">{t("cup.openSpots", { count: open })}</span>}
    </section>
  );
}

/** Uma chave. Na tela larga cada jogo tem o seu lugar e as linhas ligam um ao outro; na estreita, uma coluna por rodada, com encaixe. */
function Grid({ s, v, b, to }: View & { b: Board; to?: string }) {
  const { t } = useI18n();
  const rail = useRef<HTMLOListElement>(null),
    champion = v.championId ? clubOf(s, v.championId) : undefined;
  useLayoutEffect(() => {
    const el = rail.current,
      now = el?.querySelector<HTMLElement>("[data-now]");
    if (el && now) el.scrollLeft += now.getBoundingClientRect().left - el.getBoundingClientRect().left - parseFloat(getComputedStyle(el).paddingLeft);
  }, []);
  return (
    <div className="cup-grid" style={{ "--tall": b.height } as CSSProperties} data-big={b.big || undefined}>
      <svg viewBox={`0 0 100 ${b.height}`} preserveAspectRatio="none" aria-hidden="true">
        {["open", "done", "lose", "win", "mine"].flatMap((tone) =>
          b.links.filter((l) => l.tone === tone).map((l) => <path key={l.key} d={l.path} data-from={l.from} data-tone={tone} vectorEffect="non-scaling-stroke" />),
        )}
      </svg>
      <ol ref={rail}>
        {b.rounds.map((r) => (
          <li key={r.round} data-now={r.now || undefined}>
            <h4 style={at(r)}>
              {roundShort(r.round)} {!r.pools.length && <small>BO{r.bestOf}</small>}
            </h4>
            {r.cards.map((c) => <Match key={c.node.id} s={s} v={v} c={c} big={b.big} style={at(c, c.h)} />)}
            {r.pools.map((p) => {
              const vital = p.wins === 2 || p.losses === 2;
              return (
                <section key={p.wins} className="cup-camp" style={at(p, p.h)} data-tone={p.wins > p.losses ? "up" : p.wins < p.losses ? "down" : undefined} data-open={!p.cards.length || undefined}>
                  <h5>
                    {recordOf(p)} <small>{vital ? t(p.wins === p.losses ? "cup.pool.both" : p.wins > p.losses ? "cup.pool.up" : "cup.pool.down") : `BO${p.cards[0]?.node.bestOf ?? r.bestOf}`}</small>
                  </h5>
                  {p.cards.length ? p.cards.map((c) => <Match key={c.node.id} s={s} v={v} c={c} pair />) : Array.from({ length: p.games }, (_, i) => <div key={i} className="cup-duel" aria-hidden="true"><i /><i /></div>)}
                </section>
              );
            })}
          </li>
        ))}
        {b.ends.length > 0 && (
          <li className="cup-ends">
            <h4 style={at({ x: b.ends[0].x, y: 0, w: b.ends[0].w })}>{t("cup.result")}</h4>
            {b.ends.map((e) => <End key={String(e.through)} s={s} end={e} to={to} />)}
          </li>
        )}
        {b.cup && (
          <li className="cup-crown" data-mine={(!!champion && champion.id === s.userClubId) || undefined} data-open={!champion || undefined}>
            <div style={at(b.cup, b.cup.h)}>
              <Icon name="MAJOR" size={b.big ? 44 : 34} />
              <small>{t(champion ? "fm.status.champion" : "fm.bracket.title")}</small>
              <b>{champion ? champion.name : moneyK(F.clubPrizeK(v.tournament, [1, 1]))}</b>
            </div>
          </li>
        )}
      </ol>
    </div>
  );
}

/** Uma fase inteira. Com grupos, a tela estreita mostra um de cada vez. */
export function CupStage({ s, v, stage }: View & { stage: BoardStage }) {
  const { t } = useI18n();
  const seat = useSeat(),
    { boards } = stage,
    [open, show] = useState(boards[0].key),
    next = v.stages[stage.stage + 1],
    to = next && stageName(next);
  if (boards.length === 1) return <Grid s={s} v={v} b={boards[0]} to={to} />;
  return (
    <>
      <div className="cup-pick" role="group" aria-label={t("cup.stage.groups")}>
        {[...boards].sort((a, b) => a.key.localeCompare(b.key)).map((b) => (
          <button key={b.key} type="button" aria-pressed={b.key === open} onClick={() => show(b.key)}>
            {t("cup.group", { group: b.group! })}
          </button>
        ))}
      </div>
      <div className="cup-pair-up">
        {boards.map((b) => (
          <section key={b.key} data-shut={b.key !== open || undefined}>
            <div className="cup-group">
              <h3>{t("cup.group", { group: b.group! })}</h3>
              <span>{to}</span>
              <ol>
                {b.spots.map((id, i) => (
                  <li key={i} data-seat={id ?? undefined} data-me={id === s.userClubId || undefined}>
                    <small>{placeText([i + 1, i + 1])}</small>
                    {id ? <><span aria-hidden="true"><Logo id={id} clubs={s.clubs} /></span><b>{tagOf(s, id)}</b></> : <><i /><span className="fm-sr">{seat({ place: i + 1, group: b.group })}: {t("fm.bracket.tbd")}</span></>}
                  </li>
                ))}
              </ol>
            </div>
            <Grid s={s} v={v} b={b} />
          </section>
        ))}
      </div>
    </>
  );
}
