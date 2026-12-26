import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { playerPhoto } from "../data/playerPhotos";
import { getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";
import { MAP_THEMES } from "../engine/render3d/mapThemes";
import type { MatchStoryline, StoryRound } from "../engine/matchStory";
import { HIGHLIGHT_WEIGHT } from "../engine/liveMatch";
import type { KillLine } from "../engine/hltv/hltvEngine";
import { mapDisplayName } from "../engine/simulation";
import { formatNumber, td, useI18n } from "../i18n";
import type { PlanFacts } from "../engine/planRead";
import type { HighlightClip, MapId, MatchOdds, RoundEndReason, PlayRow, TopicTallies } from "../types";
import { NewShirt } from "./ClubShirt";
import { Icon } from "./CsIcons";
import { useOwn } from "./ownFace";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import MatchCauses from "./MatchCauses";
import type { StageSide } from "./MatchStage";
import PlayRecap from "./PlayRecap";
import PlanVerdict from "./PlanVerdict";
import BoardPick from "./BoardPick";
import ScoreTable from "./ScoreTable";
import { readTab, saveTab } from "./viewPrefs";
import { useHeadline } from "./matchHeadline";
import { drawMatchCard, saveBlob } from "./shareCard";

export interface FinaleLine {
  id: string;
  nick: string;
  mine: boolean;
  rating: number;
  adr: number;
  kast: number;
  impact: number;
  /** A parte do TAB, na partida jogada. */
  board?: KillLine;
}

export interface FinaleMatch {
  mapId: MapId;
  /** Campeonato e fase, prontos para exibir. */
  event: string;
  sides: [StageSide, StageSide];
  clubs?: RealClub[];
  story: MatchStoryline;
  lines: FinaleLine[];
  /** Quem ocupa o rosto grande e o card. */
  mvpId: string;
  /** Na carreira solo o rosto é o do atleta: se foi o melhor em campo, e o frente a frente com o rival de geração. */
  you?: { best: boolean; duel?: { nick: string; rating: number; won: boolean } };
  /** O que aconteceu em cada situação. Ausente em partida de save antigo. */
  tallies?: TopicTallies | null;
  /** O que cada jogada do livro fez. Vazio fora da carreira. */
  plays?: PlayRow[];
  /** No que o plano contra o favorito deu, e a chance que havia. */
  plan?: PlanFacts | null;
  odds?: MatchOdds;
  /** Vitória de zebra: a chance que havia antes do jogo, em %. */
  zebra?: number;
}

const REASON = { ELIMINACAO: "finale.whyKills", BOMBA: "finale.whyBomb", DEFUSE: "finale.whyDefuse", TEMPO: "finale.whyTime" } as const satisfies Record<RoundEndReason, string>;
/** O placar corre todos os rounds neste tempo. */
const RUN_MS = 2100;
const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const kdOf = ({ board }: FinaleLine) => board && `${board.kills}/${board.deaths}`;
const num = (n: number, digits: number) => formatNumber(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });
const mapColor = (id: MapId) => `#${MAP_THEMES[id].horizon.color.toString(16).padStart(6, "0")}`;

