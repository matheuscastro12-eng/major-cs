import { td, tk, useI18n } from "../../i18n";
import { DivisionBadge } from "./DivisionBadge";
import { lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Dispatch, SetStateAction } from "react";
import type { ProfileMatch } from "../../engine/profile";
import { createUtOnlineClient } from "../../engine/ut/onlineClient";
import type { OnlineStatus, UtOnlineClient } from "../../engine/ut/onlineClient";
import type { ServerMessage } from "../../engine/ut/protocol";
import * as U from "../../engine/ut/utEngine";
import type { BuyType, LiveMatchState, TeamStyle } from "../../types";
import type { VetoSides } from "../../engine/mapVeto";
import HouseVeto from "../HouseVeto";
import MatchLoading from "../MatchLoading";
import { loadLive } from "../matchWarmup";
import { go } from "../motion/screen";
import VetoStage from "../VetoStage";
import FreezeScene from "./FreezeScene";
import LinkNotice from "./LinkNotice";
import Portrait from "../PlayerJerseyPortrait";
import { Bar } from "../ui";
import {
  cardSticker,
  mapName,
  MODE_LABEL,
  num,
  ROLES,
  signed,
  type Run,
} from "./adapters";
import { MatchButtons } from "./CompetitivePanel";
import MatchRead from "./MatchRead";
import {
  Countdown,
  Message,
  Phrase,
  RewardDetail,
  SquadStrip,
  Stats,
  Tag,
  ViewTabs,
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
const BUSY: OnlineStatus[] = [
  "CONNECTING",
  "QUEUED",
  "WAITING_FRIEND",
  "PLAYING",
  "RECONNECTING",
];

function Ladder({ s, run }: Pick<Props, "s" | "run">) {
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
            {t("ut.rv.rules", { n: U.RIVALS_HOUSE_POINTS })}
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
                  onClick={() => run(U.claimRivalsCheckpoint(s, division))}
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

function Weekly({ s, run }: Pick<Props, "s" | "run">) {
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
          <RewardDetail reward={chosen.current} />
        </div>
        {chosen.next && (
          <div className="utv2-compare-next">
            <h3>{t("ut.rv.next", { division: td(U.divisionLabel(next)) })}</h3>
            <RewardDetail reward={chosen.next} />
          </div>
        )}
      </div>
      <p>
        {t("ut.rv.weekNote")}
      </p>
      <button
        className="action"
        disabled={!l.weekly.some((m) => m.status === "LIBERADO")}
        onClick={() => run(U.claimRivalsWeeklyReward(s))}
      >
        {t("ut.rv.claim")}
      </button>
    </section>
  );
}

function Room({
  s,
  set,
  record,
  onDropped,
  muted,
  onToggleMute,
}: Omit<Props, "run">) {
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
    [sent, bought] = useState<BuyType | null>(null),
    [rival, meet] = useState(""),
    [timeout, board] = useState(false),
    [silence, hush] = useState<number | null>(null),
    [away, miss] = useState<{ sec: number; excused: boolean } | null>(null),
    [plan, A] = useState(""),
    [style, playAs] = useState<TeamStyle>("PADRAO"),
    // A forma de jogar passa de um round para o outro, e o servidor precisa saber dela antes da confirmação.
    kept = useRef(style);
  useEffect(() => {
    const id = setInterval(() => T((left) => Math.max(0, left - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  // Trocar de cliente ou sair da aba encerra a conexão anterior.
  useEffect(() => () => client?.disconnect(), [client]);
  function connect(action: "fila" | "criar" | "entrar") {
    const club = U.toOnlineClub(s);
    if (!club) return report(tk("ut.completeOQuinteto"));
    M(undefined);
    P(undefined);
    name("");
    const ranked = action === "fila" && !!s.arena?.credentials;
    const c = createUtOnlineClient({
      club,
      account: s.arena?.credentials,
      fallbackBattles: () => s.squadBattles,
      callbacks: {
        onStatus: (next) => {
          move(next);
          report("");
        },
        onRoomCreated: name,
        onOpponent: (o) => {
          meet(o.clubTag);
          // Quem volta não sabe se o rival voltou antes: se ainda estiver fora, o servidor repete em um segundo.
          miss(null);
        },
        onSilence: hush,
        onOpponentConnection: (here, left, excused) => miss(here ? null : { sec: left, excused }),
        onError: (_, m) => report(m),
        onVeto: (v) => {
          P({ ...v, type: "VETO_STATE" });
          T(v.secondsLeft);
        },
        onFreezeStart: (v) => {
          bought(null);
          P({ ...v, type: "FREEZE_START" });
          T(v.secondsLeft);
          A("");
          if (kept.current !== "PADRAO") c.draftFreeze(v.round, null, kept.current);
        },
        onTimeoutStart: (v) => {
          board(v.by === "YOU");
          T(v.secondsLeft);
        },
        onTimeoutEnd: () => board(false),
        onFreezeAck: (v) => bought(v.buyType),
        onMatchState: (v) => {
          M(v.match);
          if (v.phase === "LIVE") P(undefined);
        },
        onMatchEnd: (r) => {
          P(undefined);
          miss(null);
          // Abandono antes do primeiro round decidido: não há partida para rever, e o aviso está na sala.
          if (!r.scoreYou && !r.scoreOpponent) M(undefined);
          const n = U.applyOnlineResult(latest.current, r).state;
          set(n);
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
            onDropped(reason === "MATCH_ANNULLED" ? tk("ut.rv.matchVoid") : ranked ? tk("ut.rv.matchLostRanked") : tk("ut.rv.matchLost"));
            return go("#ut/hub");
          }
          // Fila vazia e servidor fora do ar são coisas diferentes para quem espera.
          lose(reason !== "QUEUE_TIMEOUT");
          report(reason === "QUEUE_TIMEOUT" ? tk("ut.ninguemDoOutroLadoAgoraJogue") : tk("ut.servidorFora"));
        },
      },
    });
    hold(c);
    if (action === "fila") c.joinQueue();
    else if (action === "criar") c.createRoom();
    else c.joinRoom(code);
  }
  /** O que está marcado já vai para o servidor: vale se o tempo acabar antes da compra. */
  function mark(nextPlan: string, nextStyle: TeamStyle) {
    A(nextPlan);
    playAs(nextStyle);
    kept.current = nextStyle;
    if (phase?.type === "FREEZE_START") client?.draftFreeze(phase.round, nextPlan || null, nextStyle);
  }
  /** Sair pelo botão é desistir: o rival não fica esperando a volta de quem não vem. */
  function quit() {
    client?.leave();
    go("#ut/hub");
  }
  const squad = U.getActiveSquad(s),
    ready = !!U.toOnlineClub(s),
    missing = ROLES.filter((r) => !s.activeSquad[r]),
    chem = U.getLineupChemistry(s),
    busy = BUSY.includes(status);
  return (
    <section className="utv2-room">
      <h2>
        {t("ut.rv.room")}{" "}
        <span className="utv2-status" data-status={status} role="status">
          {status === "FALLBACK" && down ? t("ut.servidorForaCurto") : td(STATUS[status])}
        </span>
      </h2>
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
          {t("ut.rv.missing", { roles: missing.join(", ") })}{" "}
          <a href="#ut/elenco">{t("ut.rv.complete")}</a>
        </p>
      )}
      {!missing.length &&
        chem.roleWarnings.map((w) => (
          <p key={w.message} className="bad">
            {td(w.message)}
          </p>
        ))}
      <div className="flex">
        <button
          className="action"
          disabled={!ready || busy}
          onClick={() => connect("fila")}
        >
          {t("ut.buscarPorElo")}
        </button>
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
        <button disabled={!busy} onClick={() => client?.leave()}>
          {t("live.sair")}
        </button>
      </div>
      {room && status === "WAITING_FRIEND" && (
        <p>
          <Phrase text={t("ut.rv.code")} parts={{ code: <b className="utv2-code">{room}</b> }} />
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
          style={style}
          plan={plan}
          sent={sent}
          onStyle={(next) => mark(plan, next)}
          onPlan={(next) => mark(next, style)}
          onBuy={(buy) => {
            bought(buy);
            client?.decideFreeze(phase.round, buy, plan || null, style);
          }}
        />
      )}
      <LinkNotice silence={silence} away={away} />
      {match && client && (
        <MatchLoading key={match.id} m={match} home="" tag={s.clubTag} online exit={quit}>
          <Live
            key={match.id}
            initial={match}
            online={{ client, timeout }}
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
            finish={() => go("#ut/hub", () => M(undefined))}
          />
        </MatchLoading>
      )}
    </section>
  );
}

function HouseMatch(props: Pick<Props, "s" | "run" | "record">) {
  const { t } = useI18n(),
    { s } = props,
    f = U.rivalsFixture(s),
    { bonusActive } = U.rivalsStreak(s),
    points =
      U.RIVALS_HOUSE_POINTS * (bonusActive ? U.RIVALS_STREAK_MULTIPLIER : 1);
  return (
    <section className="utv2-house">
      <h2>
        {t("ut.rv.house")} <small>{t("ut.rv.houseNote")}</small>
      </h2>
      <div className="row">
        <b className="utv2-crest" style={{ borderColor: f.rival.color }}>
          {f.rival.tag}
        </b>
        <div>
          <strong>{f.rival.name}</strong>
          <small>
            {t("ut.ovrN", { n: num(U.averageOverall(f.rival.squad)) })} · {t("fm.veto.tbd")}
          </small>
        </div>
      </div>
      <div className="duel">
        <SquadStrip cards={U.getActiveSquad(s)} />
        <strong>{td("VS")}</strong>
        <SquadStrip cards={f.rival.squad} />
      </div>
      <MatchRead s={s} run={props.run} rival={f.rival} wide />
      <p>
        {t(bonusActive ? "ut.rv.houseWinDouble" : "ut.rv.houseWin", { win: num(1_800), n: points, loss: num(500) })}
      </p>
      <MatchButtons
        {...props}
        map={f.mapId}
        rival={f.rival}
        create={(map) => U.createRivalsMatch(s, undefined, map)}
        play={(meta) => U.playRivalsMatch(s, meta)}
      />
    </section>
  );
}

/** A mesma liga aparece aqui e em Passe e Battles. */
export function LeagueStanding({ s, run }: Pick<Props, "s" | "run">) {
  const { t } = useI18n(),
    st = U.squadBattlesStanding(s);
  return (
    <section className="utv2-league broadcast">
      <h2>
        {t("ut.league.head", { tier: td(st.tier.label) })}{" "}
        <small>
          <Phrase text={t("ut.clock.closes")} parts={{ time: <Countdown to={st.resetsAt} /> }} />
        </small>
      </h2>
      <Bar
        label={
          st.next
            ? t("ut.league.place", { n: num(st.points), pos: st.position })
            : t("ut.league.leader", { n: num(st.points) })
        }
        value={st.points - st.floor}
        max={Math.max(1, (st.ceiling ?? st.points) - st.floor)}
        text={
          st.next ? t("ut.league.toNext", { n: num(st.toNext), tier: td(st.next.label) }) : t("ut.topo")
        }
      />
      <ol className="utv2-tiers" aria-label={t("ut.league.tiers")}>
        {[...U.SQUAD_BATTLES_REWARDS].reverse().map((tier) => (
          <li
            key={tier.label}
            aria-current={tier.label === st.tier.label ? "step" : undefined}
            title={t("ut.league.upToReward", { n: tier.maxPosition, reward: td(U.describeReward(tier.reward)) })}
          >
            <i aria-hidden="true" />{td(tier.label)}<small>{t("ut.league.upTo", { n: tier.maxPosition })}</small>
          </li>
        ))}
      </ol>
      <div className="utv2-compare">
        <div>
          <h3>{t("ut.league.rewardOf", { tier: td(st.tier.label) })}</h3>
          <RewardDetail reward={st.tier.reward} />
        </div>
        {st.next && (
          <div className="utv2-compare-next">
            <h3>{t("ut.league.inTier", { tier: td(st.next.label) })}</h3>
            <RewardDetail reward={st.next.reward} />
          </div>
        )}
      </div>
      <button
        disabled={st.claimed || !st.points}
        onClick={() => {
          if (
            window.confirm(t("ut.league.confirm", { tier: td(st.tier.label) }))
          )
            run(U.claimSquadBattlesReward(s));
        }}
      >
        {t(st.claimed ? "ut.league.claimed" : "ut.league.close")}
      </button>
      <p>{t("ut.league.note")}</p>
    </section>
  );
}

function SquadBattles({ s, set, run }: Pick<Props, "s" | "set" | "run">) {
  const { t } = useI18n(),
    ready = !!U.toOnlineClub(s),
    played = s.squadBattles.filter((b) => b.result).length,
    [veto, openVeto] = useState<{ id: string; sides: VetoSides } | null>(null);
  return (
    <>
      {veto && (
        <HouseVeto
          {...veto.sides}
          close={() => openVeto(null)}
          onReady={(mapId) => {
            const liveMatch = U.createSquadBattleMatch(s, veto.id, mapId);
            if (liveMatch) go("#ut/partida", () => set({ ...s, liveMatch }));
          }}
        />
      )}
      <LeagueStanding s={s} run={run} />
      <div className="row utv2-toolbar">
        <div className="flex" role="group" aria-label={t("ut.sb.allLabel")}>
          <small>{t("ut.sb.allAt")}</small>
          {U.SQUAD_BATTLE_LEVELS.map((d) => (
            <button
              key={d.difficulty}
              disabled={!!s.liveMatch}
              onClick={() =>
                run(U.setSquadBattleDifficulty(s, null, d.difficulty))
              }
            >
              {td(d.label)}
            </button>
          ))}
        </div>
        <div className="flex">
          <small>
            {t("ut.sb.rotation", { n: s.battleRotation, k: played })}
          </small>
          <button
            disabled={!!s.liveMatch}
            onClick={() =>
              run({
                state: U.refreshSquadBattles(s),
                ok: true,
                message: `Rotação ${s.battleRotation + 1}: quatro adversários novos.`,
              })
            }
          >
            {t("ut.atualizarAdversarios")}
          </button>
        </div>
      </div>
      <div className="grid utv2-battles">
        {s.squadBattles.map((b) => {
          const star = b.squad.reduce((a, c) => (c.overall > a.overall ? c : a));
          return (
            <section key={b.id} data-result={b.result ?? undefined}>
              <div className="row">
                <b
                  className="utv2-crest"
                  style={{ borderColor: b.primaryColor }}
                >
                  {b.clubTag}
                </b>
                <div>
                  <strong>{b.clubName}</strong>
                </div>
              </div>
              <Stats
                items={[
                  [tk("ut.ovrLabel"), b.avgOverall],
                  [tk("career.quimica"), `${b.chemistry}/33`],
                ]}
              />
              <div className="utv2-star">
                <Portrait
                  ut
                  size="lg"
                  nick={star.nick}
                  displayClubId={star.realClubId}
                />
                <div>
                  <small>{t("ut.sb.star")}</small>
                  <b>
                    {star.nick} {star.overall}
                  </b>
                </div>
              </div>
              <div className="difficulty" role="group" aria-label={t("ut.dificuldade")}>
                {U.SQUAD_BATTLE_LEVELS.map(d => (
                  <button key={d.difficulty} disabled={!!b.result || !!s.liveMatch}
                    aria-pressed={d.difficulty === b.difficulty}
                    onClick={() => run(U.setSquadBattleDifficulty(s, b.id, d.difficulty))}>
                    {t("ut.sb.gap", { label: td(d.label), gap: signed(d.gap) })}
                    <small>{t("ut.pts2", { points: num(U.squadBattleLeaguePoints(d.difficulty)) })}</small>
                    <span>{t("ut.coins", { n: num(d.coins) })}</span>
                  </button>
                ))}
              </div>
              {!b.result && <MatchRead s={s} run={run} rival={U.battleRival(b)} />}
              <p>
                <Phrase
                  text={t("ut.sb.pays")}
                  parts={{ coins: <b>{num(b.rewardCoins)}</b>, points: <b>{num(U.squadBattleLeaguePoints(b.difficulty))}</b> }}
                />
              </p>
              <button
                className="action"
                disabled={!!b.result || !!s.liveMatch || !ready}
                onClick={() => {
                  const sides = U.getBattleVetoSides(s, b.id);
                  if (sides) openVeto({ id: b.id, sides });
                }}
              >
                {b.result
                  ? b.result === "V"
                    ? t("ut.vencida")
                    : t("ut.perdida")
                  : ready
                    ? t("landing.jogar")
                    : t("ut.completeOQuinteto")}
              </button>
            </section>
          );
        })}
      </div>
      <p>
        <Phrase text={t("ut.sb.note")} parts={{ link: <a href="#ut/passe">{t("ut.passeEBattles")}</a> }} />
      </p>
    </>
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
                {h.forfeit && ` ${t("ut.hist.forfeit")}`}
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

export default function RivalsPanel(props: Props) {
  const { t } = useI18n(),
    { s, set, run, record } = props,
    // #ut/online/battles: quem jogou uma Squad Battle volta para a lista dela.
    [view, see] = useState<"rivals" | "battles" | "historico">(() => (location.hash.endsWith("/battles") ? "battles" : "rivals")),
    waiting =
      U.rivalsLadder(s).weekly.filter((m) => m.status === "LIBERADO").length +
      U.rivalsLadder(s).steps.filter((x) => x.checkpoint?.status === "LIBERADO")
        .length;
  return (
    <>
      <ViewTabs
        label={td("Rivals")}
        value={view}
        onChange={see}
        items={[
          { id: "rivals", label: "Division Rivals", count: waiting },
          { id: "battles", label: "Squad Battles" },
          { id: "historico", label: tk("ut.hist.tab") },
        ]}
      />
      {/* A sala fica montada em qualquer aba: sair dela derruba a conexão. */}
      <div className="rivals" hidden={view !== "rivals"}>
        <Ladder s={s} run={run} />
        <div className="split">
          <Room {...props} />
          <Weekly s={s} run={run} />
        </div>
        <HouseMatch s={s} run={run} record={record} />
        <section>
          <h2>{t("solo.ultimasPartidas")}</h2>
          <MatchHistory
            records={s.history.slice(0, 5)}
            empty={t("ut.hist.empty")}
          />
        </section>
      </div>
      {view === "battles" && <SquadBattles s={s} set={set} run={run} />}
      {view === "historico" && (
        <section>
          <h2>
            {t("ut.hist.title")}{" "}
            <small>
              {t("ut.recorde", { wins: s.record.wins, losses: s.record.losses })}
            </small>
          </h2>
          {!s.history.length && <div className="debut">
            <b>{s.clubName} · {t("ut.elo", { elo: s.elo })}</b>
            <strong>{t("ut.hist.wl", { w: s.record.wins, l: s.record.losses })}</strong>
            <p>{t("ut.hist.debut")}</p>
            <div className="flex">
              <button className="action" onClick={() => see("rivals")}>{t("ut.hist.play")}</button>
              <button onClick={() => see("battles")}>{t("ut.squadBattles")}</button>
            </div>
          </div>}
          {!!s.history.length && <MatchHistory
            records={s.history.slice(0, 30)}
            empty={t("ut.hist.empty")}
          />}
        </section>
      )}
    </>
  );
}
