import { useState, type Dispatch, type SetStateAction } from "react";
import type { ProfileMatch } from "../../engine/profile";
import { getUtTemplate, parseEvolved } from "../../engine/ut/cards";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import Foil from "./Foil";
import { Stats, Tag, TemplateCard, ViewTabs } from "./UtParts";
import { useArena } from "./useArena";
import { num, photoFirst, type Run } from "./adapters";
/** Na ordem de PlayerAttributes. */
const ATTRIBUTES = [
  "Mira",
  "Reflexo",
  "Posicionamento",
  "Utilidade",
  "Clutch",
  "Comunicação",
  "Liderança",
  "Consistência",
  "Mental",
];

/** A carta de hoje, a carta no fim da trilha e a diferença atributo por atributo. */
function BeforeAfter({ card, track }: { card: U.UtCard; track: U.EvoTrack }) {
  const p = U.previewCardEvolution(card, track);
  return (
    <div className="utv2-evo-preview">
      <div className="utv2-evo-cards">
        <Foil c={p.before} />
        <Foil c={p.after} />
      </div>
      <div>
        <h3>
          {p.before.overall} → {p.after.overall} OVR{" "}
          <Tag tone="good">+{p.overallGain}</Tag>
        </h3>
        <dl className="utv2-gains">
          {p.gains.map(
            (gain, i) =>
              gain > 0 && (
                <div key={ATTRIBUTES[i]}>
                  <dt>{ATTRIBUTES[i]}</dt>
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
            <b>{U.PLAY_STYLES[id].name}</b>: {U.PLAY_STYLES[id].description}
          </p>
        ))}
        <p>
          A carta ganha a moldura EVO. O ganho vale contra a casa; online o
          servidor usa a versão do catálogo.
        </p>
      </div>
    </div>
  );
}

function Stages({ track, card }: { track: U.EvoTrack; card?: U.UtCard }) {
  const at = card?.evo?.trackId === track.id ? card.evo.stage : -1;
  return (
    <ol className="utv2-stages">
      {track.stages.map((stage, i) => (
        <li
          key={i}
          data-state={at > i ? "FEITA" : at === i ? "ATUAL" : "FUTURA"}
          aria-current={at === i ? "step" : undefined}
        >
          <div className="row">
            <b>Etapa {i + 1}</b>
            <small>
              +{stage.overall} OVR
              {stage.playStyle && `, ${U.PLAY_STYLES[stage.playStyle].name}`}
            </small>
          </div>
          {stage.objectives.map((o, n) =>
            at === i ? (
              <Bar
                key={o.label}
                label={o.label}
                value={card!.evo!.progress[n] ?? 0}
                max={o.target}
                text={`${card!.evo!.progress[n] ?? 0}/${o.target}`}
              />
            ) : (
              <p key={o.label}>
                {o.label}
                {at > i && <b className="good"> feito</b>}
              </p>
            ),
          )}
        </li>
      ))}
    </ol>
  );
}

