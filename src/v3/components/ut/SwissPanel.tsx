import { td, t as i18nT, useI18n } from "../../i18n";
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import * as U from "../../engine/ut/utEngine";
import { AttackReport } from "./ArenaPanel";
import { loadMapMeta, mapName, signed, swissProfileMatch } from "./adapters";
import { Countdown, RewardDetail, Stats, ViewTabs } from "./UtParts";
import type { Run } from "./adapters";
import { useArena } from "./useArena";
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
  { record: "3-0", label: "Classificado", tone: "good" },
  { record: "3-1", label: "Classificado", tone: "good" },
  { record: "3-2", label: "Classificado", tone: "good" },
  { record: "2-0", label: "Joga pela vaga", tone: "" },
  { record: "2-1", label: "Joga pela vaga", tone: "" },
  { record: "2-2", label: "Decisão: vaga ou eliminação", tone: "" },
  { record: "1-0", label: "Em disputa", tone: "" },
  { record: "1-1", label: "Em disputa", tone: "" },
  { record: "0-0", label: "Estreia", tone: "" },
  { record: "0-1", label: "Em disputa", tone: "" },
  { record: "1-2", label: "Joga contra a eliminação", tone: "" },
  { record: "0-2", label: "Joga contra a eliminação", tone: "" },
  { record: "2-3", label: "Eliminado", tone: "bad" },
  { record: "1-3", label: "Eliminado", tone: "bad" },
  { record: "0-3", label: "Eliminado", tone: "bad" },
];

