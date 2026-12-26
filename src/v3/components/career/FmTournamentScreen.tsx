import { useMemo, useRef, useState } from "react";
import { td, useI18n } from "../../i18n";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView, FmStageView } from "../../engine/career/fmCareer";
import type { FmNode } from "../../engine/career/types";
import { SEASON_CALENDAR, VENUE_THEMES } from "../../data/tournaments";
import { Icon } from "../CsIcons";
import ClubLink from "../ClubLink";
import { Logo } from "../PlayerJerseyPortrait";
import { bracketLayout, CARD, recordOf, roundName, stageName, stageSize, swissPools } from "./bracket";
import type { SwissPool } from "./bracket";
import { roundShort } from "./cupText";
import EventPath from "./EventPath";
import { cupStepHref, fmHref } from "./fmRoutes";
import { clubOf, placeText, stakes, tagOf } from "./fmText";
import { moneyK } from "./fmWeek";
import SpotNote from "./SpotNote";
import { campaignSpotLines, entryLines } from "./spotText";
import { statusText } from "./statusText";
import { useWidth } from "./useCompact";
import { EventMark } from "../Marks";
import { eventLogo } from "../../data/partners";

type View = { s: F.FmCareerState; v: FmCompetitionView };

/** Página de um torneio: a campanha do clube, cada fase com todos os resultados, a premiação e quem já ganhou. */
export default function FmTournamentScreen({ s, id }: { s: F.FmCareerState; id: string }) {
  const { t } = useI18n();
  const v = F.getCompetitionView(s, id);
  if (!v)
    return (
      <div className="fm-tournament">
        <h1>{t("hltv.torneios")}</h1>
        <p role="status">
          {t("fm.advance.unavailable")} <a href="#carreira/calendario">{t("fm.record.calendar")}</a>
        </p>
      </div>
    );
  const e = v.tournament,
    venue = VENUE_THEMES[e.venue],
    week = SEASON_CALENDAR.find((w) => w.tournaments.some((x) => x.id === e.id))?.week,
    // Evento que ainda vai abrir: o clube não ficou de fora de nada.
    ahead = v.status === "ABSENT" && v.season === s.season && !!week && week > s.week,
    champion = v.championId ? clubOf(s, v.championId) : undefined;
  return (
    <div className="fm-tournament">
      <div className="fm-page-head">
        {eventLogo(v.name) ? <EventMark name={v.name} /> : <Icon name="MAJOR" size={28} />}
        <h1 tabIndex={-1} data-fm-focus>
          {td(v.name)}
        </h1>
        <small>
          {week ? t("fm.stamp.week", { season: v.season, week }) : t("fm.stamp.season", { season: v.season })} · {e.lan ? `${td(venue.arena)}, ${td(venue.city)}` : t("landing.online")}
        </small>
        {!ahead && (
          <b className="fm-status-word" data-status={v.status}>
            {statusText(v.status)}
            {v.place && v.place[1] > 2 && ` · ${placeText(v.place)}`}
          </b>
        )}
      </div>
      <p className="fm-rule">{t(`cup.format.${v.formatId}`)}</p>
      {ahead && entryLines(s, e, week!).map((x) => <p key={x} className="fm-spot">{x}</p>)}
      <SpotNote lines={campaignSpotLines(s, v.id)} />
      <EventPath key={v.focusId} s={s} v={v} />
      {v.hasBracket && F.cupRunOf(s, v.id)?.done && <p className="fm-actions"><a className="fm-outline" href={cupStepHref(v.id, "jogadores")}>{t("balanco.verNumeros")}</a></p>}
      {v.status === "UPCOMING" && (
        <div className="cup-now">
          <p>{stakes(s)}</p>
          <a className="fm-outline" href={fmHref("pre-jogo", F.getDayContext(s).fixture?.key ?? "")}>
            {t("fm.match.preview")}
          </a>
        </div>
      )}
      <div className="cup-body">
        <div>
          {v.hasBracket ? <Stages key={v.id} s={s} v={v} /> : <Closed s={s} v={v} ahead={ahead} />}
        </div>
        <aside>
          <section className="cup-champion" data-mine={v.championId === s.userClubId || undefined} data-open={!champion || undefined}>
            <Icon name="MAJOR" size={34} />
            {champion && <Logo id={champion.id} clubs={s.clubs} />}
            <span>
              <small>{t("fm.status.champion")}</small>
              <b>{champion ? <ClubLink id={champion.id} clubs={s.clubs} row>{champion.name}</ClubLink> : t("fm.bracket.tbd")}</b>
            </span>
          </section>
          <Placings s={s} v={v} />
          <PastWinners s={s} v={v} />
        </aside>
      </div>
    </div>
  );
}

