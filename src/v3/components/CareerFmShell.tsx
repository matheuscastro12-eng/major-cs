import { useI18n, td, tk, formatNumber } from "../i18n";
import { ScoutingPanel, LockerRoomPanel } from "./career/Depth";
import StaffSchedulePanel from "./career/StaffSchedulePanel";
import { Icon } from "./CsIcons";
import { useEffect, useMemo, useRef, useState, useId } from "react";
import type { ReactNode } from "react";
import * as F from "../engine/career/fmCareer";
import { randomSeed } from "../../engine/rng";
import { REAL_CLUBS } from "../data/realTeams";
import { PhonePanel } from "./BackstageOverlays";
import BoardFinancePanel from "./career/BoardFinancePanel";
import DemoRoomPanel from "./career/DemoRoomPanel";
import FmAdvanceStrip, { WeekRuler } from "./career/FmAdvanceStrip";
import FmCalendarScreen from "./career/FmCalendarScreen";
import FmDecisionFocus from "./career/FmDecisionFocus";
import FmInboxScreen from "./career/FmInboxScreen";
import FmOverviewScreen from "./career/FmOverviewScreen";
import FmPreMatchScreen from "./career/FmPreMatchScreen";
import FmResultScreen from "./career/FmResultScreen";
import FmTacticsScreen from "./career/FmTacticsScreen";
import FmTournamentScreen from "./career/FmTournamentScreen";
import { atStop, fmHref, itemMissing } from "./career/fmRoutes";
import type { PageId } from "./career/fmRoutes";
import { dayStamp } from "./career/fmText";
import type { ManagerSave, SaveStatus } from "./career/managerSave";
import FmVetoStage from "./career/FmVetoStage";
import MatchDialog from "./career/MatchDialog";
import type { MatchAsk } from "./career/MatchDialog";
import { useAdvanceController } from "./career/useAdvanceController";
import type { Advance } from "./career/useAdvanceController";
import MarketPanel from "./career/MarketPanel";
import { fmWeek, mapCode, mapName, moneyK } from "./career/fmWeek";
import type { FmWeek } from "./career/fmWeek";
import HltvPortalPanel from "./HltvPortalPanel";
import NumberShift from "./motion/NumberShift";
import { go } from "./motion/screen";
import { Logo } from "./PlayerJerseyPortrait";
import { fmWorld } from "./portal/worlds";
import type { PortalWorld } from "./portal/worlds";
import RosterScreen from "./RosterScreen";
const regions = ["BR/SA", "EU", "CIS", "NA", "ASIA"] as const;
type Props = {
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
};
function Selection({ s, set, tab }: Props) {
  const { t } = useI18n();
  const br = tab === "brasil",
    [tier, T] = useState(""),
    [region, R] = useState("");
  function start(id: string, customClub?: F.CustomClubInput) {
    if (s && !confirm(t("career.substituirACarreiraAtual"))) return;
    set(
      F.createFmCareer(id, {
        customClub,
        careerMode: br ? "BRASIL_MAJOR" : "GLOBAL",
        matchSalt: String(randomSeed()),
      }),
    );
    location.hash = "carreira/hub";
  }
  return (
    <main className="selection" data-screen-in>
      <div className="banner">
        <small>{t("career.manager2026")}</small>
        <h1>{t("career.escolhaSeuClube")}</h1>
        <a className="action" href={br ? "#carreira/novo" : "#carreira/brasil"}>
          {br ? t("career.voltarAoCircuitoGlobal") : t("career.jornadaBrasilMajor")}
        </a>
        <p>{t("career.gcSerieADust2BrasilCct")}</p>
      </div>
      <div className="flex">
        {["", "1", "2", "3"]
          .filter((n) => !br || n !== "1")
          .map((n) => (
            <button
              key={n}
              className={n === tier ? "on" : ""}
              onClick={() => T(n)}
            >
              {n ? t("career.tier", { value: n }) : t("career.todos")}
            </button>
          ))}
        {!br && (
          <select aria-label={t("career.regiao")} onChange={(e) => R(e.target.value)}>
            <option value="">{t("career.todasAsRegioes")}</option>
            {regions.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        )}
        {s && <a href="#carreira/hub">{t("career.continuarSave")}</a>}
      </div>
      <details>
        <summary>{t("career.criarOrgPropria")}</summary>
        <form
          className="flex"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Object.fromEntries(new FormData(e.currentTarget));
            start("custom", {
              name: String(v.org),
              tag: String(v.tag),
              region: "BR/SA",
              primaryColor: String(v.color),
              secondaryColor: "#12151c",
            });
          }}
        >
          <input required name="org" placeholder={t("career.organizacaoBr")} />
          <input required name="tag" maxLength={5} placeholder="TAG" />
          <input type="color" name="color" />
          <button>{t("career.criarOrg")}</button>
        </form>
      </details>
      <div className="grid">
        {REAL_CLUBS.filter(
          (c) =>
            (!tier || +tier === c.tier) &&
            (br
              ? c.region === "BR/SA" && c.tier > 1
              : !region || region === c.region),
        ).map((c) => (
          <button className="team" key={c.id} onClick={() => start(c.id)}>
            <small>{t("career.vrsTK", { vrsRank: c.vrsRank, tier: c.tier, region: c.region, balanceK: moneyK(c.balanceK) })}</small>
            <strong>
              <Logo id={c.id} />
              {c.name}
            </strong>
            {td(c.boardExpectation)}
            <p>
              {c.players
                .filter((p) => p.isStarter)
                .map((p) => p.nick)
                .join(" · ")}
            </p>
          </button>
        ))}
      </div>
    </main>
  );
}
export default function Manager(props: Props) {
  const { s, tab } = props;
  if (!s || ["novo", "brasil"].includes(tab))
    return <Selection key={tab} {...props} />;
  return <FmShell {...props} s={s} />;
}

