import WatchChoice from "./WatchChoice";
import { td, useI18n } from "../i18n";
import { playPackReveal } from "../audio/soundEngine";
import SeasonBattlesPanel from "./ut/SeasonBattlesPanel";
import MarketCosmeticsPanel from "./ut/MarketCosmeticsPanel";
import SbcPanel from "./ut/SbcPanel";
import CompetitivePanel from "./ut/CompetitivePanel";
import { useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../engine/ut/utEngine";
import type { ProfileMatch } from "../engine/profile";
import UtCabin from "./ut/UtCabin";
import ArenaPanel from "./ut/ArenaPanel";
import CapsulePanel from "./ut/CapsulePanel";
import EvolutionPanel from "./ut/EvolutionPanel";
import { CardPortrait } from "./ut/Foil";
import type { Run } from "./ut/adapters";
import { Message, RevealStage } from "./ut/UtParts";
import PacksPanel from "./ut/PacksPanel";
import RivalsPanel from "./ut/RivalsPanel";
import SquadPanel from "./ut/SquadPanel";
import SwissPanel from "./ut/SwissPanel";
import TotwPanel from "./ut/TotwPanel";
import UtReceipt, { type UtDone } from "./ut/UtReceipt";
type Props = {
  tools?: React.ReactNode;
  s: U.UtState | null;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  tab: string;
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
/** Abas que começam partida: a escolha de como assistir fica em cima delas. */
const MATCH_TABS = new Set(["passe", "competitivo", "online", "totw", "suico", "arena"]);
/** Nomes que as abas já tiveram: link antigo continua abrindo. */
const OLD_TABS: Record<string, string> = { hub: "elenco", evolucao: "evolucoes", dme: "dmes", leilao: "mercado" };

export default function UT({
  tools,
  s,
  set,
  tab: asked,
  done,
  onDone,
  record,
  muted,
  onToggleMute,
}: Props) {
  const { t } = useI18n(),
    [msg, say] = useState(""),
    [fresh, reveal] = useState<{ title: string; cards: U.UtCard[] }>(NOTHING);
  const tab = OLD_TABS[asked] ?? asked,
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
              <div key={c.templateId} className="foil FOIL">
                <CardPortrait
                  nick={c.nick}
                  club={c.realClubId}
                  metric={c.overall}
                  role={c.role}
                />
                <div className="edition">{td(c.rarity)}</div>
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
      {s.liveMatch && (
        <a className="action" href="#ut/partida">{t("career.retomarPartida")}</a>
      )}
      {/* Partida que o motor recusou não tem recibo: fica o motivo. */}
      <output><Message text={msg || (done && !done.result.record ? done.result.message : "")} /></output>
      {done?.result.record && <UtReceipt key={done.result.record.id} {...done} close={() => onDone(null)} />}
      {MATCH_TABS.has(tab) && <WatchChoice />}
      {tab === "passe" ? (
        <SeasonBattlesPanel s={s} run={run} record={record} />
      ) : tab === "mercado" ? (
        <MarketCosmeticsPanel s={s} run={run} />
      ) : tab === "dmes" ? (
        <SbcPanel s={s} run={run} />
      ) : tab === "competitivo" ? (
        <CompetitivePanel record={record} s={s} run={run} />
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
        <PacksPanel s={s} run={run} />
      ) : (
        <SquadPanel s={s} run={run} />
      )}
      <RevealStage title={fresh.title} cards={fresh.cards} s={s} run={run} onClose={() => reveal(NOTHING)} />
    </UtCabin>
  );
}
