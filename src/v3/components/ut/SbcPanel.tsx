import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubCompleteEndgameSbc, syncUtClubCompleteSbc, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { td, tk, useI18n } from "../../i18n";
import { useEffect, useRef, useState } from "react";
import { auctionNet } from "../../engine/ut/market";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import { num, type Run } from "./adapters";
import Foil from "./Foil";
import { Countdown, Phrase, RewardDetail, Tag, ViewTabs } from "./UtParts";

const PAGE = 20;
type Filter = "todos" | U.SbcTag | "concluidos";

/** Os desafios que o banco já fecha. A busca é cara: um por folga do navegador, com a tela já de pé. */
function useDoable(s: U.UtState): Set<string> {
  const [found, find] = useState<{ cards: unknown; squad: unknown; done: unknown; ids: Set<string> } | null>(null),
    fresh = found && found.cards === s.clubCards && found.squad === s.activeSquad && found.done === s.completedSbcs;
  useEffect(() => {
    if (fresh) return;
    const open = U.listSbcs(s).filter((e) => !e.completed).map((e) => e.challenge.id),
      ids = new Set<string>();
    let timer = 0;
    const look = () => {
      const id = open.shift();
      if (!id) return find({ cards: s.clubCards, squad: s.activeSquad, done: s.completedSbcs, ids });
      if (U.suggestSbcCards(s, id).valid) ids.add(id);
      timer = window.setTimeout(look, 30);
    };
    timer = window.setTimeout(look, 300);
    return () => clearTimeout(timer);
  }, [s, fresh]);
  return fresh ? found.ids : NONE;
}
const NONE = new Set<string>();

function Tags({ entry, ready }: { entry: U.SbcEntry; ready?: boolean }) {
  const { t } = useI18n();
  return (
    <span className="utv2-tags">
      {ready && !entry.completed && <Tag tone="good">{t("ut.sbc.canDo")}</Tag>}
      {entry.tags.includes("DESTAQUE") && <Tag tone="hot">{t("ut.store.featured")}</Tag>}
      {entry.tags.includes("REPETIVEL") && <Tag>{t("ut.sbc.repeatable")}</Tag>}
      {entry.expiresAt && (
        <Tag>
          <Phrase text={t("ut.sbc.expires")} parts={{ time: <Countdown to={entry.expiresAt} /> }} />
        </Tag>
      )}
      {entry.completed && <Tag tone="good">{t("ut.sbc.done")}</Tag>}
    </span>
  );
}

