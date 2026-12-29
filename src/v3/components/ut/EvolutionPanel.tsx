import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubStartCardEvo, syncUtClubStartClubEvo, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { td, tk, useI18n } from "../../i18n";
import { useState, type Dispatch, type SetStateAction } from "react";
import type { ProfileMatch } from "../../engine/profile";
import { getUtTemplate, parseEvolved } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import Foil from "./Foil";
import { CardPoints } from "./MatchRead";
import { Stats, Tag, ViewTabs } from "./UtParts";
import { useArena } from "./useArena";
import { num, photoFirst, roleName, type Run } from "./adapters";
/** Na ordem de PlayerAttributes. */
const ATTRIBUTES = [
  tk("roster.mira"),
  tk("roster.reflexo"),
  tk("roster.posicionamento"),
  tk("ut.attr.utility"),
  tk("roster.clutch"),
  tk("roster.comunicacao"),
  tk("roster.lideranca"),
  tk("roster.consistencia"),
  tk("roster.mental"),
];

/** A carta de hoje, a carta no fim da trilha e a diferença atributo por atributo. */
function BeforeAfter({ s, card, track }: { s: U.UtState; card: U.UtCard; track: U.EvoTrack }) {
  const { t } = useI18n(),
    p = U.previewCardEvolution(card, track);
  return (
    <div className="utv2-evo-preview">
      <div className="utv2-evo-cards">
        <p>{t("ut.evo.now")}</p>
        <p>{t("ut.evo.then")}</p>
        <Foil c={p.before} />
        <Foil c={p.after} />
      </div>
      <div>
        <h3>
          {p.before.overall} → {t("ut.ovrN", { n: p.after.overall })}{" "}
          <Tag tone="good">+{p.overallGain}</Tag>
        </h3>
        <CardPoints s={s} c={p.after} />
        <dl className="utv2-gains">
          {p.gains.map(
            (gain, i) =>
              gain > 0 && (
                <div key={ATTRIBUTES[i]}>
                  <dt>{t(ATTRIBUTES[i])}</dt>
                  <dd>
                    {p.before.attributes[i]} → {p.after.attributes[i]}{" "}
                    <b className="good">+{gain}</b>
                  </dd>
                </div>
              ),
          )}
        </dl>
        {p.newStyles.map((id) => (
          <p key={id}>
            <b>{td(U.PLAY_STYLES[id].name)}</b>: {td(U.PLAY_STYLES[id].description)}
          </p>
        ))}
        <p>{t("ut.evo.note")}</p>
      </div>
    </div>
  );
}

function Stages({ track, card }: { track: U.EvoTrack; card?: U.UtCard }) {
  const { t } = useI18n(),
    at = card?.evo?.trackId === track.id ? card.evo.stage : -1;
  return (
    <ol className="utv2-stages">
      {track.stages.map((stage, i) => (
        <li
          key={i}
          data-state={at > i ? "FEITA" : at === i ? "ATUAL" : "FUTURA"}
          aria-current={at === i ? "step" : undefined}
        >
          <div className="row">
            <b>{t("ut.etapa", { value: i + 1 })}</b>
            <small>
              {stage.playStyle
                ? t("ut.ovrDetail", { ovr: `+${stage.overall}`, detail: td(U.PLAY_STYLES[stage.playStyle].name) })
                : t("ut.ovrN", { n: `+${stage.overall}` })}
            </small>
          </div>
          {stage.objectives.map((o, n) =>
            at === i ? (
              <Bar
                key={o.label}
                label={td(o.label)}
                value={card!.evo!.progress[n] ?? 0}
                max={o.target}
                text={`${card!.evo!.progress[n] ?? 0}/${o.target}`}
              />
            ) : (
              <p key={o.label}>
                {td(o.label)}
                {at > i && <b className="good"> {t("ut.evo.did")}</b>}
              </p>
            ),
          )}
        </li>
      ))}
    </ol>
  );
}

