import * as S from "../engine/solo/soloCareer";
import { ATTR } from "../engine/career";
import { PLAYER_ROLES } from "../data/realTeams";
import Portrait from "./PlayerJerseyPortrait";
export default function Solo({
  s,
  set,
  nick,
}: {
  s: S.SoloCareerState | null;
  set: (s: S.SoloCareerState) => void;
  nick: string;
}) {
  if (!s)
    return (
      <main>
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
  const p = s.player,
    c = S.getSoloClub(s),
    event = s.pendingEvent,
    fixture = S.getSoloFixture(s);
  return (
    <main>
      <div className="banner soloArt">
        <small>
          {c?.name ?? "Mix"} / {S.getSoloSquadStatus(s)} · Semana {s.week}
        </small>
        <h1>
          {p.nick} / {S.getSoloOverall(p)}
        </h1>
        <p>
          {fixture?.tournamentName} · {fixture?.opponentName}
        </p>
        <button
          className="action"
          disabled={S.hasPlayedSoloWeek(s) || !fixture}
          onClick={() => {
            set({ ...s, liveMatch: s.liveMatch ?? S.createSoloMatch(s) });
            location.hash = "solo/partida";
          }}
        >
          Jogar partida 3D
        </button>
        <button
          disabled={!!s.liveMatch}
          onClick={() => set(S.advanceSoloWeek(s))}
        >
          Avançar semana
        </button>
      </div>
      <div className="split">
        <section>
          <h2>
            {p.role} / {p.age} anos
          </h2>
          <div className="flex">
            <Portrait
              size="lg"
              nick={p.nick}
              displayClubId={c?.id ?? ""}
              showOrgBadge
            />
            <div>
              {S.getSoloAttributes(p).map((v, i) => (
                <div key={i} className="row">
                  {Object.keys(ATTR)[i]} <b>{v}</b>
                </div>
              ))}
            </div>
          </div>
          <p>
            Técnico {s.coachTrust} / Química {s.chemistry} / Hype {s.mediaHype}
          </p>
          {s.followers} seguidores · ${s.wealth}
        </section>
        <section>
          <h2>Rotina / {s.weekActions.length} de 2</h2>
          {(Object.keys(S.SOLO_ACTIONS) as S.SoloAction[]).map((a) => (
            <button
              key={a}
              className={s.weekActions.includes(a) ? "on" : ""}
              disabled={s.weekActions.length === 2}
              onClick={() => set(S.chooseSoloAction(s, a))}
            >
              {S.SOLO_ACTIONS[a].label}
            </button>
          ))}
          {event && (
            <>
              <h2>{event.title}</h2>
              {event.body}
              {event.choices.map((a) => (
                <button
                  key={a.id}
                  onClick={() => set(S.answerSoloEvent(s, a.id))}
                >
                  {a.label}
                </button>
              ))}
            </>
          )}
          <h2>Propostas / {s.offers.length}</h2>
          {s.offers.map((a) => (
            <div key={a.id}>
              <strong>
                {a.clubName} · ${a.salaryK}k
              </strong>
              {a.pitch}
              {(["ACEITAR", "NEGOCIAR", "RECUSAR"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => set(S.respondSoloOffer(s, a.id, k))}
                >
                  {k}
                </button>
              ))}
            </div>
          ))}
        </section>
      </div>
      <h2>Habilidades / {S.getSoloAvailableXp(s)} XP</h2>
      <div className="grid">
        {S.SOLO_PERKS.map((a) => (
          <button
            key={a.id}
            disabled={!S.canUnlockSoloPerk(s, a.id)}
            onClick={() => set(S.unlockSoloPerk(s, a.id))}
          >
            <strong>
              {a.name} · {p.perks.includes(a.id) ? "Ativa" : a.cost + " XP"}
            </strong>
            {a.description} {a.requires}
          </button>
        ))}
      </div>
      <div className="split">
        {[S.computeHltvRace(s).top20, S.computeMajorMvpRace(s)].map(
          (rows, i) => (
            <section key={i}>
              <h2>{i ? "MVP do Major" : "HLTV Top 20"}</h2>
              {!rows.length && "Aguardando resultados"}
              {rows.map((r) => (
                <p key={r.playerId}>
                  #{r.rank}　{r.nick}　{r.rating}
                </p>
              ))}
            </section>
          ),
        )}
      </div>
    </main>
  );
}
