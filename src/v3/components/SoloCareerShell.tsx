import * as S from "../engine/solo/soloCareer";
import { ATTR } from "../engine/career";
import { PLAYER_ROLES } from "../data/realTeams";
import { BackstageButton } from "./BackstageOverlays";
import HltvPortalPanel from "./HltvPortalPanel";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import { soloWorld } from "./portal/worlds";
import { Bar, ShellHead, Tabs } from "./ui";
type Panel = {
  s: S.SoloCareerState;
  set: (s: S.SoloCareerState) => void;
};
const STATUS: Record<S.SoloSquadStatus, string> = {
  SEM_CLUBE: "Sem clube",
  ACADEMIA: "Academia",
  RESERVA: "Reserva",
  TITULAR: "Titular",
  ESTRELA: "Estrela",
};
const SCOUT: Record<S.ScoutRadarEntry["status"], string> = {
  OBSERVANDO: "Observando",
  INTERESSADO: "Interessado",
  PRONTO: "Pronto para propor",
  PROPOSTA: "Proposta na mesa",
};
const ANSWER = {
  ACEITAR: "Aceitar",
  NEGOCIAR: "Negociar",
  RECUSAR: "Recusar",
} as const;
export default function Solo({
  s,
  set,
  nick,
  tab,
  sub,
}: {
  s: S.SoloCareerState | null;
  set: (s: S.SoloCareerState) => void;
  nick: string;
  tab: string;
  /** Seção do portal: #solo/hltv/<sub>. */
  sub: string;
}) {
  if (!s)
    return (
      <main className="enroll">
        <div className="banner soloArt">
          <small>Carreira solo</small>
          <h1>Rumo ao estrelato</h1>
        </div>
        <form
          className="grid"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Object.fromEntries(new FormData(e.currentTarget));
            if (String(v.nick).trim())
              set(
                S.createSoloCareer({
                  nick: String(v.nick),
                  age: +v.age,
                  nationality: String(v.country),
                  city: String(v.city),
                  archetype: v.arch as S.SoloArchetype,
                  role: v.role as S.SoloPlayer["role"],
                  startPath: "ACADEMIA",
                }),
              );
          }}
        >
          <label>
            Nick <input required name="nick" defaultValue={nick} />
          </label>
          <label>
            Idade{" "}
            <input
              name="age"
              type="number"
              required
              min="16"
              max="19"
              defaultValue={17}
            />
          </label>
          <label>
            País{" "}
            <input
              name="country"
              required
              pattern="[a-zA-Z]{2}"
              defaultValue="BR"
            />
          </label>
          <label>
            Cidade <input name="city" required defaultValue="São Paulo" />
          </label>
          <label>
            Função{" "}
            <select name="role">
              {PLAYER_ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>
            Arquétipo{" "}
            <select name="arch">
              {Object.entries(S.SOLO_ARCHETYPES).map(([k, a]) => (
                <option key={k} value={k}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <button className="action">Entrar na academia</button>
        </form>
      </main>
    );
  const world = soloWorld(s, set),
    c = S.getSoloClub(s);
  return (
    <main className="soloShell">
      <ShellHead
        mark={c ? <Logo id={c.id} /> : s.player.nationality}
        label={`${c?.name ?? "Mix"} · ${STATUS[S.getSoloSquadStatus(s)]}`}
        title={s.player.nick}
        stats={[
          ["Temporada", s.season],
          ["Semana", s.week],
          ["OVR", S.getSoloOverall(s.player)],
        ]}
      >
        {world.life && <BackstageButton life={world.life} />}
      </ShellHead>
      <Tabs
        label="Carreira solo"
        base="#solo/"
        value={tab}
        items={[
          { id: "hub", label: "Semana", badge: s.pendingEvent ? 1 : 0 },
          { id: "radar", label: "Radar de Olheiros", badge: s.offers.length },
          { id: "jornada", label: "Jornada" },
          { id: "evolucao", label: "Habilidades e prêmios" },
          {
            id: "hltv",
            label: "HLTV",
            badge: s.hltv.interviews.filter((i) => i.status === "ABERTA")
              .length,
          },
        ]}
      />
      {tab === "radar" ? (
        <Radar s={s} set={set} />
      ) : tab === "jornada" ? (
        <Journey s={s} />
      ) : tab === "evolucao" ? (
        <Growth s={s} set={set} />
      ) : tab === "hltv" ? (
        <HltvPortalPanel world={world} base="#solo/hltv/" section={sub} />
      ) : (
        <Week s={s} set={set} />
      )}
    </main>
  );
}
function Week({ s, set }: Panel) {
  const p = s.player,
    c = S.getSoloClub(s),
    event = s.pendingEvent,
    fixture = S.getSoloFixture(s),
    goal = S.getSoloNextGoal(s),
    played = S.hasPlayedSoloWeek(s),
    crowd = fixture && S.getSoloMatchPickem(s, fixture),
    full = s.weekActions.length >= S.ACTIONS_PER_WEEK,
    interview = s.hltv.interviews.find((i) => i.status === "ABERTA");
  return (
    <>
      <div className="banner soloArt matchDay">
        <small>
          {fixture
            ? [...new Set([fixture.tournamentName, fixture.stageLabel])].join(
                " / ",
              )
            : "Semana sem partida"}
        </small>
        <h1>
          {p.nick} <em>{S.getSoloOverall(p)} OVR</em>
        </h1>
        <p>
          {fixture
            ? played
              ? "Partida da semana já jogada."
              : `Contra ${fixture.opponentName}${crowd ? `. Público: ${crowd.userPct}% em você.` : ""}`
            : "Use as duas ações da rotina e avance."}
        </p>
        <div className="flex">
          <button
            className="action"
            disabled={played || !fixture}
            onClick={() => {
              set({ ...s, liveMatch: s.liveMatch ?? S.createSoloMatch(s) });
              location.hash = "solo/partida";
            }}
          >
            {s.liveMatch ? "Retomar partida" : "Jogar partida 3D"}
          </button>
          <button
            disabled={!!s.liveMatch}
            onClick={() => set(S.advanceSoloWeek(s))}
          >
            {s.liveMatch
              ? "Termine a partida para avançar"
              : fixture && !played
                ? "Avançar semana (simula a partida)"
                : "Avançar semana"}
          </button>
        </div>
      </div>
      {goal && (
        <section className="mine nextGoal">
          <small>Próximo degrau / {goal.xp} XP</small>
          <h2>
            {goal.label} <a href="#solo/jornada">Ver jornada</a>
          </h2>
          <p>{goal.hint}</p>
        </section>
      )}
      <div className="split">
        <section className="athlete">
          <h2>
            {p.role} / {p.age} anos
          </h2>
          <div className="flex playerHead">
            <Portrait
              size="lg"
              nick={p.nick}
              displayClubId={c?.id ?? ""}
              showOrgBadge={!!c}
            />
            <div>
              {S.getSoloAttributes(p).map((v, i) => (
                <div key={i} className="row">
                  {Object.keys(ATTR)[i]} <b>{v}</b>
                </div>
              ))}
            </div>
          </div>
          <Bar
            label="Confiança do coach"
            value={s.coachTrust}
            tone={s.coachTrust < 35 ? "bad" : undefined}
          />
          <Bar label="Química" value={s.chemistry} />
          <Bar label="Hype" value={s.mediaHype} />
          <Bar
            label="Moral"
            value={p.morale}
            tone={p.morale < 40 ? "bad" : undefined}
          />
          <Bar
            label="Fadiga"
            value={p.fatigue}
            tone={p.fatigue > 65 ? "bad" : undefined}
          />
          <p>
            {s.followers.toLocaleString("pt-BR")} seguidores / $
            {s.wealth.toLocaleString("pt-BR")}
            {s.contract &&
              ` / contrato de $${s.contract.salaryK}k por ${s.contract.monthsLeft} meses`}
          </p>
        </section>
        <div>
          <section className="routine">
            <h2>
              Rotina{" "}
              <small>
                {s.weekActions.length} de {S.ACTIONS_PER_WEEK} ações
              </small>
            </h2>
            <div className="choices">
              {(Object.keys(S.SOLO_ACTIONS) as S.SoloAction[]).map((a) => (
                <button
                  key={a}
                  className={s.weekActions.includes(a) ? "on" : ""}
                  disabled={full || !!s.liveMatch}
                  onClick={() => set(S.chooseSoloAction(s, a))}
                >
                  {S.SOLO_ACTIONS[a].label}
                  <small>{S.SOLO_ACTIONS[a].description}</small>
                </button>
              ))}
            </div>
            {full && <p>Rotina fechada. Jogue ou avance a semana.</p>}
          </section>
          {event && (
            <section className="mine">
              <h2>{event.title}</h2>
              <p>{event.body}</p>
              <div className="choices">
                {event.choices.map((a) => (
                  <button
                    key={a.id}
                    onClick={() => set(S.answerSoloEvent(s, a.id))}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </section>
          )}
          {interview && (
            <section>
              <small>
                {interview.outlet} / {interview.reporter}
              </small>
              <h2>{interview.question}</h2>
              <a href="#solo/hltv/entrevistas">Responder</a>
            </section>
          )}
          <section>
            <h2>Últimas partidas</h2>
            {!s.history.length && <p>Nenhuma ainda.</p>}
            {s.history.slice(0, 5).map((h) => (
              <div className="row line" key={h.id}>
                <span>
                  <span className={h.result}>{h.result}</span>{" "}
                  {h.fixture.opponentName}
                </span>
                <b>
                  {h.scoreUser} × {h.scoreOpponent} / {h.rating.toFixed(2)}
                </b>
              </div>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
function Radar({ s, set }: Panel) {
  const radar = S.getScoutRadar(s);
  return (
    <>
      <h1>Radar de Olheiros</h1>
      <p>
        <span className="tag">
          Reputação {Math.round(S.getSoloReputation(s))}
        </span>{" "}
        Com 100% de interesse e nada pendente, a proposta pode chegar em
        qualquer virada de semana.
      </p>
      {s.offers.map((o) => (
        <section className="mine" key={o.id}>
          <small>
            {o.kind === "RENOVACAO" ? "Renovação" : "Proposta"} / Tier {o.tier}{" "}
            / {o.region} / responde em até{" "}
            {Math.max(0, o.expiresAbsWeek - S.soloAbsWeek(s))} sem.
          </small>
          <h2>
            <span>
              <Logo id={o.clubId} /> {o.clubName}
            </span>
            <small>
              ${o.salaryK}k/mês / {o.monthsLeft} meses /{" "}
              {o.rolePromise.toLowerCase()}
            </small>
          </h2>
          <p>
            {o.pitch}
            {o.signingBonus > 0 &&
              ` Luvas de $${o.signingBonus.toLocaleString("pt-BR")}.`}
          </p>
          <div className="flex">
            {(["ACEITAR", "NEGOCIAR", "RECUSAR"] as const).map((k) => (
              <button
                key={k}
                className={k === "ACEITAR" ? "action" : ""}
                disabled={!!s.liveMatch || (k === "NEGOCIAR" && o.negotiated)}
                onClick={() => set(S.respondSoloOffer(s, o.id, k))}
              >
                {k === "NEGOCIAR" && o.negotiated ? "Já negociada" : ANSWER[k]}
              </button>
            ))}
          </div>
          {s.liveMatch && <p>Termine a partida aberta para responder.</p>}
        </section>
      ))}
      <div className="grid scouting">
        {radar.map((r) => (
          <section
            key={r.clubId}
            className={r.status === "PRONTO" ? "mine" : ""}
          >
            <small>
              #{r.vrsRank} VRS / Tier {r.tier} / {r.region}
            </small>
            <h2>
              <span>
                <Logo id={r.clubId} /> {r.clubName}
              </span>
            </h2>
            <Bar
              label={SCOUT[r.status]}
              value={r.interestPct}
              tone={r.interestPct >= 100 ? "good" : undefined}
            />
            <ul className="checks">
              {r.requirements.map((q) => (
                <li key={q.id} className={q.done ? "done" : ""}>
                  {q.label}
                </li>
              ))}
            </ul>
            <p>
              {r.missing
                ? "Falta: " + r.missing
                : r.status === "PROPOSTA"
                  ? "Responda acima."
                  : "Tudo certo. Só falta a proposta chegar."}
            </p>
          </section>
        ))}
      </div>
    </>
  );
}
function Journey({ s }: { s: S.SoloCareerState }) {
  const goal = S.getSoloNextGoal(s),
    done = (step: S.SoloLadderStep) =>
      s.milestones.includes(step.id) || step.done(s),
    count = S.SOLO_LADDER.filter(done).length;
  return (
    <>
      <h1>Do mix ao topo do mundo</h1>
      <Bar
        label="Degraus da jornada"
        value={count}
        max={S.SOLO_LADDER.length}
        text={`${count}/${S.SOLO_LADDER.length}`}
      />
      <ol className="ladder tall">
        {S.SOLO_LADDER.map((step) => (
          <li
            key={step.id}
            className={done(step) ? "done" : step.id === goal?.id ? "now" : ""}
          >
            <b>{step.label}</b>
            <p>
              {done(step) ? "Feito" : step.hint} / {step.xp} XP
            </p>
          </li>
        ))}
      </ol>
      <section>
        <h2>O rival da sua geração</h2>
        <div className="flex playerHead">
          <Portrait
            nick={s.nemesis.nick}
            displayClubId={s.nemesis.clubId ?? ""}
            showOrgBadge={!!s.nemesis.clubId}
          />
          <div>
            <strong>{s.nemesis.nick}</strong>
            <p>
              {s.nemesis.overall} OVR contra os seus{" "}
              {S.getSoloOverall(s.player)}. Sobe junto com você.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
function Growth({ s, set }: Panel) {
  const p = s.player,
    race = S.computeHltvRace(s);
  return (
    <>
      <h2>
        Habilidades <small>{S.getSoloAvailableXp(s)} XP para gastar</small>
      </h2>
      <div className="grid">
        {S.SOLO_PERKS.map((a) => {
          const owned = p.perks.includes(a.id),
            before =
              a.requires && S.SOLO_PERKS.find((b) => b.id === a.requires);
          return (
            <button
              key={a.id}
              className={"perk " + (owned ? "on" : "")}
              disabled={!S.canUnlockSoloPerk(s, a.id)}
              onClick={() => set(S.unlockSoloPerk(s, a.id))}
            >
              <strong>{a.name}</strong>
              {a.description}
              <small>
                {owned
                  ? "Ativa"
                  : before && !p.perks.includes(before.id)
                    ? "Precisa de " + before.name
                    : a.cost + " XP"}
              </small>
            </button>
          );
        })}
      </div>
      <div className="split">
        {[race.top20, S.computeMajorMvpRace(s)].map((rows, i) => (
          <section key={i} className="ranked">
            <h2>{i ? "MVP do Major" : "HLTV Top 20"}</h2>
            {!i && !race.eligible && (
              <p>Você entra na conta quando jogar campeonato oficial.</p>
            )}
            {!i && race.eligible && race.gapToTop20 > 0 && (
              <p>
                Faltam {race.gapToTop20.toFixed(1)} pontos para o 20º lugar.
              </p>
            )}
            {!rows.length && <p>Aguardando o primeiro Major da temporada.</p>}
            <ol>
              {rows.map((r) => (
                <li key={r.playerId} className={r.isUser ? "mine" : ""}>
                  <b>#{r.rank}</b>
                  <Portrait
                    size="sm"
                    nick={r.nick}
                    displayClubId={r.clubId ?? ""}
                  />
                  <span className="who">
                    <b>{r.nick}</b>
                  </span>
                  <b>{r.rating.toFixed(2)}</b>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <section>
        <h2>Estante</h2>
        {!s.awards.length && <p>Nenhum prêmio ainda.</p>}
        {s.awards.map((a, i) => (
          <p key={i}>
            <b className="orange">{a.label}</b> / S{a.season} semana {a.week}
          </p>
        ))}
      </section>
    </>
  );
}
