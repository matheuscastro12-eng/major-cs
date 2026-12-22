import { useI18n, td } from "../../i18n";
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
  const { t } = useI18n();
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
        U.isEvolvable(c) && !tracked.some((track) => track.playerId === c.playerId),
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
      <h2 className="division">{t("ut.evolucoes")}{" "}<small>{t("ut.evoAteAtivas", { maxActiveEvos: U.MAX_ACTIVE_EVOS })}</small>
      </h2>
      <div className="grid">
        {s.clubCards
          .filter((c) => c.evo)
          .map((c) => (
            <section key={c.id}>
              <h2>
                {c.nick} · {td(U.getEvoTrack(c.evo?.trackId)?.name)}
              </h2>
              <p>
                {c.evo?.completed ? t("ut.concluida") : t("ut.etapa", { value: (1 + c.evo!.stage) })}
              </p>
              {U.evoObjectives(c).map((o) => (
                <Bar
                  key={o.label}
                  label={td(o.label)}
                  value={o.current}
                  max={o.target}
                  text={o.current + "/" + o.target}
                />
              ))}
            </section>
          ))}
      </div>
      <div className="grid challenges">
        {U.EVO_TRACKS.map((track) => {
          const options = s.clubCards.filter(
            (c) =>
              U.eligibleEvoTracks(c).includes(track) &&
              !Object.values(s.evolutions?.cardIds ?? {}).includes(c.id),
          );
          return (
            <section key={track.id}>
              <h2>{td(track.name)}</h2>
              <small>{t("ut.ovr3", { minOverall: track.minOverall, maxOverall: track.maxOverall, roles: track.roles?.join(" / ") ?? t("market.todasAsFuncoes"), maxAge: track.maxAge && t("ut.ateAnos", { maxAge: track.maxAge }) })}</small>
              <p>{td(track.description)}</p>
              {track.stages.map((stage, i) => (
                <details key={i}>
                  <summary>{t("ut.etapaOvr", { value: i + 1, overall: stage.overall, playStyle: stage.playStyle && "· " + td(U.PLAY_STYLES[stage.playStyle].name) })}</summary>
                  {stage.objectives.map((o) => (
                    <p key={o.label}>
                      {td(o.label)} · {o.target}
                    </p>
                  ))}
                  {stage.playStyle && (
                    <p className="good">
                      {td(U.PLAY_STYLES[stage.playStyle].description)}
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
                        track.id,
                      ),
                    );
                  }}
                >
                  <select name="card" aria-label={t("ut.cartaPara", { name: td(track.name) })}>
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nick} · {c.role} · {c.overall} #{c.serial}
                      </option>
                    ))}
                  </select>
                  <button className="action">{t("ut.iniciarEvo")}</button>
                </form>
              ) : (
                <p>{t("ut.semCartasElegiveisNoClube")}</p>
              )}
            </section>
          );
        })}
      </div>
      <h2 className="division">{t("ut.lendasEEdicoesEspeciais")}{" "}<a href="#ut/totw">{t("ut.selecaoDaSemana2")}</a>
      </h2>
      {[U.UT_ICON_CATALOG, U.UT_MAJOR_MVP_CATALOG, weekly].map((catalog, i) => (
        <details key={i} open={i === 1}>
          <summary>
            {["ICON", t("ut.majorMvp"), "TOTW"][i]} · {catalog.length}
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
                <div className="edition">{td(c.editionTitle ?? c.edition)}</div>
                {c.playStyles?.map((id) => (
                  <small key={id} title={td(U.PLAY_STYLES[id].description)}>
                    ◆ {td(U.PLAY_STYLES[id].name)}
                  </small>
                ))}
              </div>
            ))}
          </div>
        </details>
      ))}
      <h2 className="division">{t("ut.criaDaBase")}{" "}<small>{t("ut.evolucao")}</small>
      </h2>
      <p>{t("ut.cartaBaseDe70A75", { maxEvolutionLevel: U.MAX_EVOLUTION_LEVEL })}</p>
      {link.mode !== "ONLINE" && link.mode !== "CONECTANDO" && (
        <section className="warning">
          <p>
            {link.mode === "SEM_CONTA" ? t("ut.voceAindaNaoEntrouNaArena") : t("ut.servidorForaDoArATrilha")}
          </p>
          <div className="flex">
            <a href="#ut/arena">{t("ut.abrirArena")}</a>
            {link.mode === "OFFLINE" && (
              <button onClick={reconnect}>{t("ut.tentarConectarDeNovo")}</button>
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
              <h2>{t("ut.nivelDe", { level: track.level, maxEvolutionLevel: U.MAX_EVOLUTION_LEVEL })}</h2>
              <div className="milestones" aria-hidden="true">
                {Array.from({ length: U.MAX_EVOLUTION_LEVEL }, (_, i) => (
                  <span key={i} className={track.level > i ? "complete" : ""}>
                    {i + 1}
                  </span>
                ))}
              </div>
              {next && (
                <p>{t("ut.proximaVersaoOvr", { overall: next.overall, rarity: next.rarity })}</p>
              )}
              {U.evolutionChallenges(track).map((c) => (
                <Bar
                  key={c.label}
                  label={td(c.label)}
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
                {top ? t("ut.evolucaoCompleta") : active ? t("ut.evoluindoAgora") : t("ut.retomarTrilha")}
              </button>
            </section>
          );
        })}
      </div>
      <h2>{t("ut.cartasQuePodemEvoluir")}{" "}<small>{eligible.length}</small>
      </h2>
      {!eligible.length && (
        <p>{t("ut.nenhumaNoClube")}{" "}<a href="#ut/packs">{t("ut.packsBronze")}</a>{" "}{t("ut.costumamTrazer")}</p>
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
              <Foil c={c} />{t("ut.comecarEvolucao")}</button>
          ))}
      </div>
    </>
  );
}
