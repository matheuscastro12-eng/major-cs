import SeasonBattlesPanel from "./ut/SeasonBattlesPanel";
import MarketCosmeticsPanel from "./ut/MarketCosmeticsPanel";
import SbcPanel from "./ut/SbcPanel";
import CompetitivePanel from "./ut/CompetitivePanel";
import { useEffect, useRef, useState, lazy, Suspense } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../engine/ut/utEngine";
import { createUtOnlineClient } from "../engine/ut/onlineClient";
import type { OnlineStatus, UtOnlineClient } from "../engine/ut/onlineClient";
import type { ServerMessage } from "../engine/ut/protocol";
import type { ProfileMatch } from "../engine/profile";
import type { LiveMatchState } from "../types";
import { MAP_TACTICAL_PLANS } from "../data/maps";
import { playPackReveal } from "../audio/soundEngine";
import { ShellHead, Tabs } from "./ui";
import ArenaPanel from "./ut/ArenaPanel";
import { cardSticker } from "./ut/adapters";
import CapsulePanel from "./ut/CapsulePanel";
import EvolutionPanel from "./ut/EvolutionPanel";
import Foil, { CardPortrait } from "./ut/Foil";
import SquadPanel from "./ut/SquadPanel";
import SwissPanel from "./ut/SwissPanel";
import TotwPanel from "./ut/TotwPanel";
const Live = lazy(() => import("./LiveMatchScreen"));
type Props = {
  s: U.UtState | null;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  tab: string;
  record: (m: ProfileMatch) => void;
  muted: boolean;
  onToggleMute: () => void;
};
const DIFFICULTY: Record<U.UtDifficulty, string> = {
  AMADOR: "Amador",
  PRO: "Pro",
  LENDARIO: "Lendário",
  ULTIMATE: "Ultimate",
};
const STATUS: Partial<Record<OnlineStatus, string>> = {
  CONNECTING: "Conectando…",
  QUEUED: "Na fila. Procurando alguém do seu ELO…",
  WAITING_FRIEND: "Sala criada. Mande o código para quem vai jogar.",
  PLAYING: "Partida em andamento.",
  RECONNECTING: "Conexão caiu. Voltando…",
  CLOSED: "Você saiu.",
};
function Online({
  s,
  set,
  record,
  muted,
  onToggleMute,
}: Omit<Props, "s" | "tab"> & { s: U.UtState }) {
  const [client, hold] = useState<UtOnlineClient | null>(null),
    latest = useRef(s),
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
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  // Trocar de cliente ou sair da aba encerra a conexão anterior.
  useEffect(() => () => client?.disconnect(), [client]);
  function connect(action: string) {
    const club = U.toOnlineClub(s);
    if (!club) return report("Complete o quinteto");
    M(undefined);
    P(undefined);
    const c = createUtOnlineClient({
      club,
      account: s.arena?.credentials,
      fallbackBattles: () => s.squadBattles,
      callbacks: {
        onStatus: (status) => report(STATUS[status] ?? ""),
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
          const n = U.applyOnlineResult(latest.current, r).state;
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
        onFallback: () =>
          report(
            "Ninguém do outro lado agora. Jogue um Squad Battle ou a Arena.",
          ),
      },
    });
    hold(c);
    if (action === "fila") c.joinQueue();
    else if (action === "criar") c.createRoom();
    else c.joinRoom(code);
  }
  return (
    <>
      <section>
        <h2>Rivals / ELO {s.elo}</h2>
        <div className="flex">
          <button onClick={() => connect("fila")}>Buscar por ELO</button>
          <button onClick={() => connect("criar")}>Criar sala</button>
          <input
            placeholder="Código"
            maxLength={6}
            value={code}
            onChange={(e) => C(e.target.value.toUpperCase())}
          />
          <button
            disabled={code.length !== 6}
            onClick={() => connect("entrar")}
          >
            Entrar
          </button>
          <button disabled={!client} onClick={() => client?.leave()}>
            Sair
          </button>
        </div>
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
                onClick={() => client?.banMap(id)}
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
                    client?.decideFreeze(phase.round, b, plan || null)
                  }
                >
                  {b}
                </button>
              ))}
            </>
          )}
        </div>
      </section>
      {match && client && (
        <Suspense>
          <Live
            key={match.id}
            initial={match}
            online={{ client, timeout }}
            life={null}
            weaponSticker={cardSticker(s)}
            cosmetics={U.viewmodelCosmetics(s)}
            muted={muted}
            onToggleMute={onToggleMute}
            tag={s.clubTag}
            home=""
            solo={null}
            manager={false}
            saveSolo={() => {}}
            checkpoint={() => {}}
            exit={() => {
              location.hash = "ut/hub";
            }}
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
              {DIFFICULTY[b.difficulty]} / {b.avgOverall} OVR
            </small>
            <strong>{b.clubName}</strong>
            {b.result
              ? b.result === "V"
                ? "Vencida"
                : "Perdida"
              : "Jogar"} · {b.rewardCoins.toLocaleString("pt-BR")} moedas
          </button>
        ))}
      </div>
      <button onClick={() => set(U.refreshSquadBattles(s))}>
        Atualizar adversários
      </button>
    </>
  );
}
export default function UT({
  s,
  set,
  tab,
  record,
  muted,
  onToggleMute,
}: Props) {
  const [msg, say] = useState(""),
    [cards, reveal] = useState<U.UtCard[]>([]);
  tab =
    (
      {
        hub: "elenco",
        evolucao: "evolucoes",
        dme: "dmes",
        leilao: "mercado",
      } as Record<string, string>
    )[tab] ?? tab;
  useEffect(() => say(""), [tab]);
  useEffect(() => {
    if (tab !== "mercado") return;
    const sync = () => set((v) => (v ? U.resolveExpiredAuctions(v).state : v));
    sync();
    const timer = setInterval(sync, 1000);
    return () => clearInterval(timer);
  }, [tab, set]);
  if (!s)
    return (
      <main className="enroll">
        <div className="banner utArt">
          <div className="samples" aria-label="Prévia do catálogo">
            {U.UT_CARD_CATALOG.filter(
              (c) =>
                c.rarity === "MAJOR FOIL" &&
                ["ZywOo", "FalleN"].includes(c.nick),
            ).map((c) => (
              <div key={c.templateId} className="foil FOIL">
                <CardPortrait
                  nick={c.nick}
                  club={c.realClubId}
                  metric={c.overall}
                  role={c.role}
                />
                <div className="edition">{c.rarity}</div>
              </div>
            ))}
          </div>
          <small>Online / PvP</small>
          <h1>Ultimate Team</h1>
          <p>
            Escolha o nome e a sigla do seu clube para receber o primeiro
            elenco.
          </p>
          <form
            className="flex"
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
            <input
              required
              name="club"
              aria-label="Clube"
              placeholder="Clube"
            />
            <input
              required
              name="tag"
              aria-label="Sigla"
              placeholder="TAG"
              maxLength={5}
            />
            <button className="action">Criar clube</button>
          </form>
        </div>
      </main>
    );
  function run(r: U.UtResult) {
    set(r.state);
    say(r.message);
  }
  return (
    <main className="utShell">
      <ShellHead
        mark={s.clubTag}
        label="Ultimate Team"
        title={s.clubName}
        stats={[
          ["Moedas", s.utCoins.toLocaleString("pt-BR")],
          ["Divisão", s.division.replace("DIV_", "").replace("ELITE", "Elite")],
          ["Elo Rivals", s.elo],
        ]}
      />
      <Tabs
        label="Ultimate Team"
        base="#ut/"
        value={tab}
        items={[
          { id: "elenco", label: "Elenco e química" },
          { id: "competitivo", label: "Competitivo" },
          { id: "passe", label: "Passe e Battles" },
          { id: "arena", label: "Arena PvP" },
          { id: "suico", label: "Suíço" },
          { id: "totw", label: "Seleção da Semana" },
          { id: "evolucoes", label: "EVO e Lendas" },
          {
            id: "capsulas",
            label: "Cápsulas",
            badge: Object.values(s.unopenedCapsules ?? {}).reduce(
              (a, b) => a + b,
              0,
            ),
          },
          {
            id: "packs",
            label: "Packs",
            badge: Object.values(s.unopenedPacks).reduce((a, b) => a + b, 0),
          },
          { id: "dmes", label: "DME" },
          { id: "mercado", label: "Mercado" },
          { id: "online", label: "Rivals ao vivo" },
        ]}
      />
      {s.liveMatch && (
        <a className="action" href="#ut/partida">
          Retomar partida
        </a>
      )}
      <output>{msg}</output>
      {tab === "passe" ? (
        <SeasonBattlesPanel s={s} run={run} record={record} />
      ) : tab === "mercado" ? (
        <MarketCosmeticsPanel s={s} run={run} />
      ) : tab === "dmes" ? (
        <SbcPanel s={s} run={run} />
      ) : tab === "competitivo" ? (
        <CompetitivePanel record={record} s={s} run={run} />
      ) : tab === "online" ? (
        <Online
          s={s}
          set={set}
          record={record}
          muted={muted}
          onToggleMute={onToggleMute}
        />
      ) : tab === "arena" ? (
        <ArenaPanel s={s} set={set} run={run} record={record} />
      ) : tab === "suico" ? (
        <SwissPanel s={s} set={set} run={run} record={record} />
      ) : tab === "totw" ? (
        <TotwPanel s={s} set={set} run={run} />
      ) : tab === "evolucoes" ? (
        <EvolutionPanel s={s} set={set} run={run} record={record} />
      ) : tab === "capsulas" ? (
        <CapsulePanel s={s} set={set} run={run} />
      ) : tab === "packs" ? (
        <>
          <div className="grid store">
            {U.UT_PACK_CATALOG.map((a) => (
              <section key={a.id}>
                <h2>{a.name}</h2>
                {a.description}
                {Object.entries(a.odds).map(([k, v]) => (
                  <div className="row line" key={k}>
                    <span>{k}</span>
                    <b>{+(v * 100).toFixed(3)}%</b>
                  </div>
                ))}
                <button
                  className="action"
                  disabled={!s.unopenedPacks[a.id] && s.utCoins < a.price}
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
                  {s.unopenedPacks[a.id]
                    ? `Abrir (${s.unopenedPacks[a.id]} no estoque)`
                    : s.utCoins < a.price
                      ? `Faltam ${(a.price - s.utCoins).toLocaleString("pt-BR")}`
                      : `Abrir por ${a.price.toLocaleString("pt-BR")}`}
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
      ) : (
        <SquadPanel s={s} run={run} />
      )}
    </main>
  );
}
