import WatchChoice from "./WatchChoice";
import { useI18n } from "../i18n";
import { playPackReveal } from "../audio/soundEngine";
import SeasonPassPanel from "./ut/SeasonPassPanel";
import BattlesPanel from "./ut/BattlesPanel";
import Casa from "./ut/Casa";
import MarketPanel, { Cosmetics } from "./ut/MarketCosmeticsPanel";
import SbcPanel from "./ut/SbcPanel";
import { Draft, Major } from "./ut/CompetitivePanel";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { flushSquadBattles, hydrateUtStateFromServer, syncUtClubBootstrap, syncUtClubLineup, type ServerClubSnapshot } from "../engine/ut/clubSync";
import { hasUtWsServer } from "../engine/ut/onlineClient";
import * as U from "../engine/ut/utEngine";
import type { ProfileMatch } from "../engine/profile";
import UtCabin from "./ut/UtCabin";
import Album from "./ut/Album";
import ArenaPanel from "./ut/ArenaPanel";
import CapsulePanel from "./ut/CapsulePanel";
import Enroll from "./ut/Enroll";
import EvolutionPanel, { Legends } from "./ut/EvolutionPanel";
import Modes from "./ut/Modes";
import type { Run } from "./ut/adapters";
import { Message, RevealStage } from "./ut/UtParts";
import ObjectivesPanel from "./ut/ObjectivesPanel";
import PacksPanel from "./ut/PacksPanel";
import { utRoute } from "./ut/pages";
import RivalsPanel, { History } from "./ut/RivalsPanel";
import SquadPanel from "./ut/SquadPanel";
import TotwPanel from "./ut/TotwPanel";
import { useAuctions } from "./ut/useAuctions";
import UtReceipt, { type UtDone } from "./ut/UtReceipt";
type Props = {
  tools?: React.ReactNode;
  s: U.UtState | null;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  tab: string;
  /** O que vem depois da página no endereço: a vista de dentro dela. */
  sub?: string;
  /** A última partida fechada ou recusada, até a pessoa ler e sair. */
  done: UtDone | null;
  onDone: (done: UtDone | null) => void;
  record: (m: ProfileMatch) => void;
  muted: boolean;
  onToggleMute: () => void;
};
const NOTHING = { title: "", cards: [] as U.UtCard[] };
/** Páginas de um modo: a escolha de como assistir fica em cima delas. */
const MATCH_PAGES = new Set(["online", "battles", "major", "draft", "arena", "totw"]);