/** Chance de vitória depois de cada round, e embaixo quem levou cada um. */
export function ChanceChart({ story, upTo = story.rounds.length }: { story: MatchStoryline; upTo?: number }) {
  const { t } = useI18n();
  const n = story.rounds.length,
    path = `M0 50 ${story.rounds.map((r) => `L${r.round} ${(100 - r.chance * 100).toFixed(1)}`).join(" ")}`,
    { turning } = story,
    ended = upTo >= n;
  return (
    <figure className="chance" style={{ "--n": n, "--shown": upTo / n } as CSSProperties}>
      <figcaption>{t("finale.chance")}</figcaption>
      <div className="chance-plot" aria-hidden="true">
        <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none">
          <path className="chance-area" d={`${path} L${n} 50 Z`} />
          <path className="chance-line" d={path} />
        </svg>
        {ended && <i style={{ left: `${(turning.round / n) * 100}%`, top: `${100 - turning.chance * 100}%` }} />}
      </div>
      <ol>
        {story.rounds.map((r) => {
          const label = `${t("live.round", { round: r.round })}: ${r.scoreUser}–${r.scoreOpponent}${r.reason ? `, ${t(REASON[r.reason])}` : ""}`;
          return (
            <li key={r.round} data-mine={r.mine || undefined} data-off={r.round > upTo || undefined} data-turn={(ended && r === turning) || undefined} title={label}>
              <span className="fm-sr">{label}</span>
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

/** Frase do round decisivo e da maior sequência. */
export function StoryNotes({ story, tags, children }: { story: MatchStoryline; tags: [string, string]; children?: ReactNode }) {
  const { t } = useI18n();
  const { turning, streak } = story,
    long = streak.to - streak.from + 1;
  return (
    <div className="chance-notes">
      <p>
        <span>{t(story.sealed ? "finale.sealed" : "finale.turning")}</span>
        <b>{t("live.round", { round: turning.round })}, {turning.scoreUser}–{turning.scoreOpponent}</b>
        {turning.reason && <small>{tags[turning.mine ? 0 : 1]}, {t(REASON[turning.reason])}</small>}
        {children}
      </p>
      {long >= 3 && (
        <p>
          <span>{t("finale.streak")}</span>
          <b>{t("finale.streakOf", { tag: tags[streak.mine ? 0 : 1], n: long })}</b>
          <small>{t("finale.streakAt", { from: streak.from, to: streak.to })}</small>
        </p>
      )}
    </div>
  );
}

/** Baixa o card da partida ou abre o post já escrito. */
export function ShareMatch({ m }: { m: FinaleMatch }) {
  const { t } = useI18n();
  const headline = useHeadline(m.story, m.zebra),
    [state, setState] = useState<"" | "BUSY" | "SAVED" | "FAILED">("");
  const mvp = m.lines.find((l) => l.id === m.mvpId) ?? m.lines[0],
    end = m.story.rounds[m.story.rounds.length - 1],
    tags = m.sides.map((s) => s.tag) as [string, string],
    map = mapDisplayName(m.mapId),
    text = t("finale.post", { a: tags[0], x: end.scoreUser, y: end.scoreOpponent, b: tags[1], map, nick: mvp.nick, rating: num(mvp.rating, 2) }),
    mine = useOwn(mvp.nick, mvp.id);
  const card = () =>
    drawMatchCard({
      tags, headline, mapColor: mapColor(m.mapId), mapImage: `/maps/table/${m.mapId}.webp`,
      crests: m.sides.map((s) => getClubById(s.id, m.clubs) ?? getClubById(s.id)),
      photo: mine ? undefined : playerPhoto(mvp.nick), avatar: document.querySelector<SVGSVGElement>(".finale-star .drawn"),
      word: t(m.story.won ? "ut.vitoria" : "ut.derrota"), where: `${map} · ${m.event}`,
      mvp: mvp.nick, mvpStats: [kdOf(mvp), `${num(mvp.adr, 0)} ADR`, `${num(mvp.rating, 2)} rating`].filter(Boolean).join(" · "), story: m.story,
    });
  const run = async (post: boolean) => {
    // A aba nova tem de nascer dentro do clique, senão o navegador bloqueia.
    const phone = post && window.matchMedia("(pointer: coarse)").matches && !!navigator.canShare;
    if (post && !phone) window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    setState("BUSY");
    try {
      const file = new File([await card()], `road-to-major-${tags.join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "")}.png`, { type: "image/png" });
      if (phone && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return setState("");
      }
      saveBlob(file, file.name);
      setState("SAVED");
    } catch (error) {
      setState((error as Error).name === "AbortError" ? "" : "FAILED");
    }
  };
  return (
    <div className="finale-share">
      <button disabled={state === "BUSY"} onClick={() => void run(true)}>{t("finale.toX")}</button>
      <button disabled={state === "BUSY"} onClick={() => void run(false)}>{t("finale.save")}</button>
      <span role="status">{state === "SAVED" ? t("finale.saved") : state === "FAILED" ? t("finale.failed") : ""}</span>
    </div>
  );
}

/** Fim de jogo em tela cheia: o placar corre os rounds, o craque entra e os lances ficam a um clique. */
export default function MatchFinale({ m, clips = [], onReplay, onDone, doneLabel, doneTo, aside, series, hidden, cut, children }: {
  m: FinaleMatch;
  clips?: HighlightClip[];
  /** Ausente quando não há cena 3D para rever. */
  onReplay?: (clip: HighlightClip) => void;
  onDone: () => void;
  doneLabel: string;
  /** A tela que vem depois, embaixo do nome do botão. */
  doneTo?: string;
  /** A outra saída: rever o plano antes do próximo mapa. */
  aside?: { label: string; go: () => void } | null;
  /** Mapas ganhos por cada lado, já com este. */
  series?: { user: number; opponent: number; bestOf: number };
  /** O replay está na tela: a tela final espera como estava. */
  hidden?: boolean;
  /** Entra atrás de uma vinheta que cobre a tela: sem esmaecer por cima da partida. */
  cut?: boolean;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { story, sides } = m,
    n = story.rounds.length,
    headline = useHeadline(story, m.zebra),
    [at, run] = useState(() => (calmMotion() ? n : 0)),
    [view, show] = useState<"BOARD" | "PLAYS" | "STORY">("BOARD"),
    [tab, setTab] = useState(readTab),
    whole = m.lines.every((l) => l.board),
    done = at >= n,
    now: Pick<StoryRound, "scoreUser" | "scoreOpponent"> = story.rounds[at - 1] ?? { scoreUser: 0, scoreOpponent: 0 },
    mvp = m.lines.find((l) => l.id === m.mvpId) ?? m.lines[0],
    word = t(story.won ? "ut.vitoria" : "ut.derrota"),
    ours = (c: HighlightClip) => m.lines.find((l) => l.id === c.playerId)?.mine !== false,
    // Os nossos primeiro, e o lance mais raro na frente.
    best = [...clips].sort((a, b) => Number(ours(b)) - Number(ours(a)) || HIGHLIGHT_WEIGHT[b.kind] - HIGHLIGHT_WEIGHT[a.kind]).slice(0, 4),
    decisive = clips.find((c) => c.round === story.turning.round),
    // Série fechada: quem segue para a tela seguinte é o placar dela, não o do último mapa.
    over = !!series && Math.max(series.user, series.opponent) > series.bestOf / 2,
    leave = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (done) return;
    // Os últimos rounds andam mais devagar: é onde está a tensão.
    const pace = (RUN_MS / n) * (n - at <= 3 ? 2.4 : 0.8);
    const id = setTimeout(() => run(at + 1), at ? pace : 650);
    return () => clearTimeout(id);
  }, [at, done, n]);
  useEffect(() => {
    if (done && !hidden) leave.current?.focus({ preventScroll: true });
  }, [done, hidden]);
  const side = (i: 0 | 1) => (
    <span className="finale-club" data-lead={(done && story.won === !i) || undefined}>
      {(getClubById(sides[i].id, m.clubs) ?? getClubById(sides[i].id)) && <span data-travel={`escudo-${sides[i].id}`}><Logo id={sides[i].id} clubs={m.clubs} /></span>}
      <b>{sides[i].tag}</b>
    </span>
  );
  return (
    <section
      className="finale"
      data-travel-from="jogo"
      hidden={hidden}
      aria-labelledby="finale-title"
      data-done={done || undefined}
      data-cut={cut || undefined}
      style={{ "--map": mapColor(m.mapId), "--word": Math.max(4, [...word].length) } as CSSProperties}
      onClick={() => run(n)}
    >
      <p className="finale-word" aria-hidden="true">{word}</p>
      <header>
        {side(0)}
        <strong role="status" data-travel={over ? undefined : "placar"} aria-label={done ? `${word}, ${now.scoreUser}–${now.scoreOpponent}` : undefined}>
          <span key={`a${now.scoreUser}`}>{now.scoreUser}</span><em>–</em><span key={`b${now.scoreOpponent}`}>{now.scoreOpponent}</span>
        </strong>
        {side(1)}
        <small>{mapDisplayName(m.mapId)} · {m.event}</small>
      </header>
      <figure className="finale-star">
        <Portrait nick={mvp.nick} playerId={mvp.id} displayClubId={sides[mvp.mine ? 0 : 1].id} clubs={m.clubs} size="lg" />
        <NewShirt nick={mvp.nick} clubId={sides[mvp.mine ? 0 : 1].id} club={sides[mvp.mine ? 0 : 1].club ?? m.clubs?.find((c) => c.id === sides[mvp.mine ? 0 : 1].id)} />
        <figcaption>
          <small>{t(m.you && !m.you.best ? "finale.you" : "fm.sim.mvp")}</small>
          <b style={{ "--len": Math.max(5, [...mvp.nick].length) } as CSSProperties}>{mvp.nick}</b>
          <dl>
            {[["Rating", num(mvp.rating, 2)], ...(mvp.board ? [["K/D", kdOf(mvp)]] : []), ["ADR", num(mvp.adr, 0)], ["KAST", `${num(mvp.kast, 0)}%`]].map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          {m.you?.duel && (
            <p data-won={m.you.duel.won || undefined}>{t(m.you.duel.won ? "solo.c.DUELO_GANHO" : "solo.c.DUELO_PERDIDO", { name: m.you.duel.nick, value: num(m.you.duel.rating, 2) })}</p>
          )}
        </figcaption>
      </figure>
      <div className="finale-body">
        <h2 id="finale-title">{headline}</h2>
        {m.plan && <PlanVerdict plan={m.plan} won={story.won} odds={m.odds} />}
        <div className="finale-tabs" role="group">
          {([["BOARD", "tab.title"], ...(m.plays?.length ? [["PLAYS", "plays.title"] as const] : []), ["STORY", "finale.story"]] as const)
            .map(([id, key]) => <button key={id} aria-pressed={view === id} onClick={() => show(id)}>{t(key)}</button>)}
        </div>
        {view === "BOARD" ? (
          <div className="finale-board">
            {whole && <BoardPick tab={tab} show={(on) => { saveTab(on); setTab(on); }} />}
            <div className="finale-tables">
              {[true, false].map((mine) => (
                <ScoreTable key={String(mine)} head={sides[mine ? 0 : 1].tag} tab={tab && whole} lines={m.lines.filter((l) => l.mine === mine).map((l) => ({ ...l, ...l.board }))} name={(l) => l.nick} />
              ))}
            </div>
          </div>
        ) : view === "PLAYS" ? <PlayRecap rows={m.plays!} /> : (
          <>
            <ChanceChart story={story} upTo={at} />
            <StoryNotes story={story} tags={[sides[0].tag, sides[1].tag]}>
              {decisive && onReplay && <button onClick={() => onReplay(decisive)}>{t("finale.watch")}</button>}
            </StoryNotes>
            {done && <MatchCauses tallies={m.tallies ?? null} won={story.won} />}
            {onReplay && clips.length > 0 && (
              <div className="finale-clips">
                <h3>{t("finale.clips")}</h3>
                <ul>
                  {best.map((c) => (
                    <li key={c.id}>
                      <button onClick={() => onReplay(c)}>
                        <Portrait nick={c.nick} playerId={c.playerId} displayClubId={sides[ours(c) ? 0 : 1].id} clubs={m.clubs} size="sm" />
                        <b>{td(c.label)}</b>
                        <small>{t("live.round", { round: c.round })}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {children}
          </>
        )}
      </div>
      <footer>
        <ShareMatch m={m} />
        {series && (
          <p className="finale-series">
            <small>{t("study.series")}</small>
            <b>{sides[0].tag} <span data-travel={over ? "placar" : undefined}>{series.user}–{series.opponent}</span> {sides[1].tag}</b>
          </p>
        )}
        {aside && done && <button className="finale-aside" onClick={aside.go}>{aside.label}</button>}
        <button className="finale-go" ref={leave} onClick={onDone}>
          <span>{doneLabel}{doneTo && <small>{doneTo}</small>}</span> <Icon name="Avançar" size={20} />
        </button>
      </footer>
    </section>
  );
}