function Tracks({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    [trackId, choose] = useState(U.EVO_TRACKS[0].id),
    [cardId, pick] = useState(""),
    track = U.getEvoTrack(trackId)!,
    inBase = new Set(Object.values(s.evolutions?.cardIds ?? {})),
    optionsOf = (x: U.EvoTrack) =>
      s.clubCards.filter((c) => !U.evoProblem(c, x) && !inBase.has(c.id)),
    options = optionsOf(track).sort((a, b) => b.overall - a.overall),
    card = options.find((c) => c.id === cardId) ?? options[0],
    active = s.clubCards.filter((c) => c.evo && !c.evo.completed),
    done = s.clubCards.filter((c) => c.evo?.completed),
    tickets = s.evoTickets ?? 0,
    full = active.length >= U.MAX_ACTIVE_EVOS,
    entry = U.evoEntry(s, track),
    short = entry.coins - s.utCoins;
  return (
    <>
      <Stats
        items={[
          [tk("ut.evo.slots"), `${active.length}/${U.MAX_ACTIVE_EVOS}`],
          [tk("ut.evo.tickets"), tickets],
          [tk("ut.evo.finished"), done.length],
        ]}
      />
      <section>
        <h2>
          {td(track.name)} <small>{t(track.coinsOnly ? "ut.coins" : "ut.evo.price", { n: num(track.cost) })}</small>
        </h2>
        <p>{td(track.description)} {track.coinsOnly && t("ut.evo.coinsOnly")}</p>
        {card && <BeforeAfter s={s} card={card} track={track} />}
      </section>
      <div className="grid utv2-slots">
        {Array.from({ length: U.MAX_ACTIVE_EVOS }, (_, i) => {
          const c = active[i],
            on = U.getEvoTrack(c?.evo?.trackId);
          return (
            <section key={c?.id ?? i} data-empty={!c}>
              <h2>
                {t("ut.evo.slot", { n: i + 1 })} <small>{on ? td(on.name) : t("ut.evo.free")}</small>
              </h2>
              {c && on ? (
                <>
                  <Foil c={c} />
                  <Stages track={on} card={c} />
                  <details>
                    <summary>{t("ut.evo.peek", { n: U.previewCardEvolution(c, on).after.overall })}</summary>
                    <BeforeAfter s={s} card={c} track={on} />
                  </details>
                </>
              ) : (
                <p>{t("ut.evo.empty")}</p>
              )}
            </section>
          );
        })}
      </div>
      <h2 className="division">{t("ut.evo.tracks")}</h2>
      <div className="grid utv2-lobbies" role="group" aria-label={t("ut.evo.tracksLabel")}>
        {U.EVO_TRACKS.map((x) => {
          const count = optionsOf(x).length;
          return (
            <button
              key={x.id}
              className={x.id === trackId ? "on" : ""}
              aria-pressed={x.id === trackId}
              onClick={() => choose(x.id)}
            >
              <b>{td(x.name)}</b>
              <small>
                {t(x.maxAge ? "ut.evo.needsAge" : "ut.evo.needs", {
                  min: x.minOverall,
                  max: x.maxOverall,
                  roles: x.roles?.map(roleName).join(` ${t("ut.ou")} `) ?? t("ut.evo.anyRole"),
                  age: x.maxAge,
                })}
              </small>
              <span>
                {t(count === 1 ? "ut.evo.sum.one" : "ut.evo.sum.other", {
                  n: x.stages.length,
                  gain: x.stages.reduce((n, stage) => n + stage.overall, 0),
                  count,
                })}
              </span>
            </button>
          );
        })}
      </div>
      <section>
        <h2>{t("ut.evo.stagesOf", { track: td(track.name) })}</h2>
        <div className="split">
          <Stages track={track} />
          <div>
            {card ? (
              <>
                <label className="utv2-field">
                  {t("ut.evo.pick")}
                  <select
                    value={card.id}
                    onChange={(e) => pick(e.target.value)}
                  >
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nick}, {roleName(c.role)}, {t("ut.ovrN", { n: c.overall })} {c.serial}
                      </option>
                    ))}
                  </select>
                </label>
                <p>{t("ut.evo.locks")}</p>
                <button
                  className="action"
                  disabled={full || short > 0 || !!s.liveMatch}
                  onClick={() =>
                    void runAuthoritativeAction(s, run, onSync, { local: () => U.startCardEvolution(s, card.id, track.id), server: () => syncUtClubStartCardEvo(card.id, track.id) })
                  }
                >
                  {full
                    ? t("ut.evo.full")
                    : entry.ticket
                      ? t("ut.evo.startTicket")
                      : short > 0
                        ? t("ut.coinsShort", { n: num(short) })
                        : t("ut.evo.startCoins", { n: num(track.cost) })}
                </button>
              </>
            ) : (
              <p>
                {t("ut.evo.none")}{" "}
                <a href="#ut/packs">{t("ut.openPacks")}</a>
              </p>
            )}
          </div>
        </div>

      </section>
      {done.length > 0 && (
        <>
          <h2 className="division">{t("ut.evo.doneTitle")}</h2>
          <div className="cards">
            {done.map((c) => (
              <Foil key={c.id} c={c} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

const LEGENDS = [
  {
    id: "ICON",
    title: tk("ut.legend.icons"),
    how: tk("ut.legend.iconsHow"),
    links: [
      ["#ut/capsulas", tk("ut.capsulas")],
      ["#ut/dmes", tk("ut.sbcs")],
    ],
  },
  {
    id: "MVP",
    title: tk("ut.majorMvp"),
    how: tk("ut.legend.mvpHow"),
    links: [
      ["#ut/dmes", tk("ut.sbcs")],
      ["#ut/major", tk("ut.majorDeFimDeSemana")],
    ],
  },
  {
    id: "TOTW",
    title: tk("ut.selecaoDaSemana"),
    how: tk("ut.legend.totwHow"),
    links: [
      ["#ut/totw", tk("ut.selecaoDaSemana")],
      ["#ut/packs", tk("ut.packs")],
    ],
  },
];

export function Legends({ s }: { s: U.UtState }) {
  const { t } = useI18n(),
    [now] = useState(() => Date.now()),
    [id, choose] = useState(LEGENDS[0].id),
    [shown, more] = useState(10),
    info = LEGENDS.find((l) => l.id === id)!,
    owned = new Set(s.clubCards.map((c) => c.templateId)),
    catalog = photoFirst(
      id === "ICON"
        ? U.UT_ICON_CATALOG
        : id === "MVP"
          ? U.UT_MAJOR_MVP_CATALOG
          : U.totwTemplates(now),
    );
  return (
    <>
      <ViewTabs
        label={t("ut.legend.collection")}
        value={id}
        onChange={(v) => {
          choose(v);
          more(10);
        }}
        items={LEGENDS.map((l) => ({ id: l.id, label: l.title }))}
      />
      <section>
        <h2>
          {td(info.title)}{" "}
          <small>{t("ut.legend.owned", { n: catalog.filter((c) => owned.has(c.templateId)).length, max: catalog.length })}</small>
        </h2>
        <p>{td(info.how)}</p>
        <div className="flex">
          {info.links.map(([href, label]) => (
            <a key={href} href={href}>
              {td(label)}
            </a>
          ))}
        </div>
      </section>
      <div className="cards utv2-legends">
        {catalog.slice(0, shown).map((c) => (
          <div key={c.templateId} data-owned={owned.has(c.templateId)}>
            <Foil c={c}>
              {c.bio && <p>{td(c.bio)}</p>}
              {owned.has(c.templateId) && <Tag tone="good">{t("ut.legend.inClub")}</Tag>}
            </Foil>
          </div>
        ))}
      </div>
      {catalog.length > shown && (
        <button onClick={() => more(shown + 10)}>{t("market.mostrarMais")}</button>
      )}
    </>
  );
}

export default function EvolutionPanel({
  s,
  set,
  run,
  record,
  onSync,
}: {
  s: U.UtState;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  run: Run;
  record: (m: ProfileMatch) => void;
  onSync?: (club: ServerClubSnapshot) => void;
}) {
  const { t } = useI18n(),
    [view, see] = useState<"evo" | "base">("evo");
  const { link } = useArena(s, set, record),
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
    void runAuthoritativeAction(s, run, onSync, {
      local: () => U.startEvolution(s, card.id),
      server: () => syncUtClubStartClubEvo(card.id),
    }).then((ok) => {
      if (ok && link.mode === "ONLINE") void link.client?.activateEvolution(card.playerId);
    });
  }
  return (
    <>
      <ViewTabs
        label={t("ut.evolucoes")}
        value={view}
        onChange={see}
        items={[
          { id: "evo", label: tk("ut.evolucoes") },
          { id: "base", label: tk("ut.criaDaBase") },
        ]}
      />
      {view === "evo" && <Tracks s={s} run={run} onSync={onSync} />}
      {view === "base" && (
        <>
      <h2 className="division">
        {t("ut.criaDaBase")} <small>{t("ut.evolucao")}</small>
      </h2>
      <p>{t("ut.cartaBaseDe70A75", { maxEvolutionLevel: U.MAX_EVOLUTION_LEVEL })}</p>
      {link.mode !== "ONLINE" && link.mode !== "CONECTANDO" && (
        <section>
          <p>
            {link.mode === "SEM_CONTA"
              ? t("ut.evo.needArena")
              : t("ut.evo.local")}
          </p>
          <a href="#ut/arena">{t("ut.abrirArena")}</a>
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
                <p>{t("ut.proximaVersaoOvr", { overall: next.overall, rarity: td(next.rarity) })}</p>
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
      )}
    </>
  );
}
