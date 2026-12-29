import { isPistolRound } from "../../engine/overtime";
import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubClaimRivalsCheckpoint, syncUtClubClaimRivalsWeekly, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { td, tk, useI18n } from "../../i18n";
import { DivisionBadge } from "./DivisionBadge";
import { lazy, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Dispatch, SetStateAction } from "react";
import type { ProfileMatch } from "../../engine/profile";
import { createUtOnlineClient } from "../../engine/ut/onlineClient";
import type { OnlineMode, OnlineSession, OnlineStatus, UtOnlineClient } from "../../engine/ut/onlineClient";
import type { OnlineClub, ServerMessage, UtQueueMode } from "../../engine/ut/protocol";
import { getToken } from "../../../state/account";
import * as U from "../../engine/ut/utEngine";
import type { LiveMatchState } from "../../types";
import { callName } from "../../engine/callStory";
import MatchLoading from "../MatchLoading";
import { loadLive } from "../matchWarmup";
import { go } from "../motion/screen";
import VetoStage from "../VetoStage";
import FreezeScene from "./FreezeScene";
import type { FreezeChoice } from "./FreezeScene";
import type { OnlineRoom } from "./onlineText";
import LinkNotice from "./LinkNotice";
import { Bar } from "../ui";
import {
  cardSticker,
  mapName,
  MODE_LABEL,
  num,
  roleName,
  ROLES,
  signed,
  type Run,
} from "./adapters";

import {
  Countdown,
  Message,
  Phrase,
  RewardDetail,
  SquadStrip,
  Stats,
  Tag,
} from "./UtParts";
const Live = lazy(loadLive);

type Props = {
  s: U.UtState;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  run: Run;
  record: (m: ProfileMatch) => void;
  /** A partida saiu da tela sem resultado: o motivo, para ler na aba que abre. */
  onDropped: (why: string) => void;
  muted: boolean;
  onToggleMute: () => void;
  onSync?: (club: ServerClubSnapshot) => void;
};
const STATUS: Record<OnlineStatus, string> = {
  IDLE: tk("ut.rv.idle"),
  CONNECTING: "Conectando…",
  QUEUED: "Na fila. Procurando alguém do seu ELO…",
  WAITING_FRIEND: "Sala criada. Mande o código para quem vai jogar.",
  PLAYING: "Partida em andamento.",
  RECONNECTING: "Conexão caiu. Voltando…",
  FINISHED: tk("ut.rv.finished"),
  FALLBACK: tk("ut.rv.fallback"),
  CLOSED: "Você saiu.",
};
/** A chave da partida em andamento fica só nesta aba: recarregar volta para o mesmo round. */
const SEAT = "rtm.ut.online";
function savedSeat(): OnlineSession | null {
  try {
    const seat = JSON.parse(sessionStorage.getItem(SEAT) ?? "null") as Partial<OnlineSession> | null;
    if (typeof seat?.roomCode !== "string" || typeof seat.token !== "string") return null;
    const mode = (["RANKED", "FRIENDLY", "PRACTICE"] as OnlineMode[]).find((m) => m === seat.mode);
    return { roomCode: seat.roomCode, token: seat.token, ...(mode && { mode }) };
  } catch {
    return null;
  }
}
function saveSeat(seat: OnlineSession | null): void {
  try {
    if (seat) sessionStorage.setItem(SEAT, JSON.stringify(seat));
    else sessionStorage.removeItem(SEAT);
  } catch {
    // Navegador sem armazenamento: a partida segue, só não sobrevive a recarregar a página.
  }
}
const OPEN: FreezeChoice = { opening: "DEFAULT", buy: "FULL" };
const BUSY: OnlineStatus[] = [
  "CONNECTING",
  "QUEUED",
  "WAITING_FRIEND",
  "PLAYING",
  "RECONNECTING",
];

