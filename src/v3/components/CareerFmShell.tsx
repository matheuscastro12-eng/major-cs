import { useState } from "react";
import * as F from "../engine/career/fmCareer";
import { currentVetoAction } from "../engine/career";
import { REAL_CLUBS } from "../data/realTeams";
import { MAP_IDS } from "../data/maps";
import {
  getActiveTournamentForWeek,
  SEASON_CALENDAR,
} from "../data/tournaments";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
const regions = ["BR/SA", "EU", "CIS", "NA", "ASIA"] as const;
type Props = {
  s: F.FmCareerState | null;
  set: (n: F.FmCareerState) => void;
  tab: string;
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
    <main>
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
          <select onChange={(e) => R(e.target.value)}>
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
  const { s, set, tab } = props,
    [q, Q] = useState(""),
    [map, M] = useState(MAP_IDS[0]);
  if (!s || ["novo", "brasil"].includes(tab))
    return <Selection key={tab} {...props} />;
  const c = F.getUserClub(s),
    o = F.getNextFmOpponent(s),
    d = s.demoReview ?? F.openDemoReview(s).demoReview,
    v = s.veto,
    t = getActiveTournamentForWeek(s),
    market = tab === "mercado",
    n = s.negotiations[0];
  return (
    <main>
      <div className="flex">
        <strong>
          <Logo id={c.id} />
          {c.name}
        </strong>
        <small>
          S{s.season} / Semana {s.week} / ${c.balanceK}k
        </small>
        {["hub", "demo", "elenco", "mercado", "inbox", "novo"].map((k) => (
          <a key={k} className={tab === k ? "on" : ""} href={"#carreira/" + k}>
            {k === "novo"
              ? "Novo save"
              : k === "inbox"
                ? "Inbox " + s.inbox.filter((x) => !x.read).length
                : k}
          </a>
        ))}
      </div>
      {tab === "inbox" ? (
        s.inbox.map((x) => (
          <section key={x.id}>
            <small>
              {x.senderName} / {x.from}
            </small>
            <h2>{x.subject}</h2>
            {x.body}
            <p>{x.answerSummary}</p>
            {!x.read && (
              <button onClick={() => set(F.markInboxRead(s, x.id))}>
                Marcar lida
              </button>
            )}
            {!x.answered &&
              x.choices.map((a) => (
                <button
                  key={a.id}
                  onClick={() => set(F.answerInboxMessage(s, x.id, a.id))}
                >
                  {a.label}
                </button>
              ))}
          </section>
        ))
      ) : tab === "demo" ? (
        <section>
          <h2>Anti-strat / {o?.name ?? "Sem adversário"}</h2>
          {MAP_IDS.map((id) => (
            <button
              key={id}
              className={id === d?.mapId ? "on" : ""}
              onClick={() => set(F.openDemoReview(s, id))}
            >
              {id}
            </button>
          ))}
          {d && (
            <div className="split">
              <svg viewBox="0 0 100 100">
                <image
                  href={"/maps3d/" + d.mapId + "_radar.png"}
                  width="100"
                  height="100"
                />
                {d.points.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.rx * 100}
                    cy={p.ry * 100}
                    r="3"
                    fill={p.side === "TR" ? "orange" : "cyan"}
                    opacity={p.weight * 0.55}
                  />
                ))}
              </svg>
              <div>
                <h2>A / Mid / B</h2>
                {[d.attackRates, d.defenseRates].map((r, i) => (
                  <p key={i}>
                    {i ? "CT · Azul" : "TR · Laranja"}　{r.A}% / {r.MID}% /{" "}
                    {r.B}%
                  </p>
                ))}
                Force {d.forceBuyPct}% · Rush eco {d.ecoRushPct}%
                {d.options.map((a) => (
                  <button
                    className={d.selectedAntiStratId === a.id ? "on" : ""}
                    key={a.id}
                    onClick={() =>
                      set(F.selectAntiStrat({ ...s, demoReview: d }, a.id))
                    }
                  >
                    {a.label} +{a.bonusPct}% · {a.description}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : market || tab === "elenco" ? (
        <>
          <h1>{market ? "Mercado" : "Elenco"}</h1>
          {market && (
            <input
              value={q}
              onChange={(e) => Q(e.target.value)}
              placeholder="Nick, clube ou livre"
            />
          )}
          <p role="status">
            {n?.playerNick} {n?.message}{" "}
            {n?.counterK && " / $" + n.counterK + "k"}
          </p>
          <div className="grid">
            {(market
              ? [
                  ...s.freeAgents,
                  ...s.clubs
                    .filter((a) => a.id !== c.id)
                    .flatMap((a) => a.players),
                ]
              : c.players
            )
              .filter(
                (p) =>
                  !market ||
                  (
                    p.nick +
                    " " +
                    (s.clubs.find((a) => a.id === p.clubId)?.name ?? "livre")
                  )
                    .toLowerCase()
                    .includes(q.toLowerCase()),
              )
              .map((p) => {
                const seller = s.clubs.find((a) => a.id === p.clubId);
                return (
                  <section key={p.id}>
                    <small>
                      {seller?.name ?? "Livre"} / {p.role} / {p.age} anos
                    </small>
                    <strong>
                      {p.nick} · {p.overall}
                    </strong>
                    <Portrait nick={p.nick} displayClubId={p.clubId} />
                    {market ? (
                      <>
                        <Portrait
                          nick={p.nick}
                          displayClubId={c.id}
                          showOrgBadge
                        />
                        <p>Preview na sua camisa oficial</p>
                      </>
                    ) : (
                      <button
                        onClick={() => set(F.toggleStarterStatus(s, p.id))}
                      >
                        {p.isStarter ? "Mover ao banco" : "Escalar"}
                      </button>
                    )}
                    <p>
                      {p.contractMonths} meses · ${p.salaryK}k/mês
                    </p>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const data = new FormData(e.currentTarget),
                          cash = Number(data.get("cash"));
                        set(
                          !market
                            ? F.negotiateContractRenewal(s, p.id, cash, 24)
                            : seller
                              ? F.submitTransferBid(s, seller.id, p.id, {
                                  cashK: cash,
                                  type: data.get("type") as F.TransferOfferType,
                                  swapPlayerId: String(data.get("swap")),
                                })
                              : F.signFreeAgent(s, p.id, cash, 24),
                        );
                        window.scrollTo(0, 0);
                      }}
                    >
                      {market && seller && (
                        <>
                          <select name="type">
                            <option>COMPRA</option>
                            <option>TROCA</option>
                            <option>EMPRESTIMO</option>
                          </select>
                          <select name="swap">
                            {c.players.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.nick}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                      <label>
                        $ mil{" "}
                        <input
                          type="number"
                          name="cash"
                          min="0"
                          required
                          defaultValue={
                            market && seller ? p.buyoutK : p.salaryK
                          }
                        />
                      </label>
                      <button>{market ? "Propor" : "Renovar 24m"}</button>
                    </form>
                  </section>
                );
              })}
          </div>
          {!market && (
            <section>
              <h2>Comissão técnica</h2>
              {(Object.keys(F.STAFF_CATALOG) as F.StaffRole[]).map((r) => {
                const l = s.staff.find((a) => a.role === r)?.level ?? 0;
                return (
                  <button
                    key={r}
                    disabled={l >= 5}
                    onClick={() => set(F.hireOrUpgradeStaff(s, r))}
                  >
                    {F.STAFF_CATALOG[r].label} · Nv {l} → ${F.staffCostK(l + 1)}
                    k
                  </button>
                );
              })}
              <h2>Academia Sub-19 / Missões</h2>
              {regions.map((r) => (
                <button
                  key={r}
                  onClick={() => set(F.launchScoutingMission(s, r))}
                >
                  {r}{" "}
                  {s.scoutingMissions.find((a) => a.region === r)?.weeksLeft}{" "}
                  sem.
                </button>
              ))}
              {s.academy.map((a) => (
                <button
                  key={a.id}
                  onClick={() => set(F.promoteAcademyProspect(s, a.id))}
                >
                  <Portrait nick={a.nick} displayClubId={c.id} size="sm" />
                  Promover {a.nick} · POT {a.potential}
                </button>
              ))}
            </section>
          )}
        </>
      ) : (
        <>
          <div className="banner">
            <small>
              {t?.name ?? "Pausa"} / {F.getCurrentVenueTheme(s).arena}
            </small>
            <h1>
              {c.tag} × {o?.tag ?? "—"}
            </h1>
            <button
              className="action"
              disabled={!o || F.hasPlayedThisWeek(s)}
              onClick={() => {
                set(F.startFmCareerMatch(s));
                location.hash = "carreira/partida";
              }}
            >
              Jogar · {s.selectedMapId}
            </button>
            <button
              disabled={!!s.liveMatch}
              onClick={() => set(F.advanceCareerWeek(s))}
            >
              Avançar semana →
            </button>
          </div>
          <div className="flex calendar">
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
          {s.brazilMilestones.map((b) => (
            <small key={b.id} className={b.completed ? "orange" : ""}>
              {b.label} /{" "}
            </small>
          ))}
          <div className="split">
            <div>
              <section>
                <h2>
                  Veto / {currentVetoAction(v) ?? v.pickedMaps.join(" · ")}
                </h2>
                {(["BO1", "BO3"] as const).map((k) => (
                  <button
                    key={k}
                    className={v.format === k ? "on" : ""}
                    onClick={() => set(F.switchFmVetoFormat(s, k))}
                  >
                    {k}
                  </button>
                ))}
                <p />
                {v.available.map((id) => (
                  <button
                    key={id}
                    disabled={v.completed}
                    onClick={() => set(F.stepFmVeto(s, id))}
                  >
                    {id} {c.mapWinrates[id]}%
                  </button>
                ))}
              </section>
              <section>
                <h2>Treino / {s.weeklyPlan.focus}</h2>
                <select
                  value={map}
                  onChange={(e) => M(e.target.value as typeof map)}
                >
                  {MAP_IDS.map((id) => (
                    <option key={id}>{id}</option>
                  ))}
                </select>
                {(
                  [
                    "MAPA",
                    "UTILITARIO",
                    "RETAKE",
                    "ANTI_ECO",
                    "DESCANSO",
                  ] as const
                ).map((k) => (
                  <button
                    key={k}
                    disabled={!F.canTrainThisWeek(s)}
                    onClick={() => set(F.setWeeklyTraining(s, k, map))}
                  >
                    {k}
                  </button>
                ))}
              </section>
              <section>
                <h2>Diretoria · {s.board.confidence}%</h2>
                <progress max="100" value={s.board.confidence} />{" "}
                {s.board.expectation}
                <p>
                  Folha ${s.finances.monthlyPayrollK}k / Patrocínio $
                  {s.finances.monthlySponsorK}k
                </p>
                <strong>Cápsulas Major · ${s.majorStickers.totalK}k</strong>
                {s.majorStickers.history.map((h, i) => (
                  <p key={i}>
                    {h.majorName} · ${h.paidK}k
                  </p>
                ))}
                <button onClick={() => set(F.startEuropeBootcamp(s))}>
                  Bootcamp na Europa ($45k) · {s.europeBootcamp.activeWeeks}{" "}
                  sem.
                </button>
              </section>
            </div>
            <section className="rank">
              <h2>VRS / Top 40</h2>
              {s.clubs.map((a) => (
                <div className="row" key={a.id}>
                  #{a.vrsRank}
                  <Logo id={a.id} />
                  {a.name}
                  <b>{a.vrsPoints}</b>
                </div>
              ))}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
