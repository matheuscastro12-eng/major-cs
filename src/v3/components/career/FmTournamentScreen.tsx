import { useI18n, td, formatNumber } from "../../i18n";
import { useRef, useState } from "react";
import * as F from "../../engine/career/fmCareer";
import type { FmCompetitionView } from "../../engine/career/fmCareer";
import type { FmNode } from "../../engine/career/types";
import { getEligibleTournamentsForClub, SEASON_CALENDAR, VENUE_THEMES } from "../../data/tournaments";
import { Logo } from "../PlayerJerseyPortrait";
import {
  isPlayoff, nodeCode, nodeScore, PLAYOFF_ROUNDS, roundName, roundsOf, slotName, swissDone, swissGroups, treeLayout,
} from "./bracket";
import type { PlayoffRound, SwissGroup } from "./bracket";
import { Icon } from "../CsIcons";
import FmDuel, { MapScene } from "./FmDuel";
import { fmHref } from "./fmRoutes";
import { clubOf, stakes, tagOf } from "./fmText";
import { mapName, moneyK } from "./fmWeek";
import { statusText } from "./statusText";
import { useWidth } from "./useCompact";

type View = { s: F.FmCareerState; v: FmCompetitionView };
type Tab = "swiss" | "playoffs";

/** Página de um torneio: a campanha, o suíço e a chave da mesma edição. */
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
    over = v.season < s.season || (!!week && week < s.week);
  return (
    <div className="fm-tournament">
      <div className="fm-page-head">
        <Icon name="MAJOR" size={28} />
        <h1 tabIndex={-1} data-fm-focus>
          {v.format === "WEEK" ? td(e.name) : v.name}
        </h1>
        <small>
          T{v.season}
          {week && ` · S${week}`}
          {e.majorStage && ` · ${e.majorStage === "LEGENDS" ? "Legends" : "Challengers"}`} · {td(venue.arena)}, {td(venue.city)}
        </small>
        {!ahead && (
          <b className="fm-status-word" data-status={v.status}>
            {statusText(v.status)}
          </b>
        )}
        {v.record && (
          <small aria-label={t("fm.bracket.record", { wins: v.record.wins, losses: v.record.losses })}>
            {t("fm.bracket.swiss")} {v.record.wins}–{v.record.losses}
          </small>
        )}
        <a href={fmHref("calendario", ...(v.season === s.season && week ? [String(week)] : []))}>{t("fm.record.calendar")}</a>
      </div>
      {v.status === "ABSENT" && (over || v.phase !== "ENTRY") && <p>{t("fm.bracket.absent")}</p>}
      {v.format === "MAJOR" ? <Major key={v.id} s={s} v={v} /> : <Campaign s={s} v={v} over={over} />}
    </div>
  );
}