export default function UT({
  tools,
  s: saved,
  set,
  tab: asked,
  sub,
  done,
  onDone,
  record,
  muted,
  onToggleMute,
}: Props) {
  const { t } = useI18n(),
    [msg, say] = useState(""),
    [fresh, reveal] = useState<{ title: string; cards: U.UtCard[] }>(NOTHING);
  const [tab, view] = utRoute(asked, sub),
    at = useRef(tab),
    /** O que a aba de onde a pessoa saiu deixou para ela ler na próxima. */
    parting = useRef("");
  useEffect(() => {
    if (at.current === tab) return;
    at.current = tab;
    say(parting.current);
    parting.current = "";
    reveal(NOTHING);
    onDone(null);
  }, [tab, onDone]);
  const club = useAuctions(tab, saved, set),
    // O prêmio que chegou hoje entra no clube assim que a tela abre.
    s = useMemo(() => club && U.releasePacks(club), [club]);
  const syncedClub = useRef(false);
  const lastLineupKey = useRef("");
  const onServerSync = (snap: ServerClubSnapshot) => set((cur) => (cur ? hydrateUtStateFromServer(cur, snap) : cur));
  useEffect(() => {
    if (!s || syncedClub.current) return;
    syncedClub.current = true;
    lastLineupKey.current = `${s.clubName}|${s.clubTag}|${s.coachId ?? ""}|${U.getActiveSquad(s).map((c) => c.id).join(",")}`;
    void syncUtClubBootstrap(s).then((snap) => {
      if (!snap) return;
      set((cur) => (cur ? hydrateUtStateFromServer(cur, snap) : cur));
      // Partidas que a última visita mandou e não viu a resposta.
      void flushSquadBattles().then((club) => club && set((cur) => (cur ? hydrateUtStateFromServer(cur, club) : cur)));
    });
  }, [s, set]);
  useEffect(() => {
    if (!s || !syncedClub.current) return;
    const key = `${s.clubName}|${s.clubTag}|${s.coachId ?? ""}|${U.getActiveSquad(s).map((c) => c.id).join(",")}`;
    if (key === lastLineupKey.current) return;
    lastLineupKey.current = key;
    void syncUtClubLineup(s);
  }, [s]);
  if (!s) return <Enroll create={set} />;
  const run: Run = (r, title) => {
    const played = "record" in r && r.record ? (r as U.UtMatchResult) : null,
      cards = (r.ok && (r.cards ?? r.rewardCards)) || [];
    set(r.state);
    onDone(played && { before: s, result: played });
    const held = r.ok && U.prizesOnTheWay(r.state) > U.prizesOnTheWay(s);
    say([played || cards.length ? "" : r.message, held && !played ? U.HELD_MESSAGE : ""].filter(Boolean).join(" "));
    if (!cards.length) return;
    reveal({ title: title ?? r.message, cards });
    playPackReveal(cards.reduce((a, b) => (b.overall > a.overall ? b : a)).rarity);
  };
  return (
    <UtCabin s={s} tab={tab} tools={tools}>
      {/* Na Casa, a partida aberta já é o palco. */}
      {s.liveMatch && tab !== "hub" && (
        <a className="action" href="#ut/partida">{t("career.retomarPartida")}</a>
      )}
      {/* Partida que o motor recusou não tem recibo: fica o motivo. */}
      <output><Message text={msg || (done && !done.result.record ? done.result.message : "")} /></output>
      {done?.result.record && <UtReceipt key={done.result.record.id} {...done} close={() => onDone(null)} />}
      {MATCH_PAGES.has(tab) && <WatchChoice />}
      {tab === "elenco" ? (
        <SquadPanel s={s} run={run} onSync={onServerSync} />
      ) : tab === "evolucoes" ? (
        <EvolutionPanel s={s} set={set} run={run} record={record} onSync={onServerSync} />
      ) : tab === "jogar" ? (
        <Modes s={s} run={run} onSync={onServerSync} />
      ) : tab === "online" ? (
        <RivalsPanel
          s={s}
          set={set}
          run={run}
          record={record}
          onDropped={(why) => {
            parting.current = why;
          }}
          muted={muted}
          onToggleMute={onToggleMute}
          onSync={onServerSync}
        />
      ) : tab === "battles" ? (
        <BattlesPanel key={view} s={s} set={set} run={run} record={record} onSync={onServerSync} start={view} />
      ) : tab === "major" ? (
        <Major s={s} set={set} run={run} record={record} view={view} onDropped={(why) => { parting.current = why; }} muted={muted} onToggleMute={onToggleMute} onSync={onServerSync} />
      ) : tab === "draft" ? (
        <Draft s={s} set={set} run={run} record={record} onDropped={(why) => { parting.current = why; }} muted={muted} onToggleMute={onToggleMute} onSync={onServerSync} />
      ) : tab === "arena" && hasUtWsServer() ? (
        <ArenaPanel key={view} s={s} set={set} run={run} record={record} start={view} />
      ) : tab === "historico" ? (
        <History s={s} />
      ) : tab === "objetivos" ? (
        <ObjectivesPanel s={s} run={run} onSync={onServerSync} />
      ) : tab === "totw" ? (
        <TotwPanel s={s} set={set} run={run} onSync={onServerSync} />
      ) : tab === "passe" ? (
        <SeasonPassPanel s={s} run={run} onSync={onServerSync} />
      ) : tab === "album" ? (
        <Album key={view} s={s} run={run} start={view} onSync={onServerSync} />
      ) : tab === "lendas" ? (
        <Legends s={s} />
      ) : tab === "dmes" ? (
        <SbcPanel s={s} run={run} onSync={onServerSync} />
      ) : tab === "packs" ? (
        <PacksPanel key={view} s={s} run={run} start={view} onSync={onServerSync} />
      ) : tab === "capsulas" ? (
        <CapsulePanel s={s} set={set} run={run} onSync={onServerSync} />
      ) : tab === "cosmeticos" ? (
        <Cosmetics s={s} run={run} onSync={onServerSync} />
      ) : tab === "mercado" ? (
        <MarketPanel s={s} run={run} onSync={onServerSync} />
      ) : (
        <Casa s={s} run={run} onSync={onServerSync} />
      )}
      <RevealStage title={fresh.title} cards={fresh.cards} s={s} run={run} onClose={() => reveal(NOTHING)} />
    </UtCabin>
  );
}