function FieldGroups({ field }: { field: U.SwissField }) {
  return (
    <div className="utv2-swiss">
      {GROUPS.map((g) => {
        const teams = field.teams.filter((t) => U.recordOf(t) === g.record);
        return (
          teams.length > 0 && (
            <section key={g.record} data-tone={g.tone}>
              <h3>
                {g.record} <small>{g.label}</small>
              </h3>
              <ul>
                {teams.map((t) => (
                  <li key={t.id} className={t.isUser ? "mine" : ""}>
                    <b>{t.name}</b>
                    <span title={td("Saldo de rounds")}>{signed(t.diff)}</span>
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
  return (
    <div className="utv2-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">{i18nT("ut.clube")}</th>
            <th scope="col">{td("Campanha")}</th>
            <th scope="col">{td("Saldo")}</th>
            {[1, 2, 3, 4, 5].map((r) => (
              <th scope="col" key={r}>
                {td("R")}{r}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {field.teams.map((t, i) => (
            <tr key={t.id} className={t.isUser ? "mine" : ""}>
              <td>{i + 1}</td>
              <th scope="row">{t.name}</th>
              <td>{U.recordOf(t)}</td>
              <td>{signed(t.diff)}</td>
              {[0, 1, 2, 3, 4].map((r) => {
                const game = t.results[r];
                return (
                  <td key={r}>
                    {game ? (
                      <span
                        className={game.won ? "good" : "bad"}
                        title={"contra " + game.opponentName}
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
  const side = (
    team: U.BracketSide | null,
    score: number | null,
    won: boolean,
  ) => (
    <div className={(team?.isUser ? "mine " : "") + (won ? "won" : "")}>
      <span>{team ? `${team.seed}. ${team.name}` : td("A definir")}</span>
      <b>{score ?? ""}</b>
    </div>
  );
  return (
    <div className="utv2-bracket">
      {U.PLAYOFF_ROUNDS.map((name, r) => (
        <div key={name}>
          <h3>{name}</h3>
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
    slot = link.swiss?.window ?? U.swissWindow(now),
    campaign =
      link.swiss?.run ?? (s.swiss?.week === slot.week ? s.swiss : null),
    club = U.toOnlineClub(s),
    over = !!campaign && campaign.status !== "ATIVO",
    ready = link.mode === "ONLINE" && slot.open && !!club && !over,
    // Sem servidor ou fora do fim de semana, a tela abre no que dá para jogar.
    kind = picked ?? (campaign || ready ? "ONLINE" : "TREINO"),
    view = U.getMajorView(s, kind, slot.week),
    me = view.field.teams.find((t) => t.isUser)!,
    mine = U.placementOf(view.run, view.playoff),
    finished = view.run.status !== "ATIVO" && !view.bracket?.opponent;
  async function play() {
    if (!link.client || !club) return;
    wait(true);
    tell("");
    const answer = await link.client.playSwiss(club);
    wait(false);
    if (!answer.ok) return tell(answer.message);
    const { result } = answer.data,
      applied = U.applySwissPlay(s, result);
    run(applied);
    publish(result);
    const won =
      swissProfileMatch(applied.state, result.run, applied.trophy) ??
      U.toProfileMatch(applied.state, result.matchId);
    if (applied.ok && won) record(won);
    setLink((l) => ({ ...l, swiss: { window: slot, run: result.run } }));
  }
  /** Rodada de treino ou jogo de playoff: os dois são simulados aqui. */
  async function local(
    map: Parameters<typeof loadMapMeta>[0],
    go: (
      meta: Awaited<ReturnType<typeof loadMapMeta>>,
    ) => U.UtResult<{ result: U.ArenaAttackResult | null }>,
  ) {
    wait(true);
    tell("");
    try {
      const r = go(await loadMapMeta(map));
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
        label={i18nT("inbox.torneio")}
        value={kind}
        onChange={choose}
        items={[
          { id: "ONLINE", label: "Major de fim de semana" },
          { id: "TREINO", label: "Major de treino" },
        ]}
      />
      <section className="swiss-run">
        <h2>
          {kind === "ONLINE" ? td("Major de fim de semana") : td("Major de treino")}{" "}
          <small>
            {kind === "TREINO" ? (
              "Sempre aberto, sem prêmio"
            ) : (
              <>
                {slot.open ? td("Fecha em") : td("Abre em")}
                <Countdown to={slot.open ? slot.closesAt : slot.opensAt} />
              </>
            )}
          </small>
        </h2>
        <Stats
          items={[
            ["Campanha", U.swissRecord(view.run)],
            ["Saldo de rounds", signed(me.diff)],
            ["Posição", `${view.field.teams.indexOf(me) + 1}º de 16`],
            [
              "Situação",
              view.run.status === "ATIVO"
                ? "Em disputa"
                : view.run.status === "CLASSIFICADO"
                  ? "Classificado"
                  : "Eliminado",
            ],
          ]}
        />
        <p>
          {td("Três vitórias classificam, três derrotas eliminam, e cada rodada é contra alguém da mesma campanha. Os oito classificados jogam os playoffs.")}
        </p>
        <Bracket run={view.run} />
        {view.bracket?.opponent ? (
          <>
            <h3>
              {U.PLAYOFF_ROUNDS[view.playoff?.rounds.length ?? 0]} {td("contra")}{" "}
              {view.bracket.opponent.name}, {mapName(view.playoffMap)}
            </h3>
            <button
              className="action"
              disabled={busy || !club || !!s.liveMatch}
              onClick={() =>
                void local(view.playoffMap, (meta) =>
                  U.playMajorPlayoff(s, kind, meta),
                )
              }
            >
              {busy ? i18nT("ut.jogando") : club ? td("Jogar playoff") : i18nT("ut.completeOQuinteto")}
            </button>
          </>
        ) : kind === "ONLINE" && link.mode === "LOCAL" ? (
          <button className="action" onClick={reconnect}>{td("Conectar à Arena online")}</button>
        ) : kind === "ONLINE" ? (
          <button
            className="action"
            disabled={!ready || busy}
            onClick={() => void play()}
          >
            {busy
              ? i18nT("ut.jogando")
              : over
                ? campaign?.status === "CLASSIFICADO"
                  ? td("Campanha encerrada")
                  : i18nT("ut.eliminadoNesteFimDeSemana")
                : link.mode === "CONECTANDO"
                  ? i18nT("ut.conectando")
                  : link.mode === "OFFLINE"
                    ? i18nT("ut.servidorForaDoAr")
                    : link.mode === "SEM_CONTA"
                      ? i18nT("ut.entreNaArenaPrimeiro")
                      : !slot.open
                        ? i18nT("ut.fechadoAteSextaFeira")
                        : !club
                          ? i18nT("ut.completeOQuinteto")
                          : i18nT("ut.jogarProximaRodada")}
          </button>
        ) : (
          <>
            {view.field.nextOpponent && (
              <p>
                {td("Próximo adversário:")} <b>{view.field.nextOpponent.name}</b>,{" "}
                {view.field.nextOpponent.elo} {td("de ELO.")}
              </p>
            )}
            <button
              className="action"
              disabled={busy || !club}
              onClick={() =>
                void local(
                  MAP_IDS[
                    (view.run.status === "ATIVO" ? view.run.rounds.length : 0) %
                      MAP_IDS.length
                  ],
                  (meta) => U.playPracticeSwiss(s, meta),
                )
              }
            >
              {busy
                ? i18nT("ut.jogando")
                : !club
                  ? i18nT("ut.completeOQuinteto")
                  : view.run.status !== "ATIVO"
                    ? i18nT("ut.comecarOutraCampanha")
                    : i18nT("ut.jogarRodadaDeTreino")}
            </button>
          </>
        )}
        {kind === "ONLINE" && (
          <div className="flex">
            {link.mode === "OFFLINE" && (
              <button onClick={reconnect}>{i18nT("ut.tentarConectarDeNovo")}</button>
            )}
            {link.mode === "SEM_CONTA" && <a href="#ut/arena">{i18nT("ut.abrirArena")}</a>}
          </div>
        )}
        <p role="status">{note || (kind === "ONLINE" && link.note)}</p>
      </section>
      {report && <AttackReport r={report} />}
      <section>
        <h2>
          {td("Grupo")} <small>{td("Rodada")} {view.field.roundsPlayed} {td("de 5")}</small>
        </h2>
        <ViewTabs
          label={td("Formato do grupo")}
          value={table}
          onChange={show}
          items={[
            { id: "grupos", label: "Por campanha" },
            { id: "tabela", label: "Tabela e rodadas" },
          ]}
        />
        {table === "grupos" ? (
          <FieldGroups field={view.field} />
        ) : (
          <Standings field={view.field} />
        )}
        <p>
          {td("A sua campanha é a que você jogou. Os clubes da casa completam o grupo e são simulados pelo ELO.")}
        </p>
      </section>
      <section>
        <h2>
          {td("Playoffs")}{" "}
          <small>
            {view.bracket?.champion
              ? `Campeão: ${view.bracket.champion.name}`
              : view.bracket
                ? td("Uma derrota elimina")
                : td("Definidos ao fim do suíço")}
          </small>
        </h2>
        <Playoffs bracket={view.bracket} />
      </section>
      <div className="swiss-summary">
        <section>
          <h2>{i18nT("board.premiacao")}</h2>
          {kind === "TREINO" && (
            <p>{td("Vale para o Major de fim de semana. O de treino não paga.")}</p>
          )}
          <p>
            {td("Classificação (top 8):")} {U.SWISS_PRIZE_COINS.toLocaleString("pt-BR")}{" "}
            {td("moedas, troféu, moldura no ranking e uma Cápsula do Major de Fim de Semana.")}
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
                  <b>{p.label}</b>
                  <small>{p.detail}</small>
                </div>
                {p.reward ? (
                  <RewardDetail reward={p.reward} />
                ) : (
                  <p>
                    {p.placement === "QUARTAS"
                      ? td("O prêmio da classificação")
                      : td("Sem prêmio")}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h2>
            {td("Majors disputados")} <small>{s.majorHistory?.length ?? 0}</small>
          </h2>
          {!s.majorHistory?.length && (
            <p>{td("Sua primeira campanha encerrada aparece aqui.")}</p>
          )}
          {s.majorHistory?.map((h, i) => (
            <div className="row line" key={h.id}>
              <span>
                <b>
                  {i === 0 && h.kind === kind && view.bracket?.opponent
                    ? td("Nos playoffs")
                    : (U.MAJOR_PRIZES.find((p) => p.placement === h.placement)
                        ?.label ?? h.placement)}
                </b>{" "}
                <small>
                  {h.kind === "ONLINE" ? td("Fim de semana") : i18nT("tactics.treino")},{" "}
                  {h.date.split("-").reverse().join("/")}
                </small>
              </span>
              <b>
                {h.record} ({signed(h.diff)})
              </b>
            </div>
          ))}
          <h3>{i18nT("ut.trofeusDoClube")}</h3>
          {!s.trophies?.length && (
            <p>{i18nT("ut.aPrateleiraEsperaAPrimeiraClassificacao")}</p>
          )}
          {s.trophies?.map((t) => (
            <p key={t.id}>
              <b className="orange">{t.label}</b>
            </p>
          ))}
        </section>
      </div>
    </>
  );
}
