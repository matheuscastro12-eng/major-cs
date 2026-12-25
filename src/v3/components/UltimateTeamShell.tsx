import WatchChoice from "./WatchChoice";
import { useI18n } from "../i18n";
import { playPackReveal } from "../audio/soundEngine";
import SeasonPassPanel from "./ut/SeasonPassPanel";
import BattlesPanel from "./ut/BattlesPanel";
import Casa from "./ut/Casa";
import MarketPanel, { Cosmetics } from "./ut/MarketCosmeticsPanel";
import SbcPanel from "./ut/SbcPanel";
import { Draft, Major, Modes } from "./ut/CompetitivePanel";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../engine/ut/utEngine";
import type { ProfileMatch } from "../engine/profile";
import UtCabin from "./ut/UtCabin";
import ArenaPanel from "./ut/ArenaPanel";
import CapsulePanel from "./ut/CapsulePanel";
import EvolutionPanel, { Legends } from "./ut/EvolutionPanel";
import Foil from "./ut/Foil";
import type { Run } from "./ut/adapters";
import { Message, RevealStage } from "./ut/UtParts";
import PacksPanel from "./ut/PacksPanel";
import { utRoute } from "./ut/pages";
import RivalsPanel, { History } from "./ut/RivalsPanel";
import SquadPanel from "./ut/SquadPanel";
import TotwPanel from "./ut/TotwPanel";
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
/** Campo com o limite à vista: o que não cabe não entra, em vez de sumir depois. */
function Field({ name, label, max }: { name: string; label: string; max: number }) {
  const [typed, type] = useState("");
  return (
    <label className="ut-field">
      <span>
        {label} <small id={`ut-${name}-count`} aria-hidden="true" data-full={typed.length >= max || undefined}>{typed.length}/{max}</small>
      </span>
      <input required name={name} maxLength={max} aria-describedby={`ut-${name}-count`} value={typed} onChange={(e) => type(e.target.value.trimStart())} />
    </label>
  );
}
const NOTHING = { title: "", cards: [] as U.UtCard[] };
/** Páginas de onde se começa partida: a escolha de como assistir fica em cima delas. */
const MATCH_PAGES = new Set(["jogar", "online", "battles", "major", "draft", "arena", "totw"]);

export default function UT({
  tools,
  s,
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
  useEffect(() => {
    if (tab !== "mercado") return;
    const sync = () => set((v) => (v ? U.resolveExpiredAuctions(v).state : v));
    sync();
    const timer = setInterval(sync, 1000);
    return () => clearInterval(timer);
  }, [tab, set]);
  if (!s)
    return (
      <main className="enroll" data-screen-in>
        <div className="banner utArt">
          <div className="samples" aria-label={t("ut.previaDoCatalogo")}>
            {U.UT_CARD_CATALOG.filter(
              (c) =>
                c.rarity === "MAJOR FOIL" &&
                ["ZywOo", "FalleN"].includes(c.nick),
            ).map((c) => (
              <Foil key={c.templateId} c={c} />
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
            <Field name="club" label={t("ut.clube")} max={U.CLUB_NAME_MAX} />
            <Field name="tag" label={t("ut.sigla")} max={U.CLUB_TAG_MAX} />
            <button className="action">{t("ut.criarClube")}</button>
          </form>
        </div>
      </main>
    );
  const run: Run = (r, title) => {
    const played = "record" in r && r.record ? (r as U.UtMatchResult) : null,
      cards = (r.ok && (r.cards ?? r.rewardCards)) || [];
    set(r.state);
    onDone(played && { before: s, result: played });
    say(played || cards.length ? "" : r.message);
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
        <SquadPanel s={s} run={run} />
      ) : tab === "evolucoes" ? (
        <EvolutionPanel s={s} set={set} run={run} record={record} />
      ) : tab === "jogar" ? (
        <Modes s={s} run={run} record={record} />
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
        />
      ) : tab === "battles" ? (
        <BattlesPanel key={view} s={s} set={set} run={run} record={record} start={view} />
      ) : tab === "major" ? (
        <Major s={s} set={set} run={run} record={record} view={view} />
      ) : tab === "draft" ? (
        <Draft s={s} run={run} record={record} />
      ) : tab === "arena" ? (
        <ArenaPanel key={view} s={s} set={set} run={run} record={record} start={view} />
      ) : tab === "historico" ? (
        <History s={s} />
      ) : tab === "totw" ? (
        <TotwPanel s={s} set={set} run={run} />
      ) : tab === "passe" ? (
        <SeasonPassPanel s={s} run={run} />
      ) : tab === "lendas" ? (
        <Legends s={s} />
      ) : tab === "dmes" ? (
        <SbcPanel s={s} run={run} />
      ) : tab === "packs" ? (
        <PacksPanel key={view} s={s} run={run} start={view} />
      ) : tab === "capsulas" ? (
        <CapsulePanel s={s} set={set} run={run} />
      ) : tab === "cosmeticos" ? (
        <Cosmetics s={s} run={run} />
      ) : tab === "mercado" ? (
        <MarketPanel s={s} run={run} />
      ) : (
        <Casa s={s} set={set} run={run} />
      )}
      <RevealStage title={fresh.title} cards={fresh.cards} s={s} run={run} onClose={() => reveal(NOTHING)} />
    </UtCabin>
  );
}
