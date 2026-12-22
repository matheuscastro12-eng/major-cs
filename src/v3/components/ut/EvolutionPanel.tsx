import type { Dispatch, SetStateAction } from "react";
import type { ProfileMatch } from "../../engine/profile";
import { getUtTemplate, parseEvolved } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import Foil, { CardPortrait } from "./Foil";
import { useArena } from "./useArena";
import type { Run } from "./adapters";
export default function EvolutionPanel({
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
  const weekly = U.teamOfTheWeek(U.weekOf(Date.now())).flatMap(
    (p) => U.getUtTemplate("totw-" + p.playerId) ?? [],
  );
  const { link, reconnect } = useArena(s, set, record),
    evo = s.evolutions,
    tracked = Object.entries(evo?.tracks ?? {}).flatMap(([playerId, track]) => {
      const card =
        s.clubCards.find((c) => c.id === evo?.cardIds[playerId]) ??
        s.clubCards.find((c) => c.playerId === playerId);
      return card ? [{ playerId, track, card }] : [];
    }),
    eligible = s.clubCards.filter(
      (c) =>
        U.isEvolvable(c) && !tracked.some((t) => t.playerId === c.playerId),
    );
  function begin(card: U.UtCard) {
    const r = U.startEvolution(s, card.id);
    run(r);
    // O servidor precisa saber quem evolui: é ele que conta o progresso.
    if (r.ok && link.mode === "ONLINE")
      void link.client?.activateEvolution(card.playerId);
  }
  return (
    <>
      <h2 className="division">
        Evoluções <small>EVO · até {U.MAX_ACTIVE_EVOS} ativas</small>
      </h2>
      <div className="grid">
        {s.clubCards
          .filter((c) => c.evo)
          .map((c) => (
            <section key={c.id}>
              <h2>
                {c.nick} · {U.getEvoTrack(c.evo?.trackId)?.name}
              </h2>
              <p>
                {c.evo?.completed ? "Concluída" : "Etapa " + (1 + c.evo!.stage)}
              </p>
              {U.evoObjectives(c).map((o) => (
                <Bar
                  key={o.label}
                  label={o.label}
                  value={o.current}
                  max={o.target}
                  text={o.current + "/" + o.target}
                />
              ))}
            </section>
          ))}
      </div>
      <div className="grid challenges">
        {U.EVO_TRACKS.map((t) => {
          const options = s.clubCards.filter(
            (c) =>
              U.eligibleEvoTracks(c).includes(t) &&
              !Object.values(s.evolutions?.cardIds ?? {}).includes(c.id),
          );
          return (
            <section key={t.id}>
              <h2>{t.name}</h2>
              <small>
                OVR {t.minOverall}–{t.maxOverall} ·{" "}
                {t.roles?.join(" / ") ?? "Todas as funções"}{" "}
                {t.maxAge && "· Até " + t.maxAge + " anos"}
              </small>
              <p>{t.description}</p>
              {t.stages.map((stage, i) => (
                <details key={i}>
                  <summary>
                    Etapa {i + 1} · +{stage.overall} OVR{" "}
                    {stage.playStyle &&
                      "· " + U.PLAY_STYLES[stage.playStyle].name}
                  </summary>
                  {stage.objectives.map((o) => (
                    <p key={o.label}>
                      {o.label} · {o.target}
                    </p>
                  ))}
                  {stage.playStyle && (
                    <p className="good">
                      {U.PLAY_STYLES[stage.playStyle].description}
                    </p>
                  )}
                </details>
              ))}
              {options.length ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(
                      U.startCardEvolution(
                        s,
                        String(new FormData(e.currentTarget).get("card")),
                        t.id,
                      ),
                    );
                  }}
                >
                  <select name="card" aria-label={"Carta para " + t.name}>
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nick} · {c.role} · {c.overall} #{c.serial}
                      </option>
                    ))}
                  </select>
                  <button className="action">Iniciar EVO</button>
                </form>
              ) : (
                <p>Sem cartas elegíveis no clube.</p>
              )}
            </section>
          );
        })}
      </div>
      <h2 className="division">
        Lendas e edições especiais <a href="#ut/totw">Seleção da Semana ↗</a>
      </h2>
      {[U.UT_ICON_CATALOG, U.UT_MAJOR_MVP_CATALOG, weekly].map((catalog, i) => (
        <details key={i} open={i === 1}>
          <summary>
            {["ICON", "Major MVP", "TOTW"][i]} · {catalog.length}
          </summary>
          <div className="cards">
            {catalog.map((c) => (
              <div className={"foil " + c.rarity} key={c.templateId}>
                <CardPortrait
                  nick={c.nick}
                  club={c.realClubId}
                  metric={c.overall}
                  role={c.role}
                />
                <div className="edition">{c.editionTitle ?? c.edition}</div>
                {c.playStyles?.map((id) => (
                  <small key={id} title={U.PLAY_STYLES[id].description}>
                    ◆ {U.PLAY_STYLES[id].name}
                  </small>
                ))}
              </div>
            ))}
          </div>
        </details>
      ))}
      <h2 className="division">
        Cria da Base <small>Evolução</small>
      </h2>
      <p>
        Carta BASE de 70 a 75, brasileira ou de clube Tier 3, sobe até o nível{" "}
        {U.MAX_EVOLUTION_LEVEL}. O progresso conta nas partidas da Arena online,
        com o jogador entre os titulares.
      </p>
      {link.mode !== "ONLINE" && link.mode !== "CONECTANDO" && (
        <section className="warning">
          <p>
            {link.mode === "SEM_CONTA"
              ? "Você ainda não entrou na Arena. A trilha pode começar, mas só anda com partidas online."
              : "Servidor fora do ar. A trilha pode começar agora e anda quando a Arena voltar."}
          </p>
          <div className="flex">
            <a href="#ut/arena">Abrir Arena</a>
            {link.mode === "OFFLINE" && (
              <button onClick={reconnect}>Tentar conectar de novo</button>
            )}
          </div>
        </section>
      )}
      <div className="grid tracks">
        {tracked.map(({ playerId, track, card }) => {
          const active = evo?.active === playerId,
            top = track.level >= U.MAX_EVOLUTION_LEVEL,
            next = top
              ? null
              : getUtTemplate(U.evolvedTemplateId(playerId, track.level + 1));
          return (
            <section key={playerId} className={active ? "mine" : ""}>
              <Foil c={card} />
              <h2>
                Nível {track.level} de {U.MAX_EVOLUTION_LEVEL}
              </h2>
              <div className="milestones" aria-hidden="true">
                {Array.from({ length: U.MAX_EVOLUTION_LEVEL }, (_, i) => (
                  <span key={i} className={track.level > i ? "complete" : ""}>
                    {i + 1}
                  </span>
                ))}
              </div>
              {next && (
                <p>
                  Próxima versão: {next.overall} OVR, {next.rarity}.
                </p>
              )}
              {U.evolutionChallenges(track).map((c) => (
                <Bar
                  key={c.label}
                  label={c.label}
                  value={c.current}
                  max={c.target}
                  text={`${c.current}/${c.target}`}
                  tone={c.current >= c.target ? "good" : undefined}
                />
              ))}
              <button
                disabled={active || top || !!s.liveMatch}
                onClick={() => begin(card)}
              >
                {top
                  ? "Evolução completa"
                  : active
                    ? "Evoluindo agora"
                    : "Retomar trilha"}
              </button>
            </section>
          );
        })}
      </div>
      <h2>
        Cartas que podem evoluir <small>{eligible.length}</small>
      </h2>
      {!eligible.length && (
        <p>
          Nenhuma no clube. <a href="#ut/packs">Packs Bronze</a> costumam
          trazer.
        </p>
      )}
      <div className="cards">
        {eligible
          .filter((c) => !parseEvolved(c.templateId))
          .map((c) => (
            <button
              key={c.id}
              disabled={!!s.liveMatch}
              onClick={() => begin(c)}
            >
              <Foil c={c} />
              Começar evolução
            </button>
          ))}
      </div>
    </>
  );
}
