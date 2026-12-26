import { Component, Suspense, useEffect, useLayoutEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { getClubById } from "../data/realTeams";
import type { RealClub } from "../data/realTeams";
import { hasStage } from "../data/tournaments";
import { beginLoad, currentStep, endLoad, goFlat, isReady, loadedPart, LOAD_SHARE, LOAD_STEPS, readMatchLoad, retryLoad } from "../engine/matchLoad";
import type { MatchLoad } from "../engine/matchLoad";
import { prepViews } from "../engine/prep";
import { MAP_THEMES } from "../engine/render3d/mapThemes";
import { formatNumber, td, useI18n } from "../i18n";
import type { LiveMatchState, LiveUnit } from "../types";
import { NewShirt } from "./ClubShirt";
import { mapName } from "./career/fmWeek";
import { STYLE_LABEL } from "./coachText";
import Fill from "./motion/Fill";
import { kept } from "./motion/screen";
import { ms } from "./motion/tokens";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import { stageName } from "./stageName";
import { BUILD } from "../build";
import { openReport } from "./report/trouble";
import { dropWarmup } from "./matchWarmup";
import { useMatchLoad } from "./useMatchLoad";
import { flatten, screenOf } from "./viewPrefs";
import "./matchLoading.css";

/** Passou disto baixando, a conexão é lenta: entra o peso que já chegou. */
const SLOW_MS = 1500;
/** Passou disto desde que a carga apareceu, a pessoa pode seguir sem o 3D. */
const PATIENCE_MS = 6000;
/** Quem acabou de ver a entrada dos times ainda não esperou nada: o convite não pisca numa carga que já está no fim. */
const RETURN_MS = 1500;

/** O pedaço da partida que não baixou, ou que quebrou, não derruba o jogo inteiro. */
class Guard extends Component<{ onBreak: () => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  componentDidCatch() {
    this.props.onBreak();
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

const strongest = (units: LiveUnit[]) => units.reduce((a, b) => (b.skill > a.skill ? b : a));

/** true quando a tela de carregamento está na frente há tempo demais. */
function useLongWait(inFront: boolean): boolean {
  const [since] = useState(() => performance.now()),
    [long, tire] = useState(false);
  useEffect(() => {
    if (!inFront) return;
    const id = setTimeout(() => tire(true), Math.max(RETURN_MS, PATIENCE_MS - (performance.now() - since)));
    return () => {
      clearTimeout(id);
      tire(false);
    };
  }, [inFront, since]);
  return long;
}

/** O que a pessoa preparou e mais pesa a favor nesta partida. */
function usePlan(m: LiveMatchState): { pp: number; name: string } | null {
  const { t } = useI18n(),
    top = prepViews(m).find((v) => v.source !== "BENCH" && v.pp >= 1);
  if (!top) return null;
  const { name, pp } = top;
  if ("label" in name) return { pp, name: td(name.label) };
  return "mine" in name ? { pp, name: t("live.prepStyle", { mine: t(STYLE_LABEL[name.mine]), rival: t(STYLE_LABEL[name.rival]) }) } : null;
}

function Progress({ load, m }: { load: MatchLoad; m: LiveMatchState }) {
  const { t } = useI18n(),
    [slow, crawl] = useState(false),
    step = currentStep(load),
    map = mapName(m.mapId),
    label = { map: t("load.map", { map }), teams: t("load.teams"), light: t("load.light"), round: t("load.round", { round: m.round }) }[step],
    done = Math.round(loadedPart(load) * 100);
  useEffect(() => {
    const id = setTimeout(() => crawl(true), SLOW_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <div className="m-load-bar" role="progressbar" aria-label={t("load.label", { map })} aria-valuenow={done} aria-valuetext={label}>
      <div>
        {LOAD_STEPS.map((s) => (
          <span key={s} style={{ flexGrow: LOAD_SHARE[s] }} data-now={s === step || undefined}>
            <Fill value={load.parts[s]} max={1} />
          </span>
        ))}
      </div>
      <p>
        <span>{label}{slow && step === "map" && load.bytes > 1e6 && <small>{t("load.mb", { n: formatNumber(load.bytes / 1e6, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) })}</small>}</span>
        <b>{done}%</b>
      </p>
    </div>
  );
}

/**
 * Do toque em Jogar ao primeiro passo do round. A mesa do veto continua montada enquanto o mapa baixa, e o que aparece é
 * o confronto: quem decide de cada lado, o que você preparou e em que etapa a carga está. A partida monta por trás.
 * Cada partida precisa da sua: use `key={m.id}`.
 */
export default function MatchLoading({ m, home, tag, clubs, online = false, exit, children }: {
  m: LiveMatchState;
  /** Clube do usuário; vazio no Ultimate Team. */
  home: string;
  tag: string;
  /** Clubes do save, para o escudo da org própria. */
  clubs?: RealClub[];
  online?: boolean;
  exit: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n(),
    state = useMatchLoad(),
    mine = state.id === m.id,
    ready = mine && isReady(state),
    plan = usePlan(m),
    [gone, leave] = useState(false),
    [broken, crash] = useState(false),
    // O veto acabou de sair deste mesmo palco: nome e escudos já estão no lugar e não entram de novo.
    [solid] = useState(kept),
    // Com a entrada dos times logo atrás, um texto de meio segundo só piscaria.
    [stage] = useState(() => !online && hasStage(m.venueContext) && (m.venueContext.series?.map ?? 1) === 1 && m.round === 1 && !m.roundLog.length && m.roundElapsedSec === 0),
    failed = broken || (mine && state.failed && !gone),
    covered = mine && state.covered,
    asked = mine && state.flat,
    flat = asked || screenOf(m.id) === "RADAR";
  useLayoutEffect(() => {
    beginLoad(m.id);
    return endLoad;
  }, [m.id]);
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => leave(true), ms("--m-count"));
    return () => clearTimeout(id);
  }, [ready]);
  const waiting = !gone && !ready,
    tired = useLongWait(waiting && !covered && !failed && !flat);
  useEffect(() => {
    if (!waiting || online) return;
    // A partida já ouve o teclado por trás: aqui Esc pausaria um jogo que ninguém viu começar.
    const hold = (e: KeyboardEvent) => {
      if (!readMatchLoad().covered && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " " && (e.key === "Escape" || e.key.length === 1)) e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", hold, true);
    return () => window.removeEventListener("keydown", hold, true);
  }, [waiting, online]);

  const goRadar = () => {
    flatten(m.id);
    // O pedaço que quebrou só volta com a página, e a partida já abre no minimapa.
    if (broken) {
      location.reload();
      return;
    }
    dropWarmup();
    goFlat();
  };
  const map = mapName(m.mapId),
    { venueContext: venue, opponent } = m,
    event = venue?.event && td(venue.event),
    phase = stageName(venue?.event, m.stageLabel),
    series = venue?.series,
    sub = [event && phase, series && t("cup.map", { map: series.map, bestOf: series.bestOf })].filter(Boolean).join(" · ") || venue?.arenaLabel,
    crest = (id: string) => (getClubById(id, clubs) ?? getClubById(id)) && <span data-travel={`escudo-${id}`}><Logo id={id} clubs={clubs} /></span>,
    ours = m.units.slice(0, 5),
    you = m.solo && ours.find((u) => u.id === m.solo!.playerId),
    star = (unit: LiveUnit, side: "us" | "them", label: string) => (
      <div className="m-load-star" data-side={side}>
        <Portrait nick={unit.nick} playerId={unit.id} displayClubId={side === "us" ? home : opponent.id} clubs={clubs} size="lg" ut={!home} />
        {home && <NewShirt nick={unit.nick} clubId={side === "us" ? home : opponent.id} club={clubs?.find((c) => c.id === home)} />}
        <p><b>{unit.nick}</b><small>{label}</small></p>
      </div>
    );
  return (
    <>
      <Guard onBreak={() => crash(true)}><Suspense fallback={null}>{children}</Suspense></Guard>
      {(!gone || broken) && (
        <section
          className="m-load"
          data-travel-from="jogo"
          aria-label={t("load.label", { map })}
          inert={(covered || ready) && !failed}
          data-solid={solid || undefined}
          data-stage={stage || undefined}
          data-covered={(covered && !failed) || undefined}
          data-leaving={(ready && !failed) || undefined}
          style={{ "--map": `#${MAP_THEMES[m.mapId].horizon.color.toString(16).padStart(6, "0")}` } as CSSProperties}
        >
          <p className="m-load-name" aria-hidden="true">{map}</p>
          {/* Veio do cartaz do pré-jogo, onde já estava à vista: aparece no mesmo quadro, e não de novo. */}
          {!solid && <img className="m-load-table" data-travel="mapa" alt="" src={`/maps/table/${m.mapId}.webp`} ref={(el) => void (el?.complete && el.naturalWidth && (el.dataset.on = ""))} onLoad={(e) => void (e.currentTarget.dataset.on = "")} />}
          <header>
            <span className="m-load-club">{home && crest(home)} <b>{tag}</b></span>
            <div>
              <small>{sub}</small>
              <h2>{event ?? phase}</h2>
            </div>
            <span className="m-load-club"><b>{opponent.tag}</b> {crest(opponent.id)}</span>
          </header>
          {failed ? (
            <div className="m-load-fail" role="alert">
              <h2>{t("load.failed")}</h2>
              <p>{t("load.failedHint")}</p>
              {/* O pedaço que faltou só volta com a página; arquivo do mapa, dá para pedir de novo daqui. */}
              <button className="m-load-go" autoFocus onClick={broken ? () => location.reload() : retryLoad}>{t("live.tentarDeNovo")}</button>
              {!flat && <button className="m-load-flat" onClick={goRadar}>{t("load.flat")}</button>}
              <button onClick={exit}>{t("live.sair")}</button>
              {BUILD.alpha && <button onClick={openReport}>{t("report.open")}</button>}
            </div>
          ) : (
            <div className="m-load-foot">
              {star(you ?? strongest(ours), "us", t(you ? "load.you" : "load.yours"))}
              <div>
                {/* O convite ocupa o lugar da preparação, que a essa altura já foi lida: nada em volta anda. */}
                <div className="m-load-slot" role="status">
                  {tired ? (
                    <>
                      <p>{t("load.slow")}</p>
                      <button className="m-load-flat" onClick={goRadar}>{t("load.flat")}</button>
                    </>
                  ) : asked ? (
                    <p>{t("load.flatNow")}</p>
                  ) : plan && (
                    <p className="m-load-plan"><small>{t("load.prep")}</small><span><b>+{formatNumber(plan.pp, { maximumFractionDigits: 1 })}</b> {plan.name}</span></p>
                  )}
                </div>
                {mine && <Progress load={state} m={m} />}
                <button onClick={exit}>{t("live.sair")}</button>
              </div>
              {star(strongest(m.units.slice(5)), "them", t("load.theirs"))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
