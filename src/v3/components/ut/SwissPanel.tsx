import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import * as U from "../../engine/ut/utEngine";
import { AttackReport } from "./ArenaPanel";
import { loadMapMeta, swissProfileMatch } from "./adapters";
import type { Run } from "./adapters";
import { useArena } from "./useArena";
const day = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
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
    <div className="bracket" role="img" aria-label={`Campanha ${now}`}>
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
  const { link, setLink, reconnect } = useArena(s, set, record),
    [now] = useState(() => Date.now()),
    [busy, wait] = useState(false),
    [note, tell] = useState(""),
    [report, show] = useState<U.ArenaAttackResult | null>(null),
    slot = link.swiss?.window ?? U.swissWindow(now),
    campaign =
      link.swiss?.run ?? (s.swiss?.week === slot.week ? s.swiss : null),
    club = U.toOnlineClub(s),
    over = !!campaign && campaign.status !== "ATIVO",
    ready = link.mode === "ONLINE" && slot.open && !!club && !over,
    practice = s.practiceSwiss;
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
    show(result);
    const mine =
      swissProfileMatch(applied.state, result.run, applied.trophy) ??
      U.toProfileMatch(applied.state, result.matchId);
    if (applied.ok && mine) record(mine);
    setLink((l) => ({ ...l, swiss: { window: slot, run: result.run } }));
  }
  async function train() {
    wait(true);
    tell("");
    try {
      const map = MAP_IDS[(practice?.rounds.length ?? 0) % MAP_IDS.length],
        r = U.playPracticeSwiss(s, await loadMapMeta(map));
      run(r);
      show(r.result);
    } catch {
      tell("O mapa não carregou. Verifique a conexão e tente de novo.");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <section>
        <h2>
          Major de fim de semana{" "}
          <small>{campaign ? U.swissRecord(campaign) : "0-0"}</small>
        </h2>
        <p>
          Três vitórias classificam, três derrotas eliminam.{" "}
          {slot.open
            ? `Aberto até ${day.format(slot.closesAt)}.`
            : `Abre em ${day.format(slot.opensAt)}.`}
        </p>
        <Bracket run={campaign} />
        <button
          className="action"
          disabled={!ready || busy}
          onClick={() => void play()}
        >
          {busy
            ? "Jogando…"
            : over
              ? campaign?.status === "CLASSIFICADO"
                ? "Classificado"
                : "Eliminado neste fim de semana"
              : link.mode === "CONECTANDO"
                ? "Conectando…"
                : link.mode === "OFFLINE"
                  ? "Servidor fora do ar"
                  : link.mode === "SEM_CONTA"
                    ? "Entre na Arena primeiro"
                    : !slot.open
                      ? "Fechado até sexta-feira"
                      : !club
                        ? "Complete o quinteto"
                        : "Jogar próxima rodada"}
        </button>{" "}
        {link.mode === "OFFLINE" && (
          <button onClick={reconnect}>Tentar conectar de novo</button>
        )}
        {link.mode === "SEM_CONTA" && <a href="#ut/arena">Abrir Arena</a>}
        <p role="status">{note || link.note}</p>
        <h3>Prêmios</h3>
        <p>
          {U.SWISS_PRIZE_COINS.toLocaleString("pt-BR")} moedas, troféu na sala
          do perfil, moldura no ranking e uma Cápsula do Major de Fim de Semana.
        </p>
      </section>
      {report && <AttackReport r={report} />}
      <section>
        <h2>
          Suíço de treino <small>Sem prêmio, sempre aberto</small>
        </h2>
        <p>Mesma regra, contra os clubes da casa. Funciona sem servidor.</p>
        <Bracket run={practice} />
        <button disabled={busy || !club} onClick={() => void train()}>
          {!club
            ? "Complete o quinteto"
            : practice && practice.status !== "ATIVO"
              ? "Começar outra campanha"
              : "Jogar rodada de treino"}
        </button>
        {practice?.rounds.map((r) => (
          <div className="row line" key={r.matchId}>
            <span>
              <span className={r.won ? "V" : "D"}>{r.won ? "V" : "D"}</span>{" "}
              {r.record} contra {r.opponentName}
            </span>
            <b>
              {r.scoreYou} × {r.scoreOpponent}
            </b>
          </div>
        ))}
      </section>
      <section>
        <h2>Troféus do clube</h2>
        {!s.trophies?.length && (
          <p>A prateleira espera a primeira classificação.</p>
        )}
        {s.trophies?.map((t) => (
          <p key={t.id}>
            <b className="orange">{t.label}</b>
          </p>
        ))}
      </section>
    </>
  );
}
