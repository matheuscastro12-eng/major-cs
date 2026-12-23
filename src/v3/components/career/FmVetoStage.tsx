import { useEffect, useRef, useState } from "react";
import { MAP_IDS } from "../../data/maps";
import { currentVetoAction } from "../../engine/career";
import * as F from "../../engine/career/fmCareer";
import { useI18n } from "../../i18n";
import type { MapId } from "../../types";
import { Icon } from "../CsIcons";
import { readScreen } from "../viewPrefs";
import { MapScene } from "./FmDuel";
import { mapName } from "./fmWeek";
import type { FmWeek } from "./fmWeek";
import type { MatchAsk } from "./MatchDialog";
import { Logo } from "../PlayerJerseyPortrait";

/** Quanto cada passo demora para aparecer: o rival pensa, e o mapa que sobra tem o seu momento. */
const WAIT_MS = { TR: 0, CT: 1300, SYS: 1100 };
const ASSIST_MS = 700;

/** Veto da partida: um mapa por vez, com a resposta do rival, até sobrar o que vai ser jogado. */
export default function FmVetoStage({
  s,
  set,
  w,
  next,
  onReady,
  close,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  /** O que fazer com o mapa decidido, ou null se o veto foi adiantado e a partida ainda não chegou. */
  next: MatchAsk | null;
  onReady: (ask: MatchAsk) => void;
  close: () => void;
}) {
  const { t } = useI18n();
  const sheet = useRef<HTMLDialogElement>(null),
    v = s.veto,
    o = w.opponent!,
    // O motor responde na hora; a tela mostra um passo de cada vez.
    [shown, reveal] = useState(v.steps.length),
    [assisted, assist] = useState(false),
    steps = v.steps.slice(0, shown),
    waiting = v.steps[shown],
    done = v.completed && !waiting,
    action = currentVetoAction(v),
    final = v.pickedMaps[0],
    mine = !waiting && !done,
    tip = mine ? F.suggestVetoMap(s) : null;
  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal();
  }, []);
  useEffect(() => {
    if (!waiting) return;
    const id = setTimeout(() => reveal((n) => n + 1), WAIT_MS[waiting.by]);
    return () => clearTimeout(id);
  }, [waiting]);
  useEffect(() => {
    if (!assisted || !tip) return;
    const id = setTimeout(() => set(F.stepFmVeto(s, tip)), ASSIST_MS);
    return () => clearTimeout(id);
  }, [assisted, tip, s, set]);
  const status = done
    ? t("fm.veto.result")
    : waiting?.by === "CT"
      ? t("fm.veto.theirs", { tag: o.tag })
      : waiting
        ? t("fm.veto.left")
        : t(action === "PICK" ? "fm.veto.yourPick" : "fm.veto.yourBan");
  const card = (id: MapId) => {
    const step = steps.find((x) => x.mapId === id),
      by = step?.by === "TR" ? w.club.tag : step?.by === "CT" ? o.tag : "";
    return (
      <li key={id} data-step={step?.action} data-by={step?.by} data-final={(done && id === final) || undefined}>
        <button
          disabled={!mine || assisted || !!step}
          data-tip={(tip === id && !assisted) || undefined}
          aria-label={`${step ? `${t(step.action === "BAN" ? "tactics.ban" : step.action === "PICK" ? "tactics.pick" : "tactics.decider")} ${by}` : t(action === "PICK" ? "profile.escolher" : "tactics.banir")} ${mapName(id)}. ${t("fm.veto.rates", { mine: w.club.tag, a: w.club.mapWinrates[id], theirs: o.tag, b: o.mapWinrates[id] })}`}
          onClick={() => set(F.stepFmVeto(s, id))}
        >
          <MapScene mapId={id} />
          <b>{mapName(id)}</b>
          <span className="fm-vetoshow-rates">
            <span><small>{w.club.tag}</small> {w.club.mapWinrates[id]}%</span>
            <span><small>{o.tag}</small> {o.mapWinrates[id]}%</span>
          </span>
          {step && (
            <em>
              {t(step.action === "BAN" ? "tactics.ban" : step.action === "PICK" ? "tactics.pick" : "tactics.decider")} {by}
            </em>
          )}
        </button>
      </li>
    );
  };
  return (
    <dialog ref={sheet} className="fm-vetoshow" aria-labelledby="fm-veto-title" data-done={done || undefined} onClose={close}>
      {done && <MapScene mapId={final} />}
      <header>
        <span className="fm-vetoshow-club"><Logo id={w.club.id} clubs={s.clubs} /> <b>{w.club.tag}</b></span>
        <h2 id="fm-veto-title">
          <small>{t("fm.pre.check.veto")} · {v.format}</small>
          <span role="status" data-mine={mine || undefined}>{status}</span>
        </h2>
        <span className="fm-vetoshow-club"><b>{o.tag}</b> <Logo id={o.id} clubs={s.clubs} /></span>
      </header>
      {done && (
        <div className="fm-vetoshow-final">
          <strong>{mapName(final)}</strong>
          <p>{t("fm.veto.rates", { mine: w.club.tag, a: w.club.mapWinrates[final], theirs: o.tag, b: o.mapWinrates[final] })}</p>
        </div>
      )}
      <ol>{MAP_IDS.map(card)}</ol>
      <footer>
        {done ? (
          <>
            <button className="fm-outline" onClick={() => sheet.current?.close()}>{t("backstage.fechar")}</button>
            {next && (
              <button className="fm-cta" autoFocus onClick={() => onReady(next)}>
                {next === "DELEGATE" ? t("fm.sim.title") : `${t("fm.match.play")} · ${readScreen() === "3D" ? "3D" : t("live.minimapa")}`}
                <Icon name="Avançar" size={20} />
              </button>
            )}
          </>
        ) : (
          <>
            <button className="fm-outline" onClick={() => sheet.current?.close()}>{t("depth.cancelar")}</button>
            {tip && !assisted && <p>{t("fm.veto.tip")}: <b>{mapName(tip)}</b></p>}
            <button className="fm-outline" disabled={assisted} onClick={() => assist(true)}>{t("coach.leave")}</button>
          </>
        )}
      </footer>
    </dialog>
  );
}
