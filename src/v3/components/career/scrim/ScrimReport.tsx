import type { ReactNode } from "react";
import * as F from "../../../engine/career/fmCareer";
import { playTitle } from "../plays/playTitle";
import { useI18n } from "../../../i18n";
import { fillScrim } from "../../../i18n/scrims";
import type { ScrimText } from "../../../i18n/scrims";
import Portrait, { Logo } from "../../PlayerJerseyPortrait";
import ScoreTable from "../../ScoreTable";
import { fmHref } from "../fmRoutes";
import { clubOf, nickOf } from "../fmText";
import { decimal, mapName } from "../fmWeek";
import { pp } from "../prepText";
import { RoundStrip } from "./ScrimLive";

const SPOTS: F.ScrimSpot[] = ["PISTOL", "EXECUTE", "HOLD", "RETAKE", "ANTI_ECO", "SAVE"];

/** Depois do treino: o TAB, o que se aprendeu, o que cada um viu do outro e o que levar para o jogo. */
export default function ScrimReport({ s, set, x, r }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; x: ScrimText; r: F.ScrimResult & { report: F.ScrimReport } }) {
  useI18n();
  const { report } = r,
    { setup, gained, rounds, spots } = report,
    won = Math.sign(r.roundsUser - r.roundsOpponent),
    list = [...rounds].map((c) => ({ won: c === "U" })),
    half = (from: number) => [...rounds.slice(from, from + 12)].filter((c) => c === "U").length,
    rival = s.nextOpponentId ? clubOf(s, s.nextOpponentId) : undefined,
    shown = Object.entries(report.shown).sort((a, b) => b[1] - a[1]),
    figure = (n: number) => (setup.aim === "PISTOL" ? pp(n) : decimal(n, 0)),
    about = setup.playId ? playTitle(setup.playId, F.ownPlays(s)) : setup.pair ? setup.pair.map((id) => nickOf(s, id)).join(" + ") : setup.bench ? nickOf(s, setup.bench.inId) : mapName(r.mapId),
    // Pouca amostra não vira conselho.
    rated = SPOTS.filter((k) => k !== "SAVE" && (spots[k]?.[1] ?? 0) >= 3).map((k) => ({ k, won: spots[k]![0], total: spots[k]![1] })).sort((a, b) => a.won / a.total - b.won / b.total),
    [weak, strong] = [rated[0], rated.at(-1)],
    fact = (name: string, value: ReactNode) => <div><dt>{name}</dt><dd>{value}</dd></div>;
  return (
    <div className="sc-page sc-report">
      <div className="sc-score" data-won={won}>
        <div><Logo id={s.userClubId} clubs={s.clubs} /><b>{F.getUserClub(s).tag}</b></div>
        <p><strong>{r.roundsUser}</strong><span>:</span><strong>{r.roundsOpponent}</strong></p>
        <div><b>{clubOf(s, r.opponentId)?.tag ?? r.opponentName}</b><Logo id={r.opponentId} clubs={s.clubs} /></div>
        <small>{won > 0 ? x.ui.won : won < 0 ? x.ui.lost : x.ui.draw} · {mapName(r.mapId)} · {x.ui.first} {half(0)}–{12 - half(0)} · {x.ui.second} {half(12)}–{12 - half(12)}</small>
      </div>
      <RoundStrip rounds={list} x={x} rival={r.opponentName} />
      <div className="sc-learn">
        <section>
          <h2>{x.ui.trained}</h2>
          <p className="sc-gain"><small>{x.aim[setup.aim]} · {about}</small>{gained && <strong>{figure(gained.from)} <span aria-hidden="true">→</span> <b>{figure(gained.to)}</b></strong>}</p>
          <p>{setup.aim === "PISTOL" ? x.ui.pistolGain : fillScrim(x.ui.reps, { ok: report.reps[0], total: report.reps[1] })}</p>
        </section>
        <section>
          <h2>{x.ui.theySaw}</h2>
          {shown.length ? <dl>{shown.slice(0, 4).map(([id, n]) => <div key={id}><dt>{playTitle(id, F.ownPlays(s))}</dt><dd>{fillScrim(x.ui.times, { n })}</dd></div>)}</dl> : <p>{x.ui.theySawNothing}</p>}
        </section>
        <section>
          <h2>{x.ui.weSaw}</h2>
          <dl>
            {fact(x.ui.known, <>{report.known[0]} <span aria-hidden="true">→</span> {report.known[1]}</>)}
            {fact(x.ui.hits, `${report.hits[0]} / ${report.hits[1]}`)}
          </dl>
        </section>
        <section>
          <h2>{x.ui.take2}</h2>
          <ul>
            {weak && weak.won * 2 < weak.total && <li>{fillScrim(x.takeaway.weak, { spot: x.spot[weak.k], won: weak.won, total: weak.total })}</li>}
            {strong && strong.won * 2 > strong.total && <li>{fillScrim(x.takeaway.strong, { spot: x.spot[strong.k], won: strong.won, total: strong.total })}</li>}
            {shown[0] ? <li>{fillScrim(x.takeaway.leak, { club: r.opponentName, play: playTitle(shown[0][0], F.ownPlays(s)), n: shown[0][1] })}</li> : <li>{fillScrim(x.takeaway.aim, { aim: x.aim[setup.aim] })}</li>}
          </ul>
        </section>
      </div>
      {F.canShare(s, r) && rival ? (
        <section className="sc-secret">
          <h2>{x.ui.secret}</h2>
          <button type="button" onClick={() => set(F.answerScrim(s, r.id, "KEPT"))}><b>{x.ui.keep}</b><small>{x.ui.keepNote}</small></button>
          <button type="button" onClick={() => set(F.answerScrim(s, r.id, "SHARED"))}>
            <b>{fillScrim(x.ui.share, { club: rival.name })}</b>
            <small>{fillScrim(x.ui.shareNote, { known: F.SHARED_KNOWLEDGE, club: rival.name, trust: -F.TRUST.shared, rival: r.opponentName, weeks: F.SHARED_WEEKS })}</small>
          </button>
        </section>
      ) : report.kept && <p className="sc-kept" role="status">{report.kept === "KEPT" ? x.ui.kept : x.ui.shared}</p>}
      <div className="fm-stat-pair sc-tab">
        {[true, false].map((mine) => {
          const id = mine ? s.userClubId : r.opponentId;
          return (
            <ScoreTable key={id} head={<><Logo id={id} clubs={s.clubs} /> {clubOf(s, id)?.tag}</>} lines={report.lines.filter((l) => l.mine === mine)}
              name={(l) => <div><Portrait size="sm" playerId={l.id} nick={l.nick} displayClubId={id} clubs={s.clubs} /><b title={l.nick}>{l.nick}</b></div>} />
          );
        })}
      </div>
      <section className="sc-spots">
        <h2>{x.ui.bySpot}</h2>
        <dl>{SPOTS.filter((k) => spots[k]).map((k) => <div key={k}><dt>{x.spot[k]}</dt><dd>{spots[k]![0]}/{spots[k]![1]}</dd></div>)}</dl>
      </section>
      <a className="fm-outline" href={fmHref("treinos")}>{x.ui.toGroup}</a>
    </div>
  );
}
