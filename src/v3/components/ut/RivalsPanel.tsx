import { DivisionBadge } from "./DivisionBadge";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_TACTICAL_PLANS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import { createUtOnlineClient } from "../../engine/ut/onlineClient";
import type { OnlineStatus, UtOnlineClient } from "../../engine/ut/onlineClient";
import type { ServerMessage } from "../../engine/ut/protocol";
import * as U from "../../engine/ut/utEngine";
import type { LiveMatchState } from "../../types";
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
const Live = lazy(() => import("../LiveMatchScreen"));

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
        <div><b>DIVISION RIVALS · {s.elo} ELO</b>
          <h2>{U.divisionLabel(s.division)}</h2>
          <strong>{num(l.points)} pontos</strong>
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
            Vitória ao vivo vale 30 pontos; contra a casa, {U.RIVALS_HOUSE_POINTS}
            . Derrota nunca derruba de divisão.
          </p>
        </div>
        <div className="utv2-streak" data-active={streak.bonusActive}>
          <strong>
            {streak.current}{" "}
            {streak.current === 1 ? "vitória seguida" : "vitórias seguidas"}
          </strong>
          <Tag tone={streak.bonusActive ? "hot" : undefined}>
            {streak.bonusActive
              ? `×${U.RIVALS_STREAK_MULTIPLIER} ativo`
              : `×${U.RIVALS_STREAK_MULTIPLIER} em ${streak.toBonus}`}
          </Tag>
          <p>
            Com {U.RIVALS_STREAK_FROM} seguidas, a próxima vitória contra a casa
            vale pontos em dobro. Melhor recente: {streak.best}.
          </p>
        </div>
      </div>
      </div>
      <ol className="utv2-track" aria-label="Escada de divisões">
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
      <h3>Checkpoints</h3>
      <div className="utv2-checkpoints">
        {l.steps.map(
          ({ checkpoint, division, label, threshold }) =>
            checkpoint && (
              <div key={division} data-status={checkpoint.status}>
                <b><i className="ut-award" aria-hidden="true" />{label}</b>
                <small>{num(threshold)} pontos, uma vez por clube</small>
                <p>{U.describeReward(checkpoint.reward)}</p>
                <button
                  disabled={checkpoint.status !== "LIBERADO"}
                  onClick={() => run(U.claimRivalsCheckpoint(s, division))}
                >
                  {checkpoint.status === "RESGATADO"
                    ? "Resgatado"
                    : checkpoint.status === "LIBERADO"
                      ? "Resgatar"
                      : "Bloqueado"}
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
        Metas da semana{" "}
        <small>
          Vira em <Countdown to={l.resetsAt} />
        </small>
      </h2>
      <Bar
        label="Vitórias da semana"
        value={w.wins}
        max={top}
        text={`${w.wins} V · ${w.losses} D`}
      />
      <div className="utv2-milestones" role="group" aria-label="Metas">
        {l.weekly.map((m) => (
          <button
            key={m.milestone}
            className={m.milestone === open ? "on" : ""}
            aria-pressed={m.milestone === open}
            data-status={m.status}
            onClick={() => show(m.milestone)}
          >
            <b>{m.milestone} vitórias</b>
            <span className="ut-loot">
              {m.current.packs && <i className="ut-award" aria-hidden="true" />}
              {!!m.current.coins && <><i className="ut-coin" aria-hidden="true" />{num(m.current.coins)}</>}
            </span>
            <small>
              {m.status === "RESGATADO"
                ? "Resgatado"
                : m.status === "LIBERADO"
                  ? "Disponível"
                  : `Bloqueado · faltam ${m.milestone - w.wins}`}
            </small>
          </button>
        ))}
      </div>
      <div className="utv2-compare">
        <div>
          <h3>Atual · {U.divisionLabel(w.division)}</h3>
          <RewardDetail reward={chosen.current} />
        </div>
        {chosen.next && (
          <div className="utv2-compare-next">
            <h3>Próxima · {U.divisionLabel(next)}</h3>
            <RewardDetail reward={chosen.next} />
          </div>
        )}
      </div>
      <p>
        O prêmio segue a divisão mais alta da semana. O que você esquecer entra
        no clube quando a semana virar.
      </p>
      <button
        className="action"
        disabled={!l.weekly.some((m) => m.status === "LIBERADO")}
        onClick={() => run(U.claimRivalsWeeklyReward(s))}
      >
        Resgatar metas batidas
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
    [room, name] = useState(""),
    [code, C] = useState(""),
    [match, M] = useState<LiveMatchState>(),
    [phase, P] =
      useState<
        Extract<ServerMessage, { type: "VETO_STATE" | "FREEZE_START" }>
      >(),
    [sec, T] = useState(0),
    [lock, L] = useState(false),
    [timeout, board] = useState(false),
    [plan, A] = useState("");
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
        onError: (_, m) => report(m),
        onVeto: (v) => {
          P({ ...v, type: "VETO_STATE" });
          T(v.secondsLeft);
        },
        onFreezeStart: (v) => {
          L(false);
          P({ ...v, type: "FREEZE_START" });
          T(v.secondsLeft);
          A("");
        },
        onTimeoutStart: (v) => {
          board(v.by === "YOU");
          T(v.secondsLeft);
        },
        onTimeoutEnd: () => board(false),
        onFreezeAck: () => L(true),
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
        onFallback: () =>
          report(
            "Ninguém do outro lado agora. Jogue contra a casa ou um Squad Battle.",
          ),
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
        Sala Rivals{" "}
        <span className="utv2-status" data-status={status} role="status">
          {STATUS[status]}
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
          Falta titular: {missing.join(", ")}.{" "}
          <a href="#ut/elenco">Completar o quinteto</a>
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
          Buscar por ELO
        </button>
        <button disabled={!ready || busy} onClick={() => connect("criar")}>
          Criar sala
        </button>
        <input
          aria-label="Código da sala"
          placeholder="Código"
          maxLength={6}
          value={code}
          onChange={(e) => C(e.target.value.toUpperCase())}
        />
        <button
          disabled={code.length !== 6 || !ready || busy}
          onClick={() => connect("entrar")}
        >
          Entrar
        </button>
        <button disabled={!busy} onClick={() => client?.leave()}>
          Sair
        </button>
      </div>
      {room && status === "WAITING_FRIEND" && (
        <p>
          Código da sala: <b className="utv2-code">{room}</b>
        </p>
      )}
      {note && <p role="status">{note}</p>}
      <div className={phase ? "decision" : ""}>
        {phase && (
          <strong>
            {phase.type === "VETO_STATE"
              ? "Veto BO1"
              : "Freeze · R" + phase.round}{" "}
            / {sec}s
          </strong>
        )}
        {phase?.type === "VETO_STATE" &&
          phase.veto.available.map((id) => (
            <button
              disabled={!phase.yourTurn}
              key={id}
              onClick={() => client?.banMap(id)}
            >
              Banir {mapName(id)}
            </button>
          ))}
        {phase?.type === "FREEZE_START" && (
          <>
            <select
              aria-label="Plano do round"
              disabled={lock}
              value={plan}
              onChange={(e) => A(e.target.value)}
            >
              <option value="">Automático</option>
              {MAP_TACTICAL_PLANS[phase.mapId].map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            {(["FULL", "ECO", "FORCE"] as const).map((b) => (
              <button
                key={b}
                disabled={lock}
                onClick={() =>
                  client?.decideFreeze(phase.round, b, plan || null)
                }
              >
                {b}
              </button>
            ))}
          </>
        )}
      </div>
      {match && client && (
        <Suspense>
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
            exit={() => {
              location.hash = "ut/hub";
            }}
            finish={() => {
              M(undefined);
              location.hash = "ut/hub";
            }}
          />
        </Suspense>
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
        Rivals contra a casa <small>Conta na semana, não mexe no ELO</small>
      </h2>
      <div className="row">
        <b className="utv2-crest" style={{ borderColor: f.rival.color }}>
          {f.rival.tag}
        </b>
        <div>
          <strong>{f.rival.name}</strong>
          <small>
            {U.averageOverall(f.rival.squad)} OVR, {U.squadStyle(f.rival.squad)},{" "}
            {mapName(f.mapId)}
          </small>
        </div>
      </div>
      <div className="duel">
        <SquadStrip cards={U.getActiveSquad(s)} />
        <strong>VS</strong>
        <SquadStrip cards={f.rival.squad} />
      </div>
      <p>
        Vitória: 1.800 moedas e {points} pontos
        {bonusActive && " (em dobro pela sequência)"}. Derrota: 500 moedas e −6.
      </p>
      <MatchButtons
        {...props}
        map={f.mapId}
        create={() => U.createRivalsMatch(s)}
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
        Liga semanal · {st.tier.label}{" "}
        <small>
          Fecha em <Countdown to={st.resetsAt} />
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
      <ol className="utv2-tiers" aria-label="Faixas da liga">
        {[...U.SQUAD_BATTLES_REWARDS].reverse().map((t) => (
          <li
            key={t.label}
            aria-current={t.label === st.tier.label ? "step" : undefined}
            title={`Até ${t.maxPosition}º: ${U.describeReward(t.reward)}`}
          >
            <i aria-hidden="true" />{t.label}<small>Até {t.maxPosition}º</small>
          </li>
        ))}
      </ol>
      <div className="utv2-compare">
        <div>
          <h3>Prêmio de {st.tier.label}</h3>
          <RewardDetail reward={st.tier.reward} />
        </div>
        {st.next && (
          <div className="utv2-compare-next">
            <h3>Em {st.next.label}</h3>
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
        {st.claimed ? "Prêmio da semana resgatado" : "Fechar a semana agora"}
      </button>
      <p>Sem fechar, o prêmio da posição final entra sozinho na segunda.</p>
    </section>
  );
}

function SquadBattles({ s, set, run }: Pick<Props, "s" | "set" | "run">) {
  const ready = !!U.toOnlineClub(s),
    played = s.squadBattles.filter((b) => b.result).length;
  return (
    <>
      <LeagueStanding s={s} run={run} />
      <div className="row utv2-toolbar">
        <div className="flex" role="group" aria-label="Dificuldade de todos">
          <small>Todos em</small>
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
            Rotação {s.battleRotation}, {played} de 4 jogados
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
            Atualizar adversários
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
                  <small>Destaque</small>
                  <b>
                    {star.nick} {star.overall}
                  </b>
                </div>
              </div>
              <div className="difficulty" role="group" aria-label="Dificuldade">
                {U.SQUAD_BATTLE_LEVELS.map(d => (
                  <button key={d.difficulty} disabled={!!b.result || !!s.liveMatch}
                    aria-pressed={d.difficulty === b.difficulty}
                    onClick={() => run(U.setSquadBattleDifficulty(s, b.id, d.difficulty))}>
                    {d.label} · {signed(d.gap)} OVR
                    <small>{num(U.squadBattleLeaguePoints(d.difficulty))} pts</small>
                    <span>{num(d.coins)} moedas</span>
                  </button>
                ))}
              </div>
              <p>
                <b>{num(b.rewardCoins)}</b> moedas e cerca de{" "}
                <b>{num(U.squadBattleLeaguePoints(b.difficulty))}</b> pontos na
                liga
              </p>
              <button
                className="action"
                disabled={!!b.result || !!s.liveMatch || !ready}
                onClick={() => {
                  const liveMatch = U.createSquadBattleMatch(s, b.id);
                  if (!liveMatch) return;
                  set({ ...s, liveMatch });
                  location.hash = "ut/partida";
                }}
              >
                {b.result
                  ? b.result === "V"
                    ? "Vencida"
                    : "Perdida"
                  : ready
                    ? "Jogar"
                    : "Complete o quinteto"}
              </button>
            </section>
          );
        })}
      </div>
      <p>
        Pontos da liga na conta de um 13 a 7: cada round de saldo soma 40 vezes a
        dificuldade. Elencos temáticos ficam em{" "}
        <a href="#ut/passe">Passe e Battles</a>.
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
  if (!records.length) return <div className="ut-no-games"><strong aria-hidden="true">– × –</strong><div><b>Placar / ELO</b><p>{empty}</p></div></div>;
  return (
    <div className="utv2-scroll">
      <table className="utv2-history">
        <thead>
          <tr>
            <th scope="col">Resultado</th>
            <th scope="col">Adversário</th>
            <th scope="col">Modo</th>
            <th scope="col">Mapa</th>
            <th scope="col">ELO</th>
            <th scope="col">Pontos</th>
            <th scope="col">Moedas</th>
          </tr>
        </thead>
        <tbody>
          {records.map((h) => (
            <tr key={h.id}>
              <td>
                <span aria-label={h.result === "V" ? "Vitória" : "Derrota"} className={h.result}>{h.result === "V" ? "W" : "L"}</span> {h.scoreUser} ×{" "}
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
    [view, see] = useState<"rivals" | "battles" | "historico">("rivals"),
    waiting =
      U.rivalsLadder(s).weekly.filter((m) => m.status === "LIBERADO").length +
      U.rivalsLadder(s).steps.filter((x) => x.checkpoint?.status === "LIBERADO")
        .length;
  return (
    <>
      <ViewTabs
        label="Rivals"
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
          <h2>Últimas partidas</h2>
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
            Histórico do clube{" "}
            <small>
              {s.record.wins} V · {s.record.losses} D
            </small>
          </h2>
          {!s.history.length && <div className="debut">
            <b>{s.clubName} · {s.elo} ELO</b>
            <strong>{s.record.wins}V – {s.record.losses}D</strong>
            <p>Na estreia, escolha uma sala ao vivo ou enfrente a casa. Acompanhe aqui os placares, mapas e ganhos das últimas 30 partidas.</p>
            <div className="flex">
              <button className="action" onClick={() => see("rivals")}>Jogar Rivals</button>
              <button onClick={() => see("battles")}>Squad Battles</button>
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
