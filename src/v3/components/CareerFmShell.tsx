import { useI18n, td, tk, formatNumber } from "../i18n";
import { ScoutingPanel, LockerRoomPanel } from "./career/Depth";
import StaffSchedulePanel from "./career/StaffSchedulePanel";
import { Icon } from "./CsIcons";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useId } from "react";
import type { ReactNode } from "react";
import * as F from "../engine/career/fmCareer";
import ChemScreen from "./career/chem/ChemScreen";
import BaseScreen from "./career/base/BaseScreen";
import BoardFinancePanel from "./career/BoardFinancePanel";
import DemoRoomPanel from "./career/DemoRoomPanel";
import FmAdvanceStrip, { DayNow, WeekRuler } from "./career/FmAdvanceStrip";
import FmCalendarScreen from "./career/FmCalendarScreen";
import FmDecisionFocus from "./career/FmDecisionFocus";
import FmInboxScreen from "./career/FmInboxScreen";
import Assembly from "./career/assembly/Assembly";
import { LineShortcut } from "./career/deal/LineShortcut";
import FmOverviewScreen from "./career/FmOverviewScreen";
import FmPreMatchScreen from "./career/FmPreMatchScreen";
import FmResultScreen from "./career/FmResultScreen";
import FmTournamentScreen from "./career/FmTournamentScreen";
import Arrival from "./career/arrival/Arrival";
import Campaign from "./career/campaign/Campaign";
import Fired from "./career/job/Fired";
import { arrivalStep, atStop, BASE_SUB, CALLS_SUB, CHEM_SUB, cupStepOf, fmHref, itemMissing, jobStepOf, parseFmHash, PHONE, ROLES_SUB, SAVES, stopHref } from "./career/fmRoutes";
import type { PageId } from "./career/fmRoutes";
import CareerView from "./career/CareerView";
import { PAGE_NAME, pageName } from "./career/pageName";
import SavesScreen from "./career/saves/SavesScreen";
import { useCupBreak } from "./account/cupBreak";
import CupBreakDialog from "./account/CupBreakDialog";
import { OfferPlate } from "./account/OfferCard";
import type { CareerDesk } from "./career/careerDesk";
import type { ManagerSave, SaveStatus } from "./career/managerSave";
import FmVetoStage from "./career/FmVetoStage";
import MatchDialog from "./career/MatchDialog";
import type { MatchAsk } from "./career/MatchDialog";
import { useAdvanceController } from "./career/useAdvanceController";
import type { Advance } from "./career/useAdvanceController";
import MarketPanel from "./career/MarketPanel";
import ClubPicker from "./career/pick/ClubPicker";
import { fmWeek, moneyK } from "./career/fmWeek";
import type { FmWeek } from "./career/fmWeek";
import CallsScreen from "./career/calls/CallsScreen";
import RolesScreen from "./career/calls/RolesScreen";
import PlaysScreen from "./career/plays/PlaysScreen";
import HltvPortalPanel from "./HltvPortalPanel";
import NumberShift from "./motion/NumberShift";
import { front, useOver, watchSpot } from "./motion/over";
import Peek from "./motion/Peek";
import { go, raise } from "./motion/screen";
import { readOwnVeto } from "./viewPrefs";
import WayBack from "./motion/WayBack";
import { Logo } from "./PlayerJerseyPortrait";
import { fmWorld } from "./portal/worlds";
import type { PortalWorld } from "./portal/worlds";
import AcademyScreen from "./career/academy/AcademyScreen";
import RosterScreen from "./RosterScreen";
import { StartGuide } from "./career/start/StartCard";
/** O celular e as falas dele baixam depois da tela. */
const Scrims = lazy(() => import("./career/scrim/Scrims"));
const ClubLook = lazy(() => import("./career/club/ClubLook"));
const HistoryScreen = lazy(() => import("./career/history/HistoryScreen"));
const PhoneRise = lazy(() => import("./phone/PhoneRise"));
type Props = {
  /** Todas as carreiras do aparelho, e a troca de uma para outra. */
  desk: CareerDesk;
  s: F.FmCareerState | null;
  set: (n: F.FmCareerState) => void;
  tab: string;
  hash: string;
  /** Gravação única do Manager: o avanço espera por ela a cada dia. */
  save: ManagerSave;
  saveStatus: SaveStatus;
  /** Arena, tema e áudio da raiz: no Manager, vão para o rodapé da sidebar. */
  controls?: ReactNode;
  /** Pílula do perfil da raiz. */
  profile?: ReactNode;
  /** Porta da conta. */
  account?: ReactNode;
};
export default function Manager(props: Props) {
  const { desk, s, tab, hash } = props,
    // Tudo que a pessoa faz na carreira passa por aqui: é assim que a história das primeiras semanas sabe que o capítulo fechou.
    set = (n: F.FmCareerState) => props.set(F.syncStart(n));
  if (tab === "saves") return <SavesScreen desk={desk} s={s} />;
  if (!s || ["novo", "brasil"].includes(tab))
    return <ClubPicker key={tab} desk={desk} s={s} brazil={tab === "brasil"} hash={hash} />;
  // Sem clube, só há uma coisa a fazer: ver o que acabou e escolher o próximo.
  if (s.fired) return <Fired s={s} fired={s.fired} set={set} {...jobStepOf(hash)} />;
  // Carreira nova passa pela análise do elenco antes da Visão Geral. Depois, só por este endereço.
  const { page, view } = parseFmHash(hash),
    step = F.isBuilding(s) ? null : arrivalStep(hash) ?? (page === "hub" && !view && F.firstDayWaits(s) ? "clube" : null);
  if (step) return <Arrival s={s} set={set} step={step} />;
  // Campeonato que acabou abre o próprio balanço antes da Visão Geral, uma vez. Depois, pela página do torneio.
  const waits = page === "hub" && !view ? F.cupWaits(s) : null,
    cup = cupStepOf(hash) ?? (waits ? { id: waits, step: "campanha" as const } : null);
  if (cup && F.cupRunOf(s, cup.id)?.done && F.getCompetitionView(s, cup.id)?.hasBracket) return <Campaign s={s} set={set} {...cup} />;
  return <FmShell {...props} s={s} set={set} />;
}

