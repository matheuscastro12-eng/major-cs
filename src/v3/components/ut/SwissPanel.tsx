import { useI18n, td, formatNumber, formatDate } from "../../i18n";
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { MAP_IDS } from "../../data/maps";
import type { ProfileMatch } from "../../engine/profile";
import * as U from "../../engine/ut/utEngine";
import { AttackReport } from "./ArenaPanel";
import { loadMapMeta, swissProfileMatch } from "./adapters";
import type { Run } from "./adapters";
import { useArena } from "./useArena";
const DAY = {
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
} as const;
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
      tell(t("ut.oMapaNaoCarregouVerifiqueA"));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <section>
        <h2>{t("ut.majorDeFimDeSemana2")}{" "}<small>{campaign ? U.swissRecord(campaign) : "0-0"}</small>
        </h2>
        <p>{t("ut.tresVitoriasClassificamTresDerrotasEliminam", { value: slot.open ? t("ut.abertoAte", { format: formatDate(slot.closesAt, DAY) }) : t("ut.abreEm", { format: formatDate(slot.opensAt, DAY) }) })}</p>
        <Bracket run={campaign} />
        <button
          className="action"
          disabled={!ready || busy}
          onClick={() => void play()}
        >
          {busy ? t("ut.jogando") : over ? campaign?.status === "CLASSIFICADO" ? t("ut.classificado") : t("ut.eliminadoNesteFimDeSemana") : link.mode === "CONECTANDO" ? t("ut.conectando") : link.mode === "OFFLINE" ? t("ut.servidorForaDoAr") : link.mode === "SEM_CONTA" ? t("ut.entreNaArenaPrimeiro") : !slot.open ? t("ut.fechadoAteSextaFeira") : !club ? t("ut.completeOQuinteto") : t("ut.jogarProximaRodada")}
        </button>{" "}
        {link.mode === "OFFLINE" && (
          <button onClick={reconnect}>{t("ut.tentarConectarDeNovo")}</button>
        )}
        {link.mode === "SEM_CONTA" && <a href="#ut/arena">{t("ut.abrirArena")}</a>}
        <p role="status">{td(note) || td(link.note)}</p>
        <h3>{t("ut.premios")}</h3>
        <p>{t("ut.moedasTrofeuNaSalaDoPerfil", { swissPrizeCoins: formatNumber(U.SWISS_PRIZE_COINS) })}</p>
      </section>
      {report && <AttackReport r={report} />}
      <section>
        <h2>{t("ut.suicoDeTreino")}{" "}<small>{t("ut.semPremioSempreAberto")}</small>
        </h2>
        <p>{t("ut.mesmaRegraContraOsClubesDa")}</p>
        <Bracket run={practice} />
        <button disabled={busy || !club} onClick={() => void train()}>
          {!club ? t("ut.completeOQuinteto") : practice && practice.status !== "ATIVO" ? t("ut.comecarOutraCampanha") : t("ut.jogarRodadaDeTreino")}
        </button>
        {practice?.rounds.map((r) => (
          <div className="row line" key={r.matchId}>
            <span>
              <span className={r.won ? "V" : "D"}>{r.won ? "V" : "D"}</span>{" "}{t("ut.contra", { record: r.record, opponentName: r.opponentName })}</span>
            <b>
              {r.scoreYou} × {r.scoreOpponent}
            </b>
          </div>
        ))}
      </section>
      <section>
        <h2>{t("ut.trofeusDoClube")}</h2>
        {!s.trophies?.length && (
          <p>{t("ut.aPrateleiraEsperaAPrimeiraClassificacao")}</p>
        )}
        {s.trophies?.map((trophy) => (
          <p key={trophy.id}>
            <b className="orange">{td(trophy.label)}</b>
          </p>
        ))}
      </section>
    </>
  );
}