function Ladder({ s, run, onSync }: Pick<Props, "s" | "run" | "onSync">) {
  const { t } = useI18n(),
    l = U.rivalsLadder(s),
    { streak } = l;
  return (
    <section className="utv2-ladder">
      <div className="rank-stage">
        <DivisionBadge division={s.division} />
        <div><b>DIVISION RIVALS · {t("ut.elo", { elo: s.elo })}</b>
          <h2>{td(U.divisionLabel(s.division))}</h2>
          <strong>{t("ut.points", { n: num(l.points) })}</strong>
        </div>
      <div className="split">
        <div>
          <Bar
            label={
              l.next
                ? t("ut.comp.upTo", { division: td(U.divisionLabel(l.next)) })
                : t("ut.rv.top")
            }
            value={l.progress * 100}
            text={l.next ? t("ut.faltamParaNivel", { elo: num(l.toNext) }) : td("Elite")}
          />
          <p>
            {t("ut.rv.rules")}
          </p>
        </div>
        <div className="utv2-streak" data-active={streak.bonusActive}>
          <strong>
            {t(streak.current === 1 ? "ut.rv.streak.one" : "ut.rv.streak.other", { n: streak.current })}
          </strong>
          <Tag tone={streak.bonusActive ? "hot" : undefined}>
            {streak.bonusActive
              ? t("ut.rv.bonusOn", { x: U.RIVALS_STREAK_MULTIPLIER })
              : t("ut.rv.bonusIn", { x: U.RIVALS_STREAK_MULTIPLIER, n: streak.toBonus })}
          </Tag>
          <p>
            {t("ut.rv.streakNote", { n: U.RIVALS_STREAK_FROM, best: streak.best })}
          </p>
        </div>
      </div>
      </div>
      <ol className="utv2-track" aria-label={t("ut.rv.ladder")}>
        {l.steps.map((step, index) => (
          <li
            key={step.division}
            style={{ "--step": index } as React.CSSProperties}
            data-next={step.division === l.next}
            data-status={step.status}
            data-checkpoint={!!step.checkpoint}
            aria-current={step.status === "ATUAL" ? "step" : undefined}
          >
            <DivisionBadge division={step.division} />
            <small>{num(step.threshold)}</small>
            {step.status === "ATUAL" ? <span>{t("ut.rv.here")}</span> : step.division === l.next && <span>{t("ut.rv.climb")}</span>}
          </li>
        ))}
      </ol>
      <h3>{t("ut.rv.checkpoints")}</h3>
      <div className="utv2-checkpoints">
        {l.steps.map(
          ({ checkpoint, division, label, threshold }) =>
            checkpoint && (
              <div key={division} data-status={checkpoint.status}>
                <b><i className="ut-award" aria-hidden="true" />{td(label)}</b>
                <small>{t("ut.rv.checkpointAt", { n: num(threshold) })}</small>
                <p>{td(U.describeReward(checkpoint.reward))}</p>
                <button
                  disabled={checkpoint.status !== "LIBERADO"}
                  onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimRivalsCheckpoint(s, division), server: () => syncUtClubClaimRivalsCheckpoint(division) })}
                >
                  {checkpoint.status === "RESGATADO"
                    ? t("ut.resgatado2")
                    : checkpoint.status === "LIBERADO"
                      ? t("ut.resgatar2")
                      : t("ut.bloqueado")}
                </button>
              </div>
            ),
        )}
      </div>
    </section>
  );
}

function Weekly({ s, run, onSync }: Pick<Props, "s" | "run" | "onSync">) {
  const { t } = useI18n(),
    l = U.rivalsLadder(s),
    w = U.getRivalsWeek(s),
    top = U.RIVALS_WEEKLY_MILESTONES[2],
    [open, show] = useState<U.RivalsMilestone>(
      () =>
        U.RIVALS_WEEKLY_MILESTONES.find((m) => !w.claimed.includes(m)) ?? top,
    ),
    chosen = l.weekly.find((m) => m.milestone === open)!,
    next = U.UT_DIVISIONS[U.UT_DIVISIONS.indexOf(w.division) + 1];
  return (
    <section className="utv2-weekly">
      <h2>
        {t("ut.rv.week")}{" "}
        <small>
          <Phrase text={t("ut.rv.turns")} parts={{ time: <Countdown to={l.resetsAt} /> }} />
        </small>
      </h2>
      <Bar
        label={t("ut.vitoriasDaSemana")}
        value={w.wins}
        max={top}
        text={t("ut.recorde", { wins: w.wins, losses: w.losses })}
      />
      <div className="utv2-milestones" role="group" aria-label={t("ut.rv.goals")}>
        {l.weekly.map((m) => (
          <button
            key={m.milestone}
            className={m.milestone === open ? "on" : ""}
            aria-pressed={m.milestone === open}
            data-status={m.status}
            onClick={() => show(m.milestone)}
          >
            <b>{t("ut.wins.other", { n: m.milestone })}</b>
            <span className="ut-loot">
              {m.current.packs && <i className="ut-award" aria-hidden="true" />}
              {!!m.current.coins && <><i className="ut-coin" aria-hidden="true" />{num(m.current.coins)}</>}
            </span>
            <small>
              {m.status === "RESGATADO"
                ? t("ut.resgatado2")
                : m.status === "LIBERADO"
                  ? t("ut.rv.available")
                  : t(m.milestone - w.wins === 1 ? "ut.rv.locked.one" : "ut.rv.locked.other", { n: m.milestone - w.wins })}
            </small>
          </button>
        ))}
      </div>
      <div className="utv2-compare">
        <div>
          <h3>{t("ut.rv.current", { division: td(U.divisionLabel(w.division)) })}</h3>
          <RewardDetail s={s} reward={chosen.current} />
        </div>
        {chosen.next && (
          <div className="utv2-compare-next">
            <h3>{t("ut.rv.next", { division: td(U.divisionLabel(next)) })}</h3>
            <RewardDetail s={s} reward={chosen.next} />
          </div>
        )}
      </div>
      <p>
        {t("ut.rv.weekNote")}
      </p>
      <button
        className="action"
        disabled={!l.weekly.some((m) => m.status === "LIBERADO")}
        onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimRivalsWeeklyReward(s), server: () => syncUtClubClaimRivalsWeekly() })}
      >
        {t("ut.rv.claim")}
      </button>
    </section>
  );
}

