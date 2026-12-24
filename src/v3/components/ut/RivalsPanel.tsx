import { td, t as i18nT } from "../../i18n";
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
import {
  Countdown,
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
  muted: boolean;
  onToggleMute: () => void;
};
const STATUS: Record<OnlineStatus, string> = {
  IDLE: "Fora da fila",
  CONNECTING: "Conectando…",
  QUEUED: "Na fila. Procurando alguém do seu ELO…",
  WAITING_FRIEND: "Sala criada. Mande o código para quem vai jogar.",
  PLAYING: "Partida em andamento.",
  RECONNECTING: "Conexão caiu. Voltando…",
  FINISHED: "Partida encerrada.",
  FALLBACK: "Sem adversário ao vivo agora.",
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
  const l = U.rivalsLadder(s),
    { streak } = l;
  return (
    <section className="utv2-ladder">
      <div className="rank-stage">
        <DivisionBadge division={s.division} />
        <div><b>{td("DIVISION RIVALS ·")} {s.elo} {td("ELO")}</b>
          <h2>{U.divisionLabel(s.division)}</h2>
          <strong>{num(l.points)} {i18nT("pickem.pontos")}</strong>
        </div>
      <div className="split">
        <div>
          <Bar
            label={
              l.next
                ? `Até a ${U.divisionLabel(l.next)}`
                : "Topo da escada. Daqui ninguém sobe mais."
            }
            value={l.progress * 100}
            text={l.next ? `faltam ${num(l.toNext)}` : "Elite"}
          />
          <p>
            {td("Vitória ao vivo vale 30 pontos; contra a casa,")} {U.RIVALS_HOUSE_POINTS}
            {td(". Derrota nunca derruba de divisão.")}
          </p>
        </div>
        <div className="utv2-streak" data-active={streak.bonusActive}>
          <strong>
            {streak.current}{" "}
            {streak.current === 1 ? td("vitória seguida") : td("vitórias seguidas")}
          </strong>
          <Tag tone={streak.bonusActive ? "hot" : undefined}>
            {streak.bonusActive
              ? `×${U.RIVALS_STREAK_MULTIPLIER} ativo`
              : `×${U.RIVALS_STREAK_MULTIPLIER} em ${streak.toBonus}`}
          </Tag>
          <p>
            {td("Com")} {U.RIVALS_STREAK_FROM} {td("seguidas, a próxima vitória contra a casa vale pontos em dobro. Melhor recente:")} {streak.best}.
          </p>
        </div>
      </div>
      </div>
      <ol className="utv2-track" aria-label={td("Escada de divisões")}>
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
          </li>
        ))}
      </ol>
      <h3>{td("Checkpoints")}</h3>
      <div className="utv2-checkpoints">
        {l.steps.map(
          ({ checkpoint, division, label, threshold }) =>
            checkpoint && (
              <div key={division} data-status={checkpoint.status}>
                <b><i className="ut-award" aria-hidden="true" />{label}</b>
                <small>{num(threshold)} {td("pontos, uma vez por clube")}</small>
                <p>{U.describeReward(checkpoint.reward)}</p>
                <button
                  disabled={checkpoint.status !== "LIBERADO"}
                  onClick={() => run(U.claimRivalsCheckpoint(s, division))}
                >
                  {checkpoint.status === "RESGATADO"
                    ? i18nT("ut.resgatado2")
                    : checkpoint.status === "LIBERADO"
                      ? i18nT("ut.resgatar2")
                      : i18nT("ut.bloqueado")}
                </button>
              </div>
            ),
        )}
      </div>
    </section>
  );
}

function Weekly({ s, run }: Pick<Props, "s" | "run">) {
  const l = U.rivalsLadder(s),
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
        {td("Metas da semana")}{" "}
        <small>
          {td("Vira em")} <Countdown to={l.resetsAt} />
        </small>
      </h2>
      <Bar
        label={i18nT("ut.vitoriasDaSemana")}
        value={w.wins}
        max={top}
        text={`${w.wins} V · ${w.losses} D`}
      />
      <div className="utv2-milestones" role="group" aria-label={td("Metas")}>
        {l.weekly.map((m) => (
          <button
            key={m.milestone}
            className={m.milestone === open ? "on" : ""}
            aria-pressed={m.milestone === open}
            data-status={m.status}
            onClick={() => show(m.milestone)}
          >
            <b>{m.milestone} {i18nT("data.ut.vitorias3")}</b>
            <span className="ut-loot">
              {m.current.packs && <i className="ut-award" aria-hidden="true" />}
              {!!m.current.coins && <><i className="ut-coin" aria-hidden="true" />{num(m.current.coins)}</>}
            </span>
            <small>
              {m.status === "RESGATADO"
                ? i18nT("ut.resgatado2")
                : m.status === "LIBERADO"
                  ? td("Disponível")
                  : `Bloqueado · faltam ${m.milestone - w.wins}`}
            </small>
          </button>
        ))}
      </div>
      <div className="utv2-compare">
        <div>
          <h3>{td("Atual ·")} {U.divisionLabel(w.division)}</h3>
          <RewardDetail reward={chosen.current} />
        </div>
        {chosen.next && (
          <div className="utv2-compare-next">
            <h3>{td("Próxima ·")} {U.divisionLabel(next)}</h3>
            <RewardDetail reward={chosen.next} />
          </div>
        )}
      </div>
      <p>
        {td("O prêmio segue a divisão mais alta da semana. O que você esquecer entra no clube quando a semana virar.")}
      </p>
      <button
        className="action"
        disabled={!l.weekly.some((m) => m.status === "LIBERADO")}
        onClick={() => run(U.claimRivalsWeeklyReward(s))}
      >
        {td("Resgatar metas batidas")}
      </button>
    </section>
  );
}

