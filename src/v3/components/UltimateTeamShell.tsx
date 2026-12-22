import { useEffect, useRef, useState, lazy, Suspense } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../engine/ut/utEngine";
import { createUtOnlineClient } from "../engine/ut/onlineClient";
import type { UtOnlineClient } from "../engine/ut/onlineClient";
import type { ServerMessage } from "../engine/ut/protocol";
import type { ProfileMatch } from "../engine/profile";
import type { LiveMatchState } from "../types";
import { MAP_TACTICAL_PLANS } from "../data/maps";
import { playPackReveal } from "../audio/soundEngine";
import Portrait from "./PlayerJerseyPortrait";
const Live = lazy(() => import("./LiveMatchScreen"));
type Props = {
  s: U.UtState | null;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  tab: string;
  record: (m: ProfileMatch) => void;
};
function Foil({ c }: { c: U.UtCard }) {
  return (
    <div className={"foil " + c.rarity}>
      <strong>
        {c.overall} · {c.role}
      </strong>
      <Portrait
        nick={c.nick}
        originalClubId={c.realClubId}
        displayClubId={c.realClubId}
        showOrgBadge
      />
      <strong>{c.nick}</strong>
      {c.nationality} / {c.rarity} · {c.serial}
    </div>
  );
}
function Online({
  s,
  set,
  record,
}: Pick<Props, "set" | "record"> & { s: U.UtState }) {
  const client = useRef<UtOnlineClient | null>(null),
    [status, report] = useState(""),
    [code, C] = useState(""),
    [match, M] = useState<LiveMatchState>(),
    [phase, P] =
      useState<
        Extract<ServerMessage, { type: "VETO_STATE" | "FREEZE_START" }>
      >(),
    [sec, T] = useState(0),
    [lock, L] = useState(false),
    [timeout, board] = useState(false),
    [plan, A] = useState("");
  useEffect(() => {
    const id = setInterval(() => T((t) => Math.max(0, t - 1)), 1000);
    return () => {
      clearInterval(id);
      client.current?.disconnect();
    };
  }, []);
  function connect(action: string) {
    const club = U.toOnlineClub(s);
    if (!club) return report("Complete o quinteto");
    client.current?.disconnect();
    M(undefined);
    P(undefined);
    const c = createUtOnlineClient({
      club,
      fallbackBattles: () => s.squadBattles,
      callbacks: {
        onStatus: report,
        onRoomCreated: C,
        onError: (_, m) => report(m),
        onVeto: (v) => {
          P({ ...v, type: "VETO_STATE" });
          T(v.secondsLeft);
        },
        onFreezeStart: (v) => {
          L(false);
          P({ ...v, type: "FREEZE_START" });
          T(v.secondsLeft);
          A("");
        },
        onTimeoutStart: (v) => {
          board(v.by === "YOU");
          T(v.secondsLeft);
        },
        onTimeoutEnd: () => board(false),
        onFreezeAck: () => L(true),
        onMatchState: (v) => {
          M(v.match);
          if (v.phase === "LIVE") P(undefined);
        },
        onMatchEnd: (r) => {
          P(undefined);
          const n = U.applyOnlineResult(s, r).state;
          set(n);
          record({
            id: r.matchId,
            mode: "UT_PVP",
            won: r.won,
            utDivision: n.division,
          });
          report(
            (r.won ? "Vitória" : "Derrota") +
              " " +
              r.scoreYou +
              " × " +
              r.scoreOpponent,
          );
        },
        onFallback: () => report("Sem conexão · escolha um Squad Battle"),
      },
    });
    client.current = c;
    if (action === "fila") c.joinQueue();
    else if (action === "criar") c.createRoom();
    else c.joinRoom(code);
  }
  return (
    <>
      <section>
        <h2>Rivals / ELO {s.elo}</h2>
        <button onClick={() => connect("fila")}>Buscar por ELO</button>
        <button onClick={() => connect("criar")}>Criar sala</button>
        <input
          placeholder="Código"
          maxLength={6}
          value={code}
          onChange={(e) => C(e.target.value.toUpperCase())}
        />
        <button disabled={code.length !== 6} onClick={() => connect("entrar")}>
          Entrar
        </button>
        <button onClick={() => client.current?.leave()}>Sair</button>
        <p>{status}</p>
        <div className={phase ? "decision" : ""}>
          {phase && (
            <strong>
              {phase.type === "VETO_STATE"
                ? "Veto BO1"
                : "Freeze · R" + phase.round}{" "}
              / {sec}s
            </strong>
          )}
          {phase?.type === "VETO_STATE" &&
            phase.veto.available.map((id) => (
              <button
                disabled={!phase.yourTurn}
                key={id}
                onClick={() => client.current?.banMap(id)}
              >
                Ban {id}
              </button>
            ))}
          {phase?.type === "FREEZE_START" && (
            <>
              <select
                disabled={lock}
                value={plan}
                onChange={(e) => A(e.target.value)}
              >
                <option value="">Automático</option>
                {MAP_TACTICAL_PLANS[phase.mapId].map((a) => (
                  <option value={a.id} key={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              {(["FULL", "ECO", "FORCE"] as const).map((b) => (
                <button
                  key={b}
                  disabled={lock}
                  onClick={() =>
                    client.current?.decideFreeze(phase.round, b, plan || null)
                  }
                >
                  {b}
                </button>
              ))}
            </>
          )}
        </div>
      </section>
      {match && client.current && (
        <Suspense>
          <Live
            key={match.id}
            initial={match}
            online={{ client: client.current, timeout }}
            tag={s.clubTag}
            home=""
            solo={null}
            manager={false}
            saveSolo={() => {}}
            checkpoint={() => {}}
            finish={() => {
              M(undefined);
              location.hash = "ut/hub";
            }}
          />
        </Suspense>
      )}
      <h2>Squad Battles / PvE</h2>
      <div className="grid">
        {s.squadBattles.map((b) => (
          <button
            key={b.id}
            disabled={!!b.result || !!s.liveMatch}
            onClick={() => {
              const liveMatch = U.createSquadBattleMatch(s, b.id);
              if (liveMatch) {
                set({ ...s, liveMatch });
                location.hash = "ut/partida";
              }
            }}
          >
            <small>
              {b.difficulty} / {b.avgOverall} OVR
            </small>
            <strong>{b.clubName}</strong>
            {b.result ?? "Jogar"} · {b.rewardCoins} coins
          </button>
        ))}
      </div>
      <button onClick={() => set(U.refreshSquadBattles(s))}>
        Atualizar adversários
      </button>
    </>
  );
}
export default function UT({ s, set, tab, record }: Props) {
  const [msg, say] = useState(""),
    [cards, reveal] = useState<U.UtCard[]>([]),
    [selected, pick] = useState<string[]>([]),
    [sell, list] = useState(false);
  useEffect(() => {
    if (tab !== "leilao") return;
    const id = setInterval(
      () => set((v) => (v ? U.tickAuctionMarket(v, 1).state : v)),
      1000,
    );
    return () => clearInterval(id);
  }, [set, tab]);
  if (!s)
    return (
      <main>
        <div className="banner utArt">
          <h1>Ultimate Team</h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = new FormData(e.currentTarget);
              set(
                U.createUtState({
                  clubName: String(v.get("club")),
                  clubTag: String(v.get("tag")),
                }),
              );
            }}
          >
            <input required name="club" placeholder="Clube" />
            <input required name="tag" placeholder="TAG" maxLength={5} />
            <button className="action">Criar clube</button>
          </form>
        </div>
      </main>
    );
  function run(r: U.UtResult) {
    set(r.state);
    say(r.message);
  }
  const active = U.getActiveSquad(s),
    chem = U.computeUtChemistry(active),
    bench = s.clubCards.filter((c) => !active.includes(c));
  return (
    <main>
      <div className="flex">
        {["hub", "packs", "dme", "leilao", "online"].map((k) => (
          <a className={tab === k ? "on" : ""} href={"#ut/" + k} key={k}>
            {k}
          </a>
        ))}
        <strong>{s.utCoins.toLocaleString("pt-BR")} coins</strong>
        {s.division} / {s.elo} ELO
      </div>
      <h1>{s.clubName}</h1>
      {s.liveMatch && (
        <a className="action" href="#ut/partida">
          Retomar partida
        </a>
      )}
      <output>{msg}</output>
      {tab === "online" ? (
        <Online s={s} set={set} record={record} />
      ) : tab === "packs" ? (
        <>
          <div className="grid">
            {U.UT_PACK_CATALOG.map((a) => (
              <section key={a.id}>
                <h2>{a.name}</h2>
                {a.description}
                {Object.entries(a.odds).map(([k, v]) => (
                  <p key={k}>
                    {k}　{+(v * 100).toFixed(3)}%
                  </p>
                ))}
                <button
                  className="action"
                  onClick={() => {
                    const r = U.openUtPack(s, a.id);
                    run(r);
                    reveal(r.cards);
                    if (r.ok)
                      playPackReveal(
                        [...r.cards].sort((a, b) => b.overall - a.overall)[0]
                          .rarity,
                      );
                  }}
                >
                  Abrir / {s.unopenedPacks[a.id] ? "Grátis" : a.price}
                </button>
              </section>
            ))}
          </div>
          <div className="cards reveal">
            {cards.map((c) => (
              <Foil key={c.id} c={c} />
            ))}
          </div>
        </>
      ) : tab === "dme" ? (
        <>
          <div className="grid">
            {U.UT_SBC_CATALOG.map((a) => {
              const v = U.evaluateSbc(
                a,
                s.clubCards.filter((c) => selected.includes(c.id)),
              );
              return (
                <section key={a.id}>
                  <h2>{a.name}</h2>
                  {a.description}
                  <p>
                    OVR {v.avgOverall}/{a.minOverall} · Química {v.chemistry}/
                    {a.minChemistry}
                  </p>
                  {v.reasons.join(" · ")}
                  <button
                    disabled={!v.valid}
                    onClick={() => {
                      const r = U.completeSbc(s, a.id, selected);
                      run(r);
                      if (r.ok) pick([]);
                    }}
                  >
                    Entregar cartas / {a.reward.coins} +{" "}
                    {a.reward.packId ?? a.reward.templateId}
                  </button>
                </section>
              );
            })}
          </div>
          <div className="cards">
            {bench.map((c) => (
              <button
                key={c.id}
                className={selected.includes(c.id) ? "on" : ""}
                onClick={() =>
                  pick(
                    selected.includes(c.id)
                      ? selected.filter((id) => id !== c.id)
                      : [...selected, c.id],
                  )
                }
              >
                <Foil c={c} />
              </button>
            ))}
          </div>
        </>
      ) : tab === "leilao" ? (
        <>
          <button onClick={() => list(!sell)}>
            {sell ? "Ver leilões" : "Listar minha carta"}
          </button>
          <div className="cards">
            {sell
              ? bench
                  .filter((c) => !c.untradeable)
                  .map((c) => {
                    const r = U.auctionPriceRange(c);
                    return (
                      <form
                        key={c.id}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const v = new FormData(e.currentTarget);
                          run(
                            U.listCardOnAuction(
                              s,
                              c.id,
                              Number(v.get("min")),
                              Number(v.get("max")),
                            ),
                          );
                        }}
                      >
                        <Foil c={c} />
                        <input type="number" name="min" defaultValue={r.min} />
                        <input type="number" name="max" defaultValue={r.max} />
                        <button>Listar</button>
                      </form>
                    );
                  })
              : s.market.listings.map((l) => (
                  <div key={l.id}>
                    <Foil c={l.card} />
                    <p>
                      {l.expiresAtSec - s.market.clockSec}s / {l.currentBid}
                    </p>
                    {!l.isUserListing && (
                      <>
                        <button
                          onClick={() =>
                            run(U.placeAuctionBid(s, l.id, U.minNextBid(l)))
                          }
                        >
                          Lance {U.minNextBid(l)}
                        </button>
                        <button onClick={() => run(U.buyNowAuction(s, l.id))}>
                          Comprar {l.buyNowPrice}
                        </button>
                      </>
                    )}
                  </div>
                ))}
          </div>
        </>
      ) : (
        <>
          <h2>
            Química {chem.total}/33 <progress max="33" value={chem.total} />
          </h2>
          País {chem.breakdown.nationalityLinks} / Clube{" "}
          {chem.breakdown.clubLinks} / Funções{" "}
          {chem.breakdown.positionPoints + chem.breakdown.roleBonus}
          <div className="cards">
            {active.map((c) => (
              <Foil key={c.id} c={c} />
            ))}
          </div>
          <a href="#ut/online" className="action">
            Rivals / Squad Battles →
          </a>
          <h2>
            Reservas{" "}
            <button onClick={() => run(U.autoBuildSquad(s))}>
              Escalar automaticamente
            </button>
          </h2>
          <div className="cards">
            {bench.map((c) => (
              <button
                key={c.id}
                onClick={() => run(U.setSquadCard(s, c.role, c.id))}
              >
                <Foil c={c} />
                Escalar {c.role}
              </button>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
