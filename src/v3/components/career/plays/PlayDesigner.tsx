import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { MAP_IDS } from "../../../data/maps";
import { isOwnPlay, PLAY_ROLES, playSpots } from "../../../data/plays";
import type { NadeSpot, Play, PlayKind, PlayTempo } from "../../../data/plays";
import { NADE_POINTS } from "../../../data/nadePoints";
import type { RealClub } from "../../../data/realTeams";
import type { PlayThrow } from "../../../data/playThrows";
import * as F from "../../../engine/career/fmCareer";
import { blankPlay, fitPlay, hoursOf, NADE_KINDS, NADE_LIMIT, NADE_PRICE, NAME_SIZE, needsSite, nextSpots, OWN_LIMIT, SIDE_KINDS, studyPlay, walks, WAY_LIMIT } from "../../../engine/playDesign";
import { masteryOf } from "../../../engine/plays";
import { td, tk, useI18n } from "../../../i18n";
import type { MapId, PlayerRole, Side, UtilityId } from "../../../types";
import { C4Icon, UtilityIcon } from "../../GearIcons";
import Portrait from "../../PlayerJerseyPortrait";
import { mapName } from "../fmWeek";
import type { FmWeek } from "../fmWeek";
import { tenths } from "../prepText";
import { ROLE } from "../roles";
import DesignBoard from "./DesignBoard";
import { dollars, issueText } from "./designText";
import { placeText } from "./places";
import PlayRadar from "./PlayRadar";
import type { Man } from "./PlayRadar";
import { playTitle } from "./playTitle";
import { MASTERY, TEMPO } from "./playText";
import { nadeKey, rehearseHere } from "./rehearsal";
import type { Spots } from "./ways";
import "./design.css";

/** Um desenho em aberto: de onde ele partiu e como está. */
export interface Design { start: Play; base: F.DesignBase }
const KIND = {
  DEFAULT: tk("design.kind.DEFAULT"), EXEC: tk("design.kind.EXEC"), SPLIT: tk("design.kind.SPLIT"), RUSH: tk("design.kind.RUSH"), FAKE: tk("design.kind.FAKE"),
  HOLD: tk("design.kind.HOLD"), PUSH: tk("design.kind.PUSH"), RETAKE: tk("design.kind.RETAKE"), STACK: tk("design.kind.STACK"),
} satisfies Record<PlayKind, unknown>;
const TEMPOS: readonly PlayTempo[] = ["fast", "mid", "late"];
/** Quanto a pessoa para de mexer antes de as granadas serem conferidas no mapa, em ms. */
const REST_MS = 500;
type Tool = "WAY" | UtilityId;

/** O desenho com nome e granadas, o que o assistente acha dele e quanto ele valeria no livro. */
function worthOf(s: F.FmCareerState, drawn: Play, name: string, throws: Play["throws"], base: F.DesignBase, rival: RealClub | null) {
  const full: Play = { ...drawn, name, ...(throws && { throws }) },
    next = F.saveDesign(s, full, base),
    id = base.edit && isOwnPlay(base.edit) ? base.edit : F.nextDesignId(s, full.mapId),
    on = next === s ? undefined : F.playsAgainst(next, rival, full.mapId).find((p) => p.play.id === id);
  return { full, study: studyPlay(full), level: F.designLevel(s, drawn, base), trial: on ? { next, id, on } : null };
}

