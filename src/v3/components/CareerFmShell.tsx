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
  const br = tab === "brasil",
    [tier, T] = useState(""),
    [region, R] = useState("");
  function start(id: string, customClub?: F.CustomClubInput) {
    if (s && !confirm("Substituir a carreira atual?")) return;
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
        <small>Manager / 2026</small>
        <h1>Escolha seu clube</h1>
        <a className="action" href={br ? "#carreira/novo" : "#carreira/brasil"}>
          {br ? "Voltar ao circuito global" : "Jornada Brasil → Major"}
        </a>
        <p>
          GC Série A / Dust2 Brasil → CCT SA → CBCS → ECL SA → RMR Américas →
          IEM Rio → Major
        </p>
      </div>
      <div className="flex">
        {["", "1", "2", "3"]
          .filter((t) => !br || t !== "1")
          .map((t) => (
            <button
              key={t}
              className={t === tier ? "on" : ""}
              onClick={() => T(t)}
            >
              {t ? "Tier " + t : "Todos"}
            </button>
          ))}
        {!br && (
          <select aria-label="Região" onChange={(e) => R(e.target.value)}>
            <option value="">Todas as regiões</option>
            {regions.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        )}
        {s && <a href="#carreira/hub">Continuar save</a>}
      </div>
      <details>
        <summary>Criar org própria</summary>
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
          <input required name="org" placeholder="Organização BR" />
          <input required name="tag" maxLength={5} placeholder="TAG" />
          <input type="color" name="color" />
          <button>Criar org</button>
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
            <small>
              #{c.vrsRank} VRS / T{c.tier} / {c.region} / ${c.balanceK}k
            </small>
            <strong>
              <Logo id={c.id} />
              {c.name}
            </strong>
            {c.boardExpectation}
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
  { id: "hub", label: "Caixa de Entrada", icon: "Envelope" },
  { id: "elenco", label: "Elenco", icon: "Equipe" },
  { id: "tatica", label: "Tática & Map Pool", icon: "Tática" },
  { id: "calendario", label: "Calendário", icon: "Calendário" },
  {
    id: "hltv",
    label: "HLTV & Torneios",
    icon: "MAJOR",
    href: "hltv/noticias",
  },
  { id: "olheiros", label: "Olheiros", icon: "Olheiro" },
  { id: "vestiario", label: "Vestiário", icon: "Equipe" },
  { id: "staff", label: "Comissão e agenda", icon: "Calendário" },
  { id: "mercado", label: "Mercado", icon: "Olheiro" },
  { id: "sala", label: "Sala de Demo", icon: "Filme" },
  { id: "diretoria", label: "Diretoria & Finanças", icon: "Caixa" },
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
        `O veto ainda não terminou. A partida usará ${mapName(w.mapId)}, o mapa previsto. Jogar assim?`,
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
              `O assistente joga contra ${w.opponent!.tag} e a carreira passa à ${w.nextLabel.toLowerCase()}.`,
            )
          )
            set(F.advanceCareerWeek(s));
        })
      : null;
  switch (w.action) {
    case "RETOMAR":
      return {
        title: "Dia de jogo",
        subtitle: "Retomar partida",
        run: resume,
        delegate: null,
      };
    case "RESULTADO":
      return {
        title: "Dia de jogo",
        subtitle: "Ver resultado",
        run: resume,
        delegate: null,
      };
    case "JOGAR":
      return {
        title: "Dia de jogo",
        subtitle: "Jogar Partida 3D",
        run: play,
        delegate,
      };
    default:
      return {
        title: "Avançar",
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
      say(`Agora: temporada ${s.season}, semana ${s.week}.`);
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
      >
        Ir para o conteúdo
      </a>
      <aside className="fm-sidebar" aria-label="Menu do Manager">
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
        aria-label="Menu do Manager"
        onClick={(e) => e.target === drawer.current && drawer.current?.close()}
      >
        <button
          className="fm-drawer-close"
          aria-label="Fechar menu"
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
          aria-label="Celular de bastidor"
          onClose={() => openPhone(false)}
        >
          <div className="row">
            <h2>Celular de bastidor</h2>
            <button onClick={() => phone.current?.close()}>Fechar</button>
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
        label: "mensagens não lidas",
      },
      hltv: {
        n: s.hltv.interviews.filter((i) => i.status === "ABERTA").length,
        label: "entrevistas abertas",
      },
      sala: {
        n: s.comms.filter((x) => x.status === "ABERTA").length,
        label: "comunicações abertas",
      },
      elenco: expiring
        ? { risk: true, label: "contrato perto do fim" }
        : undefined,
      tatica: w.vetoPending
        ? { risk: true, label: "veto incompleto" }
        : undefined,
      mercado: board.marketFrozen
        ? { risk: true, label: "mercado bloqueado pela diretoria" }
        : undefined,
      diretoria: board.ultimatum
        ? {
            risk: true,
            label: `ultimato: ${board.ultimatum.weeksLeft} semanas`,
          }
        : undefined,
    };
  return (
    <>
      <details className="fm-brand">
        <summary aria-label="Menu global do Road to Major">
          <span className="fm-bars" aria-hidden="true" />
          <b>RTM</b> Manager
        </summary>
        <div className="fm-brand-menu">
          <a href="#hub">Central</a>
          <a href="#perfil">Perfil</a>
          <a href="#hltv/noticias">HLTV Vivo</a>
          <a href="#hltv/hall">Hall da Fama</a>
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
          <small title="O ranking da HLTV no portal acompanha o VRS da carreira.">
            VRS #{c.vrsRank} · HLTV #{hltvRow?.rank ?? c.vrsRank}
          </small>
        </div>
        <dl>
          <div>
            <dt>Caixa</dt>
            <dd
              title={`US$ ${Math.round(c.balanceK).toLocaleString("pt-BR")} mil`}
            >
              {moneyK(c.balanceK)}
            </dd>
          </div>
          <div>
            <dt>Confiança da diretoria</dt>
            <dd className={board.confidence < 40 ? "bad" : ""}>
              {Math.round(board.confidence)}
              <small>/100</small>
            </dd>
          </div>
        </dl>
        <progress
          max={100}
          value={board.confidence}
          aria-label={`Confiança da diretoria: ${board.confidence} de 100, ${board.riskLabel}`}
          style={
            board.confidence < 40
              ? { ["--fill" as string]: "var(--red)" }
              : undefined
          }
        />
      </div>
      <nav className="fm-nav" aria-label="Seções do Manager">
        {PAGES.map((p) => {
          const badge = counts[p.id],
            n = badge?.n ?? 0;
          return (
            <a
              key={p.id}
              className="fm-nav-link"
              href={"#carreira/" + ("href" in p ? p.href : p.id)}
              aria-current={page === p.id ? "page" : undefined}
              aria-label={
                p.label +
                (n
                  ? `, ${n} ${badge!.label}`
                  : badge?.risk
                    ? `, atenção: ${badge.label}`
                    : "")
              }
              title={badge?.risk ? badge.label : undefined}
            >
              <Icon name={p.icon} size={18} />
              <span>{p.label}</span>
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
            aria-label={
              "Celular de Bastidor" +
              (unreadPhone ? `, ${unreadPhone} não lidas` : "")
            }
          >
            <Icon name="Celular" size={18} />
            <span>Celular de Bastidor</span>
            {unreadPhone > 0 && <span className="fm-count">{unreadPhone}</span>}
          </button>
        )}
        <a className="fm-nav-link" href="#carreira/novo">
          <Icon name="NovoSave" size={18} />
          <span>Novo Save</span>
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
  const c = w.club,
    o = w.opponent,
    result = w.lastThisWeek;
  return (
    <div className="fm-topbar" role="banner" aria-label="Barra da semana">
      <button className="fm-menu" aria-label="Abrir menu" onClick={onMenu}>
        <Icon name="Menu" size={22} />
      </button>
      <div className="fm-when">
        <span className="fm-compact-crest" aria-hidden="true">
          <Logo id={c.id} clubs={s.clubs} />
        </span>
        <small>
          <span className="fm-wide">
            Temp. {s.season} • Sem. {s.week}/{SEASON_CALENDAR.length}
          </span>
          <span className="fm-narrow">
            T{s.season} · S{String(s.week).padStart(2, "0")}/
            {SEASON_CALENDAR.length}
          </span>
        </small>
        <b>{w.tournament?.name ?? "Pausa no circuito"}</b>
      </div>
      {/* Na Caixa de Entrada a faixa da partida já traz confronto e comando. */}
      {page !== "hub" && (
        <>
          <details className="fm-fixture">
            <summary aria-label="Detalhes do confronto">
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
                  <span>
                    {c.tag} vs {o.tag} · {mapCode(w.mapId)}
                    {w.chance !== null && ` · ${w.chance}%`}
                  </span>
                  <Logo id={o.id} clubs={s.clubs} />
                </>
              ) : (
                <span>Sem partida</span>
              )}
            </summary>
            <div className="fm-fixture-card">
              {o ? (
                <>
                  <strong>
                    {c.name} vs {o.name}
                  </strong>
                  <p>
                    {w.venue ? `${w.venue.arena} · ${w.venue.city}` : ""} ·{" "}
                    {s.veto.format}
                    <br />
                    {mapName(w.mapId)}{" "}
                    {w.mapConfirmed ? "(confirmado)" : "(previsto)"}
                  </p>
                  {w.chance !== null && (
                    <p>
                      Estimativa do assistente: <b>{w.chance}%</b>
                      {w.crowd && (
                        <> · Pick’Em do público: {w.crowd.userPct}% em você</>
                      )}
                    </p>
                  )}
                  <div className="flex">
                    <a href="#carreira/tatica">Preparar veto e prancheta</a>
                    <a href="#carreira/elenco">Quinteto</a>
                    {cmd.delegate && (
                      <button onClick={cmd.delegate}>
                        Delegar ao assistente
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <p>
                  Semana sem confronto.{" "}
                  <a href="#carreira/calendario">Ver agenda</a>
                </p>
              )}
            </div>
          </details>
          <dl className="fm-quick">
            <div>
              <dt>Moral</dt>
              <dd className={w.morale < 45 ? "bad" : ""}>
                {Math.round(w.morale)}
              </dd>
            </div>
            <div>
              <dt>Química</dt>
              <dd>{Math.round(s.chemistry)}</dd>
            </div>
          </dl>
          <button className="fm-continue" onClick={cmd.run}>
            <span>
              {cmd.title}
              <span className="fm-subtitle">{cmd.subtitle}</span>
            </span>
            <Icon name="Avançar" size={24} />
          </button>
        </>
      )}
    </div>
  );
}
