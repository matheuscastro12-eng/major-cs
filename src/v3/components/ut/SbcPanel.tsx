import { td, t as i18nT, t } from "../../i18n";
import { useRef, useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import type { Run } from "./adapters";
import Foil from "./Foil";
import { Countdown, RewardDetail, Tag, ViewTabs } from "./UtParts";

const PAGE = 20;
type Filter = "todos" | U.SbcTag | "concluidos";

function Tags({ entry }: { entry: U.SbcEntry }) {
  return (
    <span className="utv2-tags">
      {entry.tags.includes("DESTAQUE") && <Tag tone="hot">{td("Destaque")}</Tag>}
      {entry.tags.includes("REPETIVEL") && <Tag>{td("Repetível")}</Tag>}
      {entry.expiresAt && (
        <Tag>
          {td("Expira em")} <Countdown to={entry.expiresAt} />
        </Tag>
      )}
      {entry.completed && <Tag tone="good">{td("Concluído")}</Tag>}
    </span>
  );
}

export default function SbcPanel({ s, run }: { s: U.UtState; run: Run }) {
  const entries = U.listSbcs(s),
    [filter, sift] = useState<Filter>("todos"),
    [challengeId, choose] = useState(entries[0].challenge.id),
    [picked, pick] = useState<(string | null)[]>([]),
    [target, aim] = useState<number | null>(null),
    selection = useRef<HTMLHeadingElement>(null),
    [bench, onlyBench] = useState(true),
    [shown, more] = useState(PAGE),
    [note, tell] = useState("");
  // O semanal troca de id na virada da semana: sem ele, vale o primeiro da lista.
  const entry =
      entries.find((e) => e.challenge.id === challengeId) ?? entries[0],
    { challenge } = entry,
    cards = new Map(s.clubCards.map((c) => [c.id, c])),
    slots = Array.from({ length: 5 }, (_, i) => {
      const id = picked[i];
      return id && cards.has(id) ? id : null;
    }),
    ids = slots.filter((id) => id !== null),
    v = U.evaluateSbcSubmission(s, challenge.id, ids)!,
    starterIds = new Set(Object.values(s.activeSquad)),
    starters = v.activeSquadIds.map((id) => cards.get(id)!.nick).join(", "),
    list = entries.filter((e) =>
      filter === "todos"
        ? true
        : filter === "concluidos"
          ? e.completed
          : e.tags.includes(filter),
    ),
    // Só o que entra: carta em evolução nunca, titular só nos temáticos.
    usable = s.clubCards
      .filter(
        (c) =>
          !U.isEvolving(s, c) &&
          !(starterIds.has(c.id) && (entry.classic || bench)),
      )
      .sort((a, b) => a.overall - b.overall);
  function change(next: (string | null)[]) {
    aim(null);
    pick(next);
    tell("");
  }
  function suggest() {
    const r = U.suggestSbcCards(s, challenge.id);
    change(r.ids);
    tell(
      r.valid
        ? "Sugestão pronta com as reservas de menor valor. Confira antes de entregar."
        : r.ids.length < 5
          ? "Suas reservas não completam cinco cartas."
          : "Suas reservas não fecham este DME. Este é o quinteto que chega mais perto.",
    );
  }
  function submit() {
    if (
      starters &&
      !window.confirm(
        t("ut.entregarEmDefinitivoOsTitularesE", { starters }),
      )
    )
      return;
    const result = U.completeSbc(s, challenge.id, ids, {
      confirmActiveSquad: !!starters,
    });
    run(result);
    if (result.ok) change([]);
  }
  const count = (tag: U.SbcTag) =>
    entries.filter((e) => e.tags.includes(tag)).length;
  return (
    <>
      <ViewTabs
        label={td("Filtro de DMEs")}
        value={filter}
        onChange={sift}
        items={[
          { id: "todos", label: "Todos", count: entries.length },
          { id: "DESTAQUE", label: "Destaque", count: count("DESTAQUE") },
          { id: "REPETIVEL", label: "Repetíveis", count: count("REPETIVEL") },
          { id: "EXPIRA", label: "Com prazo", count: count("EXPIRA") },
          {
            id: "concluidos",
            label: "Concluídos",
            count: entries.filter((e) => e.completed).length,
          },
        ]}
      />
      {!list.length && <p>{td("Nenhum DME neste filtro.")}</p>}
      <div className="grid utv2-lobbies" role="group" aria-label={td("DMEs")}>
        {list.map((e) => (
          <button
            key={e.challenge.id}
            className={e === entry ? "on" : ""}
            aria-pressed={e === entry}
            onClick={() => {
              choose(e.challenge.id);
              change([]);
            }}
          >
            <Tags entry={e} />
            <b>{e.challenge.name}</b>
            <small>{U.describeReward(e.challenge.reward)}</small>
            <span>
              {e.done} {td("de")} {e.challenge.maxCompletions}{" "}
              {e.challenge.maxCompletions > 1 ? td("entregas") : td("entrega")}
            </span>
          </button>
        ))}
      </div>
      <section>
        <h2>
          {challenge.name} <Tags entry={entry} />
        </h2>
        <p>{challenge.description}</p>
        <div className="utv2-tags sbc-requirements">
          {v.checks.map((check) => (
            <Tag key={check.label} tone={check.met ? "good" : undefined}>
              {check.label}{check.met && " ✓"}
            </Tag>
          ))}
        </div>
        <div className="utv2-sbc-slots">
          {slots.map((id, i) => {
            const card = id && cards.get(id);
            return card ? (
              <button
                key={card.id}
                aria-label={`Tirar ${card.nick}`}
                onClick={() => change(slots.with(i, null))}
              >
                <Foil c={card} />
                <small>
                  {starterIds.has(card.id) ? td("Titular, tirar") : td("Tirar")}
                </small>
              </button>
            ) : (
              <button
                key={i}
                className="utv2-slot"
                aria-pressed={target === i}
                disabled={entry.completed}
                onClick={() => {
                  aim(i);
                  selection.current?.focus({ preventScroll: true });
                  selection.current?.scrollIntoView({ block: "start" });
                }}
              >
                <svg viewBox="0 0 80 80" aria-hidden="true">
                  <circle cx="35" cy="24" r="15" fill="currentColor" />
                  <path d="M6 69v-6q0-19 29-19t29 19v6Z" fill="currentColor" />
                  <circle cx="60" cy="56" r="17" fill="var(--accent)" stroke="var(--ice)" strokeWidth="3" />
                  <path d="M51 56h18m-9-9v18" stroke="var(--panel)" strokeWidth="4" />
                </svg>
                <b>{td("Vaga")} {i + 1}</b>
                <span>{entry.completed ? td("Concluído") : bench || entry.classic ? td("Escolher reserva") : td("Escolher jogador")}</span>
              </button>
            );
          })}
        </div>
        <div className="flex">
          <button
            className="action"
            disabled={!v.valid || entry.completed || !!s.liveMatch}
            onClick={submit}
          >
            {entry.completed ? td("DME concluído") : td("Entregar cinco cartas")}
          </button>
          <button disabled={entry.completed} onClick={suggest}>
            {td("Auto-sugerir elegíveis")}
          </button>
          <button disabled={!ids.length} onClick={() => change([])}>
            {i18nT("ut.limpar")}
          </button>
        </div>
        <p role="status">{note}</p>
        {starters && (
          <p className="bad">{td("Titulares que deixarão o elenco:")} {starters}.</p>
        )}
      </section>
      <div className="split">
        <section>
          <h2>
            {i18nT("ut.requisitos")}{" "}
            <small>
              {v.checks.filter((c) => c.met).length} {td("de")} {v.checks.length}
            </small>
          </h2>
          {v.checks.map((c) => (
            <Bar
              key={c.label}
              label={c.label}
              value={Math.min(c.current, c.target)}
              max={c.target}
              text={`${c.current}/${c.target}${c.met ? " ✓" : ""}`}
              tone={c.met ? "good" : undefined}
            />
          ))}
          {ids.length > 0 &&
            v.reasons
              .filter((r) => !v.checks.some((c) => r.startsWith(c.label)))
              .map((r) => <p key={r}>{r}</p>)}
        </section>
        <section>
          <h2>{td("Prêmio")}</h2>
          <RewardDetail reward={challenge.reward} />
          <p>
            {td("As cinco cartas são consumidas em definitivo.")}
            {entry.classic && " Este DME não aceita titulares."}
          </p>
        </section>
      </div>
      <h2 className="division" ref={selection} tabIndex={-1}>
        {target === null ? td("Suas cartas") : `Escolha para a vaga ${target + 1}`} <small>{usable.length} {td("podem entrar")}</small>
      </h2>
      {!entry.classic && (
        <button
          aria-pressed={!bench}
          className={bench ? "" : "on"}
          onClick={() => onlyBench(!bench)}
        >
          {td("Incluir titulares")}
        </button>
      )}
      {!usable.length && (
        <p>
          {td("Nenhuma reserva livre.")} <a href="#ut/packs">{td("Abrir packs")}</a>
        </p>
      )}
      <div className="cards">
        {usable.slice(0, shown).map((c) => {
          const on = ids.includes(c.id);
          return (
            <button
              key={c.id}
              aria-pressed={on}
              className={on ? "on" : ""}
              disabled={!on && ids.length >= 5}
              onClick={() =>
                change(on
                  ? slots.with(slots.indexOf(c.id), null)
                  : slots.with(target ?? slots.indexOf(null), c.id))
              }
            >
              <Foil c={c} />
              {starterIds.has(c.id) ? i18nT("solo.titular") : i18nT("solo.reserva")}
              {on && ", no DME"}
            </button>
          );
        })}
      </div>
      {usable.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{i18nT("market.mostrarMais")}</button>
      )}
    </>
  );
}