/** Fim de jogo: duas reservas de elite e moedas por um pack do topo, algumas vezes por semana. */
function Endgame({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    { fee, cards: need, fromSquad, minOverall, perWeek, reward, name, description } = U.ENDGAME_SBC,
    view = U.getEndgameSbc(s),
    [picked, pick] = useState<string[] | null>(null),
    ids = (picked ?? U.suggestEndgameCards(s)).filter((id) => view.fodder.some((c) => c.id === id)),
    short = fee - s.utCoins,
    toggle = (id: string) => pick(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  return (
    <section>
      <h2>
        {td(name)}{" "}
        <span className="utv2-tags">
          <Tag>{t("ut.sbc.repeatable")}</Tag>
          <Tag>
            <Phrase text={t("ut.sbc.expires")} parts={{ time: <Countdown to={view.resetsAt} /> }} />
          </Tag>
        </span>
      </h2>
      <p>{td(description)}</p>
      <Bar label={t("ut.endgame.squad")} value={Math.min(view.squad, fromSquad)} max={fromSquad} text={t("ut.nOf", { n: view.squad, max: fromSquad })} tone={view.open ? "good" : undefined} />
      <Bar label={t("ut.endgame.done")} value={view.done} max={perWeek} text={t("ut.nOf", { n: view.done, max: perWeek })} />
      <h3>{t("ut.prize")}</h3>
      <RewardDetail s={s} reward={reward} />
      {view.open && view.left > 0 && (
        <>
          <p>{t("ut.endgame.pick", { n: need, min: minOverall })}</p>
          {view.fodder.length < need && <p>{t("ut.endgame.few", { n: view.fodder.length })}</p>}
          <div className="cards">
            {view.fodder.map((c) => {
              const on = ids.includes(c.id);
              return (
                <button key={c.id} aria-pressed={on} className={on ? "on" : ""} disabled={!on && ids.length >= need} onClick={() => toggle(c.id)}>
                  <Foil c={c} />
                  {on ? t("ut.sbc.picked", { place: t("solo.reserva") }) : t("solo.reserva")}
                </button>
              );
            })}
          </div>
          <p>{t("ut.endgame.gone")}</p>
          <button
            className="action"
            disabled={ids.length !== need || short > 0 || !!s.liveMatch}
            onClick={() =>
              void runAuthoritativeAction(s, run, onSync, {
                local: () => U.completeEndgameSbc(s, ids),
                server: () => syncUtClubCompleteEndgameSbc(ids),
              }).then((ok) => { if (ok) pick(null); })
            }
          >
            {short > 0 ? t("ut.coinsShort", { n: num(short) }) : t("ut.endgame.submit", { n: num(fee) })}
          </button>
        </>
      )}
    </section>
  );
}

export default function SbcPanel({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    entries = U.listSbcs(s),
    doable = useDoable(s),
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
        ? tk("ut.sbc.suggest.ready")
        : r.ids.length < 5
          ? tk("ut.sbc.suggest.few")
          : tk("ut.sbc.suggest.close"),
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
    void runAuthoritativeAction(s, run, onSync, {
      local: () => U.completeSbc(s, challenge.id, ids, { confirmActiveSquad: !!starters }),
      server: () => syncUtClubCompleteSbc(challenge.id, ids, !!starters),
      onSuccess: () => change([]),
    }).then((ok) => { if (ok) change([]); });
  }
  const count = (tag: U.SbcTag) =>
    entries.filter((e) => e.tags.includes(tag)).length;
  const endgame = <Endgame s={s} run={run} onSync={onSync} />,
    elite = U.getEndgameSbc(s).open;
  return (
    <>
      {elite && endgame}
      <ViewTabs
        label={t("ut.sbc.filter")}
        value={filter}
        onChange={sift}
        items={[
          { id: "todos", label: tk("ut.sbc.all"), count: entries.length },
          { id: "DESTAQUE", label: tk("ut.store.featured"), count: count("DESTAQUE") },
          { id: "REPETIVEL", label: tk("ut.sbc.repeatables"), count: count("REPETIVEL") },
          { id: "EXPIRA", label: tk("ut.sbc.timed"), count: count("EXPIRA") },
          {
            id: "concluidos",
            label: tk("ut.sbc.completed"),
            count: entries.filter((e) => e.completed).length,
          },
        ]}
      />
      {!list.length && <p>{t("ut.sbc.none")}</p>}
      <div className="grid utv2-lobbies" role="group" aria-label={t("ut.sbcs")}>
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
            <Tags entry={e} ready={doable.has(e.challenge.id)} />
            <b>{td(e.challenge.name)}</b>
            <small>{td(U.describeReward(e.challenge.reward))}</small>
            <span>
              {t(e.challenge.maxCompletions > 1 ? "ut.sbc.deliveries.other" : "ut.sbc.deliveries.one", { n: e.done, max: e.challenge.maxCompletions })}
            </span>
          </button>
        ))}
      </div>
      <section>
        <h2>
          {td(challenge.name)} <Tags entry={entry} />
        </h2>
        <p>{td(challenge.description)}</p>
        <div className="utv2-tags sbc-requirements">
          {v.checks.map((check) => (
            <Tag key={check.label} tone={check.met ? "good" : undefined}>
              {td(check.label)}{check.met && " ✓"}
            </Tag>
          ))}
        </div>
        <div className="utv2-sbc-slots">
          {slots.map((id, i) => {
            const card = id && cards.get(id);
            return card ? (
              <button
                key={card.id}
                aria-label={t("ut.sbc.removeName", { nick: card.nick })}
                onClick={() => change(slots.with(i, null))}
              >
                <Foil c={card} />
                <small>
                  {t(starterIds.has(card.id) ? "ut.sbc.removeStarter" : "ut.sbc.remove")}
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
                <b>{t("ut.sbc.slot", { n: i + 1 })}</b>
                <span>{t(entry.completed ? "ut.sbc.done" : bench || entry.classic ? "ut.sbc.chooseReserve" : "ut.sbc.choosePlayer")}</span>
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
            {t(entry.completed ? "ut.sbc.submitted" : "ut.sbc.submit")}
          </button>
          <button disabled={entry.completed} onClick={suggest}>
            {t("ut.sbc.auto")}
          </button>
          <button disabled={!ids.length} onClick={() => change([])}>
            {t("ut.limpar")}
          </button>
        </div>
        <p role="status">{note && td(note)}</p>
        {ids.length === 5 && <p>{t("ut.casa.star.gives", { gives: num(Math.round(ids.reduce((sum, id) => sum + auctionNet(cards.get(id)!), 0))) })}</p>}
        {starters && (
          <p className="bad">{t("ut.sbc.leaving", { names: starters })}</p>
        )}
      </section>
      <div className="split">
        <section>
          <h2>
            {t("ut.requisitos")}{" "}
            <small>
              {t("ut.nOf", { n: v.checks.filter((c) => c.met).length, max: v.checks.length })}
            </small>
          </h2>
          {v.checks.map((c) => (
            <Bar
              key={c.label}
              label={td(c.label)}
              value={Math.min(c.current, c.target)}
              max={c.target}
              text={`${c.current}/${c.target}${c.met ? " ✓" : ""}`}
              tone={c.met ? "good" : undefined}
            />
          ))}
          {ids.length > 0 &&
            v.reasons
              .filter((r) => !v.checks.some((c) => r.startsWith(c.label)))
              .map((r) => <p key={r}>{td(r)}</p>)}
        </section>
        <section>
          <h2>{t("ut.prize")}</h2>
          <RewardDetail s={s} reward={challenge.reward} />
          <p>
            {t("ut.sbc.consumed")}
            {entry.classic && ` ${t("ut.sbc.noStarters")}`}
          </p>
        </section>
      </div>
      <h2 className="division" ref={selection} tabIndex={-1}>
        {target === null ? t("ut.sbc.yours") : t("ut.sbc.pickFor", { n: target + 1 })} <small>{t(usable.length === 1 ? "ut.sbc.usable.one" : "ut.sbc.usable.other", { n: usable.length })}</small>
      </h2>
      {!entry.classic && (
        <button
          aria-pressed={!bench}
          className={bench ? "" : "on"}
          onClick={() => onlyBench(!bench)}
        >
          {t("ut.sbc.withStarters")}
        </button>
      )}
      {!usable.length && (
        <p>
          {t("ut.sbc.noReserve")} <a href="#ut/packs">{t("ut.openPacks")}</a>
        </p>
      )}
      <div className="cards">
        {usable.slice(0, shown).map((c) => {
          const on = ids.includes(c.id),
            place = t(starterIds.has(c.id) ? "solo.titular" : "solo.reserva");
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
              {on ? t("ut.sbc.picked", { place }) : place}
            </button>
          );
        })}
      </div>
      {usable.length > shown && (
        <button onClick={() => more(shown + PAGE)}>{t("market.mostrarMais")}</button>
      )}
      {!elite && endgame}
    </>
  );
}
