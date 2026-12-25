import { formatDate, td, tk, useI18n } from "../../i18n";
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import * as U from "../../engine/ut/utEngine";
import { AttackReport } from "./ArenaPanel";
import { PlayButton } from "./CompetitivePanel";
import MatchRead from "./MatchRead";
import { loadMapMeta, mapName, num, signed, swissProfileMatch } from "./adapters";
import { Countdown, Message, Phrase, RewardDetail, Stats, ViewTabs } from "./UtParts";
import type { Run } from "./adapters";
import { useArena } from "./useArena";
import { useStill } from "./useStill";
/** Toda campanha possível, por rodada. Três vitórias classificam, três derrotas eliminam. */
const COLUMNS = [0, 1, 2, 3, 4, 5].map((round) =>
  [3, 2, 1, 0]
    .map((wins) => ({ wins, losses: round - wins }))
    .filter(
      ({ wins, losses }) =>
        losses >= 0 && losses <= 3 && !(wins === 3 && losses === 3),
    )
    .filter(({ wins, losses }) => wins < 3 || losses < 3),
);
function Bracket({ run }: { run: U.SwissRun | null | undefined }) {
  const { t } = useI18n();
  const path = new Set(["0-0"]);
  let wins = 0,
    losses = 0;
  for (const r of run?.rounds ?? []) {
    if (r.won) wins++;
    else losses++;
    path.add(`${wins}-${losses}`);
  }
  const now = `${wins}-${losses}`;
  return (
    <div className="bracket" role="img" aria-label={t("ut.campanha", { now })}>
      <svg viewBox="0 0 600 400" preserveAspectRatio="none" aria-hidden="true">
        {COLUMNS.map((column, i) =>
          column.flatMap(({ wins: w, losses: l }) => {
            if (w === 3 || l === 3) return [];
            const x = 50 + i * 100,
              y = 200 + (l - w) * 50;
            return [-1, 1].map((direction) => {
              const next = direction === -1 ? `${w + 1}-${l}` : `${w}-${l + 1}`;
              return (
                <line
                  key={w + "-" + l + next}
                  x1={x}
                  y1={y}
                  x2={x + 100}
                  y2={y + 50 * direction}
                  stroke={
                    path.has(`${w}-${l}`) && path.has(next)
                      ? "var(--orange)"
                      : "var(--line)"
                  }
                  vectorEffect="non-scaling-stroke"
                  strokeWidth="2"
                />
              );
            });
          }),
        )}
      </svg>
      {COLUMNS.map((column, i) => (
        <div key={i}>
          {column.map(({ wins: w, losses: l }) => {
            const id = `${w}-${l}`,
              end = w === 3 ? " good" : l === 3 ? " bad" : "";
            return (
              <span
                key={id}
                style={{ top: 50 + (l - w) * 12.5 + "%" }}
                className={
                  (id === now ? "now" : path.has(id) ? "done" : "") + end
                }
              >
                {id}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
const GROUPS: { record: string; label: string; tone: string }[] = [
  { record: "3-0", label: tk("ut.sw.qualified"), tone: "good" },
  { record: "3-1", label: tk("ut.sw.qualified"), tone: "good" },
  { record: "3-2", label: tk("ut.sw.qualified"), tone: "good" },
  { record: "2-0", label: tk("ut.sw.forSpot"), tone: "" },
  { record: "2-1", label: tk("ut.sw.forSpot"), tone: "" },
  { record: "2-2", label: tk("ut.sw.decider"), tone: "" },
  { record: "1-0", label: tk("ut.sw.alive"), tone: "" },
  { record: "1-1", label: tk("ut.sw.alive"), tone: "" },
  { record: "0-0", label: tk("ut.sw.debut"), tone: "" },
  { record: "0-1", label: tk("ut.sw.alive"), tone: "" },
  { record: "1-2", label: tk("ut.sw.against"), tone: "" },
  { record: "0-2", label: tk("ut.sw.against"), tone: "" },
  { record: "2-3", label: tk("ut.sw.out"), tone: "bad" },
  { record: "1-3", label: tk("ut.sw.out"), tone: "bad" },
  { record: "0-3", label: tk("ut.sw.out"), tone: "bad" },
];

function FieldGroups({ field }: { field: U.SwissField }) {
  const { t } = useI18n();
  return (
    <div className="utv2-swiss">
      {GROUPS.map((g) => {
        const teams = field.teams.filter((team) => U.recordOf(team) === g.record);
        return (
          teams.length > 0 && (
            <section key={g.record} data-tone={g.tone}>
              <h3>
                {g.record} <small>{td(g.label)}</small>
              </h3>
              <ul>
                {teams.map((team) => (
                  <li key={team.id} className={team.isUser ? "mine" : ""}>
                    <b>{team.name}</b>
                    <span title={t("ut.sw.diff")}>{signed(team.diff)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </div>
  );
}

function Standings({ field }: { field: U.SwissField }) {
  const { t } = useI18n();
  return (
    <div className="utv2-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">{t("ut.clube")}</th>
            <th scope="col">{t("ut.run")}</th>
            <th scope="col">{t("ut.sw.diffShort")}</th>
            {[1, 2, 3, 4, 5].map((r) => (
              <th scope="col" key={r}>
                {td("R")}{r}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {field.teams.map((team, i) => (
            <tr key={team.id} className={team.isUser ? "mine" : ""}>
              <td>{i + 1}</td>
              <th scope="row">{team.name}</th>
              <td>{U.recordOf(team)}</td>
              <td>{signed(team.diff)}</td>
              {[0, 1, 2, 3, 4].map((r) => {
                const game = team.results[r];
                return (
                  <td key={r}>
                    {game ? (
                      <span
                        className={game.won ? "good" : "bad"}
                        title={t("ut.sw.vs", { name: game.opponentName })}
                      >
                        {game.scoreFor}:{game.scoreAgainst}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Playoffs({ bracket }: { bracket: U.MajorBracket | null }) {
  const { t } = useI18n();
  const side = (
    team: U.BracketSide | null,
    score: number | null,
    won: boolean,
  ) => (
    <div className={(team?.isUser ? "mine " : "") + (won ? "won" : "")}>
      <span>{team ? `${team.seed}. ${team.name}` : t("fm.bracket.tbd")}</span>
      <b>{score ?? ""}</b>
    </div>
  );
  return (
    <div className="utv2-bracket">
      {U.PLAYOFF_ROUNDS.map((name, r) => (
        <div key={name}>
          <h3>{td(name)}</h3>
          <div>
          {(
            bracket?.rounds[r].matches ??
            Array.from({ length: 4 / 2 ** r }, () => null)
          ).map((m, i) => (
            <div className="utv2-match" key={i}>
              {side(m?.a ?? null, m?.scoreA ?? null, !!m?.a && m.winnerId === m.a.id)}
              {side(m?.b ?? null, m?.scoreB ?? null, !!m?.b && m.winnerId === m.b.id)}
            </div>
          ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function SwissPanel({
  s,
  set,
  run,
  record,
}: {
  s: U.UtState;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  run: Run;
  record: (m: ProfileMatch) => void;
}) {
  const { t } = useI18n();
  const { link, setLink, reconnect } = useArena(s, set, record),
    [now] = useState(() => Date.now()),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [picked, choose] = useState<U.MajorKind | null>(null),
    [table, show] = useState<"grupos" | "tabela">("grupos"),
    [report, publish] = useState<U.ArenaAttackResult | null>(null),
    still = useStill(s),
    slot = link.swiss?.window ?? U.swissWindow(now),
    campaign =
      link.swiss?.run ?? (s.swiss?.week === slot.week ? s.swiss : null),
    club = U.toOnlineClub(s),
    over = !!campaign && campaign.status !== "ATIVO",
    ready = link.mode === "ONLINE" && slot.open && !!club && !over,
    // Sem servidor ou fora do fim de semana, a tela abre no que dá para jogar.
    kind = picked ?? (campaign || ready ? "ONLINE" : "TREINO"),
    view = U.getMajorView(s, kind, slot.week),
    me = view.field.teams.find((team) => team.isUser)!,
    mine = U.placementOf(view.run, view.playoff),
    finished = view.run.status !== "ATIVO" && !view.bracket?.opponent,
    practiceMap = MAP_IDS[(view.run.status === "ATIVO" ? view.run.rounds.length : 0) % MAP_IDS.length],
    // Os dois jogos contra a casa: a chave, com o mapa já sorteado, e a rodada de treino, que passa pelo veto.
    playoffRival = view.bracket?.opponent && U.houseRival(view.bracket.opponent.id),
    practiceRival = kind === "TREINO" && !view.bracket?.opponent ? U.practiceRival(s) : null,
    message = note || (kind === "ONLINE" ? link.note : "");
  async function play() {
    if (!link.client || !club) return;
    wait(true);
    tell("");
    const answer = await link.client.playSwiss(club);
    wait(false);
    if (!answer.ok) return tell(answer.message);
    const { result } = answer.data,
      applied = U.applySwissPlay(s, result);
    if (still()) run(applied);
    // O servidor já contou esta rodada: ela entra no clube de agora, sem apagar o que mudou durante a espera.
    else set((now) => now && U.applySwissPlay(now, result).state);
    publish(result);
    const won =
      swissProfileMatch(applied.state, result.run, applied.trophy) ??
      U.toProfileMatch(applied.state, result.matchId);
    if (applied.ok && won) record(won);
    setLink((l) => ({ ...l, swiss: { window: slot, run: result.run } }));
  }
  /** Rodada de treino ou jogo de playoff sem assistir. */
  async function local(
    map: Parameters<typeof loadMapMeta>[0],
    go: (
      meta: Awaited<ReturnType<typeof loadMapMeta>>,
    ) => U.UtResult<{ result: U.ArenaAttackResult | null }>,
  ) {
    wait(true);
    tell("");
    try {
      const meta = await loadMapMeta(map);
      if (!still()) return;
      const r = go(meta);
      run(r);
      publish(r.result);
    } catch {
      tell(t("ut.oMapaNaoCarregouVerifiqueA"));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <ViewTabs
        label={t("inbox.torneio")}
        value={kind}
        onChange={choose}
        items={[
          { id: "ONLINE", label: tk("ut.sw.weekend") },
          { id: "TREINO", label: tk("ut.sw.practice") },
        ]}
      />
      <section className="swiss-run">
        <h2>
          {t(kind === "ONLINE" ? "ut.sw.weekend" : "ut.sw.practice")}{" "}
          <small>
            {kind === "TREINO" ? (
              t("ut.sw.practiceNote")
            ) : (
              <Phrase
                text={t(slot.open ? "ut.clock.closes" : "ut.clock.opens")}
                parts={{ time: <Countdown to={slot.open ? slot.closesAt : slot.opensAt} /> }}
              />
            )}
          </small>
        </h2>
        <Stats
          items={[
            [tk("ut.run"), U.swissRecord(view.run)],
            [tk("ut.sw.diff"), signed(me.diff)],
            [tk("ut.sw.position"), t("ut.sw.placeOf", { n: view.field.teams.indexOf(me) + 1 })],
            [
              tk("ut.sw.status"),
              view.run.status === "ATIVO"
                ? t("ut.sw.alive")
                : view.run.status === "CLASSIFICADO"
                  ? t("ut.sw.qualified")
                  : t("ut.sw.out"),
            ],
          ]}
        />
        <p>
          {t("ut.sw.rules")}
        </p>
        <Bracket run={view.run} />
        {view.bracket?.opponent ? (
          <>
            <h3>
              {t("ut.sw.playoffVs", {
                round: td(U.PLAYOFF_ROUNDS[view.playoff?.rounds.length ?? 0]),
                name: view.bracket.opponent.name,
                map: mapName(view.playoffMap),
              })}
            </h3>
            {playoffRival && <MatchRead s={s} run={run} rival={playoffRival} map={view.playoffMap} wide />}
            <div className="flex">
              <PlayButton
                s={s}
                run={run}
                disabled={busy || !club}
                label={club ? t("ut.sw.playPlayoff") : t("ut.completeOQuinteto")}
                create={() => U.createMajorPlayoffMatch(s, kind)}
              />
              <button
                aria-busy={busy || undefined}
                disabled={busy || !club || !!s.liveMatch}
                onClick={() =>
                  void local(view.playoffMap, (meta) =>
                    U.playMajorPlayoff(s, kind, meta),
                  )
                }
              >
                {busy ? t("ut.simulando") : t("ut.simularRapido")}
              </button>
            </div>
          </>
        ) : kind === "ONLINE" && link.mode === "LOCAL" ? (
          <button className="action" onClick={reconnect}>{t("ut.arena.connect")}</button>
        ) : kind === "ONLINE" ? (
          <button
            className="action"
            aria-busy={busy || undefined}
            disabled={!ready || busy || !!s.liveMatch}
            onClick={() => void play()}
          >
            {busy
              ? t("ut.jogando")
              : over
                ? campaign?.status === "CLASSIFICADO"
                  ? t("ut.sw.ended")
                  : t("ut.eliminadoNesteFimDeSemana")
                : link.mode === "CONECTANDO"
                  ? t("ut.conectando")
                  : link.mode === "OFFLINE"
                    ? t("ut.servidorForaDoAr")
                    : link.mode === "SEM_CONTA"
                      ? t("ut.entreNaArenaPrimeiro")
                      : !slot.open
                        ? t("ut.fechadoAteSextaFeira")
                        : !club
                          ? t("ut.completeOQuinteto")
                          : t("ut.jogarProximaRodada")}
          </button>
        ) : (
          <>
            <p>{t("ut.treinoEntrosa")}</p>
            {view.field.nextOpponent && (
              <p>
                <Phrase
                  text={t("ut.sw.nextRival")}
                  parts={{ name: <b>{view.field.nextOpponent.name}</b>, elo: view.field.nextOpponent.elo }}
                />
              </p>
            )}
            {practiceRival && <MatchRead s={s} run={run} rival={practiceRival} wide />}
            <div className="flex">
              <PlayButton
                s={s}
                run={run}
                disabled={busy || !club}
                label={
                  !club
                    ? t("ut.completeOQuinteto")
                    : view.run.status !== "ATIVO"
                      ? t("ut.comecarOutraCampanha")
                      : t("ut.jogarRodadaDeTreino")
                }
                rival={practiceRival ?? undefined}
                create={(vetoed) => U.createPracticeSwissMatch(s, vetoed ?? practiceMap)}
              />
              <button
                aria-busy={busy || undefined}
                disabled={busy || !club || !!s.liveMatch}
                onClick={() =>
                  void local(practiceMap, (meta) => U.playPracticeSwiss(s, meta))
                }
              >
                {busy ? t("ut.simulando") : t("ut.simularRapido")}
              </button>
            </div>
          </>
        )}
        {kind === "ONLINE" && (
          <div className="flex">
            {link.mode === "OFFLINE" && (
              <button onClick={reconnect}>{t("ut.tentarConectarDeNovo")}</button>
            )}
            {link.mode === "SEM_CONTA" && <a href="#ut/arena">{t("ut.abrirArena")}</a>}
          </div>
        )}
        <p role="status">{message && <Message text={message} />}</p>
      </section>
      {report && <AttackReport r={report} />}
      <section>
        <h2>
          {t("ut.sw.group")} <small>{t("ut.sw.roundOf", { n: view.field.roundsPlayed })}</small>
        </h2>
        <ViewTabs
          label={t("ut.sw.format")}
          value={table}
          onChange={show}
          items={[
            { id: "grupos", label: tk("ut.sw.byRun") },
            { id: "tabela", label: tk("ut.sw.table") },
          ]}
        />
        {table === "grupos" ? (
          <FieldGroups field={view.field} />
        ) : (
          <Standings field={view.field} />
        )}
        <p>
          {t("ut.sw.groupNote")}
        </p>
      </section>
      <section>
        <h2>
          {t("fm.bracket.playoffs")}{" "}
          <small>
            {view.bracket?.champion
              ? t("ut.sw.champion", { name: view.bracket.champion.name })
              : view.bracket
                ? t("ut.sw.oneLoss")
                : t("ut.sw.after")}
          </small>
        </h2>
        <Playoffs bracket={view.bracket} />
      </section>
      <div className="swiss-summary">
        <section>
          <h2>{t("board.premiacao")}</h2>
          {kind === "TREINO" && (
            <p>{t("ut.sw.prizeNote")}</p>
          )}
          <p>
            {t("ut.sw.qualiPrize", { n: num(U.SWISS_PRIZE_COINS) })}
          </p>
          <ol className="utv2-prizes">
            {U.MAJOR_PRIZES.map((p) => (
              <li
                key={p.placement}
                data-reward={!!p.reward}
                aria-current={
                  finished && mine === p.placement ? "step" : undefined
                }
              >
                <div className="row">
                  <b>{p.placement === "CAMPEAO" ? t("ut.place.champion") : td(p.label)}</b>
                  <small>{td(p.detail)}</small>
                </div>
                {p.reward ? (
                  <RewardDetail reward={p.reward} />
                ) : (
                  <p>
                    {p.placement === "QUARTAS"
                      ? t("ut.sw.prizeQuali")
                      : t("ut.sw.noPrize")}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h2>
            {t("ut.sw.played")} <small>{s.majorHistory?.length ?? 0}</small>
          </h2>
          {!s.majorHistory?.length && (
            <p>{t("ut.sw.firstHere")}</p>
          )}
          {s.majorHistory?.map((h, i) => (
            <div className="row line" key={h.id}>
              <span>
                <b>
                  {i === 0 && h.kind === kind && view.bracket?.opponent
                    ? t("ut.sw.inPlayoffs")
                    : h.placement === "CAMPEAO"
                      ? t("ut.place.champion")
                      : td(U.MAJOR_PRIZES.find((p) => p.placement === h.placement)?.label ?? h.placement)}
                </b>{" "}
                <small>
                  {h.kind === "ONLINE" ? t("ut.weekend") : t("tactics.treino")},{" "}
                  {formatDate(new Date(`${h.date}T00:00:00Z`), { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" })}
                </small>
              </span>
              <b>
                {h.record} ({signed(h.diff)})
              </b>
            </div>
          ))}
          <h3>{t("ut.trofeusDoClube")}</h3>
          {!s.trophies?.length && (
            <p>{t("ut.aPrateleiraEsperaAPrimeiraClassificacao")}</p>
          )}
          {s.trophies?.map((cup) => (
            <p key={cup.id}>
              <b className="orange">{td(cup.label)}</b>
            </p>
          ))}
        </section>
      </div>
    </>
  );
}
