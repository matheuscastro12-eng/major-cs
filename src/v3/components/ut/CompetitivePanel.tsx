import { useState, useRef, useEffect } from "react";
import * as U from "../../engine/ut/utEngine";
import type { ProfileMatch } from "../../engine/profile";
import { loadMapMeta, mapName, num, type Run } from "./adapters";
import { Bar } from "../ui";
import Foil from "./Foil";
import { Countdown, RewardDetail, SquadStrip, Stats, Tag, ViewTabs } from "./UtParts";

export type MatchProps = {
  s: U.UtState;
  run: Run;
  record: (m: ProfileMatch) => void;
};
export function MatchButtons({
  s,
  run,
  record,
  map,
  create,
  play,
}: MatchProps & {
  map: Parameters<typeof loadMapMeta>[0];
  create: () => ReturnType<typeof U.createRivalsMatch>;
  play: (meta: Awaited<ReturnType<typeof loadMapMeta>>) => U.UtMatchResult;
}) {
  const [busy, setBusy] = useState(false);
  const current = useRef<U.UtState | null>(s);
  useEffect(() => {
    current.current = s;
    return () => {
      current.current = null;
    };
  }, [s]);
  function live() {
    const match = create();
    if (!match)
      return run({
        state: s,
        ok: false,
        message: "Confira as cinco posições do elenco.",
      });
    run({ state: { ...s, liveMatch: match }, ok: true, message: "" });
    location.hash = "ut/partida";
  }
  async function quick() {
    setBusy(true);
    try {
      const meta = await loadMapMeta(map);
      if (current.current !== s) return;
      const result = play(meta);
      run(result);
      const profile =
        result.record && U.toProfileMatch(result.state, result.record.id);
      if (profile) record(profile);
    } catch {
      if (current.current === s)
        run({
          state: s,
          ok: false,
          message: "Falha ao simular. Confira o mapa e tente novamente.",
        });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex">
      <button
        className="action"
        disabled={busy || !!s.liveMatch}
        onClick={live}
      >
        Jogar 3D
      </button>
      <button disabled={busy || !!s.liveMatch} onClick={quick}>
        {busy ? "Simulando…" : "Simular rápido"}
      </button>
    </div>
  );
}

type Mode = "visao" | "major" | "draft";

function MajorTiers({ wins }: { wins: number }) {
  const now = U.weekendMajorTier(wins);
  return (
    <section>
      <h2>Recompensas por faixa</h2>
      <ol className="utv2-prizes">
        {[...U.WEEKEND_MAJOR_TIERS].reverse().map((t) => (
          <li
            key={t.tier}
            aria-current={t.tier === now.tier ? "step" : undefined}
          >
            <div className="row">
              <b>{t.label}</b>
              <small>
                {t.minWins > wins
                  ? `faltam ${t.minWins - wins} vitórias`
                  : t.tier === now.tier
                    ? "Sua faixa"
                    : "Superada"}
              </small>
            </div>
            <p>
              {t.minWins}+ vitórias: {U.describeReward(t.reward)}
              {t.trophy && ", troféu"}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function WeekendMajor(props: MatchProps) {
  const { s, run } = props,
    m = s.weekendMajor,
    f = U.weekendMajorFixture(s),
    [slot] = useState(() => U.swissWindow(Date.now())),
    current = m?.week === slot.week,
    left = U.WEEKEND_MAJOR_MATCHES - (m?.results.length ?? 0),
    owed = !!m && !m.claimed && m.results.length > 0;
  return (
    <>
      <section>
        <h2>
          Weekend Major · {U.weekendMajorTier(m?.wins ?? 0).label}{" "}
          <small>
            {slot.open ? "Fecha em " : "Abre em "}
            <Countdown to={slot.open ? slot.closesAt : slot.opensAt} />
          </small>
        </h2>
        <Stats
          items={[
            ["Campanha", `${m?.wins ?? 0}-${m?.losses ?? 0}`],
            ["Partidas", `${m?.results.length ?? 0}/${U.WEEKEND_MAJOR_MATCHES}`],
            ["Máximo possível", `${(m?.wins ?? 0) + (m?.claimed ? 0 : left)} V`],
          ]}
        />
        <Bar
          label="Partidas jogadas"
          max={U.WEEKEND_MAJOR_MATCHES}
          value={m?.results.length ?? 0}
          text={(m?.results.length ?? 0) + "/" + U.WEEKEND_MAJOR_MATCHES}
        />
        {f ? (
          <>
            <h3>
              Jogo {f.game}: {f.rival.name}
            </h3>
            <SquadStrip cards={f.rival.squad} />
            <p>
              {U.averageOverall(f.rival.squad)} OVR, {U.squadStyle(f.rival.squad)}
              , {mapName(f.mapId)}
            </p>
            <MatchButtons
              {...props}
              map={f.mapId}
              create={() => U.createWeekendMajorMatch(s)}
              play={(meta) => U.playWeekendMajorMatch(s, meta)}
            />
          </>
        ) : owed ? (
          <button
            className="action"
            onClick={() => run(U.claimWeekendMajorReward(s))}
          >
            Resgatar prêmio do Major
          </button>
        ) : (
          <button
            className="action"
            disabled={!slot.open || current}
            onClick={() => run(U.startWeekendMajor(s))}
          >
            {current
              ? "Campanha deste fim de semana encerrada"
              : slot.open
                ? "Iniciar série de 15 partidas"
                : "Abre na sexta ao meio-dia"}
          </button>
        )}
      </section>
      <div className="split">
        <MajorTiers wins={m?.wins ?? 0} />
        <section>
          <h2>Jogos da campanha</h2>
          {!m?.results.length && <p>Os quinze jogos aparecem aqui.</p>}
          {m?.results.map((r, i) => (
            <div className="row line" key={r.matchId}>
              <span>
                <span className={r.won ? "V" : "D"}>{r.won ? "V" : "D"}</span>{" "}
                {i + 1}. {r.opponentName}, {mapName(r.mapId)}
              </span>
              <b>
                {r.scoreUser} × {r.scoreOpponent}
              </b>
            </div>
          ))}
          <h3>Campanhas com troféu</h3>
          {!s.weekendMajorTrophies?.length && (
            <p>Cinco vitórias garantem o primeiro troféu.</p>
          )}
          {s.weekendMajorTrophies?.map((t) => (
            <div className="row line" key={t.id}>
              <span>{t.label}</span>
              <b>
                {t.wins}-{t.losses}
              </b>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

function Draft(props: MatchProps) {
  const { s, run } = props,
    d = s.draft,
    next = U.draftFixture(s);
  return (
    <>
      <section>
        <h2>
          UT Draft {d && <small>Draft nº {d.number}</small>}
        </h2>
        <ol className="utv2-rounds">
          {U.DRAFT_ROUNDS.map((round, i) => {
            const result = d?.results[i];
            return (
              <li
                key={round}
                data-result={result ? (result.won ? "V" : "D") : undefined}
                aria-current={next?.round === round ? "step" : undefined}
              >
                <b>{round}</b>
                <small>
                  {result
                    ? `${result.scoreUser} × ${result.scoreOpponent} ${result.opponentName}`
                    : next?.round === round
                      ? next.rival.name
                      : "A definir"}
                </small>
              </li>
            );
          })}
        </ol>
        {!d || d.claimed ? (
          <button
            className="action"
            disabled={s.utCoins < U.DRAFT_ENTRY_COINS || !!s.liveMatch}
            onClick={() => run(U.startUtDraft(s))}
          >
            Entrar por {num(U.DRAFT_ENTRY_COINS)} moedas
          </button>
        ) : next ? (
          <>
            <p>
              {next.rival.name}, {U.averageOverall(next.rival.squad)} OVR,{" "}
              {mapName(next.mapId)}
            </p>
            <SquadStrip cards={next.rival.squad} />
            <MatchButtons
              {...props}
              map={next.mapId}
              create={() => U.createDraftMatch(s)}
              play={(meta) => U.playDraftMatch(s, meta)}
            />
          </>
        ) : d.status === "ENCERRADO" ? (
          <button
            className="action"
            onClick={() => run(U.claimDraftReward(s))}
          >
            Resgatar {U.describeReward(U.DRAFT_REWARDS[d.wins])}
          </button>
        ) : (
          <p>
            Escolha um por função, um técnico e um mapa. A última escolha fecha
            o time.
          </p>
        )}
        <h3>Prêmio por vitórias</h3>
        <ol className="utv2-prizes">
          {U.DRAFT_REWARDS.map((r, i) => (
            <li
              key={i}
              aria-current={
                d && !d.claimed && d.wins === i ? "step" : undefined
              }
            >
              <b>
                {i} {i === 1 ? "vitória" : "vitórias"}
              </b>
              <p>{U.describeReward(r)}</p>
            </li>
          ))}
        </ol>
      </section>
      {d?.status === "MONTANDO"
        ? (Object.keys(d.offers) as (keyof typeof d.offers)[]).map((role) => (
            <section key={role}>
              <h3>{role}</h3>
              <div className="cards">
                {d.offers[role].map((c) => (
                  <button
                    key={c.id}
                    aria-pressed={d.picks[role] === c.id}
                    className={d.picks[role] === c.id ? "on" : ""}
                    onClick={() => run(U.pickDraftSlot(s, role, c.id))}
                  >
                    <Foil c={c} />
                  </button>
                ))}
              </div>
            </section>
          ))
        : d && (
            <div className="cards">
              {U.getDraftSquad(d).map((c) => (
                <Foil key={c.id} c={c} />
              ))}
            </div>
          )}
      {d?.status === "MONTANDO" &&
        (["COACH", "MAPA"] as const).map((slot) => (
          <section key={slot}>
            <h3>{slot === "COACH" ? "Coach" : "Mapa"}</h3>
            <div className="flex">
              {(slot === "COACH" ? d.coachOffers : d.mapOffers).map((id) => (
                <button
                  key={id}
                  aria-pressed={id === d.coachId || id === d.mapId}
                  className={id === d.coachId || id === d.mapId ? "on" : ""}
                  onClick={() => run(U.pickDraftSlot(s, slot, id))}
                >
                  {U.findCoach(id)?.nick ?? mapName(id)}
                </button>
              ))}
            </div>
          </section>
        ))}
    </>
  );
}

/** O que está em jogo agora em cada modo, com entrada direta. */
function Overview({
  open,
  ...props
}: MatchProps & { open: (mode: Mode) => void }) {
  const { s } = props,
    ladder = U.rivalsLadder(s),
    r = U.rivalsFixture(s),
    [slot] = useState(() => U.swissWindow(Date.now())),
    m = s.weekendMajor,
    d = s.draft,
    wins = m?.wins ?? 0,
    nextTier = U.WEEKEND_MAJOR_TIERS.find((t) => t.minWins > wins),
    toPlay = ladder.weekly.find((w) => w.status !== "RESGATADO"),
    week = U.getRivalsWeek(s);
  return (
    <>
      <div className="grid utv2-modes">
        <section data-mode="rivals">
          <h2>Division Rivals</h2>
          <Stats
            items={[
              ["Divisão", U.divisionLabel(s.division)],
              ["Semana", `${week.wins} V · ${week.losses} D`],
              ["Sequência", ladder.streak.current],
            ]}
          />
          <Bar
            label={ladder.next ? `Até a ${U.divisionLabel(ladder.next)}` : "Topo"}
            value={ladder.progress * 100}
            text={ladder.next ? `faltam ${num(ladder.toNext)}` : "Elite"}
          />
          {toPlay && (
            <>
              <h3>
                Meta de {toPlay.milestone} vitórias{" "}
                {toPlay.status === "LIBERADO" && <Tag tone="good">Pronta</Tag>}
              </h3>
              <RewardDetail reward={toPlay.current} />
            </>
          )}
          <p>
            Próximo da casa: {r.rival.name}, {mapName(r.mapId)}
          </p>
          <MatchButtons
            {...props}
            map={r.mapId}
            create={() => U.createRivalsMatch(s)}
            play={(meta) => U.playRivalsMatch(s, meta)}
          />
          <a href="#ut/online">Abrir Rivals</a>
        </section>
        <section data-mode="major">
          <h2>
            Weekend Major{" "}
            <Tag tone={slot.open ? "good" : undefined}>
              {slot.open ? "Aberto" : "Fechado"}
            </Tag>
          </h2>
          <Stats
            items={[
              ["Campanha", `${wins}-${m?.losses ?? 0}`],
              ["Faixa", U.weekendMajorTier(wins).label],
              ["Troféus", s.weekendMajorTrophies?.length ?? 0],
            ]}
          />
          <p>
            {slot.open ? "Fecha em " : "Abre em "}
            <Countdown to={slot.open ? slot.closesAt : slot.opensAt} />
          </p>
          {nextTier && (
            <>
              <h3>
                {nextTier.label} com {nextTier.minWins} vitórias
              </h3>
              <RewardDetail reward={nextTier.reward} />
            </>
          )}
          <button className="action" onClick={() => open("major")}>
            Abrir Weekend Major
          </button>
        </section>
        <section data-mode="draft">
          <h2>UT Draft</h2>
          <Stats
            items={[
              ["Drafts", d?.number ?? 0],
              ["Último", d ? `${d.wins} de 4` : "—"],
              ["Entrada", num(U.DRAFT_ENTRY_COINS)],
            ]}
          />
          <p>
            {!d || d.claimed
              ? "Quinteto montado na hora, mata-mata de quatro rodadas."
              : d.status === "MONTANDO"
                ? "Seu Draft espera as escolhas."
                : d.status === "JOGANDO"
                  ? `Próxima rodada: ${U.draftFixture(s)?.round}.`
                  : "Draft encerrado. O prêmio espera o resgate."}
          </p>
          <h3>Com quatro vitórias</h3>
          <RewardDetail reward={U.DRAFT_REWARDS[4]} />
          <button className="action" onClick={() => open("draft")}>
            {d && !d.claimed ? "Continuar Draft" : "Abrir Draft"}
          </button>
        </section>
        <section data-mode="suico">
          <h2>Suíço</h2>
          <Stats
            items={[
              [
                "Fim de semana",
                s.swiss?.week === slot.week ? U.swissRecord(s.swiss) : "0-0",
              ],
              ["Majors", s.majorHistory?.length ?? 0],
              [
                "Títulos",
                s.majorHistory?.filter((h) => h.placement === "CAMPEAO")
                  .length ?? 0,
              ],
            ]}
          />
          <p>
            Grupo de 16 clubes. Três vitórias levam aos playoffs, três derrotas
            eliminam.
          </p>
          <a className="action" href="#ut/suico">
            Abrir Suíço
          </a>
        </section>
      </div>
    </>
  );
}

export default function CompetitivePanel(props: MatchProps) {
  const [mode, choose] = useState<Mode>("visao");
  return (
    <>
      <ViewTabs
        label="Modos competitivos"
        value={mode}
        onChange={choose}
        items={[
          { id: "visao", label: "Visão geral" },
          { id: "major", label: "Weekend Major" },
          { id: "draft", label: "UT Draft" },
        ]}
      />
      {mode === "visao" ? (
        <Overview {...props} open={choose} />
      ) : mode === "major" ? (
        <WeekendMajor {...props} />
      ) : (
        <Draft {...props} />
      )}
    </>
  );
}