export type OnlineMatchRoomProps = Omit<Props, "run"> & {
  queueMode?: UtQueueMode;
  clubOverride?: OnlineClub | null;
  showFriendlyRoom?: boolean;
  title?: string;
  queueLabel?: string;
  disabledReason?: string | null;
};

export function OnlineMatchRoom({
  s,
  set,
  record,
  onDropped,
  muted,
  onToggleMute,
  queueMode = "rivals",
  clubOverride,
  showFriendlyRoom = true,
  title,
  queueLabel,
  disabledReason,
}: OnlineMatchRoomProps) {
  const { t } = useI18n(),
    [client, hold] = useState<UtOnlineClient | null>(null),
    latest = useRef(s),
    [status, move] = useState<OnlineStatus>("IDLE"),
    [note, report] = useState(""),
    [down, lose] = useState(false),
    [room, name] = useState(""),
    [code, C] = useState(""),
    [match, M] = useState<LiveMatchState>(),
    [phase, P] =
      useState<
        Extract<ServerMessage, { type: "VETO_STATE" | "FREEZE_START" }>
      >(),
    [sec, T] = useState(0),
    [choice, choose] = useState(OPEN),
    [locked, lock] = useState(false),
    [rivalReady, theyAre] = useState(false),
    [info, tell] = useState<Omit<OnlineRoom, "sent"> | null>(null),
    [sent, call] = useState<OnlineRoom["sent"]>(null),
    [copied, copy] = useState(false),
    [rival, meet] = useState(""),
    [silence, hush] = useState<number | null>(null),
    [away, miss] = useState<{ sec: number; excused: boolean } | null>(null),
    shown = useRef<LiveMatchState>(undefined);
  useEffect(() => {
    const id = setInterval(() => T((left) => Math.max(0, left - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  // Trocar de cliente ou sair da aba encerra a conexão anterior.
  useEffect(() => () => client?.disconnect(), [client]);
  function connect(action: "fila" | "criar" | "entrar" | "treino" | "voltar") {
    const seat = action === "voltar" ? savedSeat() : null;
    if (action === "voltar" && !seat) return;
    const club = clubOverride !== undefined ? clubOverride : U.toOnlineClub(s);
    if (!club) return report(tk("ut.completeOQuinteto"));
    M(undefined);
    P(undefined);
    tell(null);
    call(null);
    name("");
    copy(false);
    // W.O. e penalidade ranked só existem na fila ranked. Amistoso por código e treino nunca contam como ranked.
    const rankedNow = () => c.mode === "RANKED" && !!s.arena?.credentials;
    const c = createUtOnlineClient({
      club,
      account: s.arena?.credentials,
      accountToken: getToken(),
      fallbackBattles: () => s.squadBattles,
      callbacks: {
        onStatus: (next) => {
          move(next);
          report("");
        },
        onRoomCreated: name,
        onSession: saveSeat,
        onOpponent: (o) => {
          meet(o.clubTag);
          // Quem volta não sabe se o rival voltou antes: se ainda estiver fora, o servidor repete em um segundo.
          miss(null);
        },
        onSilence: hush,
        onOpponentConnection: (here, left, excused) => miss(here ? null : { sec: left, excused }),
        onError: (why, m) => {
          if (why === "REPLACED") {
            P(undefined);
            M(undefined);
          }
          report(m);
        },
        onVeto: (v) => {
          P({ ...v, type: "VETO_STATE" });
          T(v.secondsLeft);
        },
        onFreezeStart: (v) => {
          choose({ opening: "DEFAULT", buy: isPistolRound(v.round) ? "FORCE" : "FULL" });
          lock(false);
          theyAre(false);
          P({ ...v, type: "FREEZE_START" });
          T(v.secondsLeft);
        },
        onFreezeAck: (v) => {
          choose({ opening: v.opening, buy: v.buyType });
          lock(true);
        },
        onOpponentReady: () => theyAre(true),
        onQuickCallAck: (what, round, site) => {
          const m = shown.current;
          if (!m) return;
          call({ round, at: performance.now(), name: callName({ side: m.userSide, call: what, site, decoy: site === "A" ? "B" : "A", planted: m.c4State === "planted" }) });
        },
        onMatchState: ({ match: next, ...rest }) => {
          shown.current = next;
          M(next);
          tell(rest);
          if (rest.phase === "FREEZE" || rest.phase === "TIMEOUT") T(rest.secondsLeft);
          else P(undefined);
        },
        onMatchEnd: (r) => {
          P(undefined);
          miss(null);
          // Abandono antes do primeiro round decidido: não há partida para rever, e o aviso está na sala.
          if (!r.scoreYou && !r.scoreOpponent) M(undefined);
          if (r.practice) return report(tk("online.practiceEnd"));
          // Amistoso com amigo, por código: mostra o placar e não mexe no clube.
          if (r.friendly || r.ranked === false || c.mode === "FRIENDLY")
            return report(t("online.friendlyEnd", { a: r.scoreYou, b: r.scoreOpponent }));
          const n = U.applyOnlineResult(latest.current, r).state;
          set(n);
          if (r.voided) return report(t(r.voided === "EARLY" ? "ut.rv.voidedEarly" : "ut.rv.voidedRepeat"));
          record({
            id: r.matchId,
            mode: "UT_PVP",
            won: r.won,
            utDivision: n.division,
          });
          report(
            `${r.won ? "Vitória" : "Derrota"} ${r.scoreYou} × ${r.scoreOpponent}`,
          );
        },
        onFallback: ({ reason }) => {
          if (reason === "MATCH_LOST" || reason === "MATCH_ANNULLED") {
            // Na fila com conta da Arena, quem cai sozinho perde por W.O. no servidor.
            onDropped(reason === "MATCH_ANNULLED" ? tk("ut.rv.matchVoid") : rankedNow() ? tk("ut.rv.matchLostRanked") : tk("ut.rv.matchLost"));
            return go("#ut/hub");
          }
          // Fila vazia e servidor fora do ar são coisas diferentes para quem espera.
          lose(reason !== "QUEUE_TIMEOUT");
          report(reason === "QUEUE_TIMEOUT" ? tk("ut.ninguemDoOutroLadoAgoraJogue") : tk("ut.servidorFora"));
        },
      },
    });
    hold(c);
    if (seat) c.resume(seat);
    else if (action === "treino") c.playBot();
    else if (action === "fila") c.joinQueue(queueMode);
    else if (action === "criar") c.createRoom();
    else c.joinRoom(code);
  }
  // Recarregou a página no meio da partida: volta sozinho para ela.
  const comeBack = useEffectEvent(() => connect("voltar"));
  // Fora do efeito em si: voltar para a partida mexe no estado da tela.
  useEffect(() => {
    const id = setTimeout(comeBack, 0);
    return () => clearTimeout(id);
  }, []);
  /** O que está marcado já vai para o servidor: vale se o tempo acabar antes do pronto. */
  function mark(next: FreezeChoice) {
    choose(next);
    if (phase?.type === "FREEZE_START") client?.draftFreeze(phase.round, next.buy, next.opening);
  }
  /** Sair pelo botão é desistir: o rival não fica esperando a volta de quem não vem. */
  function quit() {
    client?.leave();
    go("#ut/hub");
  }
  const squad = U.getActiveSquad(s),
    ready = !!(clubOverride !== undefined ? clubOverride : U.toOnlineClub(s)) && !disabledReason,
    missing = ROLES.filter((r) => !s.activeSquad[r]),
    chem = U.getLineupChemistry(s),
    busy = BUSY.includes(status);
  return (
    <section className="utv2-room">
      <h2>
        {title ?? t("ut.rv.rankedTitle")}{" "}
        <Tag tone="hot">{t("ut.mode.onlinePvp")}</Tag>{" "}
        <span className="utv2-status" data-status={status} role="status">
          {status === "FALLBACK" && down ? t("ut.servidorForaCurto") : td(STATUS[status])}
        </span>
      </h2>
      {disabledReason && <p className="bad">{disabledReason}</p>}
      <SquadStrip cards={squad} />
      <Stats
        items={[
          [tk("ut.rv.avgOvr"), U.averageOverall(squad)],
          [tk("career.quimica"), `${chem.total}/100`],
          [tk("demo.funcoes"), `${5 - missing.length}/5`],
        ]}
      />
      {missing.length > 0 && (
        <p className="bad">
          {t("ut.rv.missing", { roles: missing.map(roleName).join(", ") })}{" "}
          <a href="#ut/elenco">{t("ut.rv.complete")}</a>
        </p>
      )}
      {!missing.length &&
        chem.roleWarnings.map((w) => (
          <p key={w.message} className="bad">
            {td(w.message)}
          </p>
        ))}
      <div className="utv2-ranked">
        {queueMode === "rivals" && <p className="utv2-ranked-note">{t("ut.rv.rankedNote")}</p>}
        <div className="flex">
          <button
            className="action utv2-ranked-go"
            disabled={!ready || busy}
            onClick={() => connect("fila")}
          >
            {queueLabel ?? t("ut.rv.rankedQueue")}
          </button>
          <button disabled={!busy} onClick={() => client?.leave()}>
            {t("live.sair")}
          </button>
        </div>
      </div>
      {showFriendlyRoom && (
        <details className="utv2-casual" open={!!room && status === "WAITING_FRIEND" ? true : undefined}>
          <summary>{t("ut.rv.friendly")}</summary>
          <p>{t("ut.rv.friendlyNote")}</p>
          <div className="flex">
            <button disabled={!ready || busy} onClick={() => connect("criar")}>
              {t("ut.criarSala")}
            </button>
            <input
              aria-label={t("ut.rv.codeLabel")}
              placeholder={t("ut.codigo")}
              maxLength={6}
              value={code}
              onChange={(e) => C(e.target.value.toUpperCase())}
            />
            <button
              disabled={code.length !== 6 || !ready || busy}
              onClick={() => connect("entrar")}
            >
              {t("ut.entrar")}
            </button>
            <button disabled={!ready || busy} onClick={() => connect("treino")}>
              {t("online.bot")}
            </button>
          </div>
        </details>
      )}
      {status === "FALLBACK" && !down && (
        <div className="utv2-empty-queue" role="region" aria-label={t("ut.rv.emptyQueueTitle")}>
          <b>{t("ut.rv.emptyQueueTitle")}</b>
          <div className="flex">
            <button className="action" disabled={!ready} onClick={() => connect("fila")}>
              {t("ut.rv.keepWaiting")}
            </button>
            <button disabled={!ready} onClick={() => connect("treino")}>
              {t("online.bot")}
            </button>
            <a href="#ut/battles">{t("ut.rv.playSquadBattles")}</a>
          </div>
        </div>
      )}
      {room && status === "WAITING_FRIEND" && (
        <p>
          <Phrase text={t("ut.rv.code")} parts={{ code: <b className="utv2-code">{room}</b> }} />{" "}
          <button onClick={() => void navigator.clipboard?.writeText(room).then(() => copy(true), () => {})}>{t(copied ? "online.copied" : "online.copy")}</button>
        </p>
      )}
      {note && <p role="status"><Message text={note} /></p>}
      {phase?.type === "VETO_STATE" && createPortal(
        <div className="fm-shell" style={{ display: "contents" }}>
          <VetoStage
            veto={phase.veto}
            tip={null}
            sec={sec}
            onStep={(id) => client?.banMap(id)}
            us={{ id: "ut", tag: s.clubTag }}
            them={{ id: "rival", tag: rival || t("ut.rv.opponent") }}
            goLabel={null}
            onGo={() => {}}
            close={() => {}}
          />
        </div>,
        document.querySelector(".rtm") ?? document.body,
      )}
      {phase?.type === "FREEZE_START" && (
        <FreezeScene
          key={phase.round}
          freeze={phase}
          sec={sec}
          match={match}
          room={info && { ...info, sent }}
          choice={choice}
          sent={locked}
          rivalReady={rivalReady}
          onChoice={mark}
          onReady={() => {
            lock(true);
            client?.decideFreeze(phase.round, choice.buy, choice.opening);
          }}
          onPause={() => client?.requestTimeout()}
          onResume={() => client?.resumeTimeout()}
        />
      )}
      <LinkNotice silence={silence} away={away} back={info?.resumeIn} />
      {match && client && info && (
        <MatchLoading key={match.id} m={match} home="" tag={s.clubTag} online exit={quit}>
          <Live
            key={match.id}
            initial={match}
            online={{ client, room: { ...info, sent } }}
            life={null}
            weaponSticker={cardSticker(s)}
            cosmetics={U.viewmodelCosmetics(s)}
            muted={muted}
            onToggleMute={onToggleMute}
            tag={s.clubTag}
            home=""
            solo={null}
            manager={false}
            saveSolo={() => {}}
            checkpoint={() => {}}
            exit={quit}
            finish={() => M(undefined)}
          />
        </MatchLoading>
      )}
    </section>
  );
}

export function MatchHistory({
  records,
  empty,
}: {
  records: U.UtMatchRecord[];
  empty: string;
}) {
  const { t } = useI18n();
  if (!records.length) return <div className="ut-no-games"><strong aria-hidden="true">– × –</strong><div><b>{t("ut.hist.head")}</b><p>{empty}</p></div></div>;
  return (
    <div className="utv2-scroll">
      <table className="utv2-history">
        <thead>
          <tr>
            <th scope="col">{t("ut.hist.result")}</th>
            <th scope="col">{t("staff.adversario")}</th>
            <th scope="col">{t("ut.hist.mode")}</th>
            <th scope="col">{t("tactics.mapa")}</th>
            <th scope="col">{td("ELO")}</th>
            <th scope="col">{t("ut.hist.points")}</th>
            <th scope="col">{t("ut.moedas2")}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((h) => (
            <tr key={h.id}>
              <td>
                <span aria-label={t(h.result === "V" ? "ut.vitoria" : "ut.derrota")} className={h.result}>{h.result === "V" ? "W" : "L"}</span> {h.scoreUser} {td("×")}{" "}
                {h.scoreOpponent}
                {h.forfeit && ` ${t(h.voided ? "ut.hist.voided" : "ut.hist.forfeit")}`}
              </td>
              <td>{h.opponentName}</td>
              <td>{td(MODE_LABEL[h.mode])}</td>
              <td>{mapName(h.mapId)}</td>
              <td className={h.eloDelta > 0 ? "good" : h.eloDelta < 0 ? "bad" : ""}>{h.eloDelta ? signed(h.eloDelta) : "—"}</td>
              <td>{h.points ? signed(h.points) : "—"}</td>
              <td>{h.coins ? signed(h.coins) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tudo o que o clube já jogou, com o que cada partida deu. */
export function History({ s }: { s: U.UtState }) {
  const { t } = useI18n();
  return (
    <section>
      <h2>
        {t("ut.hist.title")} <small>{t("ut.recorde", { wins: s.record.wins, losses: s.record.losses })}</small>
      </h2>
      {s.history.length ? (
        <MatchHistory records={s.history.slice(0, 30)} empty={t("ut.hist.empty")} />
      ) : (
        <div className="debut">
          <b>{s.clubName} · {t("ut.elo", { elo: s.elo })}</b>
          <strong>{t("ut.hist.wl", { w: s.record.wins, l: s.record.losses })}</strong>
          <p>{t("ut.hist.debut")}</p>
          <div className="flex">
            <a className="action" href="#ut/online">{t("ut.hist.play")}</a>
            <a href="#ut/battles">{t("ut.squadBattles")}</a>
          </div>
        </div>
      )}
    </section>
  );
}

export default function RivalsPanel(props: Props) {
  const { t } = useI18n(),
    { s, run } = props;
  return (
    <div className="rivals">
      <Ladder s={s} run={run} onSync={props.onSync} />
      <div className="split">
        <OnlineMatchRoom {...props} queueMode="rivals" />
        <Weekly s={s} run={run} onSync={props.onSync} />
      </div>
      <section>
        <h2>{t("solo.ultimasPartidas")}</h2>
        <MatchHistory records={s.history.slice(0, 5)} empty={t("ut.hist.empty")} />
      </section>
    </div>
  );
}