/** Destinos do menu, por assunto. O primeiro grupo é a semana e dispensa título. Mudou a ordem? Mude também em `motion/order.ts`. */
type NavItem = { id: PageId; icon: string; href?: string };
const NAV: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { id: "hub", icon: "Início" },
      { id: "inbox", icon: "Envelope" },
      { id: "calendario", icon: "Calendário" },
    ],
  },
  {
    title: tk("fm.nav.team"),
    items: [
      { id: "elenco", icon: "Equipe" },
      { id: "tatica", icon: "Tática" },
      { id: "treinos", icon: "Relato" },
      { id: "sala", icon: "Filme" },
      { id: "vestiario", icon: "Camisa" },
      { id: "staff", icon: "Folha" },
      { id: "academy", icon: "Broto" },
    ],
  },
  {
    title: tk("fm.nav.club"),
    items: [
      { id: "mercado", icon: "Mercado" },
      { id: "olheiros", icon: "Olheiro" },
      { id: "diretoria", icon: "Caixa" },
      { id: "clube", icon: "Escudo" },
      { id: "historia", icon: "Livro" },
    ],
  },
  {
    title: tk("fm.nav.world"),
    items: [{ id: "hltv", icon: "MAJOR", href: "draft5/noticias" }],
  },
];

function FmShell({
  s,
  set,
  hash,
  save,
  saveStatus,
  controls,
  profile,
  account,
}: Props & { s: F.FmCareerState }) {
  const { t } = useI18n();
  const world = fmWorld(s, set),
    w = useMemo(() => fmWeek(s), [s]),
    drawer = useRef<HTMLDialogElement>(null),
    work = useRef<HTMLElement>(null),
    [ask, askMatch] = useState<MatchAsk | null>(null),
    // Veto aberto, e o que vem depois dele: a partida, a simulação ou nada, se foi feito antes do dia.
    [veto, openVeto] = useState<{ next: MatchAsk | null } | null>(null),
    [announce, say] = useState("");
  const onAsk = (kind: MatchAsk) => {
    if (kind === "REST") return askMatch(kind);
    if (!s.veto.completed && !s.liveMatch && readOwnVeto()) return raise(".fm-vetoshow", () => openVeto({ next: kind }));
    // Sem veto à mão, o assistente fecha os mapas, seguindo o plano da semana, e ninguém espera.
    const ready = s.liveMatch ? s : F.completeFmVeto(s);
    if (kind === "DELEGATE") {
      if (ready !== s) set(ready);
      return askMatch(kind);
    }
    const next = F.playCurrentFixture(ready, w.context.fixture?.key ?? "");
    if (next.liveMatch) return go("#carreira/partida", () => set(next));
    // Algo entrou na frente do jogo, como uma vaga no quinteto: a pessoa vai para onde isso se resolve.
    const [stop] = F.getAdvanceStops(s);
    if (stop && stop.kind !== "FIXTURE") go(stopHref(s, stop));
  };
  const adv = useAdvanceController(save, s, hash, saveStatus, () => onAsk("PLAY")),
    route = parseFmHash(hash),
    { page, view, sub, item } = route,
    // O dia de treino tem endereço próprio, e a semana mora em Tática e treino.
    home = page === "staff" && sub ? "tatica" : page,
    stops = F.getAdvanceStops(s),
    here = stops.find((x) => x.kind !== "FIXTURE" && x.kind !== "LIVE" && atStop(s, x, hash)),
    // Carta e proposta se resolvem no leitor da caixa; o resto ganha o quadro no alto da tela.
    decision = page !== "inbox" && page !== "hub" && (
      <FmDecisionFocus
        key={hash}
        s={s}
        set={set}
        stops={stops}
        stop={here}
        halted={adv.view.halt === "STOP" && here === stops[0]}
      />
    );
  // Entre um campeonato grátis e o outro. O balanço e o resultado que ainda não foram lidos vêm antes; partida, veto e avanço não são
  // interrompidos.
  const cup = useCupBreak(s),
    offering = !!cup.now && !ask && !veto && !s.liveMatch && !adv.view.running && !(view && F.cupWaits(s));
  // Escolheu no menu: ele sai antes de o assunto abrir por cima da página.
  useEffect(() => watchSpot(() => drawer.current?.close()), []);
  // Anuncia a virada de semana sem roubar o foco.
  const stamp = `${s.season}-${s.week}`,
    seen = useRef(stamp);
  useEffect(() => {
    if (seen.current !== stamp) {
      seen.current = stamp;
      say(t("career.agoraTemporadaSemana", { season: s.season, week: s.week }));
    }
  }, [stamp, s.season, s.week, t]);
  // A partida acabou e a mesma tela virou o resultado: ele começa pelo alto.
  const lastMatch = s.matchHistory[0]?.id;
  useEffect(() => {
    work.current?.scrollTo(0, 0);
  }, [lastMatch]);
  // Quem respondeu perde o botão que apertou: o foco passa ao assunto da tela.
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        front().querySelector<HTMLElement>("[data-fm-focus]")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [s]);
  // O Mercado lê o circuito inteiro, e a escolha da semana joga cada campeonato aberto. As contas saem nas folgas do navegador,
  // uma por vez e depois que a tela chegou, e quem abre a página já as encontra prontas.
  useEffect(() => {
    if (adv.view.running) return;
    const next = F.nextChoice(s),
      entry = next && F.weekEntry(s, next.week),
      jobs = [() => void F.marketTargets(s), ...(entry?.options ?? []).flatMap(({ event }) => (event && entry ? [() => void F.forecastEvent(s, event, entry)] : []))];
    let idle = 0,
      timer = 0;
    const run = () => {
        jobs.shift()?.();
        if (jobs.length) wait();
      },
      wait = () => {
        if (window.requestIdleCallback) idle = window.requestIdleCallback(run);
        else timer = window.setTimeout(run, 60);
      };
    timer = window.setTimeout(wait, 600);
    return () => {
      window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [s, adv.view.running]);
  const nav = (
    <SideNav
      s={s}
      world={world}
      page={home}
      w={w}
      controls={controls}
      profile={profile}
      account={account}
    />
  );
  return (
    <div className="fm-shell" data-shell-in data-page={view ?? home} data-running={adv.view.running || undefined} onClickCapture={() => void (acted.current = true)}>
      <a
        className="fm-skip"
        href="#fm-work"
        onClick={(e) => {
          e.preventDefault();
          work.current?.focus();
        }}
      >{t("career.irParaOConteudo")}</a>
      <aside className="fm-sidebar" aria-label={t("career.menuDoManager")}>
        {nav}
      </aside>
      <TopBar
        s={s}
        w={w}
        adv={adv}
        brief={page === "hub"}
        onMenu={() => drawer.current?.showModal()}
      />
      <main className="fm-work" id="fm-work" ref={work} tabIndex={-1} data-screen-in>
        <p className="fm-sr" aria-live="polite">
          {announce}
        </p>
        <FmAdvanceStrip s={s} view={adv.view} save={save} status={saveStatus} />
        {itemMissing(s, route) && (
          <p role="status" className="fm-note">
            {t("fm.advance.unavailable")}
          </p>
        )}
        {decision}
        <StartGuide s={s} set={set} hash={hash} />
        {view === "torneio" ? (
          <FmTournamentScreen key={sub} s={s} id={sub} />
        ) : view === "resultado" ? (
          <FmResultScreen s={s} id={sub} />
        ) : view === "pre-jogo" ? (
          <FmPreMatchScreen s={s} set={set} w={w} fixtureKey={sub} onAsk={onAsk} onVeto={() => raise(".fm-vetoshow", () => openVeto({ next: null }))} covered={!!veto} />
        ) : page === "academy" ? (
          <AcademyScreen s={s} set={set} />
        ) : page === "olheiros" ? (
          <ScoutingPanel s={s} set={set} />
        ) : page === "vestiario" ? (
          sub === CHEM_SUB ? <ChemScreen s={s} set={set} /> : <LockerRoomPanel key={sub} s={s} set={set} focusId={sub} />
        ) : page === "staff" && !sub ? (
          <StaffSchedulePanel s={s} set={set} />
        ) : page === "elenco" ? (
          <RosterScreen s={s} set={set} />
        ) : page === "staff" && sub === CALLS_SUB ? (
          <CallsScreen key={item} s={s} set={set} initial={item} />
        ) : page === "staff" && sub === ROLES_SUB ? (
          <RolesScreen key={item} s={s} set={set} initial={item} />
        ) : home === "tatica" ? (
          <PlaysScreen key={sub + "/" + item} s={s} set={set} w={w} initialMap={sub} initialPane={page === "staff" ? sub : item} />
        ) : page === "treinos" ? (
          <Suspense fallback={null}><Scrims key={sub} s={s} set={set} sub={sub} /></Suspense>
        ) : page === "calendario" ? (
          <FmCalendarScreen key={sub} s={s} set={set} focusWeek={Number(sub) || null} />
        ) : page === "diretoria" ? (
          sub === BASE_SUB ? <BaseScreen s={s} set={set} place={item} /> : <BoardFinancePanel s={s} set={set} />
        ) : page === "clube" ? (
          <Suspense fallback={null}><ClubLook key={s.userClubId} s={s} set={set} /></Suspense>
        ) : page === "historia" ? (
          <Suspense fallback={null}><HistoryScreen s={s} /></Suspense>
        ) : page === "sala" ? (
          <DemoRoomPanel s={s} set={set} focusId={sub} />
        ) : page === "mercado" ? (
          <MarketPanel s={s} set={set} focusId={sub} />
        ) : page === "hltv" ? (
          <HltvPortalPanel world={world} base="#carreira/draft5/" section={sub} itemId={item} />
        ) : page === "inbox" ? (
          <FmInboxScreen
            s={s}
            set={set}
            w={w}
            world={world}
            focusId={sub}
            stops={stops}
            halted={adv.view.halt === "STOP"}
          />
        ) : F.isBuilding(s) ? (
          <Assembly s={s} set={set} world={world} shortcut={<LineShortcut s={s} />} />
        ) : (
          <FmOverviewScreen s={s} set={set} w={w} world={world} saved={saveStatus === "SAVED"} />
        )}
      </main>
      <dialog
        ref={drawer}
        className="sheet fm-drawer"
        aria-label={t("career.menuDoManager")}
        onClick={(e) => e.target === drawer.current && drawer.current?.close()}
      >
        <button
          className="fm-drawer-close"
          aria-label={t("career.fecharMenu")}
          onClick={() => drawer.current?.close()}
        >
          <Icon name="Fechar" size={20} />
        </button>
        {nav}
      </dialog>
      <Peek name={(href) => pageName(s, href)} lead={<MainButton adv={adv} />}>
        {(href) => <CareerView href={href} s={s} set={set} world={world} stops={stops} halted={adv.view.halt === "STOP"} />}
      </Peek>
      <Suspense fallback={null}>
        <PhoneRise key={s.userClubId} s={s} set={set} busy={offering || !!ask || !!veto || !!s.liveMatch || stops.length > 0 || page === "mercado"} />
      </Suspense>
      {veto && w.opponent && (
        <FmVetoStage
          s={s}
          set={set}
          w={w}
          next={veto.next}
          onReady={(next) => {
            openVeto(null);
            onAsk(next);
          }}
          close={() => openVeto(null)}
        />
      )}
      {offering && <CupBreakDialog key={cup.now!.key} at={cup.now!} club={w.club.name} done={cup.done} />}
      {ask && <MatchDialog key={ask} s={s} save={save} w={w} ask={ask} close={() => {
        askMatch(null);
        if (w.played) work.current?.querySelector<HTMLElement>("[data-fm-focus]")?.focus();
      }} />}
    </div>
  );
}

function SideNav({
  s,
  world,
  page,
  w,
  controls,
  profile,
  account,
}: {
  s: F.FmCareerState;
  world: PortalWorld;
  page: PageId;
  w: FmWeek;
  controls?: ReactNode;
  profile?: ReactNode;
  account?: ReactNode;
}) {
  const { t } = useI18n();
  const navId = useId();
  const c = w.club,
    board = w.board,
    hltvRow = world.ranking.find((r) => r.clubId === c.id),
    unreadPhone =
      (world.life?.immersion.phone.messages.filter((m) => !m.read).length ?? 0) + F.waitingCalls(s).length,
    expiring = c.players.some((p) => !p.loan && p.contractMonths <= 6),
    counts: Partial<
      Record<PageId, { n?: number; label: string; risk?: boolean }>
    > = {
      inbox: {
        n: s.inbox.filter((m) => !m.read).length,
        label: t("career.mensagensNaoLidas"),
      },
      academy: { n: F.academyDesk(s).offers.length, label: t("academy.offers") },
      sala: {
        n: s.comms.filter((x) => x.status === "ABERTA").length,
        label: t("career.comunicacoesAbertas"),
      },
      elenco: expiring
        ? { risk: true, label: t("career.contratoPertoDoFim") }
        : undefined,
      tatica: w.vetoPending
        ? { risk: true, label: t("career.vetoIncompleto") }
        : undefined,
      mercado: board.marketFrozen
        ? { risk: true, label: t("career.mercadoBloqueadoPelaDiretoria") }
        : undefined,
      diretoria: board.ultimatum
        ? {
            risk: true,
            label: t(board.ultimatum.weeksLeft > 1 ? "career.ultimatoSemanas" : "career.ultimatoNestaSemana", { weeksLeft: board.ultimatum.weeksLeft }),
          }
        : undefined,
    };
  return (
    <>
      <details className="fm-brand">
        <summary aria-label={t("career.menuGlobalDoRoadToMajor")}>
          <span className="fm-bars" aria-hidden="true" />
          <b>RTM</b> Manager
        </summary>
        <div className="fm-brand-menu" data-menu>
          <a href="#hub">{t("app.central")}</a>
          <a href="#perfil">{t("career.perfil")}</a>
          {account}
          <a href="#draft5/noticias">{t("app.hltvVivo")}</a>
          <a href="#draft5/hall">{t("app.hallDaFama")}</a>
        </div>
      </details>
      <div className="fm-club" style={{ ["--club" as string]: c.primaryColor, ["--letters" as string]: c.name.length }}>
        <span className="fm-club-mark" aria-hidden="true">
          <Logo id={c.id} clubs={s.clubs} />
        </span>
        <span className="fm-crest" data-travel={`escudo-${c.id}`}>
          <Logo id={c.id} clubs={s.clubs} />
        </span>
        <div>
          <b className="fm-club-name" title={c.name}>
            {c.name}
          </b>
          <small title={t("fm.overview.follows")}>{t("career.vrsHltv", { vrsRank: c.vrsRank, rank: hltvRow?.rank ?? c.vrsRank })}</small>
        </div>
        <dl>
          <div>
            <dt>{t("career.caixa")}</dt>
            <dd
              title={t("career.usMil", { balanceK: formatNumber(Math.round(c.balanceK)) })}
            >
              <NumberShift value={Math.round(c.balanceK)} format={moneyK} memory={`${c.id}:caixa`} place="above" />
            </dd>
          </div>
          <div>
            <dt title={t("career.confiancaDaDiretoria")}>{t("hltv.diretoria")}</dt>
            <dd className={board.confidence < 40 ? "bad" : ""}>
              <NumberShift value={Math.round(board.confidence)} memory={`${c.id}:diretoria`} place="above" />
              <small>/100</small>
            </dd>
          </div>
        </dl>
        <progress
          max={100}
          value={board.confidence}
          aria-label={t("career.confiancaDaDiretoriaDe100", { confidence: board.confidence, riskLabel: td(board.riskLabel) })}
          style={
            board.confidence < 40
              ? { ["--fill" as string]: "var(--red)" }
              : undefined
          }
        />
      </div>
      <div className="fm-saves">
        <a href={SAVES} aria-label={t("saves.menu")} title={t("saves.menu")}><Icon name="NovoSave" size={18} /><span>{t("saves.menu")}</span></a>
        <a href="#carreira/novo" aria-label={t("saves.new")} title={t("saves.new")}><Icon name="Mais" size={18} /></a>
      </div>
      <nav className="fm-nav" aria-label={t("career.secoesDoManager")}>
        {NAV.map((group, g) => (
          <div className="fm-nav-group" key={g} role="group" aria-labelledby={group.title && `${navId}-${g}`}>
            {group.title && <h2 id={`${navId}-${g}`}>{td(group.title)}</h2>}
            {group.items.map((p) => {
              const badge = counts[p.id],
                label = t(PAGE_NAME[p.id]),
                n = badge?.n ?? 0;
              return (
                <a
                  key={p.id}
                  className="fm-nav-link"
                  href={"#carreira/" + (p.href ?? p.id)}
                  aria-current={page === p.id ? "page" : undefined}
                  aria-label={label +
                    (n
                      ? `, ${n} ${badge!.label}`
                      : badge?.risk
                        ? t("career.atencao", { label: td(badge.label) })
                        : "")}
                  title={badge?.risk ? td(badge.label) : undefined}
                >
                  <Icon name={p.icon} size={18} />
                  <span>{label}</span>
                  <Count n={n} />
                  {badge?.risk && (
                    <span className="fm-risk" aria-hidden="true">
                      !
                    </span>
                  )}
                </a>
              );
            })}
            {g === NAV.length - 1 && world.life && (
          <a
            className="fm-nav-link"
            href={PHONE}
            aria-label={t("career.celularDeBastidor", { value: (unreadPhone ? t("career.naoLidas", { unreadPhone }) : "") })}
          >
            <Icon name="Celular" size={18} />
            <span>{t("career.celularDeBastidor2")}</span>
            <Count n={unreadPhone} />
          </a>
        )}
          </div>
        ))}
      </nav>
      <div className="fm-tools">
        <OfferPlate s={s} />
        {(controls || profile) && (
          <div className="fm-tool-row">
            {controls}
            {profile}
          </div>
        )}
      </div>
    </>
  );
}

function TopBar({
  s,
  w,
  adv,
  brief,
  onMenu,
}: {
  s: F.FmCareerState;
  w: FmWeek;
  adv: Advance;
  /** Visão Geral e pré-jogo já trazem o confronto no corpo da tela. */
  brief: boolean;
  onMenu: () => void;
}) {
  const { t } = useI18n(),
    { fixture, phase } = w.context,
    // No dia do jogo o comando ao lado já leva ao confronto: a casa dele na régua só informa.
    led = ["PREVIEW", "PLAY", "LIVE"].includes(adv.command("").kind);
  return (
    <div className="fm-topbar" role="banner" aria-label={t("career.barraDaSemana")}>
      <button className="fm-menu" aria-label={t("career.abrirMenu")} onClick={onMenu}>
        <Icon name="Menu" size={22} />
      </button>
      <WayBack name={(href) => pageName(s, href)} />
      <DayNow s={s} view={adv.view} event={w.tournament?.name ?? t(phase === "PAUSE" ? "career.pausaNoCircuito" : "fm.overview.noFixture")}>
        <span className="fm-compact-crest" aria-hidden="true">
          <Logo id={w.club.id} clubs={s.clubs} />
        </span>
      </DayNow>
      <WeekRuler s={s} match={brief || led || !fixture ? undefined : fmHref("pre-jogo", fixture.key)} />
      <MainButton adv={adv} />
    </div>
  );
}

/** Quantos esperam. Chegou mais um: o número bate de leve. */
function Count({ n }: { n: number }) {
  const [was, keep] = useState({ n, up: false });
  if (was.n !== n) keep({ n, up: n > was.n });
  return n > 0 && <span key={n} className="fm-count" data-up={was.up || undefined}>{n}</span>;
}

/** O comando da semana. Mora na barra e, com um assunto aberto por cima da página, continua no mesmo lugar. */
function MainButton({ adv }: { adv: Advance }) {
  const command = adv.command(useOver());
  return (
    <button
      className="fm-continue"
      data-command={command.kind}
      title={command.sub}
      // Os escudos do jogo da semana vão com a pessoa até o pré-jogo.
      data-travels="jogo"
      // O segundo clique do mesmo gesto e a tecla presa não valem na tela de chegada.
      onClick={(e) => e.detail < 2 && adv.run()}
      onKeyDown={(e) => e.repeat && (e.key === "Enter" || e.key === " ") && e.preventDefault()}
    >
      <span>
        {command.verb}
        <span className="fm-subtitle">{command.sub}</span>
      </span>
      <span aria-hidden="true">
        <Icon name={command.kind === "PAUSE" ? "Pausar" : "Avançar"} size={24} />
      </span>
    </button>
  );
}