/** Rodada semanal ou edição sem campo completo: só o que o registro garante. */
function Campaign({ s, v, over }: View & { over: boolean }) {
  const { t } = useI18n();
  const upcoming = v.status === "UPCOMING" && v.opponentId,
    expected =
      v.format === "WEEK" && !over && v.phase === "ENTRY"
        ? s.clubs
            .filter((c) => {
              const week = SEASON_CALENDAR.find((w) => w.tournaments.some((x) => x.id === v.tournament.id))!.week;
              return getEligibleTournamentsForClub(c.tier, c.vrsRank, week, false, c.region).some((x) => x.id === v.tournament.id);
            })
            .sort((a, b) => a.vrsRank - b.vrsRank)
            .slice(0, 16)
        : [];
  return (
    <>
      {v.format === "LEGACY" && <p className="fm-rule">{t("fm.bracket.partial")}</p>}
      {upcoming && (
        <section className="fm-prematch-card">
          <div className="fm-match-stage">
          {F.currentCompetitionId(s) === v.id && <MapScene mapId={s.veto.completed ? s.veto.pickedMaps[0] : s.selectedMapId} />}
          <FmDuel s={s} opponentId={upcoming} ranks />
          <p className="fm-stakes">{stakes(s)}</p>
          </div>
          <div className="fm-actions">
            <a className="fm-outline" href="#carreira/sala">
              {t("fm.overview.study", { tag: tagOf(s, upcoming) })}
            </a>
          </div>
        </section>
      )}
      <Matches s={s} v={v} />
      <p className="fm-rule">
        {t("fm.record.prize")}: {moneyK(v.tournament.prizePoolK)}
      </p>
      {expected.length > 0 && (
        <section aria-labelledby="fm-field-title">
          <h2 id="fm-field-title">{t("fm.bracket.expected")}</h2>
          <ul className="fm-field">
            {expected.map((c) => (
              <li key={c.id} data-mine={c.id === s.userClubId || undefined}>
                <Logo id={c.id} clubs={s.clubs} /> <b>{c.tag}</b> <small>#{c.vrsRank}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** Partidas da carreira nesta campanha, com placar de verdade. */
function Matches({ s, v }: View) {
  const { t } = useI18n();
  if (!v.matches.length) return null;
  return (
    <section aria-labelledby="fm-campaign-title">
      <h2 id="fm-campaign-title">{t("fm.bracket.campaign")}</h2>
      <ul className="fm-campaign">
        {v.matches.map((m) => (
          <li key={m.id}>
            <a href={fmHref("resultado", m.id)}>
              <small>{td(m.tournamentName)}</small>
              <span>
                {F.getUserClub(s).tag}{" "}
                <b data-result={m.result}>
                  {m.scoreUser}–{m.scoreOpponent}
                </b>{" "}
                {m.opponentName}
              </span>
              <small>{mapName(m.mapId)}</small>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Major({ s, v }: View) {
  const { t } = useI18n();
  const focus = v.nodes.find((n) => n.id === v.focusId),
    [tab, show] = useState<Tab>(focus && isPlayoff(focus) ? "playoffs" : "swiss"),
    inBracket = v.nodes.some((n) => isPlayoff(n) && n.slots.includes(s.userClubId)),
    [path, onlyPath] = useState(true),
    done = swissDone(v),
    tabs: [Tab, string][] = [
      ["swiss", t("fm.bracket.swiss")],
      ["playoffs", t("fm.bracket.playoffs")],
    ];
  if (!v.field.length) return <p className="fm-rule">{t("fm.bracket.notOpen")}</p>;
  return (
    <>
      <p className="fm-rule">
        {t("fm.bracket.size", { teams: 16, spots: 8 })}. {t("fm.bracket.rule")}
      </p>
      <div className="fm-cup-tabs">
        <div
          role="tablist"
          aria-label={t("hltv.torneios")}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const next = tab === "swiss" ? "playoffs" : "swiss";
            show(next);
            document.getElementById("fm-tab-" + next)?.focus();
          }}
        >
          {tabs.map(([k, label]) => (
            <button
              key={k}
              id={"fm-tab-" + k}
              role="tab"
              aria-selected={tab === k}
              aria-controls="fm-cup-panel"
              tabIndex={tab === k ? 0 : -1}
              onClick={() => show(k)}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "playoffs" && inBracket && (
          <div role="group" aria-label={t("fm.bracket.playoffs")}>
            <button aria-pressed={path} onClick={() => onlyPath(true)}>
              {t("fm.bracket.path")}
            </button>
            <button aria-pressed={!path} onClick={() => onlyPath(false)}>
              {t("fm.bracket.all")}
            </button>
          </div>
        )}
      </div>
      <div id="fm-cup-panel" role="tabpanel" aria-labelledby={"fm-tab-" + tab}>
        {tab === "swiss" ? (
          <Swiss s={s} v={v} />
        ) : done ? (
          <Playoffs s={s} v={v} path={path && inBracket} />
        ) : (
          <p className="fm-rule">{t("fm.bracket.notDrawn")}</p>
        )}
      </div>
      <Matches s={s} v={v} />
    </>
  );
}

// ─── Suíço ───────────────────────────────────────────────────────────────────

const recordOf = (g: Pick<SwissGroup, "wins" | "losses">) => `${g.wins}–${g.losses}`;

/** Um par, com o vencedor em peso e em texto. */
function Pair({ s, v, n }: View & { n: FmNode }) {
  const { t } = useI18n();
  const score = nodeScore(s, n);
  return (
    <li data-mine={n.slots.includes(s.userClubId) || undefined}>
      {([0, 1] as const).map((i) => (
        <span key={i} data-won={(!!n.winnerId && n.slots[i] === n.winnerId) || undefined}>
          {n.slots[i] && <Logo id={n.slots[i]} clubs={s.clubs} />} {slotName(s, v, n, i)}
          {score && <b>{score[i]}</b>}
        </span>
      ))}
      <small>
        {n.winnerId ? t("fm.bracket.won", { name: tagOf(s, n.winnerId) }) : t("fm.bracket.tbd")}
      </small>
    </li>
  );
}

function GroupDetail({ s, v, g, round }: View & { g: SwissGroup; round: number }) {
  const { t } = useI18n();
  return (
    <div className="fm-group-detail">
      <div>
        <h3>{t("fm.bracket.teams")}</h3>
        <ul className="fm-field">
          {g.clubs.map((id) => (
            <li key={id} data-mine={id === s.userClubId || undefined}>
              <Logo id={id} clubs={s.clubs} /> <b>{tagOf(s, id)}</b>
              {id === s.userClubId && <small>{t("fm.bracket.you")}</small>}
            </li>
          ))}
        </ul>
      </div>
      {g.pairs.length > 0 && (
        <div>
          <h3>{t("fm.bracket.pairs", { round: round + 1 })}</h3>
          <ul className="fm-pairs">
            {g.pairs.map((n) => (
              <Pair key={n.id} s={s} v={v} n={n} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Swiss({ s, v }: View) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null),
    width = useWidth(box),
    done = swissDone(v),
    last = v.record ? v.record.wins + v.record.losses : 0,
    [round, go] = useState(done ? last || 5 : 0),
    mineIn = (r: number) => swissGroups(v, r).find((g) => g.clubs.includes(s.userClubId)),
    [picked, pick] = useState<string>(() => recordOf(mineIn(done ? last || 5 : 0) ?? { wins: done ? 3 : 0, losses: done ? 2 : 0 })),
    groups = [0, 1, 2, 3, 4, 5].map((r) => swissGroups(v, r)),
    label = (r: number) => (r === 0 ? t("fm.bracket.entry") : t("fm.bracket.after", { round: r })),
    shown = groups[round],
    active = shown.find((g) => recordOf(g) === picked) ?? shown[0],
    compact = width < 860;
  const destiny = (g: SwissGroup) =>
    g.wins === 3 ? t("fm.bracket.qualified") : g.losses === 3 ? t("fm.bracket.eliminated") : "";
  return (
    <div ref={box} className="fm-swiss">
      {!done && (
        <p role="status" className="fm-rule">
          <b>{t("fm.bracket.pending")}.</b>{" "}
          {t(v.status === "UPCOMING" ? "fm.bracket.pendingBody" : "fm.bracket.pendingWorld")}
        </p>
      )}
      {compact ? (
        <>
          <RoundPicker
            label={t("fm.bracket.rounds")}
            names={[0, 1, 2, 3, 4, 5].map(label)}
            at={round}
            max={done ? 5 : 0}
            go={go}
          />
          {shown.map((g) => (
            <details key={round + recordOf(g)} className="fm-swiss-group" open={g.clubs.includes(s.userClubId) || shown.length === 1}>
              <summary>
                <b>{recordOf(g)}</b>
                <span>{t("fm.bracket.group", { record: recordOf(g), count: g.clubs.length })}</span>
                {destiny(g) && <small>{destiny(g)}</small>}
              </summary>
              <GroupDetail s={s} v={v} g={g} round={round} />
            </details>
          ))}
        </>
      ) : (
        <>
          <div className="fm-swiss-grid" role="group" aria-label={t("fm.bracket.rounds")}>
            {groups.map((list, r) => (
              <div key={r} className="fm-swiss-col">
                <span className="fm-swiss-head" data-off={!list.length || undefined}>
                  {label(r)}
                </span>
                {/* A campanha fixa a linha: cada vitória sobe uma, cada derrota desce uma. */}
                {(list.length ? list : ghost(r)).map((g) => {
                  const mine = g.clubs.includes(s.userClubId),
                    faces = mine ? [s.userClubId, ...g.clubs.filter((x) => x !== s.userClubId)] : g.clubs;
                  return list.length ? (
                    <button
                      key={g.wins}
                      className="fm-swiss-cell"
                      style={{ gridRow: 5 - (g.wins - g.losses) }}
                      data-mine={mine || undefined}
                      data-end={g.wins === 3 ? "in" : g.losses === 3 ? "out" : undefined}
                      aria-pressed={round === r && active === g}
                      aria-label={`${t("fm.bracket.group", { record: recordOf(g), count: g.clubs.length })}${destiny(g) && `, ${destiny(g)}`}${mine ? `, ${t("fm.bracket.you")}` : ""}`}
                      onClick={() => {
                        go(r);
                        pick(recordOf(g));
                      }}
                    >
                      <b>{recordOf(g)}</b>
                      <small>({g.clubs.length})</small>
                      <span>
                        {faces.slice(0, 3).map((id) => (
                          <Logo key={id} id={id} clubs={s.clubs} />
                        ))}
                      </span>
                    </button>
                  ) : (
                    <span key={g.wins} className="fm-swiss-cell" data-ghost style={{ gridRow: 5 - (g.wins - g.losses) }}>
                      {recordOf(g)}
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
          {active && (
            <section className="fm-swiss-detail" aria-live="polite">
              <h2>
                {label(round)} · {recordOf(active)} {destiny(active) && <small>{destiny(active)}</small>}
              </h2>
              <GroupDetail s={s} v={v} g={active} round={round} />
            </section>
          )}
        </>
      )}
      <SwissTable s={s} v={v} />
    </div>
  );
}
/** Campanhas possíveis de uma rodada que ainda não aconteceu. */
const ghost = (round: number): SwissGroup[] =>
  [0, 1, 2, 3]
    .map((wins) => ({ wins, losses: round - wins, clubs: [], pairs: [] }))
    .filter((g) => g.losses >= 0 && g.losses <= 3 && !(g.wins === 3 && g.losses === 3));

/** A mesma informação em tabela: um clube por linha, uma rodada por coluna. */
function SwissTable({ s, v }: View) {
  const { t } = useI18n();
  const rows = F.standingsAfter(v.field, v.nodes, swissDone(v) ? 5 : 0),
    seed = new Map(v.field.map((f) => [f.clubId, f]));
  return (
    <details className="fm-swiss-table">
      <summary>{t("fm.bracket.summary")}</summary>
      <div className="fm-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("fm.bracket.teams")}</th>
              <th scope="col">VRS</th>
              {F.SWISS_ROUNDS.map((r) => (
                <th scope="col" key={r}>
                  {r}
                </th>
              ))}
              <th scope="col">{t("fm.bracket.swiss")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.clubId} data-mine={row.clubId === s.userClubId || undefined}>
                <th scope="row">
                  {tagOf(s, row.clubId)} <small>{t("fm.bracket.seed", { seed: seed.get(row.clubId)!.seed })}</small>
                </th>
                <td>{formatNumber(Math.round(seed.get(row.clubId)!.points))}</td>
                {F.SWISS_ROUNDS.map((r) => {
                  const n = v.nodes.find((x) => x.round === r && x.slots.includes(row.clubId)),
                    rival = n?.slots.find((x) => x !== row.clubId);
                  return (
                    <td key={r}>
                      {n && rival ? `${n.winnerId ? t(n.winnerId === row.clubId ? "data.enum.v" : "data.enum.d") + " " : ""}${tagOf(s, rival)}` : "–"}
                    </td>
                  );
                })}
                <td>
                  <b>{recordOf(row)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Anterior e Próxima, com o nome da rodada no meio. */
function RoundPicker({ label, names, at, max, go }: { label: string; names: string[]; at: number; max: number; go: (n: number) => void }) {
  const { t } = useI18n();
  return (
    <div className="fm-round-picker" role="group" aria-label={label}>
      <button disabled={at <= 0} aria-label={t("fm.bracket.prev")} onClick={() => go(at - 1)}>
        ‹
      </button>
      <b aria-live="polite">{names[at]}</b>
      <button disabled={at >= max} aria-label={t("fm.bracket.nextRound")} onClick={() => go(at + 1)}>
        ›
      </button>
    </div>
  );
}

// ─── Playoffs ────────────────────────────────────────────────────────────────

function Playoffs({ s, v, path }: View & { path: boolean }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null),
    width = useWidth(box),
    start = v.nodes.find((n) => n.id === v.focusId && isPlayoff(n)) ?? roundsOf(v, "F")[0],
    [picked, pick] = useState(start.id),
    node = v.nodes.find((n) => n.id === picked) ?? start,
    mine = (n: FmNode) => n.slots.includes(s.userClubId);
  return (
    <div ref={box} className="fm-playoffs" data-path={path || undefined}>
      {width >= 860 ? (
        <Tree s={s} v={v} width={width} picked={node.id} pick={pick} />
      ) : (
        <>
          <RoundPicker
            label={t("fm.bracket.playoffs")}
            names={PLAYOFF_ROUNDS.map(roundName)}
            at={PLAYOFF_ROUNDS.indexOf(node.round as PlayoffRound)}
            max={2}
            go={(i) => {
              const list = roundsOf(v, PLAYOFF_ROUNDS[i]);
              pick((list.find(mine) ?? list[0]).id);
            }}
          />
          {path ? (
            <>
              {node.from?.map((id) => {
                const n = v.nodes.find((x) => x.id === id);
                return n && <NodeCard key={n.id} s={s} v={v} n={n} on={false} pick={pick} />;
              })}
              <NodeCard s={s} v={v} n={node} on pick={pick} />
            </>
          ) : (
            roundsOf(v, node.round).map((n) => (
              <NodeCard key={n.id} s={s} v={v} n={n} on={n.id === node.id} pick={pick} />
            ))
          )}
        </>
      )}
      <NodeDetail s={s} v={v} n={node} />
      <ol className="fm-sr">
        {v.nodes.filter(isPlayoff).map((n) => (
          <li key={n.id}>
            {roundName(n.round as PlayoffRound)} {nodeCode(n)}: {slotName(s, v, n, 0)} × {slotName(s, v, n, 1)}.{" "}
            {n.winnerId ? t("fm.bracket.won", { name: tagOf(s, n.winnerId) }) : t("fm.bracket.tbd")}
          </li>
        ))}
      </ol>
    </div>
  );
}

function NodeCard({ s, v, n, on, pick, style }: View & { n: FmNode; on: boolean; pick: (id: string) => void; style?: React.CSSProperties }) {
  const { t } = useI18n();
  const score = nodeScore(s, n),
    seeds = new Map(v.standings?.map((x, i) => [x.clubId, i + 1])),
    yours = n.origin !== "SUMMARY" && n.slots.includes(s.userClubId);
  return (
    <button
      className="fm-node"
      style={style}
      aria-pressed={on}
      data-mine={n.slots.includes(s.userClubId) || undefined}
      onClick={() => pick(n.id)}
    >
      <small>
        {nodeCode(n)} · {t(yours ? "fm.bracket.yourMap" : "fm.bracket.summary")}
      </small>
      {([0, 1] as const).map((i) => {
        const id = n.slots[i];
        return (
          <span key={i} data-won={(!!id && id === n.winnerId) || undefined} data-lost={(!!n.winnerId && id !== n.winnerId) || undefined}>
            {id ? <Logo id={id} clubs={s.clubs} /> : <i />}
            <b>{slotName(s, v, n, i)}</b>
            {id && <small>{seeds.get(id)}</small>}
            <em>{score ? score[i] : id && id === n.winnerId ? "✓" : ""}</em>
          </span>
        );
      })}
    </button>
  );
}

function Tree({ s, v, width, picked, pick }: View & { width: number; picked: string; pick: (id: string) => void }) {
  const { t } = useI18n();
  const g = treeLayout(width),
    final = roundsOf(v, "F")[0],
    place = (n: FmNode) => {
      const c = PLAYOFF_ROUNDS.indexOf(n.round as PlayoffRound);
      return { x: g.x[c], y: g.y[n.round as PlayoffRound][Number(n.id.split("-").at(-1)) - 1] };
    },
    mine = (n: FmNode) => n.slots.includes(s.userClubId),
    lines = v.nodes.filter((n) => n.from).flatMap((n) =>
      n.from!.map((id) => {
        const a = v.nodes.find((x) => x.id === id)!,
          p = place(a),
          q = place(n);
        return { id, d: `M${p.x + g.col} ${p.y}h${g.link / 2}V${q.y}h${g.link / 2}`, on: mine(a) && a.winnerId === s.userClubId, open: !a.winnerId };
      }),
    ),
    end = place(final),
    champion = final.winnerId ? clubOf(s, final.winnerId) : undefined;
  return (
    <>
      <div className="fm-tree-heads" aria-hidden="true">
        {PLAYOFF_ROUNDS.map((r, i) => (
          <b key={r} style={{ left: g.x[i] }}>
            {roundName(r)}
          </b>
        ))}
        <b style={{ left: g.x[3] }}>{t("fm.bracket.title")}</b>
      </div>
      <div className="fm-tree" style={{ height: g.height }}>
        <svg width={width} height={g.height} aria-hidden="true">
          {[...lines, { id: "title", d: `M${end.x + g.col} ${end.y}h${g.link}`, on: final.winnerId === s.userClubId, open: !final.winnerId }]
            // O caminho do clube por cima dos outros.
            .sort((a, b) => Number(a.on) - Number(b.on))
            .map((l) => (
              <path key={l.id} d={l.d} data-on={l.on || undefined} data-open={l.open || undefined} />
            ))}
        </svg>
        {v.nodes.filter(isPlayoff).map((n) => {
          const p = place(n);
          return (
            <NodeCard key={n.id} s={s} v={v} n={n} on={n.id === picked} pick={pick} style={{ left: p.x, top: p.y - 52, width: g.col }} />
          );
        })}
        <div className="fm-title-slot" style={{ left: g.x[3], top: end.y - 36, width: g.title }} data-mine={final.winnerId === s.userClubId || undefined}>
          <Icon name="MAJOR" size={26} />
          {champion ? (
            <>
              <Logo id={champion.id} clubs={s.clubs} />
              <span>
                <b>{champion.tag}</b>
                <small>{t("fm.status.champion")}</small>
              </span>
            </>
          ) : (
            t("fm.bracket.tbd")
          )}
        </div>
      </div>
    </>
  );
}

/** Origem do resultado e o que fazer com o confronto escolhido. */
function NodeDetail({ s, v, n }: View & { n: FmNode }) {
  const { t } = useI18n();
  const mine = n.slots.includes(s.userClubId),
    rival = mine ? n.slots.find((x) => x !== s.userClubId) : undefined,
    match = n.matchId ? s.matchHistory.find((m) => m.id === n.matchId) : undefined,
    next = v.nodes.find((x) => x.from?.includes(n.id));
  return (
    <section className="fm-node-detail" aria-live="polite">
      <h2>
        {roundName(n.round as PlayoffRound)} · {slotName(s, v, n, 0)} × {slotName(s, v, n, 1)}
      </h2>
      <p>
        {t(n.origin === "CAREER" ? "fm.bracket.fromCareer" : n.origin === "SCHEDULED" ? "fm.bracket.fromSchedule" : "fm.bracket.fromSummary")}{" "}
        {n.winnerId && t("fm.bracket.won", { name: tagOf(s, n.winnerId) })}
        {!n.winnerId && n.round === "F" && mine && t("fm.bracket.conditionFinal")}
        {next && ` ${roundName(next.round as PlayoffRound)}: ${nodeCode(next)}.`}
      </p>
      {match ? (
        <a className="fm-outline" href={fmHref("resultado", match.id)}>
          {t("fm.overview.report")}
        </a>
      ) : (
        rival &&
        !n.winnerId && (
          <a className="fm-outline" href="#carreira/sala">
            {t("fm.overview.study", { tag: tagOf(s, rival) })}
          </a>
        )
      )}
    </section>
  );
}