/** O editor de jogada: o time no radar, passo a passo, com o assistente medindo cada mudança. */
export default function PlayDesigner({ s, w, design: { start, base }, onSave, onLeave }: {
  s: F.FmCareerState;
  w: FmWeek;
  design: Design;
  onSave: (next: F.FmCareerState, id: string) => void;
  onLeave: () => void;
}) {
  const { t } = useI18n(),
    [past, keep] = useState<Play[]>([start]),
    [name, call] = useState(start.name),
    [on, turn] = useState<PlayerRole>("ENTRY"),
    [tool, take] = useState<Tool>("WAY"),
    [early, hurry] = useState(false),
    [refusal, refuse] = useState(""),
    [cue, play] = useState(0),
    [checked, check] = useState<{ key: string; lines: (PlayThrow | null)[] | null } | null>(null),
    [asked, ask] = useState<Play | null>(null),
    top = useRef<HTMLElement>(null),
    drawn = past[past.length - 1],
    { mapId, side, kind, men, nades } = drawn,
    source = base.edit ?? base.copy ?? "",
    club = F.getUserClub(s),
    rival = w.opponent ?? null;
  const crew = useMemo(() => {
    const cast = F.playCast(s, { ...drawn, id: source });
    return F.orderedStarters(s).flatMap((p, i): Man[] => {
      const slot = PLAY_ROLES.find((r) => cast[r] === p.id);
      return slot ? [{ id: p.id, nick: p.nick, slot, n: i + 1 }] : [];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quem joga onde só muda com o lado e o mapa
  }, [s, mapId, side, source]);
  const nickOf = (role: PlayerRole) => crew.find((m) => m.slot === role)?.nick ?? td(ROLE[role]),
    way = men[on],
    moves = walks(drawn, on),
    hours = hoursOf(drawn),
    key = nadeKey(drawn),
    ready = PLAY_ROLES.every((r) => men[r].length),
    known = checked?.key === key ? checked.lines : undefined,
    { full, study, level, trial } = useMemo(() => worthOf(s, drawn, name, known ?? undefined, base, rival), [s, drawn, name, known, base, rival]);

  // ─── Granadas no mapa ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!ready || known !== undefined) return;
    let gone = false;
    const timer = window.setTimeout(() => void rehearseHere(drawn, () => gone).then((lines) => {
      if (!gone) check({ key, lines });
    }), REST_MS);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [ready, known, drawn, key]);

  const best = useMemo(() => F.orderedStarters(s).reduce((a, b) => (F.jobRating(b, drawn.star) > F.jobRating(a, drawn.star) ? b : a)), [s, drawn.star]);

  // ─── Mexer ─────────────────────────────────────────────────────────────────
  const change = (part: Partial<Play>) => {
      ask(null);
      refuse("");
      play(0);
      keep((all) => [...all, fitPlay({ ...all[all.length - 1], ...part })]);
    },
    undo = () => {
      ask(null);
      refuse("");
      play(0);
      keep((all) => (all.length > 1 ? all.slice(0, -1) : all));
    },
    choose = (role: PlayerRole) => {
      turn(role);
      take("WAY");
      refuse("");
    },
    walk = (stops: string[]) => change({ men: { ...men, [on]: stops } }),
    mine = nades.filter((n) => n.by === on),
    held = (k: UtilityId) => mine.some((n) => n.kind === k),
    hour = hours.length > 1 ? early : hours[0] === "early",
    land = (at: string, spot?: NadeSpot) => {
      const nade = { by: on, kind: tool as UtilityId, at, ...(spot && { spot }), ...(hour && { early: true as const }) },
        i = nades.findIndex((n) => n.by === on && n.kind === tool);
      change({ nades: i < 0 ? [...nades, nade] : nades.map((n, j) => (j === i ? nade : n)) });
      take("WAY");
    };
  const targets = useMemo(() => {
    if (tool !== "WAY") return playSpots(mapId);
    if (!moves || !way.length) return F.sideSpots(mapId, side).filter((id) => id !== way[0]);
    return way.length < WAY_LIMIT ? nextSpots(mapId, way[way.length - 1]) : [];
  }, [tool, moves, way, mapId, side]);
  const pick = (at: string) => {
      if (tool !== "WAY") return land(at);
      walk(moves ? [...way, at] : [at]);
      // Quem não anda já está pronto: a vez passa a quem ainda não tem lugar.
      if (!moves && !way.length) {
        const next = crew.find((m) => m.slot !== on && !men[m.slot].length);
        if (next) turn(next.slot);
      }
    },
    deny = (at: string) => {
      const to = placeText(mapId, at);
      if (moves && way.length >= WAY_LIMIT) return refuse(t("design.hint.full", { nick: nickOf(on), n: WAY_LIMIT }));
      refuse(moves && way.length ? t("design.no.hop", { from: placeText(mapId, way[way.length - 1]), to }) : t("design.no.start", { to }));
    },
    grab = (k: UtilityId) => {
      if (tool === k) return take("WAY");
      if (!held(k) && nades.length >= NADE_LIMIT.play) return refuse(t("design.no.nades", { n: NADE_LIMIT.play }));
      if (!held(k) && mine.length >= NADE_LIMIT.man) return refuse(t("design.no.man", { n: NADE_LIMIT.man }));
      refuse("");
      play(0);
      take(k);
    };
  const hint = tool !== "WAY" ? t("design.hint.land", { nade: t(`plays.nade.${tool}`), nick: nickOf(on) })
    : !way.length ? t("design.hint.start", { nick: nickOf(on) })
    : !moves ? t("design.hint.hold", { nick: nickOf(on), at: placeText(mapId, way[0]) })
    : way.length >= WAY_LIMIT ? t("design.hint.full", { nick: nickOf(on), n: WAY_LIMIT })
    : t("design.hint.next", { nick: nickOf(on) });
  const back = () => way.length && walk(way.slice(0, -1));
  /** 1 a 5 escolhem o homem, Backspace volta um ponto, Ctrl+Z desfaz. Escrevendo o nome, as teclas são do nome. */
  function keys(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    const man = /^[1-5]$/.test(e.key) && !e.metaKey && !e.ctrlKey ? crew.find((m) => m.n === Number(e.key)) : undefined,
      act = man ? () => choose(man.slot) : e.key === "Backspace" ? back : e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey) ? undo : e.key === "Escape" && tool !== "WAY" ? () => take("WAY") : null;
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  }

  // ─── Guardar ───────────────────────────────────────────────────────────────
  // A conferência das granadas pode ainda estar rodando: o pedido espera por ela, e uma que não cabe cancela.
  const checking = ready && known === undefined,
    // Trocar de mapa ou de lado no editor pode cair num que já está cheio.
    packed = !(base.edit && isOwnPlay(base.edit)) && F.designsLeft(s, mapId, side) <= 0,
    saving = asked === drawn && !study.blocked && !packed;
  useEffect(() => {
    if (saving && !checking && trial) onSave(trial.next, trial.id);
  }, [saving, checking, trial, onSave]);
  useEffect(() => {
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: "start" });
  }, []);
  const spots = useMemo(() => Object.fromEntries(PLAY_ROLES.map((r) => [r, men[r][0]])) as Spots, [men]),
    blank = !source,
    fresh = (map: MapId, to: Side) => {
      change(blankPlay(map, to));
      take("WAY");
    },
    walkText = (role: PlayerRole) => [...new Set(men[role].map((at) => placeText(mapId, at)))].join(" → ");
  return (
    <section ref={top} className="pd" tabIndex={-1} aria-labelledby="pd-title" onKeyDown={keys}>
      <div className="pd-head">
        <h2 id="pd-title">{t(base.edit ? "design.title.edit" : base.copy ? "design.title.copy" : "design.title.new")}</h2>
        {blank ? (
          <>
            <select aria-label={t("tactics.mapa")} value={mapId} onChange={(e) => fresh(e.target.value as MapId, side)}>
              {MAP_IDS.map((id) => <option key={id} value={id}>{mapName(id)}</option>)}
            </select>
            <div className="fm-side" role="group" aria-label={t("tactics.ladoEmEdicao")}>
              {(["TR", "CT"] as const).map((k) => <button key={k} type="button" data-side={k} aria-pressed={side === k} onClick={() => side !== k && fresh(mapId, k)}>{k}</button>)}
            </div>
          </>
        ) : <p>{playTitle(source, F.ownPlays(s))} · {mapName(mapId)} · {side}</p>}
        <label className="pd-name">
          {t("design.name")}
          <input type="text" value={name} maxLength={NAME_SIZE.max} placeholder={t("design.name.hint")} autoComplete="off" onChange={(e) => (call(e.target.value), ask(null))} />
        </label>
        <button type="button" className="fm-textlink" onClick={onLeave}>{t("design.cancel")}</button>
        {base.edit && !isOwnPlay(base.edit) && <p className="pd-note">{t("design.houseNote")}</p>}
      </div>
      <div className="pd-stage">
        <div className="pd-form">
          <fieldset>
            <legend>{t("design.kind")}</legend>
            <div className="pd-pick">{SIDE_KINDS[side].map((k) => <button key={k} type="button" aria-pressed={k === kind} onClick={() => k !== kind && change({ kind: k })}>{t(KIND[k])}</button>)}</div>
            <small>{t(`design.about.${kind}`)}</small>
          </fieldset>
          {needsSite(kind) && (
            <fieldset>
              <legend>{t("design.site")}</legend>
              <div className="pd-pick">{(["A", "B"] as const).map((k) => <button key={k} type="button" aria-pressed={k === drawn.site} onClick={() => k !== drawn.site && change({ site: k })}>{k}</button>)}</div>
            </fieldset>
          )}
          <fieldset>
            <legend>{t("design.tempo")}</legend>
            <div className="pd-pick pd-tempo">{TEMPOS.map((k) => <button key={k} type="button" aria-pressed={k === drawn.tempo} onClick={() => k !== drawn.tempo && change({ tempo: k })}>{t(TEMPO[k])}</button>)}</div>
          </fieldset>
          <fieldset>
            <legend>{t("design.star")}</legend>
            <div className="pd-pick">{PLAY_ROLES.map((r) => <button key={r} type="button" aria-pressed={r === drawn.star} onClick={() => r !== drawn.star && change({ star: r })}>{td(ROLE[r])}</button>)}</div>
            <small>{best.id === crew.find((m) => m.slot === drawn.star)?.id ? t("design.star.best", { nick: best.nick }) : t("design.star.now", { nick: nickOf(drawn.star), best: best.nick })}</small>
          </fieldset>
        </div>

        <div className="pd-map">
          <p className="pd-hint" role="status" data-bad={!!refusal || undefined}>{refusal || (cue ? "" : hint)}</p>
          {cue && ready ? (
            <PlayRadar play={full} mastery={masteryOf(level)} men={crew} spots={spots} allowed={[]} theirs={drawn.site ?? "A"} clubId={club.id} clubs={s.clubs} cue={cue} onMove={() => {}} />
          ) : (
            <div className="pl-map" data-side={side}>
              <DesignBoard play={drawn} men={crew} on={on} targets={targets} points={tool === "WAY" ? [] : NADE_POINTS[mapId]} clubId={club.id} clubs={s.clubs} onPick={pick} onLand={(p) => land(p.at, p.spot)} onRefuse={deny} />
            </div>
          )}
          <div className="pd-tools" role="group" aria-label={t("design.nades")}>
            <button type="button" aria-pressed={tool === "WAY" && !cue} onClick={() => (take("WAY"), play(0))}>{t("design.way")}</button>
            {NADE_KINDS.map((k) => (
              <button key={k} type="button" data-kind={k} aria-pressed={tool === k} aria-label={`${t(`plays.nade.${k}`)} ${dollars(NADE_PRICE[k])}`} onClick={() => grab(k)}>
                <UtilityIcon type={k} size={18} /><span>{t(`plays.nade.${k}`)}</span><small>{dollars(NADE_PRICE[k])}</small>
              </button>
            ))}
            {tool !== "WAY" && hours.length > 1 && [true, false].map((x) => <button key={String(x)} type="button" className="pd-hour" aria-pressed={early === x} onClick={() => hurry(x)}>{t(x ? "design.early" : "design.door")}</button>)}
          </div>
          <div className="pd-steps">
            <button type="button" disabled={past.length < 2} onClick={undo}>{t("tactics.desfazer")}</button>
            <button type="button" disabled={!way.length} onClick={back}>{t("design.backStep")}</button>
            <button type="button" disabled={way.length < 2} onClick={() => walk([])}>{t("design.clear")}</button>
            <button type="button" className="pd-see" disabled={!ready} onClick={() => (cue ? play(0) : (take("WAY"), play((n) => n + 1)))}>{t(cue ? "design.drawing" : "plays.run")}</button>
          </div>
        </div>

        <div className="pd-side">
          <ol className="pd-men">
            {crew.map((m) => (
              <li key={m.slot} data-on={m.slot === on || undefined}>
                <button type="button" aria-pressed={m.slot === on} aria-keyshortcuts={String(m.n)} onClick={() => choose(m.slot)}>
                  <b>{m.n}</b>
                  <Portrait nick={m.nick} playerId={m.id} displayClubId={club.id} clubs={s.clubs} size="sm" />
                  <span>
                    <strong>{m.nick} <em>{td(ROLE[m.slot])}</em></strong>
                    <small>{walkText(m.slot) || "—"}</small>
                  </span>
                  <span className="pl-nades">
                    {side === "TR" && m.slot === "ANCHOR" && <C4Icon size={15} />}
                    {nades.filter((n) => n.by === m.slot).map((n) => <span key={n.kind} data-kind={n.kind}><UtilityIcon type={n.kind} size={16} /></span>)}
                  </span>
                  {men[m.slot].length > 1 && <small className="pd-sec">{t("design.arrive", { sec: Math.round(study.men[m.slot].sec) })}</small>}
                </button>
                {m.slot === on && mine.length > 0 && (
                  <ul>
                    {mine.map((n) => (
                      <li key={n.kind} data-kind={n.kind}>
                        <UtilityIcon type={n.kind} size={16} />
                        <span>{t(`plays.nade.${n.kind}`)} · {placeText(mapId, n.at)}</span>
                        {hours.length > 1 && (
                          <button type="button" className="fm-textlink" onClick={() => change({ nades: nades.map((x) => (x !== n ? x : x.early ? { ...x, early: undefined } : { ...x, early: true })) })}>{t(n.early ? "design.early" : "design.door")}</button>
                        )}
                        <button type="button" className="pd-drop" aria-label={t("design.nadeRemove", { nade: t(`plays.nade.${n.kind}`) })} onClick={() => change({ nades: nades.filter((x) => x !== n) })}>
                          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" /></svg>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
          <div className="pd-study" aria-live="polite">
            <div className="pd-worth">
              <h3>{t("design.study")}</h3>
              {trial && <p><strong data-tone={trial.on.pp >= 0.05 ? "good" : trial.on.pp <= -0.05 ? "bad" : undefined}>{tenths(trial.on.pp)}</strong><span>{t(trial.on.inBook ? "plays.worth" : "plays.wouldBe")}</span></p>}
            </div>
            {(ready || study.blocked) && (
              <ul>
                {study.issues.filter((i) => ready || i.tone === "block").map((i, n) => (
                  <li key={`${i.id}${i.role ?? ""}${i.site ?? ""}${i.nade ?? ""}${n}`} data-tone={i.tone}>
                    <span>{issueText(full, i, nickOf)}</span>{i.pp < 0 && <b>{tenths(i.pp)}</b>}
                  </li>
                ))}
                {!study.issues.some((i) => i.tone !== "good") && <li data-tone="good">{t("design.clean")}</li>}
              </ul>
            )}
            {checking && <p>{t("design.checking")}</p>}
            {known === null && <p>{t("design.unchecked")}</p>}
            <p>{t("design.enters", { level: Math.round(level) })} · {t(MASTERY[masteryOf(level)])}</p>
          </div>
          {packed && <p className="pd-note" role="status">{t("design.limit", { max: OWN_LIMIT })}</p>}
          <button type="button" className="fm-cta" disabled={study.blocked || packed || saving} onClick={() => ask(drawn)}>{t(study.blocked ? "design.fix" : saving ? "design.checking" : "design.save")}</button>
        </div>
      </div>
    </section>
  );
}
