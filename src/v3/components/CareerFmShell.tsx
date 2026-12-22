import { Icon } from "./CsIcons";
import { useState } from "react";
import * as F from "../engine/career/fmCareer";
import { currentVetoAction } from "../engine/career";
import { REAL_CLUBS } from "../data/realTeams";
import { ACTIVE_DUTY_MAPS, MAP_IDS } from "../data/maps";
import {
  getActiveTournamentForWeek,
  SEASON_CALENDAR,
} from "../data/tournaments";
import { BackstageButton } from "./BackstageOverlays";
import BoardFinancePanel from "./career/BoardFinancePanel";
import DemoRoomPanel from "./career/DemoRoomPanel";
import MarketPanel from "./career/MarketPanel";
import HltvPortalPanel from "./HltvPortalPanel";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import { fmWorld } from "./portal/worlds";
import type { PortalWorld } from "./portal/worlds";
import RosterScreen from "./RosterScreen";
import { Bar, ShellHead, Tabs } from "./ui";
const regions = ["BR/SA", "EU", "CIS", "NA", "ASIA"] as const;
type Props = {
  s: F.FmCareerState | null;
  set: (n: F.FmCareerState) => void;
  tab: string;
  /** Seção do portal: #carreira/hltv/<sub>. */
  sub: string;
};
const mapName = (id: string) =>
  ACTIVE_DUTY_MAPS.find((m) => m.id === id)?.displayName ?? id;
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
  const { s, set, tab, sub } = props;
  if (!s || ["novo", "brasil"].includes(tab))
    return <Selection key={tab} {...props} />;
  const c = F.getUserClub(s),
    world = fmWorld(s, set),
    // "demo" é o endereço antigo da sala.
    page = tab === "demo" ? "sala" : tab,
    items = [
      { id: "hub", label: "Cabine" },
      { id: "elenco", label: "Elenco e química" },
      { id: "diretoria", label: "Diretoria e finanças" },
      {
        id: "sala",
        label: "Sala de demo",
        badge: s.comms.filter((x) => x.status === "ABERTA").length,
      },
      { id: "mercado", label: "Mercado" },
      {
        id: "hltv",
        label: "HLTV",
        badge: s.hltv.interviews.filter((i) => i.status === "ABERTA").length,
      },
      {
        id: "inbox",
        label: "Inbox",
        badge: s.inbox.filter((x) => !x.read).length,
      },
      { id: "novo", label: "Novo save" },
    ];
  return (
    <main className="managerShell">
      <ShellHead
        mark={<Logo id={c.id} clubs={s.clubs} />}
        label={`Manager · Temporada ${s.season}`}
        title={c.name}
        stats={[
          ["Semana", s.week + " / " + SEASON_CALENDAR.length],
          ["VRS", "#" + c.vrsRank],
          ["Caixa", "$" + c.balanceK.toLocaleString("pt-BR") + "k"],
        ]}
      >
        {world.life && <BackstageButton life={world.life} />}
      </ShellHead>
      <Tabs label="Carreira" base="#carreira/" value={page} items={items} />
      {page === "elenco" ? (
        <RosterScreen s={s} set={set} />
      ) : page === "diretoria" ? (
        <BoardFinancePanel s={s} />
      ) : page === "sala" ? (
        <DemoRoomPanel s={s} set={set} />
      ) : page === "mercado" ? (
        <MarketPanel s={s} set={set} />
      ) : page === "hltv" ? (
        <HltvPortalPanel world={world} base="#carreira/hltv/" section={sub} />
      ) : page === "inbox" ? (
        <Inbox s={s} set={set} />
      ) : (
        <Cabin s={s} set={set} world={world} />
      )}
    </main>
  );
}
type Panel = { s: F.FmCareerState; set: Props["set"] };
function Inbox({ s, set }: Panel) {
  if (!s.inbox.length) return <p>Inbox vazia.</p>;
  return s.inbox.map((x) => (
    <section key={x.id}>
      <small>
        {x.senderName} / {x.from} / semana {x.week}
        {!x.read && <span className="badge">Nova</span>}
      </small>
      <h2>{x.subject}</h2>
      <p>{x.body}</p>
      {x.answerSummary && <p className="orange">{x.answerSummary}</p>}
      <div className="flex">
        {!x.answered &&
          x.choices.map((a) => (
            <button
              key={a.id}
              onClick={() => set(F.answerInboxMessage(s, x.id, a.id))}
            >
              {a.label}
            </button>
          ))}
        {!x.read && (
          <button onClick={() => set(F.markInboxRead(s, x.id))}>
            Marcar lida
          </button>
        )}
      </div>
    </section>
  ));
}
function Cabin({ s, set, world }: Panel & { world: PortalWorld }) {
  const [map, M] = useState(MAP_IDS[0]),
    c = F.getUserClub(s),
    o = F.getNextFmOpponent(s),
    v = s.veto,
    t = getActiveTournamentForWeek(s),
    board = F.getBoardReport(s),
    chance = F.estimateFmWinProbability(s),
    crowd = F.getFmMatchPickem(s),
    prep = o && F.getActiveCounter(s, o.id, s.selectedMapId),
    starters = c.players.filter((p) => p.isStarter),
    mean = (of: (p: (typeof starters)[number]) => number) =>
      starters.reduce((sum, p) => sum + of(p), 0) /
      Math.max(1, starters.length),
    morale = mean((p) => p.morale),
    fatigue = mean((p) => p.fatigue),
    played = F.hasPlayedThisWeek(s),
    camp = s.europeBootcamp;
  return (
    <>
      <div className="banner matchDay">
        <small>
          {t?.name ?? "Pausa"} / {F.getCurrentVenueTheme(s).arena}
        </small>
        <h1 className="versus">
          <Logo id={c.id} clubs={s.clubs} /> {c.tag}
          {o && (
            <>
              {" "}
              <span>vs</span> {o.tag} <Logo id={o.id} clubs={s.clubs} />
            </>
          )}
        </h1>
        <p>
          {!o
            ? "Sem partida nesta semana."
            : played
              ? "Partida da semana já jogada."
              : `${mapName(s.selectedMapId)}${chance === null ? "" : ` / chance de ${Math.round(chance * 100)}%`}${crowd ? ` / público: ${crowd.userPct}% em você` : ""}`}
          {prep && !played && ` / contra-tática +${prep.bonusPct}%`}
        </p>
        <div className="flex">
          <button
            className="action"
            disabled={!o || played}
            onClick={() => {
              set(F.startFmCareerMatch(s));
              location.hash = "carreira/partida";
            }}
          >
            {s.liveMatch ? "Retomar partida" : "Jogar partida 3D"}
          </button>
          <button
            disabled={!!s.liveMatch}
            onClick={() => set(F.advanceCareerWeek(s))}
          >
            {s.liveMatch
              ? "Termine a partida para avançar"
              : o && !played
                ? "Avançar semana (o assistente joga)"
                : "Avançar semana"}
          </button>
        </div>
      </div>
      <div className="calendar" aria-label="Calendário da temporada">
        {SEASON_CALENDAR.map((w) => (
          <span
            title={w.label}
            className={s.week === w.week ? "on" : ""}
            key={w.week}
          >
            {w.week}
          </span>
        ))}
      </div>
      {s.brazilMilestones.length > 0 && (
        <ol className="ladder">
          {s.brazilMilestones.map((b) => (
            <li key={b.id} className={b.completed ? "done" : ""}>
              {b.label}
            </li>
          ))}
        </ol>
      )}
      <div className="grid metrics">
        <Bar
          label="Moral dos titulares"
          value={morale}
          tone={morale < 45 ? "bad" : undefined}
        />
        <Bar label="Química" value={s.chemistry} />
        <Bar
          label="Fadiga"
          value={fatigue}
          tone={fatigue > 65 ? "bad" : undefined}
        />
        <Bar
          label={"Diretoria: " + board.riskLabel}
          value={board.confidence}
          tone={board.confidence < 40 ? "bad" : undefined}
        />
      </div>
      <section>
        <h2>
          Quinteto <a href="#carreira/elenco">Ver elenco</a>
        </h2>
        <div className="lineup">
          {starters.map((p) => (
            <div key={p.id}>
              <Portrait nick={p.nick} displayClubId={c.id} showOrgBadge />
              <b>{p.nick}</b>
              <small>
                {p.role} / {p.overall}
              </small>
            </div>
          ))}
        </div>
      </section>
      <div className="split">
        <div>
          <section>
            <h2>
              Veto{" "}
              <small>
                {currentVetoAction(v) ?? v.pickedMaps.map(mapName).join(" / ")}
              </small>
            </h2>
            <div className="flex">
              {(["BO1", "BO3"] as const).map((k) => (
                <button
                  key={k}
                  className={v.format === k ? "on" : ""}
                  aria-pressed={v.format === k}
                  onClick={() => set(F.switchFmVetoFormat(s, k))}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="grid vetoMaps">
              {v.available.map((id) => (
                <button
                  key={id}
                  disabled={v.completed}
                  onClick={() => set(F.stepFmVeto(s, id))}
                >
                  <Icon name={id} size={24} /> {mapName(id)}{" "}
                  <b>{c.mapWinrates[id]}%</b>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2>
              Treino{" "}
              <small>
                {F.canTrainThisWeek(s)
                  ? "1 sessão disponível"
                  : "Feito nesta semana"}
              </small>
            </h2>
            <div className="flex">
              <select
                aria-label="Mapa do treino"
                value={map}
                onChange={(e) => M(e.target.value as typeof map)}
              >
                {MAP_IDS.map((id) => (
                  <option key={id} value={id}>
                    {mapName(id)}
                  </option>
                ))}
              </select>
              {(
                [
                  ["MAPA", "Mapa"],
                  ["UTILITARIO", "Utilitária"],
                  ["RETAKE", "Retake"],
                  ["ANTI_ECO", "Anti-eco"],
                  ["DESCANSO", "Descanso"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  className={s.weeklyPlan.focus === k ? "on" : ""}
                  disabled={!F.canTrainThisWeek(s)}
                  onClick={() => set(F.setWeeklyTraining(s, k, map))}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              disabled={
                camp.activeWeeks > 0 ||
                camp.cooldownWeeks > 0 ||
                c.balanceK < camp.costK
              }
              onClick={() => set(F.startEuropeBootcamp(s))}
            >
              {camp.activeWeeks > 0
                ? `Bootcamp em andamento: ${camp.activeWeeks} sem.`
                : camp.cooldownWeeks > 0
                  ? `Próximo bootcamp em ${camp.cooldownWeeks} sem.`
                  : c.balanceK < camp.costK
                    ? `Bootcamp na Europa: faltam $${Math.ceil(camp.costK - c.balanceK)}k`
                    : `Bootcamp na Europa por $${camp.costK}k`}
            </button>
          </section>
        </div>
        <section>
          <h2>
            Na HLTV <a href="#carreira/hltv/noticias">Abrir portal</a>
          </h2>
          {world.hltv.articles.slice(0, 4).map((a) => (
            <article key={a.id}>
              <small>semana {a.week}</small>
              <b>{a.headline}</b>
            </article>
          ))}
          <h2>Bastidor</h2>
          {s.news.slice(0, 3).map((n) => (
            <article key={n.id}>
              <small>{n.category}</small>
              <b>{n.title}</b>
              <p>{n.body}</p>
            </article>
          ))}
          <div className="flex">
            <a href="#carreira/hltv/pickem">Pick'Em</a>
            <a href="#carreira/hltv/hall">Hall da Fama</a>
            <a href="#carreira/hltv/ranking">Ranking</a>
          </div>
        </section>
      </div>
    </>
  );
}
