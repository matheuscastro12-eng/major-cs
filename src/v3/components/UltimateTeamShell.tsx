import { useI18n, td, tk, formatNumber } from "../i18n";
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
  AMADOR: tk("ut.amador"),
  PRO: tk("ut.pro"),
  LENDARIO: tk("ut.lendario"),
  ULTIMATE: tk("ut.ultimate"),
};
const STATUS: Partial<Record<OnlineStatus, string>> = {
  CONNECTING: tk("ut.conectando"),
  QUEUED: tk("ut.naFilaProcurandoAlguemDoSeu"),
  WAITING_FRIEND: tk("ut.salaCriadaMandeOCodigoPara"),
  PLAYING: tk("ut.partidaEmAndamento"),
  RECONNECTING: tk("ut.conexaoCaiuVoltando"),
  CLOSED: tk("ut.voceSaiu"),
};
function Online({
  s,
  set,
  record,
  muted,
  onToggleMute,
}: Omit<Props, "s" | "tab"> & { s: U.UtState }) {
  const { t } = useI18n();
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
    const id = setInterval(() => T((left) => Math.max(0, left - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    latest.current = s;
  }, [s]);
  // Trocar de cliente ou sair da aba encerra a conexão anterior.
  useEffect(() => () => client?.disconnect(), [client]);
  function connect(action: string) {
    const club = U.toOnlineClub(s);
    if (!club) return report(t("ut.completeOQuinteto"));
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
            (r.won ? t("ut.vitoria") : t("ut.derrota")) +
              " " +
              r.scoreYou +
              " × " +
              r.scoreOpponent,
          );
        },
        onFallback: () =>
          report(
            t("ut.ninguemDoOutroLadoAgoraJogue"),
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
        <h2>{t("ut.rivalsElo", { elo: s.elo })}</h2>
        <div className="flex">
          <button onClick={() => connect("fila")}>{t("ut.buscarPorElo")}</button>
          <button onClick={() => connect("criar")}>{t("ut.criarSala")}</button>
          <input
            placeholder={t("ut.codigo")}
            maxLength={6}
            value={code}
            onChange={(e) => C(e.target.value.toUpperCase())}
          />
          <button
            disabled={code.length !== 6}
            onClick={() => connect("entrar")}
          >{t("ut.entrar")}</button>
          <button disabled={!client} onClick={() => client?.leave()}>{t("live.sair")}</button>
        </div>
        <p>{td(status)}</p>
        <div className={phase ? "decision" : ""}>
          {phase && (
            <strong>
              {phase.type === "VETO_STATE" ? t("ut.vetoBo1") : t("ut.freezeR", { round: phase.round })}{" "}
              / {sec}s
            </strong>
          )}
          {phase?.type === "VETO_STATE" &&
            phase.veto.available.map((id) => (
              <button
                disabled={!phase.yourTurn}
                key={id}
                onClick={() => client?.banMap(id)}
              >{t("ut.ban", { id })}</button>
            ))}
          {phase?.type === "FREEZE_START" && (
            <>
              <select
                disabled={lock}
                value={plan}
                onChange={(e) => A(e.target.value)}
              >
                <option value="">{t("ut.automatico")}</option>
                {MAP_TACTICAL_PLANS[phase.mapId].map((a) => (
                  <option value={a.id} key={a.id}>
                    {td(a.name)}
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
      <h2>{t("ut.squadBattlesPve")}</h2>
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
            <small>{t("ut.ovr", { difficulty: td(DIFFICULTY[b.difficulty]), avgOverall: b.avgOverall })}</small>
            <strong>{b.clubName}</strong>{t("ut.moedas", { value: b.result ? b.result === "V" ? t("ut.vencida") : t("ut.perdida") : t("landing.jogar"), rewardCoins: formatNumber(b.rewardCoins) })}</button>
        ))}
      </div>
      <button onClick={() => set(U.refreshSquadBattles(s))}>{t("ut.atualizarAdversarios")}</button>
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
  const { t } = useI18n();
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
          <div className="samples" aria-label={t("ut.previaDoCatalogo")}>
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
          <small>{t("ut.onlinePvp")}</small>
          <h1>{t("app.ultimateTeam")}</h1>
          <p>{t("ut.escolhaONomeEASigla")}</p>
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
              aria-label={t("ut.clube")}
              placeholder={t("ut.clube")}
            />
            <input
              required
              name="tag"
              aria-label={t("ut.sigla")}
              placeholder="TAG"
              maxLength={5}
            />
            <button className="action">{t("ut.criarClube")}</button>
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
        label={t("app.ultimateTeam")}
        title={s.clubName}
        stats={[
          [t("ut.moedas2"), formatNumber(s.utCoins)],
          [t("ut.divisao"), s.division.replace("DIV_", "").replace("ELITE", td("Elite"))],
          [t("ut.eloRivals"), s.elo],
        ]}
      />
      <Tabs
        label={t("app.ultimateTeam")}
        base="#ut/"
        value={tab}
        items={[
          { id: "elenco", label: t("ut.elencoEQuimica") },
          { id: "competitivo", label: t("ut.competitivo") },
          { id: "passe", label: t("ut.passeEBattles") },
          { id: "arena", label: t("ut.arenaPvp") },
          { id: "suico", label: t("ut.suico") },
          { id: "totw", label: t("ut.selecaoDaSemana") },
          { id: "evolucoes", label: t("ut.evoELendas") },
          {
            id: "capsulas",
            label: t("ut.capsulas"),
            badge: Object.values(s.unopenedCapsules ?? {}).reduce(
              (a, b) => a + b,
              0,
            ),
          },
          {
            id: "packs",
            label: t("ut.packs"),
            badge: Object.values(s.unopenedPacks).reduce((a, b) => a + b, 0),
          },
          { id: "dmes", label: "DME" },
          { id: "mercado", label: t("career.mercado") },
          { id: "online", label: t("ut.rivalsAoVivo") },
        ]}
      />
      {s.liveMatch && (
        <a className="action" href="#ut/partida">{t("career.retomarPartida")}</a>
      )}
      <output>{td(msg)}</output>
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
                <h2>{td(a.name)}</h2>
                {td(a.description)}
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
                  {s.unopenedPacks[a.id] ? t("ut.abrirNoEstoque", { unopenedPacks: s.unopenedPacks[a.id] }) : s.utCoins < a.price ? t("ut.faltam", { price: formatNumber(a.price - s.utCoins) }) : t("ut.abrirPor", { price: formatNumber(a.price) })}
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