/** Destinos do menu, por assunto. O primeiro grupo é a semana e dispensa título. Mudou a ordem? Mude também em `motion/order.ts`. */
type NavItem = { id: PageId; label: string; icon: string; href?: string };
const NAV: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { id: "hub", label: tk("fm.overview.title"), icon: "Início" },
      { id: "inbox", label: tk("career.caixaDeEntrada"), icon: "Envelope" },
      { id: "calendario", label: tk("career.calendario"), icon: "Calendário" },
    ],
  },
  {
    title: tk("fm.nav.team"),
    items: [
      { id: "elenco", label: tk("career.elenco"), icon: "Equipe" },
      { id: "tatica", label: tk("career.taticaMapPool"), icon: "Tática" },
      { id: "sala", label: tk("career.salaDeDemo"), icon: "Filme" },
      { id: "vestiario", label: tk("career.vestiario"), icon: "Camisa" },
      { id: "staff", label: tk("career.comissaoEAgenda"), icon: "Folha" },
    ],
  },
  {
    title: tk("fm.nav.club"),
    items: [
      { id: "mercado", label: tk("career.mercado"), icon: "Mercado" },
      { id: "olheiros", label: tk("career.olheiros"), icon: "Olheiro" },
      { id: "diretoria", label: tk("career.diretoriaFinancas"), icon: "Caixa" },
    ],
  },
  {
    title: tk("fm.nav.world"),
    items: [{ id: "hltv", label: tk("career.hltvTorneios"), icon: "MAJOR", href: "hltv/noticias" }],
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
}: Props & { s: F.FmCareerState }) {
  const { t } = useI18n();
  const world = fmWorld(s, set),
    w = useMemo(() => fmWeek(s), [s]),
    drawer = useRef<HTMLDialogElement>(null),
    phone = useRef<HTMLDialogElement>(null),
    work = useRef<HTMLElement>(null),
    [phoneOpen, openPhone] = useState(false),
    [ask, askMatch] = useState<MatchAsk | null>(null),
    // Veto aberto, e o que vem depois dele: a partida, a simulação ou nada, se foi feito antes do dia.
    [veto, openVeto] = useState<{ next: MatchAsk | null } | null>(null),
    [announce, say] = useState("");
  const onAsk = (kind: MatchAsk) => {
    if (kind === "REST") return askMatch(kind);
    if (!s.veto.completed && !s.liveMatch) return openVeto({ next: kind });
    if (kind === "DELEGATE") return askMatch(kind);
    const next = F.playCurrentFixture(s, w.context.fixture?.key ?? "");
    if (next.liveMatch) go("#carreira/partida", () => set(next));
  };
  const adv = useAdvanceController(save, s, hash, saveStatus, () => onAsk("PLAY")),
    { page, view, sub, item } = adv.route,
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
    ),
    inSheet = page === "elenco" && !!sub;
  useEffect(() => {
    drawer.current?.close();
  }, [hash]);
  useEffect(() => {
    if (phoneOpen) phone.current?.showModal();
  }, [phoneOpen]);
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
  // O resumo dos dias passados fica na tela em que o avanço parou. Mudou de tela, já foi lido.
  const [stoppedAt, stopAt] = useState(hash);
  if (adv.view.running && stoppedAt !== hash) stopAt(hash);
  // Quem respondeu perde o botão que apertou: o foco passa ao assunto da tela.
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body)
        document.querySelector<HTMLElement>("[data-fm-focus]")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [s]);
  const nav = (
    <SideNav
      s={s}
      world={world}
      page={page}
      w={w}
      controls={controls}
      profile={profile}
      onPhone={() => {
        drawer.current?.close();
        openPhone(true);
      }}
    />
  );
  return (
    <div className="fm-shell" data-shell-in data-page={view ?? page} data-running={adv.view.running || undefined} onClickCapture={() => void (acted.current = true)}>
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
        <FmAdvanceStrip s={s} view={adv.view} save={save} status={saveStatus} quiet={(page === "hub" && !view) || (!adv.view.running && hash !== stoppedAt)} />
        {itemMissing(s, adv.route) && (
          <p role="status" className="fm-note">
            {t("fm.advance.unavailable")}
          </p>
        )}
        {!inSheet && decision}
        {view === "torneio" ? (
          <FmTournamentScreen key={sub} s={s} id={sub} />
        ) : view === "resultado" ? (
          <FmResultScreen s={s} id={sub} />
        ) : view === "pre-jogo" ? (
          <FmPreMatchScreen s={s} set={set} w={w} fixtureKey={sub} onAsk={onAsk} onVeto={() => openVeto({ next: null })} covered={!!veto} />
        ) : page === "olheiros" ? (
          <ScoutingPanel s={s} set={set} />
        ) : page === "vestiario" ? (
          <LockerRoomPanel key={sub} s={s} set={set} focusId={sub} />
        ) : page === "staff" ? (
          <StaffSchedulePanel s={s} set={set} focusBlock={sub === "" ? null : Number(sub)} />
        ) : page === "elenco" ? (
          <RosterScreen s={s} set={set} focusId={sub} notice={inSheet && decision} />
        ) : page === "tatica" ? (
          <FmTacticsScreen key={sub + "/" + item} s={s} set={set} w={w} initialMap={sub} initialPane={item} />
        ) : page === "calendario" ? (
          <FmCalendarScreen key={sub} s={s} focusWeek={Number(sub) || null} />
        ) : page === "diretoria" ? (
          <BoardFinancePanel s={s} />
        ) : page === "sala" ? (
          <DemoRoomPanel s={s} set={set} focusId={sub} />
        ) : page === "mercado" ? (
          <MarketPanel s={s} set={set} focusId={sub} />
        ) : page === "hltv" ? (
          <HltvPortalPanel world={world} base="#carreira/hltv/" section={sub} itemId={item} />
        ) : page === "inbox" ? (
          <FmInboxScreen
            s={s}
            set={set}
            w={w}
            world={world}
            focusId={sub}
            stops={stops}
            halted={adv.view.halt === "STOP"}
            onPhone={() => openPhone(true)}
          />
        ) : (
          <FmOverviewScreen s={s} w={w} world={world} view={adv.view} />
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
      {ask && <MatchDialog key={ask} s={s} save={save} w={w} ask={ask} close={() => {
        askMatch(null);
        if (w.played) work.current?.querySelector<HTMLElement>("[data-fm-focus]")?.focus();
      }} />}
      {phoneOpen && world.life && (
        <dialog
          ref={phone}
          className="sheet"
          aria-label={t("backstage.celularDeBastidor")}
          onClose={() => openPhone(false)}
        >
          <div className="row">
            <h2>{t("backstage.celularDeBastidor")}</h2>
            <button onClick={() => phone.current?.close()}>{t("backstage.fechar")}</button>
          </div>
          <PhonePanel life={world.life} />
        </dialog>
      )}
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
  onPhone,
}: {
  s: F.FmCareerState;
  world: PortalWorld;
  page: PageId;
  w: FmWeek;
  controls?: ReactNode;
  profile?: ReactNode;
  onPhone: () => void;
}) {
  const { t } = useI18n();
  const navId = useId();
  const c = w.club,
    board = w.board,
    hltvRow = world.ranking.find((r) => r.clubId === c.id),
    unreadPhone =
      world.life?.immersion.phone.messages.filter((m) => !m.read).length ?? 0,
    expiring = c.players.some((p) => !p.loan && p.contractMonths <= 6),
    counts: Partial<
      Record<PageId, { n?: number; label: string; risk?: boolean }>
    > = {
      inbox: {
        n: s.inbox.filter((m) => !m.read).length,
        label: t("career.mensagensNaoLidas"),
      },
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
            label: t("career.ultimatoSemanas", { weeksLeft: board.ultimatum.weeksLeft }),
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
        <div className="fm-brand-menu">
          <a href="#hub">{t("app.central")}</a>
          <a href="#perfil">{t("career.perfil")}</a>
          <a href="#hltv/noticias">{t("app.hltvVivo")}</a>
          <a href="#hltv/hall">{t("app.hallDaFama")}</a>
          <a href="#carreira/novo">{t("career.novoSave")}</a>
        </div>
      </details>
      <div className="fm-club" style={{ ["--club" as string]: c.primaryColor }}>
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
          <small title={t("career.oRankingDaHltvNoPortal")}>{t("career.vrsHltv", { vrsRank: c.vrsRank, rank: hltvRow?.rank ?? c.vrsRank })}</small>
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
      <nav className="fm-nav" aria-label={t("career.secoesDoManager")}>
        {NAV.map((group, g) => (
          <div className="fm-nav-group" key={g} role="group" aria-labelledby={group.title && `${navId}-${g}`}>
            {group.title && <h2 id={`${navId}-${g}`}>{td(group.title)}</h2>}
            {group.items.map((p) => {
              const badge = counts[p.id],
                n = badge?.n ?? 0;
              return (
                <a
                  key={p.id}
                  className="fm-nav-link"
                  href={"#carreira/" + (p.href ?? p.id)}
                  aria-current={page === p.id ? "page" : undefined}
                  aria-label={td(p.label) +
                    (n
                      ? `, ${n} ${badge!.label}`
                      : badge?.risk
                        ? t("career.atencao", { label: td(badge.label) })
                        : "")}
                  title={badge?.risk ? td(badge.label) : undefined}
                >
                  <Icon name={p.icon} size={18} />
                  <span>{td(p.label)}</span>
                  {n > 0 && <span className="fm-count">{n}</span>}
                  {badge?.risk && (
                    <span className="fm-risk" aria-hidden="true">
                      !
                    </span>
                  )}
                </a>
              );
            })}
            {g === NAV.length - 1 && world.life && (
          <button
            className="fm-nav-link"
            onClick={onPhone}
            aria-label={t("career.celularDeBastidor", { value: (unreadPhone ? t("career.naoLidas", { unreadPhone }) : "") })}
          >
            <Icon name="Celular" size={18} />
            <span>{t("career.celularDeBastidor2")}</span>
            {unreadPhone > 0 && <span className="fm-count">{unreadPhone}</span>}
          </button>
        )}
          </div>
        ))}
      </nav>
      <div className="fm-tools">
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
  const { t } = useI18n();
  const c = w.club,
    o = w.opponent,
    result = w.lastThisWeek,
    fixture = w.context.fixture,
    { command } = adv,
    card = useRef<HTMLDetailsElement>(null);
  return (
    <div className="fm-topbar" role="banner" aria-label={t("career.barraDaSemana")}>
      <button className="fm-menu" aria-label={t("career.abrirMenu")} onClick={onMenu}>
        <Icon name="Menu" size={22} />
      </button>
      <div className="fm-when">
        <span className="fm-compact-crest" aria-hidden="true">
          <Logo id={c.id} clubs={s.clubs} />
        </span>
        <small>{dayStamp(s)}</small>
        <b>{w.tournament?.name ?? t(w.context.phase === "PAUSE" ? "career.pausaNoCircuito" : "fm.overview.noFixture")}</b>
      </div>
      {adv.view.running || brief ? (
        <WeekRuler s={s} />
      ) : (
          <>
            <details className="fm-fixture" ref={card}>
              <summary aria-label={t("career.detalhesDoConfronto")}>
                {result ? (
                  <>
                    <Logo id={c.id} clubs={s.clubs} />
                    <span>
                      {c.tag}{" "}
                      <b className={result.result === "V" ? "good" : "bad"}>
                        {result.scoreUser}–{result.scoreOpponent}
                      </b>{" "}
                      {result.opponentName}
                    </span>
                  </>
                ) : o ? (
                  <>
                    <Logo id={c.id} clubs={s.clubs} />
                    <span>{t("career.vs", { tag: c.tag, tag2: o.tag, mapId: mapCode(w.mapId), chance: w.chance !== null && ` · ${w.chance}%` })}</span>
                    <Logo id={o.id} clubs={s.clubs} />
                  </>
                ) : (
                  <span>{t("career.semPartida")}</span>
                )}
              </summary>
              <div className="fm-fixture-card" onClick={(e) => (e.target as Element).closest("a") && card.current?.removeAttribute("open")}>
                {o && fixture ? (
                  <>
                    <strong>{t("career.vs2", { name: c.name, name2: o.name })}</strong>
                    <p>
                      {w.venue ? `${td(w.venue.arena)} · ${td(w.venue.city)}` : ""}
                      <br />
                      {mapName(w.mapId)}{" "}
                      {w.mapConfirmed ? t("career.confirmado") : t("career.previsto")}
                    </p>
                    <div className="flex">
                      <a href={fmHref("pre-jogo", fixture.key)}>{t(result ? "fm.overview.report" : "fm.match.preview")}</a>
                      <a href="#carreira/tatica">{t("career.prepararVetoEPrancheta")}</a>
                      <a href="#carreira/elenco">{t("career.quinteto")}</a>
                    </div>
                  </>
                ) : (
                  <p>{t("career.semanaSemConfronto")}{" "}<a href="#carreira/calendario">{t("career.verAgenda")}</a>
                  </p>
                )}
              </div>
            </details>
            <dl className="fm-quick">
              <div>
                <dt>{t("career.moral")}</dt>
                <dd className={w.morale < 45 ? "bad" : ""}>
                  {Math.round(w.morale)}
                </dd>
              </div>
              <div>
                <dt>{t("career.quimica")}</dt>
                <dd>{Math.round(s.chemistry)}</dd>
              </div>
            </dl>
          </>
      )}
      <button
        className="fm-continue"
        data-command={command.kind}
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
    </div>
  );
}
