import WatchChoice from "./WatchChoice";
import { t, td } from "../i18n";
import SeasonBattlesPanel from "./ut/SeasonBattlesPanel";
import MarketCosmeticsPanel from "./ut/MarketCosmeticsPanel";
import SbcPanel from "./ut/SbcPanel";
import CompetitivePanel from "./ut/CompetitivePanel";
import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as U from "../engine/ut/utEngine";
import type { ProfileMatch } from "../engine/profile";
import UtCabin from "./ut/UtCabin";
import ArenaPanel from "./ut/ArenaPanel";
import CapsulePanel from "./ut/CapsulePanel";
import EvolutionPanel from "./ut/EvolutionPanel";
import { CardPortrait } from "./ut/Foil";
import PacksPanel from "./ut/PacksPanel";
import RivalsPanel from "./ut/RivalsPanel";
import SquadPanel from "./ut/SquadPanel";
import SwissPanel from "./ut/SwissPanel";
import TotwPanel from "./ut/TotwPanel";
type Props = {
  tools?: React.ReactNode;
  s: U.UtState | null;
  set: Dispatch<SetStateAction<U.UtState | null>>;
  tab: string;
  record: (m: ProfileMatch) => void;
  muted: boolean;
  onToggleMute: () => void;
};
/** Abas que começam partida: a escolha de como assistir fica em cima delas. */
const MATCH_TABS = new Set(["passe", "competitivo", "online", "totw"]);

export default function UT({
  tools,
  s,
  set,
  tab,
  record,
  muted,
  onToggleMute,
}: Props) {
  const [msg, say] = useState("");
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
              placeholder={td("TAG")}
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
    <UtCabin s={s} tab={tab} tools={tools}>
      {s.liveMatch && (
        <a className="action" href="#ut/partida">{t("career.retomarPartida")}</a>
      )}
      <output>{td(msg)}</output>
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
    </UtCabin>
  );
}
