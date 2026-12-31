import { formatDecimal, formatPercent, td, tk, useI18n } from "../../i18n";
import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../../engine/ut/utEngine";
import type { ProfileMatch } from "../../engine/profile";
import { loadMapMeta, mapName, num, openedAt, roleName, type Run } from "./adapters";
import type { VetoSides } from "../../engine/mapVeto";
import type { MapId } from "../../types";
import { STYLE_LABEL } from "../coachText";
import HouseVeto from "../HouseVeto";
import { go } from "../motion/screen";
import { Bar, Tabs } from "../ui";
import Foil from "./Foil";
import Fresh from "./Fresh";
import { Reading, StyleEdge } from "./MatchRead";
import { hydrateUtStateFromServer, isUtAuthenticated, syncUtClubClaimReward, syncUtClubRollDraft, syncUtClubStartDraft, syncUtClubStartWeekend, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { runAuthoritativeAction, type quickBattleOnServer } from "./serverAction";
import { hasUtWsServer } from "../../engine/ut/onlineClient";
import { OnlineMatchRoom } from "./RivalsPanel";
import SwissPanel from "./SwissPanel";
import { Countdown, Phrase, SquadStrip, Stats, Tag } from "./UtParts";
import { useStill } from "./useStill";

export type MatchProps = {
  s: U.UtState;
  run: Run;
  record: (m: ProfileMatch) => void;
  set?: Dispatch<SetStateAction<U.UtState | null>>;
  onDropped?: (why: string) => void;
  muted?: boolean;
  onToggleMute?: () => void;
  onSync?: (club: ServerClubSnapshot) => void;
};
/** Abre a partida na tela. */
export function PlayButton({
  s,
  run,
  rival,
  create,
  label,
  disabled,
}: Pick<MatchProps, "s" | "run"> & {
  /** Adversário da casa: abre o veto antes da partida. Sem ele, o mapa já está decidido. */
  rival?: U.UtRival;
  create: (vetoed?: MapId) => ReturnType<typeof U.createRivalsMatch>;
  label?: string;
  disabled?: boolean;
}) {
  const { t } = useI18n(),
    [veto, openVeto] = useState<VetoSides | null>(null);
  function live(vetoed?: MapId) {
    const match = create(vetoed);
    if (!match)
      return run({
        state: s,
        ok: false,
        message: t("ut.confiraAsCincoPosicoesDoElenco"),
      });
    openedAt(match.id, location.hash);
    go("#ut/partida", () => run({ state: { ...s, liveMatch: match }, ok: true, message: "" }));
  }
  return (
    <>
      {veto && <HouseVeto {...veto} close={() => openVeto(null)} onReady={live} />}
      <button
        className="action"
        disabled={disabled || !!s.liveMatch}
        onClick={() => {
          const squad = U.getActiveSquad(s);
          if (rival && squad.length === 5) openVeto(U.utVetoSides(s.clubTag, squad, rival));
          else live();
        }}
      >{label ?? t("landing.jogar")}</button>
    </>
  );
}
export function MatchButtons({
  s,
  run,
  record,
  map,
  rival,
  create,
  play,
  onServer,
  onSync,
}: MatchProps & Pick<Parameters<typeof PlayButton>[0], "rival" | "create"> & {
  map: Parameters<typeof loadMapMeta>[0];
  play: (meta: Awaited<ReturnType<typeof loadMapMeta>>) => U.UtMatchResult;
  /** Com conta: o servidor joga, paga e só então responde. Sem isto, a simulação é local. */
  onServer?: () => ReturnType<typeof quickBattleOnServer>;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false),
    [now] = useState(() => Date.now());
  const still = useStill(s),
    // Sem assistir não há veto: o mapa é o do sorteio, e a chance nele pode ser outra.
    drawn = rival && U.utChance(U.clubFixture(s, rival, map, now));
  async function quick() {
    setBusy(true);
    try {
      let result: U.UtMatchResult;
      if (onServer && isUtAuthenticated()) {
        const paid = await onServer();
        if (!still()) {
          // A tela mudou enquanto o servidor jogava: o prêmio já é do clube, só não há recibo.
          if (paid.club) onSync?.(paid.club);
          return;
        }
        result = paid.result;
      } else {
        const meta = await loadMapMeta(map);
        if (!still()) return;
        result = play(meta);
      }
      run(result);
      const profile =
        result.record && U.toProfileMatch(result.state, result.record.id);
      if (profile) record(profile);
    } catch {
      if (still())
        run({
          state: s,
          ok: false,
          message: t("ut.falhaAoSimularConfiraOMapa"),
        });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex">
      <PlayButton s={s} run={run} rival={rival} create={create} disabled={busy} />
      <button aria-busy={busy || undefined} disabled={busy || !!s.liveMatch} onClick={quick}>
        {busy ? t("ut.simulando") : t("ut.simularRapido")}
      </button>
      {!!drawn && <small>{t("ut.read.drawn", { map: mapName(map), chance: formatPercent(drawn) })}</small>}
    </div>
  );
}

function MajorTiers({ wins }: { wins: number }) {
  const { t } = useI18n(),
    now = U.weekendMajorTier(wins);
  return (
    <section className="ut-major-panel">
      <h2>{t("ut.comp.tiers")}</h2>
      <ol className="utv2-prizes ut-major-ladder">
        {[...U.WEEKEND_MAJOR_TIERS].reverse().map((tier) => {
          const left = tier.minWins - wins;
          return (
            <li
              key={tier.tier}
              data-tier={tier.tier}
              data-passed={left <= 0 && tier.tier !== now.tier ? "true" : undefined}
              aria-current={tier.tier === now.tier ? "step" : undefined}
            >
              <div className="row">
                <span className="ut-tier-head">
                  <span className="ut-tier-wins">{tier.minWins}+</span>
                  <b>{td(tier.label)}</b>
                </span>
                <small className="ut-tier-status">
                  {left > 0
                    ? t(left === 1 ? "ut.winsShort.one" : "ut.winsShort.other", { n: left })
                    : tier.tier === now.tier
                      ? t("ut.comp.yourTier")
                      : t("ut.comp.passed")}
                </small>
              </div>
              <p>{t(tier.trophy ? "ut.comp.tierTrophy" : "ut.comp.tierLine", { n: tier.minWins, reward: td(U.describeReward(tier.reward)) })}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function WeekendMajor(props: MatchProps) {
  const { t } = useI18n(),
    { s, run } = props,
    m = s.weekendMajor,
    f = U.weekendMajorFixture(s),
    [slot] = useState(() => U.swissWindow(Date.now())),
    current = m?.week === slot.week,
    qualified = U.isWeekendQualified(s),
    qualifyLeft = Math.max(0, U.WEEKEND_QUALIFY_POINTS - s.rivalsPoints),
    left = U.WEEKEND_MAJOR_MATCHES - (m?.results.length ?? 0),
    owed = !!m && !m.claimed && m.results.length > 0;
  const qualifyPct = Math.min(100, Math.round((s.rivalsPoints / U.WEEKEND_QUALIFY_POINTS) * 100));
  return (
    <>
      <section className="ut-major-hero">
        <div className="ut-major-hero-top">
          <div className="ut-major-crest" aria-hidden="true">
            <svg viewBox="0 0 48 48" width="40" height="40" fill="none">
              <path d="M24 4L39 10V23C39 33 32.5 40.5 24 44C15.5 40.5 9 33 9 23V10L24 4Z" fill="url(#wmGold)" fillOpacity="0.22" stroke="url(#wmGold)" strokeWidth="2.2" />
              <path d="M18 16H30V22C30 25.3 27.3 28 24 28C20.7 28 18 25.3 18 22V16Z" stroke="#ffd873" strokeWidth="2" />
              <path d="M24 28V33M19 35H29" stroke="#ffd873" strokeWidth="2" strokeLinecap="round" />
              <defs><linearGradient id="wmGold" x1="9" y1="4" x2="39" y2="44"><stop stopColor="#ffe596"/><stop offset="1" stopColor="#d4891c"/></linearGradient></defs>
            </svg>
          </div>
          <div className="ut-major-hero-copy">
            <div className="ut-major-badges">
              <Tag tone="hot">{t("ut.mode.onlinePvp")}</Tag>
              <span className="ut-major-clock">
                <Phrase
                  text={t(slot.open ? "ut.clock.closes" : "ut.clock.opens")}
                  parts={{ time: <Countdown to={slot.open ? slot.closesAt : slot.opensAt} /> }}
                />
              </span>
            </div>
            <h2>{t("ut.weekendMajor", { label: td(U.weekendMajorTier(m?.wins ?? 0).label) })}</h2>
          </div>
        </div>
        <Stats
          items={[
            [tk("ut.run"), `${m?.wins ?? 0}-${m?.losses ?? 0}`],
            [tk("hltv.partidas"), `${m?.results.length ?? 0}/${U.WEEKEND_MAJOR_MATCHES}`],
            [tk("ut.comp.maxWins"), t("ut.winsLetter", { n: (m?.wins ?? 0) + (m?.claimed ? 0 : left) })],
          ]}
        />
        <Bar
          label={t("ut.comp.played")}
          max={U.WEEKEND_MAJOR_MATCHES}
          value={m?.results.length ?? 0}
          text={(m?.results.length ?? 0) + "/" + U.WEEKEND_MAJOR_MATCHES}
        />
        {f && props.set ? (
          <OnlineMatchRoom
            s={s}
            set={props.set}
            record={props.record}
            onDropped={props.onDropped ?? (() => {})}
            muted={props.muted ?? false}
            onToggleMute={props.onToggleMute ?? (() => {})}
            queueMode="weekend"
            showFriendlyRoom={false}
            title={t("ut.comp.weekendQueueTitle", { n: f.game, max: U.WEEKEND_MAJOR_MATCHES })}
            queueLabel={t("ut.comp.weekendQueueBtn")}
          />
        ) : f ? (
          <MatchButtons
            {...props}
            map={f.mapId}
            rival={f.rival}
            create={(map) => U.createWeekendMajorMatch(s, undefined, map)}
            play={(meta) => U.playWeekendMajorMatch(s, meta)}
          />
        ) : owed ? (
          <button
            className="action"
            onClick={() =>
              void runAuthoritativeAction(s, run, props.onSync, {
                local: () => U.claimWeekendMajorReward(s),
                server: () => syncUtClubClaimReward("weekend"),
              })
            }
          >
            {t("ut.resgatarPremioDoMajor")}
          </button>
        ) : current ? (
          // Prêmio resgatado: a próxima coisa a fazer é abrir o que ele trouxe.
          <div className="flex">
            {Object.values(s.unopenedPacks).some(Boolean) && <a className="action" href="#ut/packs">{t("ut.openPacks")}</a>}
            <span>{t("ut.comp.over")}</span>
          </div>
        ) : !qualified ? (
          <div className="ut-qualify-box">
            <div className="ut-qualify-head">
              <strong>{t("ut.comp.qualifyLabel")}</strong>
              <span>{s.rivalsPoints}/{U.WEEKEND_QUALIFY_POINTS} ({qualifyPct}%)</span>
            </div>
            <div className="ut-qualify-track" role="progressbar" aria-valuenow={s.rivalsPoints} aria-valuemin={0} aria-valuemax={U.WEEKEND_QUALIFY_POINTS}>
              <span style={{ width: qualifyPct + "%" }} />
            </div>
            <div className="ut-qualify-ticks" aria-hidden="true">
              <span>0</span><span>50</span><span>100</span><span>{U.WEEKEND_QUALIFY_POINTS} PTS</span>
            </div>
            <div className="ut-qualify-foot">
              <p>{t("ut.comp.qualifyNeed", { n: qualifyLeft, total: U.WEEKEND_QUALIFY_POINTS })}</p>
              <a className="action ut-major-cta" href="#ut/online">{t("ut.comp.qualifyGoRivals")}</a>
            </div>
          </div>
        ) : (
          <button
            className="action"
            disabled={!slot.open}
            onClick={() =>
              void runAuthoritativeAction(s, run, props.onSync, {
                local: () => U.startWeekendMajor(s),
                server: () => syncUtClubStartWeekend(),
                onSuccess: (next) => {
                  if (!next.weekendMajor) {
                    const opened = U.startWeekendMajor(next);
                    if (opened.ok) run(opened);
                  }
                },
              })
            }
          >
            {t(slot.open ? "ut.iniciarSerieDe15Partidas" : "ut.comp.opensFriday")}
          </button>
        )}
      </section>
      <div className="split">
        <MajorTiers wins={m?.wins ?? 0} />
        <section className="ut-major-panel">
          <h2>{t("ut.comp.games")}</h2>
          {!m?.results.length && <p>{t("ut.comp.gamesEmpty")}</p>}
          {m?.results.map((r, i) => (
            <div className="row line" key={r.matchId}>
              <span>
                <span className={r.won ? "V" : "D"}>{td(r.won ? "V" : "D")}</span>{" "}
                {i + 1}. {r.opponentName} · {mapName(r.mapId)}
              </span>
              <b>
                {r.scoreUser} × {r.scoreOpponent}
              </b>
            </div>
          ))}
          <h3>{t("ut.comp.trophyRuns")}</h3>
          {!s.weekendMajorTrophies?.length && (
            <p>{t("ut.comp.trophyHint")}</p>
          )}
          {s.weekendMajorTrophies?.map((cup) => (
            <div className="row line" key={cup.id}>
              <span>{td(cup.label)}</span>
              <b>
                {cup.wins}-{cup.losses}
              </b>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

/** O que muda na campanha se esta for a escolha. */
function Worth({ wins }: { wins: number }) {
  const { t } = useI18n();
  return <small className="ut-worth">{t("ut.draft.worth", { n: formatDecimal(wins, 2) })}</small>;
}

export function Draft(props: MatchProps) {
  const { t } = useI18n(),
    { s, run } = props,
    d = s.draft,
    [now] = useState(() => Date.now()),
    next = U.draftFixture(s),
    open = d && !d.claimed ? d : null,
    // A chave é conhecida desde a inscrição: o quinteto se monta contra ela.
    rivals = open ? U.draftRivals(s) : [],
    forecast = open && U.draftForecast(open, rivals, now),
    winsWith = (change: Partial<U.UtDraft>) => U.draftForecast({ ...open!, ...change }, rivals, now).wins,
    coach = U.findCoach(open?.coachId),
    [draftBusy, setDraftBusy] = useState(false);

  async function enterDraft() {
    if (draftBusy) return;
    if (!isUtAuthenticated()) return run(U.startUtDraft(s));
    setDraftBusy(true);
    try {
      const res = await syncUtClubRollDraft();
      if (!res.ok) return run({ state: s, ok: false, message: res.error });
      const hydrated = hydrateUtStateFromServer(s, res.club);
      props.onSync?.(res.club);
      run(U.startUtDraftFromServerOffers(hydrated, res.offers));
    } finally {
      setDraftBusy(false);
    }
  }

  function pickSlot(slot: U.DraftSlot, choiceId: string) {
    const picked = U.pickDraftSlot(s, slot, choiceId);
    if (!picked.ok) return run(picked);
    if (!isUtAuthenticated() || picked.state.draft?.status !== "JOGANDO") {
      return run(picked);
    }
    if (draftBusy) return;
    setDraftBusy(true);
    const tplIds = U.getDraftSquad(picked.state.draft).map((card) => card.templateId);
    void syncUtClubStartDraft(tplIds)
      .then((res) => {
        if (!res.ok) {
          run({ state: s, ok: false, message: res.error });
          return;
        }
        const hydrated = hydrateUtStateFromServer(picked.state, res.club);
        props.onSync?.(res.club);
        run({ state: hydrated, ok: true, message: picked.message });
      })
      .finally(() => setDraftBusy(false));
  }
  return (
    <>
      <section>
        <h2>
          {t("ut.utDraft")} <Tag tone="hot">{t("ut.mode.onlinePvp")}</Tag>{" "}
          {d && <small>{t("ut.comp.draftNo", { n: d.number })}</small>}
        </h2>
        <ol className="utv2-rounds">
          {U.DRAFT_ROUNDS.map((round, i) => {
            const result = d?.results[i],
              read = rivals[i] && U.readSquad(rivals[i].squad);
            return (
              <li
                key={round}
                data-result={result ? (result.won ? "V" : "D") : undefined}
                aria-current={next?.round === round ? "step" : undefined}
              >
                <b>{td(round)}</b>
                <small>
                  {result
                    ? `${result.scoreUser} × ${result.scoreOpponent} ${result.opponentName}`
                    : rivals[i]?.name ?? t("fm.bracket.tbd")}
                </small>
                {!result && read && <small>{t("ut.draft.round", { style: t(STYLE_LABEL[read.style]), chance: formatPercent(forecast!.chances[i]) })}</small>}
              </li>
            );
          })}
        </ol>
        {!d || d.claimed ? (
          // Aparece no lugar do botão que entrega o prêmio.
          <Fresh>
            <button
              className="action"
              disabled={draftBusy || s.utCoins < U.DRAFT_ENTRY_COINS || !!s.liveMatch}
              onClick={() => void enterDraft()}
            >
              {t("ut.comp.enter", { n: num(U.DRAFT_ENTRY_COINS) })}
            </button>
          </Fresh>
        ) : next ? (
          <>
            {props.set && (
              <OnlineMatchRoom
                s={s}
                set={props.set}
                record={props.record}
                onDropped={props.onDropped ?? (() => {})}
                muted={props.muted ?? false}
                onToggleMute={props.onToggleMute ?? (() => {})}
                queueMode="draft"
                clubOverride={U.toDraftOnlineClub(s)}
                showFriendlyRoom={false}
                title={t("ut.comp.draftQueueTitle", { round: td(next.round) })}
                queueLabel={t("ut.comp.draftQueueBtn")}
              />
            )}
            {!props.set && (
              <details className="utv2-draft-sp">
                <summary>{t("ut.comp.draftSinglePlayer")}</summary>
                <p>{t("ut.comp.rival", { name: next.rival.name, ovr: num(U.averageOverall(next.rival.squad)), map: mapName(next.mapId) })}</p>
                <SquadStrip cards={next.rival.squad} />
                <Reading chance={forecast!.chances[d.results.length]} map={next.mapId} coachId={d.coachId} rival={next.rival}>
                  {coach && <StyleEdge style={coach.style} pp={U.styleEdge(coach, next.rival)} />}
                </Reading>
                <MatchButtons
                  {...props}
                  map={next.mapId}
                  create={() => U.createDraftMatch(s)}
                  play={(meta) => U.playDraftMatch(s, meta)}
                />
              </details>
            )}
          </>
        ) : d.status === "ENCERRADO" ? (
          <button
            className="action"
            onClick={() =>
              void runAuthoritativeAction(s, run, props.onSync, {
                local: () => U.claimDraftReward(s),
                server: () => syncUtClubClaimReward("draft"),
              })
            }
          >
            {t("ut.claimReward", { reward: td(U.describeReward(U.DRAFT_REWARDS[d.wins])) })}
          </button>
        ) : (
          <p>
            {t("ut.escolhaUmPorFuncaoUmTecnico")} {t("ut.draft.note")}
          </p>
        )}
        <h3>{t("ut.comp.winPrizes")}</h3>
        <ol className="utv2-prizes">
          {U.DRAFT_REWARDS.map((r, i) => (
            <li
              key={i}
              aria-current={
                d && !d.claimed && d.wins === i ? "step" : undefined
              }
            >
              <b>{t(i === 1 ? "ut.wins.one" : "ut.wins.other", { n: i })}</b>
              <p>{td(U.describeReward(r))}</p>
            </li>
          ))}
        </ol>
      </section>
      {d?.status === "MONTANDO"
        ? (Object.keys(d.offers) as (keyof typeof d.offers)[]).map((role) => (
            <section key={role}>
              <h3>{roleName(role)}</h3>
              <div className="cards">
                {d.offers[role].map((c) => (
                  <button
                    key={c.id}
                    aria-pressed={d.picks[role] === c.id}
                    className={d.picks[role] === c.id ? "on" : ""}
                    disabled={draftBusy}
                    onClick={() => pickSlot(role, c.id)}
                  >
                    <Foil c={c} />
                    <Worth wins={winsWith({ picks: { ...d.picks, [role]: c.id } })} />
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
      {d?.status === "MONTANDO" && (
        <>
          <section>
            <h3>{t("ut.coach.title")}</h3>
            <div className="ut-bench" role="group" aria-label={t("ut.coach.title")}>
              {d.coachOffers.flatMap((id) => U.findCoach(id) ?? []).map((c) => (
                <button key={c.id} aria-pressed={c.id === d.coachId} disabled={draftBusy} onClick={() => pickSlot("COACH", c.id)}>
                  <b>{c.nick}</b>
                  <small>
                    {t("ut.draft.coach", {
                      style: t(STYLE_LABEL[c.style]),
                      beats: rivals.filter((r) => U.styleEdge(c, r) > 0).length,
                      loses: rivals.filter((r) => U.styleEdge(c, r) < 0).length,
                    })}
                  </small>
                  <Worth wins={winsWith({ coachId: c.id })} />
                </button>
              ))}
            </div>
          </section>
          <section>
            <h3>{t("tactics.mapa")}</h3>
            <div className="ut-bench" role="group" aria-label={t("tactics.mapa")}>
              {d.mapOffers.map((id) => (
                <button key={id} aria-pressed={id === d.mapId} disabled={draftBusy} onClick={() => pickSlot("MAPA", id)}>
                  <b>{mapName(id)}</b>
                  <Worth wins={winsWith({ mapId: id })} />
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}

/** O Major da semana nos três formatos, cada um com o seu endereço. */
export function Major({ view, set, ...props }: MatchProps & { view: string; set: Dispatch<SetStateAction<U.UtState | null>> }) {
  const { t } = useI18n(),
    wsOn = hasUtWsServer(),
    at = (view === "suico" && wsOn) || view === "treino" ? view : "serie";
  return (
    <>
      <Tabs
        label={t("ut.comp.modes")}
        base="#ut/major/"
        value={at}
        items={[
          { id: "serie", label: tk("ut.major.series") },
          ...(wsOn ? [{ id: "suico", label: tk("ut.sw.weekend") }] : []),
          { id: "treino", label: tk("ut.sw.practice") },
        ]}
      />
      <div data-screen-in>
        {at === "serie" ? <WeekendMajor {...props} set={set} /> : <SwissPanel key={at} {...props} set={set} kind={at === "suico" ? "ONLINE" : "TREINO"} />}
      </div>
    </>
  );
}