function Room({
  s,
  set,
  record,
  muted,
  onToggleMute,
}: Omit<Props, "run">) {
  const [client, hold] = useState<UtOnlineClient | null>(null),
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
    [plan, A] = useState(""),
    [style, playAs] = useState<TeamStyle>("PADRAO");
  useEffect(() => {
    const id = setInterval(() => T((t) => Math.max(0, t - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  // Trocar de cliente ou sair da aba encerra a conexão anterior.
  useEffect(() => () => client?.disconnect(), [client]);
  function connect(action: "fila" | "criar" | "entrar") {
    const club = U.toOnlineClub(s);
    if (!club) return report("Complete o quinteto");
    M(undefined);
    P(undefined);
    name("");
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
        onOpponent: (o) => meet(o.clubTag),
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
          // Fila vazia e servidor fora do ar são coisas diferentes para quem espera.
          lose(reason !== "QUEUE_TIMEOUT");
          report(i18nT(reason === "QUEUE_TIMEOUT" ? "ut.ninguemDoOutroLadoAgoraJogue" : "ut.servidorFora"));
        },
      },
    });
    hold(c);
    if (action === "fila") c.joinQueue();
    else if (action === "criar") c.createRoom();
    else c.joinRoom(code);
  }
  const squad = U.getActiveSquad(s),
    ready = !!U.toOnlineClub(s),
    missing = ROLES.filter((r) => !s.activeSquad[r]),
    chem = U.getLineupChemistry(s),
    busy = BUSY.includes(status);
  return (
    <section className="utv2-room">
      <h2>
        {td("Sala Rivals")}{" "}
        <span className="utv2-status" data-status={status} role="status">
          {status === "FALLBACK" && down ? i18nT("ut.servidorForaCurto") : td(STATUS[status])}
        </span>
      </h2>
      <SquadStrip cards={squad} />
      <Stats
        items={[
          ["OVR médio", U.averageOverall(squad)],
          ["Química", `${chem.total}/100`],
          ["Funções", `${5 - missing.length}/5`],
        ]}
      />
      {missing.length > 0 && (
        <p className="bad">
          {td("Falta titular:")} {missing.join(", ")}.{" "}
          <a href="#ut/elenco">{td("Completar o quinteto")}</a>
        </p>
      )}
      {!missing.length &&
        chem.roleWarnings.map((w) => (
          <p key={w.message} className="bad">
            {w.message}
          </p>
        ))}
      <div className="flex">
        <button
          className="action"
          disabled={!ready || busy}
          onClick={() => connect("fila")}
        >
          {i18nT("ut.buscarPorElo")}
        </button>
        <button disabled={!ready || busy} onClick={() => connect("criar")}>
          {i18nT("ut.criarSala")}
        </button>
        <input
          aria-label={td("Código da sala")}
          placeholder={i18nT("ut.codigo")}
          maxLength={6}
          value={code}
          onChange={(e) => C(e.target.value.toUpperCase())}
        />
        <button
          disabled={code.length !== 6 || !ready || busy}
          onClick={() => connect("entrar")}
        >
          {i18nT("ut.entrar")}
        </button>
        <button disabled={!busy} onClick={() => client?.leave()}>
          {i18nT("live.sair")}
        </button>
      </div>
      {room && status === "WAITING_FRIEND" && (
        <p>
          {td("Código da sala:")} <b className="utv2-code">{room}</b>
        </p>
      )}
      {note && <p role="status">{note}</p>}
      {phase?.type === "VETO_STATE" && createPortal(
        <div className="fm-shell" style={{ display: "contents" }}>
          <VetoStage
            veto={phase.veto}
            tip={null}
            sec={sec}
            onStep={(id) => client?.banMap(id)}
            us={{ id: "ut", tag: s.clubTag }}
            them={{ id: "rival", tag: rival || td("Rival") }}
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
          onStyle={playAs}
          onPlan={A}
          onBuy={(buy) => {
            bought(buy);
            client?.decideFreeze(phase.round, buy, plan || null, style);
          }}
        />
      )}
      {match && client && (
        <MatchLoading key={match.id} m={match} home="" tag={s.clubTag} online exit={() => go("#ut/hub")}>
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
            exit={() => go("#ut/hub")}
            finish={() => go("#ut/hub", () => M(undefined))}
          />
        </MatchLoading>
      )}
    </section>
  );
}

function HouseMatch(props: Pick<Props, "s" | "run" | "record">) {
  const { s } = props,
    f = U.rivalsFixture(s),
    { bonusActive } = U.rivalsStreak(s),
    points =
      U.RIVALS_HOUSE_POINTS * (bonusActive ? U.RIVALS_STREAK_MULTIPLIER : 1);
  return (
    <section className="utv2-house">
      <h2>
        {td("Rivals contra a casa")} <small>{td("Conta na semana, não mexe no ELO")}</small>
      </h2>
      <div className="row">
        <b className="utv2-crest" style={{ borderColor: f.rival.color }}>
          {f.rival.tag}
        </b>
        <div>
          <strong>{f.rival.name}</strong>
          <small>
            {num(U.averageOverall(f.rival.squad))} {td("OVR,")} {U.squadStyle(f.rival.squad)} · {i18nT("fm.veto.tbd")}
          </small>
        </div>
      </div>
      <div className="duel">
        <SquadStrip cards={U.getActiveSquad(s)} />
        <strong>{td("VS")}</strong>
        <SquadStrip cards={f.rival.squad} />
      </div>
      <p>
        {td("Vitória: 1.800 moedas e")} {points} {i18nT("pickem.pontos")}
        {bonusActive && " (em dobro pela sequência)"}{td(". Derrota: 500 moedas e −6.")}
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
  const st = U.squadBattlesStanding(s);
  return (
    <section className="utv2-league broadcast">
      <h2>
        {td("Liga semanal ·")} {st.tier.label}{" "}
        <small>
          {td("Fecha em")} <Countdown to={st.resetsAt} />
        </small>
      </h2>
      <Bar
        label={
          st.next
            ? `${num(st.points)} pontos, ${st.position}º de 50`
            : `Líder com ${num(st.points)} pontos`
        }
        value={st.points - st.floor}
        max={Math.max(1, (st.ceiling ?? st.points) - st.floor)}
        text={
          st.next ? `faltam ${num(st.toNext)} para ${st.next.label}` : "Topo"
        }
      />
      <ol className="utv2-tiers" aria-label={td("Faixas da liga")}>
        {[...U.SQUAD_BATTLES_REWARDS].reverse().map((t) => (
          <li
            key={t.label}
            aria-current={t.label === st.tier.label ? "step" : undefined}
            title={`Até ${t.maxPosition}º: ${U.describeReward(t.reward)}`}
          >
            <i aria-hidden="true" />{t.label}<small>{td("Até")} {t.maxPosition}º</small>
          </li>
        ))}
      </ol>
      <div className="utv2-compare">
        <div>
          <h3>{td("Prêmio de")} {st.tier.label}</h3>
          <RewardDetail reward={st.tier.reward} />
        </div>
        {st.next && (
          <div className="utv2-compare-next">
            <h3>{td("Em")} {st.next.label}</h3>
            <RewardDetail reward={st.next.reward} />
          </div>
        )}
      </div>
      <button
        disabled={st.claimed || !st.points}
        onClick={() => {
          if (
            window.confirm(
              `Fechar a semana em ${st.tier.label}? Pontos feitos depois não mudam o prêmio.`,
            )
          )
            run(U.claimSquadBattlesReward(s));
        }}
      >
        {st.claimed ? td("Prêmio da semana resgatado") : td("Fechar a semana agora")}
      </button>
      <p>{td("Sem fechar, o prêmio da posição final entra sozinho na segunda.")}</p>
    </section>
  );
}

function SquadBattles({ s, set, run }: Pick<Props, "s" | "set" | "run">) {
  const ready = !!U.toOnlineClub(s),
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
        <div className="flex" role="group" aria-label={td("Dificuldade de todos")}>
          <small>{td("Todos em")}</small>
          {U.SQUAD_BATTLE_LEVELS.map((d) => (
            <button
              key={d.difficulty}
              disabled={!!s.liveMatch}
              onClick={() =>
                run(U.setSquadBattleDifficulty(s, null, d.difficulty))
              }
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="flex">
          <small>
            {td("Rotação")} {s.battleRotation}, {played} {td("de 4 jogados")}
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
            {i18nT("ut.atualizarAdversarios")}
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
                  <small>{U.squadStyle(b.squad)}</small>
                </div>
              </div>
              <Stats
                items={[
                  ["OVR", b.avgOverall],
                  ["Química", `${b.chemistry}/33`],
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
                  <small>{td("Destaque")}</small>
                  <b>
                    {star.nick} {star.overall}
                  </b>
                </div>
              </div>
              <div className="difficulty" role="group" aria-label={i18nT("ut.dificuldade")}>
                {U.SQUAD_BATTLE_LEVELS.map(d => (
                  <button key={d.difficulty} disabled={!!b.result || !!s.liveMatch}
                    aria-pressed={d.difficulty === b.difficulty}
                    onClick={() => run(U.setSquadBattleDifficulty(s, b.id, d.difficulty))}>
                    {d.label} · {signed(d.gap)} {td("OVR")}
                    <small>{num(U.squadBattleLeaguePoints(d.difficulty))} {td("pts")}</small>
                    <span>{num(d.coins)} {td("moedas")}</span>
                  </button>
                ))}
              </div>
              <p>
                <b>{num(b.rewardCoins)}</b> {td("moedas e cerca de")}{" "}
                <b>{num(U.squadBattleLeaguePoints(b.difficulty))}</b> {td("pontos na liga")}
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
                    ? i18nT("ut.vencida")
                    : i18nT("ut.perdida")
                  : ready
                    ? i18nT("landing.jogar")
                    : i18nT("ut.completeOQuinteto")}
              </button>
            </section>
          );
        })}
      </div>
      <p>
        {td("Pontos da liga na conta de um 13 a 7: cada round de saldo soma 40 vezes a dificuldade. Elencos temáticos ficam em")}{" "}
        <a href="#ut/passe">{i18nT("ut.passeEBattles")}</a>.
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
  if (!records.length) return <div className="ut-no-games"><strong aria-hidden="true">{td("– × –")}</strong><div><b>{td("Placar / ELO")}</b><p>{empty}</p></div></div>;
  return (
    <div className="utv2-scroll">
      <table className="utv2-history">
        <thead>
          <tr>
            <th scope="col">{td("Resultado")}</th>
            <th scope="col">{i18nT("staff.adversario")}</th>
            <th scope="col">{td("Modo")}</th>
            <th scope="col">{i18nT("tactics.mapa")}</th>
            <th scope="col">{td("ELO")}</th>
            <th scope="col">{td("Pontos")}</th>
            <th scope="col">{i18nT("ut.moedas2")}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((h) => (
            <tr key={h.id}>
              <td>
                <span aria-label={h.result === "V" ? "Vitória" : "Derrota"} className={h.result}>{h.result === "V" ? "W" : "L"}</span> {h.scoreUser} {td("×")}{" "}
                {h.scoreOpponent}
                {h.forfeit && " (abandono)"}
              </td>
              <td>{h.opponentName}</td>
              <td>{MODE_LABEL[h.mode]}</td>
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
  const { s, set, run, record } = props,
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
          { id: "historico", label: "Histórico" },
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
          <h2>{i18nT("solo.ultimasPartidas")}</h2>
          <MatchHistory
            records={s.history.slice(0, 5)}
            empty="Nenhuma partida ainda. A primeira aparece aqui."
          />
        </section>
      </div>
      {view === "battles" && <SquadBattles s={s} set={set} run={run} />}
      {view === "historico" && (
        <section>
          <h2>
            {td("Histórico do clube")}{" "}
            <small>
              {s.record.wins} {td("V ·")} {s.record.losses} {i18nT("data.enum.d")}
            </small>
          </h2>
          {!s.history.length && <div className="debut">
            <b>{s.clubName} · {s.elo} {td("ELO")}</b>
            <strong>{s.record.wins}{td("V –")} {s.record.losses}{i18nT("data.enum.d")}</strong>
            <p>{td("Na estreia, escolha uma sala ao vivo ou enfrente a casa. Acompanhe aqui os placares, mapas e ganhos das últimas 30 partidas.")}</p>
            <div className="flex">
              <button className="action" onClick={() => see("rivals")}>{td("Jogar Rivals")}</button>
              <button onClick={() => see("battles")}>{i18nT("ut.squadBattles")}</button>
            </div>
          </div>}
          {!!s.history.length && <MatchHistory
            records={s.history.slice(0, 30)}
            empty="Nenhuma partida ainda. A primeira aparece aqui."
          />}
        </section>
      )}
    </>
  );
}