/** Prêmio de cada bloco de colocação, com quem já parou nele. */
function Placings({ s, v }: View) {
  const { t } = useI18n();
  return (
    <section>
      <h2>{t("cup.prizes")}</h2>
      <p className="cup-pool">
        <b>{moneyK(v.tournament.prizePoolK)}</b> {t("cup.pool")}
      </p>
      <p className="fm-rule">{t(v.tournament.kind === "MAJOR" ? "cup.clubAll" : "cup.clubShare", { pct: F.CLUB_PRIZE_SHARE * 100 })}</p>
      <ol className="cup-placings">
        {v.placings.map(({ place, clubIds }) => (
          <li key={place[0]} data-mine={clubIds.includes(s.userClubId) || undefined}>
            <b>{placeText(place)}</b>
            <span>{F.clubPrizeK(v.tournament, place) ? moneyK(F.clubPrizeK(v.tournament, place)) : "—"}</span>
            <span className="cup-crests">
              {clubIds.map((id) => (
                <span key={id} title={clubOf(s, id)?.name}>
                  <ClubLink id={id} clubs={s.clubs} crest><Logo id={id} clubs={s.clubs} /></ClubLink>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Quem levou o mesmo evento nas temporadas anteriores, e até onde o clube foi. */
function PastWinners({ s, v }: View) {
  const { t } = useI18n();
  const key = v.id.slice(v.id.indexOf("-") + 1),
    past = (s.honours ?? []).filter((h) => h.season < v.season && h.id.slice(h.id.indexOf("-") + 1) === key);
  if (!past.length) return null;
  return (
    <section>
      <h2>{t("cup.past")}</h2>
      <ul className="cup-past">
        {past.map((h) => (
          <li key={h.id} data-mine={h.championId === s.userClubId || undefined}>
            <a href={fmHref("torneio", h.id)}>{t("fm.stamp.season", { season: h.season })}</a>
            <Logo id={h.championId} clubs={s.clubs} />
            <b><ClubLink id={h.championId} clubs={s.clubs}>{tagOf(s, h.championId)}</ClubLink></b>
            <small>{h.place ? t("cup.yourPlace", { place: placeText(h.place) }) : t("fm.status.absent")}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Edição sem chave guardada: o formato no papel e, antes do corte do Major, quem entraria hoje. */
function Closed({ s, v, ahead }: View & { ahead: boolean }) {
  const { t } = useI18n();
  const invited = ahead && v.cycle ? (s.majorInvites?.cycle === v.cycle ? s.majorInvites.clubIds : F.majorInvites(s)) : [],
    me = F.getUserClub(s),
    rank = [...s.clubs].sort((a, b) => a.vrsRank - b.vrsRank),
    cut = rank.find((c) => c.id === invited.at(-1)),
    out = invited.length > 0 && !invited.includes(me.id);
  return (
    <>
      <ol className="cup-plan">
        {v.stages.map((st) => (
          <li key={st.key}>
            <b>{stageName(st)}</b>
            <small>{stageSize(st)}</small>
          </li>
        ))}
      </ol>
      {!ahead && <p className="fm-rule">{t(v.matches.length ? "cup.noBracket" : "fm.bracket.absent")}</p>}
      {invited.length > 0 && (
        <section>
          <h2>{t(s.majorInvites?.cycle === v.cycle ? "cup.invited" : "cup.ifToday")}</h2>
          {out && cut && <p className="fm-rule">{t("cup.missing", { rank: me.vrsRank, points: Math.max(1, Math.ceil(cut.vrsPoints - me.vrsPoints + 1)) })}</p>}
          <ol className="fm-field cup-invited">
            {rank.filter((c) => invited.includes(c.id)).map((c) => (
              <li key={c.id} data-mine={c.id === me.id || undefined}>
                <small>{c.vrsRank}</small>
                <Logo id={c.id} clubs={s.clubs} /> <b><ClubLink id={c.id} clubs={s.clubs} row>{c.tag}</ClubLink></b>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

function Stages({ s, v }: View) {
  const { t } = useI18n();
  const [at, show] = useState(v.stage),
    st = v.stages[at],
    go = (i: number) => {
      show(i);
      document.getElementById("cup-tab-" + i)?.focus();
    };
  return (
    <>
      <div
        className="cup-stages"
        role="tablist"
        aria-label={t("hltv.torneios")}
        onKeyDown={(e) => {
          const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!move) return;
          e.preventDefault();
          go((at + move + v.stages.length) % v.stages.length);
        }}
      >
        {v.stages.map((x, i) => (
          <button
            key={x.key}
            id={"cup-tab-" + i}
            role="tab"
            aria-selected={at === i}
            aria-controls="cup-panel"
            tabIndex={at === i ? 0 : -1}
            data-state={x.done ? "done" : x.nodes.length ? "live" : "ahead"}
            data-mine={x.teams.includes(s.userClubId) || undefined}
            onClick={() => show(i)}
          >
            <b>{stageName(x)}</b>
            <small>{stageSize(x)}</small>
          </button>
        ))}
      </div>
      <div id="cup-panel" role="tabpanel" aria-labelledby={"cup-tab-" + at}>
        {!st.nodes.length ? <NotDrawn s={s} v={v} at={at} /> : st.kind === "SWISS" ? <Swiss key={at} s={s} st={st} /> : <Groups key={at} s={s} st={st} />}
      </div>
    </>
  );
}

/** Fase que ainda não abriu: quem já está nela, esperando. */
function NotDrawn({ s, v, at }: View & { at: number }) {
  const { t } = useI18n();
  const direct = F.FORMATS[v.formatId].stages[at].direct,
    waiting = direct ? v.field.slice(direct[0], direct[1] + 1) : [];
  return (
    <>
      <p className="fm-rule">{t("cup.notDrawn", { stage: at ? stageName(v.stages[at - 1]) : "" })}</p>
      {waiting.length > 0 && (
        <>
          <h3>{t("cup.waiting")}</h3>
          <ul className="fm-field">
            {waiting.map((f) => (
              <li key={f.clubId} data-mine={f.clubId === s.userClubId || undefined}>
                <Logo id={f.clubId} clubs={s.clubs} /> <b><ClubLink id={f.clubId} clubs={s.clubs} row>{tagOf(s, f.clubId)}</ClubLink></b>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** Uma série em qualquer desenho: dois lados, placar e, na do clube, o caminho para o relatório. */
function Pair({ s, n, className, style }: { s: F.FmCareerState; n: FmNode; className: string; style?: React.CSSProperties }) {
  const { t } = useI18n();
  const mine = n.slots.includes(s.userClubId),
    match = n.matchId && s.matchHistory.some((m) => m.id === n.matchId) ? n.matchId : undefined,
    props = { className, style, "data-mine": mine || undefined, "data-next": (mine && !n.winnerId && n.slots.every(Boolean)) || undefined },
    sides = ([0, 1] as const).map((i) => {
      const id = n.slots[i];
      return (
        <span key={i} data-won={(!!n.winnerId && id === n.winnerId) || undefined} data-lost={(!!n.winnerId && id !== n.winnerId) || undefined}>
          {id ? <Logo id={id} clubs={s.clubs} /> : <i />}
          <b data-tbd={!id || undefined}>{!id ? t("fm.bracket.tbd") : match ? tagOf(s, id) : <ClubLink id={id} clubs={s.clubs}>{tagOf(s, id)}</ClubLink>}</b>
          <em>{n.score?.[i] ?? (id && id === n.winnerId ? "✓" : "")}</em>
        </span>
      );
    });
  return match ? (
    <a {...props} href={fmHref("resultado", match)}>
      {sides}
    </a>
  ) : (
    <div {...props}>{sides}</div>
  );
}

// ─── Suíço ───────────────────────────────────────────────────────────────────

const WINS = 3;

function Pool({ s, pool }: { s: F.FmCareerState; pool: SwissPool }) {
  const { t } = useI18n();
  const last = pool.wins === WINS - 1 || pool.losses === WINS - 1;
  return (
    <section className="cup-pool-box" data-tone={pool.wins > pool.losses ? "up" : pool.wins < pool.losses ? "down" : undefined}>
      <h4 aria-label={t("fm.bracket.group", { record: recordOf(pool), count: pool.nodes.length * 2 })}>
        {recordOf(pool)} <small>{last ? t(pool.wins === pool.losses ? "cup.pool.both" : pool.wins > pool.losses ? "cup.pool.up" : "cup.pool.down") : `BO${pool.nodes[0].bestOf ?? 1}`}</small>
      </h4>
      {pool.nodes.map((n) => (
        <Pair key={n.id} s={s} n={n} className="cup-pair" />
      ))}
    </section>
  );
}

/** Quem já fechou a campanha: três vitórias passam, três derrotas saem. */
function Settled({ s, st, through }: { s: F.FmCareerState; st: FmStageView; through: boolean }) {
  const { t } = useI18n();
  const rows = (st.table ?? []).filter((r) => (through ? r.wins : r.losses) === WINS),
    open = (through ? st.advance : st.size - st.advance) - rows.length;
  return (
    <section className="cup-pool-box" data-tone={through ? "in" : "out"}>
      <h4>{t(through ? "fm.bracket.qualified" : "fm.bracket.eliminated")}</h4>
      {rows.map((r) => (
        <p key={r.clubId} data-mine={r.clubId === s.userClubId || undefined}>
          <Logo id={r.clubId} clubs={s.clubs} /> <b><ClubLink id={r.clubId} clubs={s.clubs} row>{tagOf(s, r.clubId)}</ClubLink></b> <em>{recordOf(r)}</em>
        </p>
      ))}
      {open > 0 && <p className="cup-open">{t("cup.openSpots", { count: open })}</p>}
    </section>
  );
}

function Swiss({ s, st }: { s: F.FmCareerState; st: FmStageView }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null),
    width = useWidth(box),
    pools = swissPools(st),
    drawn = pools.filter((p) => p.length).length,
    mine = pools.findLastIndex((p) => p.some((g) => g.nodes.some((n) => n.slots.includes(s.userClubId)))),
    [at, go] = useState(st.done ? pools.length : mine >= 0 ? mine : drawn - 1),
    end = (
      <>
        <Settled s={s} st={st} through />
        <Settled s={s} st={st} through={false} />
      </>
    );
  return (
    <div ref={box}>
      {width >= 900 ? (
        <div className="cup-swiss">
          {pools.map((list, i) => (
            <div key={i}>
              <h3>{t("cup.round.swiss", { round: i + 1 })}</h3>
              <div>
                {list.length ? list.map((p) => <Pool key={recordOf(p)} s={s} pool={p} />) : <p className="cup-blank">{t("fm.bracket.tbd")}</p>}
              </div>
            </div>
          ))}
          <div>
            <h3>{t("cup.result")}</h3>
            <div>{end}</div>
          </div>
        </div>
      ) : (
        <>
          <Picker label={t("fm.bracket.rounds")} names={[...pools.map((_, i) => t("cup.round.swiss", { round: i + 1 })), t("cup.result")]} at={at} go={go} />
          <div className="cup-swiss-one">
            {at === pools.length ? end : pools[at].length ? pools[at].map((p) => <Pool key={recordOf(p)} s={s} pool={p} />) : <p className="cup-blank">{t("fm.bracket.tbd")}</p>}
          </div>
        </>
      )}
    </div>
  );
}

/** Anterior e Próxima, com o nome da rodada no meio. */
function Picker({ label, names, at, go }: { label: string; names: string[]; at: number; go: (n: number) => void }) {
  const { t } = useI18n();
  return (
    <div className="fm-round-picker" role="group" aria-label={label}>
      <button disabled={at <= 0} aria-label={t("fm.bracket.prev")} onClick={() => go(at - 1)}>
        ‹
      </button>
      <b aria-live="polite">{names[at]}</b>
      <button disabled={at >= names.length - 1} aria-label={t("fm.bracket.nextRound")} onClick={() => go(at + 1)}>
        ›
      </button>
    </div>
  );
}

// ─── Chaves ──────────────────────────────────────────────────────────────────

/** Uma chave por grupo, ou uma só. A do clube vem primeiro. */
function Groups({ s, st }: { s: F.FmCareerState; st: FmStageView }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null),
    width = useWidth(box),
    names = [...new Set(st.nodes.map((n) => n.group ?? ""))],
    groups = names.map((g) => ({ g, nodes: st.nodes.filter((n) => (n.group ?? "") === g) })),
    mine = (x: { nodes: FmNode[] }) => x.nodes.some((n) => n.slots.includes(s.userClubId)),
    small = st.kind === "GSL",
    // Grupo de quatro cabe em meia largura.
    each = small && width >= 900 ? Math.floor((width - 24) / 2) : width;
  return (
    <div ref={box} className="cup-groups" data-half={each < width || undefined}>
      {groups.sort((a, b) => Number(mine(b)) - Number(mine(a))).map(({ g, nodes }) => (
        <section key={g}>
          {g && <h3>{t("cup.group", { group: g })}</h3>}
          {each >= 480 ? <Bracket s={s} nodes={nodes} width={each} /> : <Rounds s={s} nodes={nodes} />}
        </section>
      ))}
    </div>
  );
}

function Bracket({ s, nodes, width }: { s: F.FmCareerState; nodes: FmNode[]; width: number }) {
  const l = useMemo(() => bracketLayout(nodes, width), [nodes, width]),
    // Coluna da gaveta: "Superior, rodada 1" perderia o número, e "A definir" não cabe ao lado do quadrado do escudo.
    tight = l.col < 140,
    on = (n: FmNode) => n.winnerId === s.userClubId;
  return (
    <div className="cup-bracket" data-tight={tight || undefined} style={{ height: l.height, width }}>
      <svg width={width} height={l.height} aria-hidden="true">
        {/* O caminho do clube por cima dos outros. */}
        {[...l.links].sort((a, b) => Number(on(a.from)) - Number(on(b.from))).map(({ from, path }) => (
          <path key={from.id} d={path} data-on={on(from) || undefined} data-open={!from.winnerId || undefined} />
        ))}
      </svg>
      {l.heads.map((h) => (
        <b key={h.round} className="cup-head" style={{ left: h.x, top: h.y, "--col": `${l.col}px` } as React.CSSProperties}>
          <span>{(tight ? roundShort : roundName)(h.round)}</span> <small>BO{nodes.find((n) => n.round === h.round)!.bestOf ?? 1}</small>
        </b>
      ))}
      {l.cards.map(({ node, x, y }) => (
        <Pair key={node.id} s={s} n={node} className="cup-card" style={{ left: x, top: y, width: l.col, height: CARD.height }} />
      ))}
    </div>
  );
}

/** Tela estreita: uma rodada por vez, começando na do clube. */
function Rounds({ s, nodes }: { s: F.FmCareerState; nodes: FmNode[] }) {
  const { t } = useI18n();
  const rounds = [...new Set(nodes.map((n) => n.round))],
    mine = nodes.findLast((n) => n.slots.includes(s.userClubId)),
    ready = nodes.findLast((n) => n.slots.every(Boolean)),
    [at, go] = useState(Math.max(0, rounds.indexOf((mine ?? ready ?? nodes[0]).round)));
  return (
    <>
      <Picker label={t("fm.bracket.playoffs")} names={rounds.map(roundName)} at={at} go={go} />
      <div className="cup-round">
        {nodes.filter((n) => n.round === rounds[at]).map((n) => (
          <Pair key={n.id} s={s} n={n} className="cup-card" />
        ))}
      </div>
    </>
  );
}