function Tracks({ s, run }: { s: U.UtState; run: Run }) {
  const [trackId, choose] = useState(U.EVO_TRACKS[0].id),
    [cardId, pick] = useState(""),
    track = U.getEvoTrack(trackId)!,
    inBase = new Set(Object.values(s.evolutions?.cardIds ?? {})),
    optionsOf = (t: U.EvoTrack) =>
      s.clubCards.filter((c) => !U.evoProblem(c, t) && !inBase.has(c.id)),
    options = optionsOf(track).sort((a, b) => b.overall - a.overall),
    card = options.find((c) => c.id === cardId) ?? options[0],
    active = s.clubCards.filter((c) => c.evo && !c.evo.completed),
    done = s.clubCards.filter((c) => c.evo?.completed),
    tickets = s.evoTickets ?? 0,
    full = active.length >= U.MAX_ACTIVE_EVOS,
    short = tickets ? 0 : track.cost - s.utCoins;
  return (
    <>
      <Stats
        items={[
          ["Vagas em uso", `${active.length}/${U.MAX_ACTIVE_EVOS}`],
          ["Tickets EVO", tickets],
          ["Concluídas", done.length],
        ]}
      />
      <section>
        <h2>
          {track.name} <small>{num(track.cost)} moedas ou 1 Ticket EVO</small>
        </h2>
        <p>{track.description}</p>
        {card && <BeforeAfter card={card} track={track} />}
      </section>
      <div className="grid utv2-slots">
        {Array.from({ length: U.MAX_ACTIVE_EVOS }, (_, i) => {
          const c = active[i],
            t = U.getEvoTrack(c?.evo?.trackId);
          return (
            <section key={c?.id ?? i} data-empty={!c}>
              <h2>
                Vaga {i + 1} <small>{t?.name ?? "Livre"}</small>
              </h2>
              {c && t ? (
                <>
                  <Foil c={c} />
                  <Stages track={t} card={c} />
                  <details>
                    <summary>
                      Ver a carta no fim da trilha (
                      {U.previewCardEvolution(c, t).after.overall} OVR)
                    </summary>
                    <BeforeAfter card={c} track={t} />
                  </details>
                </>
              ) : (
                <p>Escolha uma trilha abaixo e coloque uma carta aqui.</p>
              )}
            </section>
          );
        })}
      </div>
      <h2 className="division">Trilhas</h2>
      <div className="grid utv2-lobbies" role="group" aria-label="Trilhas EVO">
        {U.EVO_TRACKS.map((t) => (
          <button
            key={t.id}
            className={t.id === trackId ? "on" : ""}
            aria-pressed={t.id === trackId}
            onClick={() => choose(t.id)}
          >
            <b>{t.name}</b>
            <small>
              OVR {t.minOverall} a {t.maxOverall},{" "}
              {t.roles?.join(" ou ") ?? "todas as funções"}
              {t.maxAge && `, até ${t.maxAge} anos`}
            </small>
            <span>
              {t.stages.length} etapas, até +
              {t.stages.reduce((n, x) => n + x.overall, 0)} OVR.{" "}
              {optionsOf(t).length} elegíveis
            </span>
          </button>
        ))}
      </div>
      <section>
        <h2>Etapas · {track.name}</h2>
        <div className="split">
          <Stages track={track} />
          <div>
            {card ? (
              <>
                <label className="utv2-field">
                  Carta que vai evoluir
                  <select
                    value={card.id}
                    onChange={(e) => pick(e.target.value)}
                  >
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nick}, {c.role}, {c.overall} OVR {c.serial}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  A carta fica intransferível e não entra em DME durante a
                  trilha.
                </p>
                <button
                  className="action"
                  disabled={full || short > 0 || !!s.liveMatch}
                  onClick={() =>
                    run(U.startCardEvolution(s, card.id, track.id))
                  }
                >
                  {full
                    ? "As três vagas estão em uso"
                    : tickets
                      ? "Iniciar com 1 Ticket EVO"
                      : short > 0
                        ? `Faltam ${num(short)} moedas`
                        : `Iniciar por ${num(track.cost)} moedas`}
                </button>
              </>
            ) : (
              <p>
                Nenhuma carta do clube cabe nesta trilha.{" "}
                <a href="#ut/packs">Abrir packs</a>
              </p>
            )}
          </div>
        </div>

      </section>
      {done.length > 0 && (
        <>
          <h2 className="division">Evoluções concluídas</h2>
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
    title: "Ícones",
    how: "Saem em cápsulas (a de Ícones tem a maior chance), nos packs que listam Lenda, no nível 20 do Passe Premium e no DME de FalleN Prime.",
    links: [
      ["#ut/capsulas", "Cápsulas"],
      ["#ut/dmes", "DMEs"],
    ],
  },
  {
    id: "MVP",
    title: "Major MVP",
    how: "Vêm de prêmios: o DME Veteranos de Major, o topo do Weekend Major e a trilha do Passe.",
    links: [
      ["#ut/dmes", "DMEs"],
      ["#ut/competitivo", "Weekend Major"],
    ],
  },
  {
    id: "TOTW",
    title: "Seleção da Semana",
    how: "Contrate direto na tela da Seleção, ou tente no pack da semana. Troca toda segunda-feira.",
    links: [
      ["#ut/totw", "Seleção da Semana"],
      ["#ut/packs", "Packs"],
    ],
  },
];

function Legends({ s }: { s: U.UtState }) {
  const [now] = useState(() => Date.now()),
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
        label="Coleção"
        value={id}
        onChange={(v) => {
          choose(v);
          more(10);
        }}
        items={LEGENDS.map((l) => ({ id: l.id, label: l.title }))}
      />
      <section>
        <h2>
          {info.title}{" "}
          <small>
            {catalog.filter((c) => owned.has(c.templateId)).length} de{" "}
            {catalog.length} no clube
          </small>
        </h2>
        <p>{info.how}</p>
        <div className="flex">
          {info.links.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </div>
      </section>
      <div className="cards utv2-legends">
        {catalog.slice(0, shown).map((c) => (
          <div key={c.templateId} data-owned={owned.has(c.templateId)}>
            <TemplateCard t={c}>
              {c.bio && <p>{c.bio}</p>}
              {c.playStyles?.map((style) => (
                <small key={style} title={U.PLAY_STYLES[style].description}>
                  {U.PLAY_STYLES[style].name}
                </small>
              ))}
              {owned.has(c.templateId) && <Tag tone="good">No clube</Tag>}
            </TemplateCard>
          </div>
        ))}
      </div>
      {catalog.length > shown && (
        <button onClick={() => more(shown + 10)}>Mostrar mais</button>
      )}
    </>
  );
}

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
  const [view, see] = useState<"evo" | "lendas" | "base">("evo");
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
      <ViewTabs
        label="Evoluções"
        value={view}
        onChange={see}
        items={[
          { id: "evo", label: "Evoluções" },
          { id: "lendas", label: "Lendas e Ícones" },
          { id: "base", label: "Cria da Base" },
        ]}
      />
      {view === "evo" && <Tracks s={s} run={run} />}
      {view === "lendas" && <Legends s={s} />}
      {view === "base" && (
        <>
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
      )}
    </>
  );
}
