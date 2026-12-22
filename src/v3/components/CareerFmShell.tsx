import { useI18n, t, td, tk, formatNumber } from "../i18n";
import { ScoutingPanel, LockerRoomPanel } from "./career/Depth";
import StaffSchedulePanel from "./career/StaffSchedulePanel";
import { Press } from "./career/Pressure";
import { Icon } from "./CsIcons";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import * as F from "../engine/career/fmCareer";
import { REAL_CLUBS } from "../data/realTeams";
import { SEASON_CALENDAR } from "../data/tournaments";
import { PhonePanel } from "./BackstageOverlays";
import BoardFinancePanel from "./career/BoardFinancePanel";
import DemoRoomPanel from "./career/DemoRoomPanel";
import FmCalendarScreen from "./career/FmCalendarScreen";
import FmInboxScreen from "./career/FmInboxScreen";
import FmTacticsScreen from "./career/FmTacticsScreen";
import MarketPanel from "./career/MarketPanel";
import { fmWeek, mapCode, mapName, moneyK } from "./career/fmWeek";
import type { FmWeek } from "./career/fmWeek";
import HltvPortalPanel from "./HltvPortalPanel";
import { Logo } from "./PlayerJerseyPortrait";
import { fmWorld } from "./portal/worlds";
import type { PortalWorld } from "./portal/worlds";
import RosterScreen from "./RosterScreen";
const regions = ["BR/SA", "EU", "CIS", "NA", "ASIA"] as const;
type Props = {
  s: F.FmCareerState | null;
  set: (n: F.FmCareerState) => void;
  tab: string;
  /** Seção do portal: #carreira/hltv/<sub>, ou o id da subrota. */
  sub: string;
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
      }),
    );
    location.hash = "carreira/hub";
  }
  return (
    <main className="selection">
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
            <small>{t("career.vrsTK", { vrsRank: c.vrsRank, tier: c.tier, region: c.region, balanceK: c.balanceK })}</small>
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

/** Destinos do menu, em ordem. "hub" e "inbox" abrem a mesma caixa; "demo" é o endereço antigo da sala. */
const PAGES = [
  { id: "hub", label: tk("career.caixaDeEntrada"), icon: "Envelope" },
  { id: "elenco", label: tk("career.elenco"), icon: "Equipe" },
  { id: "tatica", label: tk("career.taticaMapPool"), icon: "Tática" },
  { id: "calendario", label: tk("career.calendario"), icon: "Calendário" },
  {
    id: "hltv",
    label: tk("career.hltvTorneios"),
    icon: "MAJOR",
    href: "hltv/noticias",
  },
  { id: "olheiros", label: tk("career.olheiros"), icon: "Olheiro" },
  { id: "vestiario", label: tk("career.vestiario"), icon: "Equipe" },
  { id: "staff", label: tk("career.comissaoEAgenda"), icon: "Calendário" },
  { id: "mercado", label: tk("career.mercado"), icon: "Olheiro" },
  { id: "sala", label: tk("career.salaDeDemo"), icon: "Filme" },
  { id: "diretoria", label: tk("career.diretoriaFinancas"), icon: "Caixa" },
] as const;
type PageId = (typeof PAGES)[number]["id"];
const ALIAS: Record<string, PageId> = { "": "hub", inbox: "hub", demo: "sala" };
const pageOf = (tab: string): PageId =>
  ALIAS[tab] ?? PAGES.find((p) => p.id === tab)?.id ?? "hub";

type Live = { s: F.FmCareerState; set: Props["set"] };

/** Um único comando de continuidade: barra, início e confronto chamam o mesmo. */
export type WeekCommand = {
  title: string;
  subtitle: string;
  run: () => void;
  delegate: (() => void) | null;
};
function useWeekCommand({ s, set }: Live, w: FmWeek): WeekCommand {
  const busy = useRef(false);
  const guard = (fn: () => void) => () => {
    if (busy.current) return;
    busy.current = true;
    try {
      fn();
    } finally {
      // Libera no próximo quadro: dois cliques seguidos não avançam duas semanas.
      requestAnimationFrame(() => (busy.current = false));
    }
  };
  const advance = guard(() => set(F.advanceCareerWeek(s)));
  const play = guard(() => {
    if (
      w.vetoPending &&
      !confirm(
        t("career.oVetoAindaNaoTerminouA", { mapId: mapName(w.mapId) }),
      )
    )
      return;
    const next = F.startFmCareerMatch(s);
    if (!next.liveMatch) return;
    set(next);
    location.hash = "carreira/partida";
  });
  const resume = () => (location.hash = "carreira/partida");
  const delegate =
    w.action === "JOGAR" && w.opponent
      ? guard(() => {
          if (
            confirm(
              t("career.oAssistenteJogaContraEA", { tag: w.opponent!.tag, nextLabel: w.nextLabel }),
            )
          )
            set(F.advanceCareerWeek(s));
        })
      : null;
  switch (w.action) {
    case "RETOMAR":
      return {
        title: t("career.diaDeJogo"),
        subtitle: t("career.retomarPartida"),
        run: resume,
        delegate: null,
      };
    case "RESULTADO":
      return {
        title: t("career.diaDeJogo"),
        subtitle: t("career.verResultado"),
        run: resume,
        delegate: null,
      };
    case "JOGAR":
      return {
        title: t("career.diaDeJogo"),
        subtitle: t("career.jogarPartida3d"),
        run: play,
        delegate,
      };
    default:
      return {
        title: t("career.avancar"),
        subtitle: w.nextLabel,
        run: advance,
        delegate: null,
      };
  }
}

function FmShell({
  s,
  set,
  tab,
  sub,
  controls,
  profile,
}: Props & { s: F.FmCareerState }) {
  const { t } = useI18n();
  const page = pageOf(tab),
    world = fmWorld(s, set),
    w = fmWeek(s),
    cmd = useWeekCommand({ s, set }, w),
    drawer = useRef<HTMLDialogElement>(null),
    phone = useRef<HTMLDialogElement>(null),
    work = useRef<HTMLElement>(null),
    [phoneOpen, openPhone] = useState(false),
    [announce, say] = useState("");
  // A rolagem é do painel central: o window.scrollTo da raiz não move .fm-work.
  useEffect(() => {
    work.current?.scrollTo(0, 0);
    drawer.current?.close();
  }, [tab, sub]);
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
  }, [stamp, s.season, s.week]);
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
    <div className="fm-shell" data-page={page}>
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
        cmd={cmd}
        page={page}
        onMenu={() => drawer.current?.showModal()}
      />
      <main className="fm-work" id="fm-work" ref={work} tabIndex={-1}>
        <p className="fm-sr" aria-live="polite">
          {announce}
        </p>
        {page === "diretoria" && <Press s={s} set={set} />}
        {page === "olheiros" ? (
          <ScoutingPanel s={s} set={set} />
        ) : page === "vestiario" ? (
          <LockerRoomPanel s={s} set={set} />
        ) : page === "staff" ? (
          <StaffSchedulePanel s={s} set={set} />
        ) : page === "elenco" ? (
          <RosterScreen s={s} set={set} focusId={sub} />
        ) : page === "tatica" ? (
          <FmTacticsScreen s={s} set={set} w={w} initialMap={sub} />
        ) : page === "calendario" ? (
          <FmCalendarScreen s={s} focusWeek={Number(sub) || null} />
        ) : page === "diretoria" ? (
          <BoardFinancePanel s={s} />
        ) : page === "sala" ? (
          <DemoRoomPanel s={s} set={set} />
        ) : page === "mercado" ? (
          <MarketPanel s={s} set={set} />
        ) : page === "hltv" ? (
          <HltvPortalPanel world={world} base="#carreira/hltv/" section={sub} />
        ) : (
          <FmInboxScreen
            key={tab === "inbox" ? sub : "hub"}
            s={s}
            set={set}
            w={w}
            cmd={cmd}
            world={world}
            focusId={tab === "inbox" ? sub : ""}
            onPhone={() => openPhone(true)}
          />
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
  const c = w.club,
    board = w.board,
    hltvRow = world.ranking.find((r) => r.clubId === c.id),
    unreadPhone =
      world.life?.immersion.phone.messages.filter((m) => !m.read).length ?? 0,
    expiring = c.players.some((p) => !p.loan && p.contractMonths <= 6),
    counts: Partial<
      Record<PageId, { n?: number; label: string; risk?: boolean }>
    > = {
      hub: {
        n: s.inbox.filter((m) => !m.read).length,
        label: t("career.mensagensNaoLidas"),
      },
      hltv: {
        n: s.hltv.interviews.filter((i) => i.status === "ABERTA").length,
        label: t("career.entrevistasAbertas"),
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
        </div>
      </details>
      <div className="fm-club" style={{ ["--club" as string]: c.primaryColor }}>
        <span className="fm-club-mark" aria-hidden="true">
          <Logo id={c.id} clubs={s.clubs} />
        </span>
        <span className="fm-crest">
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
              {moneyK(c.balanceK)}
            </dd>
          </div>
          <div>
            <dt>{t("career.confiancaDaDiretoria")}</dt>
            <dd className={board.confidence < 40 ? "bad" : ""}>
              {Math.round(board.confidence)}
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
        {PAGES.map((p) => {
          const badge = counts[p.id],
            n = badge?.n ?? 0;
          return (
            <a
              key={p.id}
              className="fm-nav-link"
              href={"#carreira/" + ("href" in p ? p.href : p.id)}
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
      </nav>
      <div className="fm-tools">
        {world.life && (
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
        <a className="fm-nav-link" href="#carreira/novo">
          <Icon name="NovoSave" size={18} />
          <span>{t("career.novoSave")}</span>
        </a>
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
  cmd,
  page,
  onMenu,
}: {
  s: F.FmCareerState;
  w: FmWeek;
  cmd: WeekCommand;
  page: PageId;
  onMenu: () => void;
}) {
  const { t } = useI18n();
  const c = w.club,
    o = w.opponent,
    result = w.lastThisWeek;
  return (
    <div className="fm-topbar" role="banner" aria-label={t("career.barraDaSemana")}>
      <button className="fm-menu" aria-label={t("career.abrirMenu")} onClick={onMenu}>
        <Icon name="Menu" size={22} />
      </button>
      <div className="fm-when">
        <span className="fm-compact-crest" aria-hidden="true">
          <Logo id={c.id} clubs={s.clubs} />
        </span>
        <small>
          <span className="fm-wide">{t("career.tempSem", { season: s.season, week: s.week, count: SEASON_CALENDAR.length })}</span>
          <span className="fm-narrow">
            T{s.season} · S{String(s.week).padStart(2, "0")}/
            {SEASON_CALENDAR.length}
          </span>
        </small>
        <b>{w.tournament?.name ?? t("career.pausaNoCircuito")}</b>
      </div>
      {/* Na Caixa de Entrada a faixa da partida já traz confronto e comando. */}
      {page !== "hub" && (
        <>
          <details className="fm-fixture">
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
            <div className="fm-fixture-card">
              {o ? (
                <>
                  <strong>{t("career.vs2", { name: c.name, name2: o.name })}</strong>
                  <p>
                    {w.venue ? `${td(w.venue.arena)} · ${td(w.venue.city)}` : ""} ·{" "}
                    {s.veto.format}
                    <br />
                    {mapName(w.mapId)}{" "}
                    {w.mapConfirmed ? t("career.confirmado") : t("career.previsto")}
                  </p>
                  {w.chance !== null && (
                    <p>{t("career.estimativaDoAssistente")}{" "}<b>{w.chance}%</b>
                      {w.crowd && (
                        <>{" "}{t("career.pickEmDoPublicoEmVoce", { userPct: w.crowd.userPct })}</>
                      )}
                    </p>
                  )}
                  <div className="flex">
                    <a href="#carreira/tatica">{t("career.prepararVetoEPrancheta")}</a>
                    <a href="#carreira/elenco">{t("career.quinteto")}</a>
                    {cmd.delegate && (
                      <button onClick={cmd.delegate}>{t("career.delegarAoAssistente")}</button>
                    )}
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
          <button className="fm-continue" onClick={cmd.run}>
            <span>
              {td(cmd.title)}
              <span className="fm-subtitle">{td(cmd.subtitle)}</span>
            </span>
            <Icon name="Avançar" size={24} />
          </button>
        </>
      )}
    </div>
  );
}
