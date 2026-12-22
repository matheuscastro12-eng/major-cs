import { td, t as i18nT } from "../../i18n";
import { useState } from "react";
import { MAP_IDS } from "../../data/maps";
import * as U from "../../engine/ut/utEngine";
import type { MapId } from "../../types";
import { Bar } from "../ui";
import { mapName, num, pct } from "./adapters";
import { MatchButtons, type MatchProps } from "./CompetitivePanel";
import { LeagueStanding } from "./RivalsPanel";
import {
  Countdown,
  RewardDetail,
  SquadStrip,
  Stats,
  Tag,
  ViewTabs,
} from "./UtParts";

type Missions = "DIARIA" | "SEMANAL" | "TEMPORADA";

function PassTrack({ s, run }: Pick<MatchProps, "s" | "run">) {
  const p = U.getSeasonPass(s),
    level = U.seasonPassLevel(p),
    [open, show] = useState(Math.min(U.SEASON_PASS_LEVELS, level + 1)),
    tier = U.SEASON_PASS_TIERS[open - 1],
    cell = (
      t: U.SeasonPassTier,
      reward: U.UtReward,
      claimed: boolean,
      locked: boolean,
      claim: () => void,
      track: string,
    ) => {
      const reached = level >= t.level;
      const cosmetic = reward.cosmeticIds?.[0]
        ? U.getUtCosmetic(reward.cosmeticIds[0])
        : undefined;
      return (
        <div
          className="utv2-pass-cell"
          data-state={
            claimed ? "RESGATADO" : reached && !locked ? "LIBERADO" : "BLOQUEADO"
          }
        >
          {cosmetic ? (
            <CosmeticSwatch item={cosmetic} />
          ) : reward.evoTickets ? (
            <span className="ut-ticket" aria-hidden="true">{td("EVO")}</span>
          ) : (
            <i aria-hidden="true" className={
              reward.capsules ? "ut-can" : reward.coins && !reward.packs ? "ut-coin" : "ut-award"
            } />
          )}
          <p>{U.describeReward(reward)}</p>
          <button
            aria-label={`${track}, nível ${t.level}: ${claimed ? "resgatado" : "resgatar"}`}
            disabled={claimed || !reached || locked}
            onClick={claim}
          >
            {claimed
              ? i18nT("ut.resgatado2")
              : locked
                ? td("Premium")
                : reached
                  ? i18nT("ut.resgatar2")
                  : i18nT("ut.bloqueado")}
          </button>
        </div>
      );
    };
  return (
    <section>
      <h2>
        {td("Trilha de")} {U.SEASON_PASS_LEVELS} {td("níveis")}{" "}
        <small>{td("Toque num nível para ver o prêmio inteiro")}</small>
      </h2>
      <div className="utv2-pass" tabIndex={0} role="region" aria-label={td("Trilha")}>
        <div className="utv2-pass-head">
          <span>{td("Nível")}</span>
          <span>{td("Grátis")}</span>
          <span>{td("Premium")}</span>
        </div>
        {U.SEASON_PASS_TIERS.map((t) => (
          <div
            key={t.level}
            className="utv2-pass-level"
            data-current={t.level === level}
          >
            <button
              className={t.level === open ? "on" : ""}
              aria-pressed={t.level === open}
              onClick={() => show(t.level)}
            >
              {t.level === level && "Atual · "}{t.level}
            </button>
            {cell(
              t,
              t.reward,
              p.claimed.includes(t.level),
              false,
              () => run(U.claimSeasonPassTier(s, t.level)),
              "Grátis",
            )}
            {cell(
              t,
              t.premiumReward,
              !!p.premiumClaimed?.includes(t.level),
              !p.premiumUnlocked,
              () => run(U.claimSeasonPassPremiumTier(s, t.level)),
              "Premium",
            )}
          </div>
        ))}
      </div>
      <div className="utv2-compare">
        <div>
          <h3>{td("Nível")} {open}{td(", grátis")}</h3>
          <RewardDetail reward={tier.reward} />
        </div>
        <div className="utv2-compare-next">
          <h3>{td("Nível")} {open}{td(", Premium")}</h3>
          <RewardDetail reward={tier.premiumReward} />
        </div>
      </div>
    </section>
  );
}

function Premium({ s, run }: Pick<MatchProps, "s" | "run">) {
  const open = U.getSeasonPass(s).premiumUnlocked,
    short = U.PREMIUM_PASS_PRICE - s.utCoins,
    count = (key: "packs" | "capsules") =>
      U.SEASON_PASS_TIERS.reduce(
        (n, t) =>
          n +
          Object.values(t.premiumReward[key] ?? {}).reduce((a, b) => a + b, 0),
        0,
      );
  return (
    <section className="utv2-premium" data-open={!!open}>
      <h2>
        {td("Trilha Premium")} {open && <Tag tone="good">{td("Aberta")}</Tag>}
      </h2>
      <ul className="utv2-perks">
        <li>
          <b>{count("packs")} {td("packs")}</b>{td(", com quatro Major Foil e um Lendas BR")}
        </li>
        <li>
          <b>{td("Um Ícone")}</b> {td("no nível 20 e uma carta da Seleção no 14")}
        </li>
        <li>
          <b>{count("capsules")} {td("cápsulas")}</b> {td("de autógrafos e de ícones")}
        </li>
        <li>
          <b>{pct(U.PREMIUM_XP_BONUS - 1)} {td("de XP a mais")}</b> {td("em toda partida")}
        </li>
      </ul>
      <div className="utv2-cosmetics">
        {U.UT_PREMIUM_COSMETICS.map((c) => (
          <div key={c.id}>
            <CosmeticSwatch item={c} />
            <b>{c.name}</b>
            <small>{td("Só no Premium")}</small>
          </div>
        ))}
      </div>
      <p>
        {td("Moedas, packs e cápsulas da trilha somam")}{" "}
        <b>{num(U.premiumPassStoreValue())}</b> {td("a preço de loja. Vale até o fim da temporada, e os níveis que você já alcançou são liberados na hora.")}
      </p>
      {!open && (
        <button
          className="action"
          disabled={short > 0}
          onClick={() => run(U.unlockPremiumPass(s))}
        >
          {short > 0
            ? `Faltam ${num(short)} moedas`
            : `Abrir por ${num(U.PREMIUM_PASS_PRICE)} moedas`}
        </button>
      )}
    </section>
  );
}

export function CosmeticSwatch({ item: c }: { item: U.UtCosmeticItem }) {
  const colors =
    c.kind === "BANNER"
      ? [c.banner.from, c.banner.to, c.banner.accent]
      : c.kind === "KNIFE"
        ? [c.knife.handle, c.knife.blade]
        : c.kind === "GLOVE"
          ? [c.glove.main, c.glove.pad, c.glove.trim]
          : [c.sticker.color, "white", c.sticker.color];
  return (
    <div
      className="utv2-swatch"
      aria-hidden="true"
      style={{ background: `linear-gradient(115deg,${colors.join(",")})` }}
    />
  );
}

function MissionList({ s }: { s: U.UtState }) {
  const [period, see] = useState<Missions>("DIARIA"),
    [now] = useState(() => Date.now()),
    all = U.getMissions(s),
    list =
      period === "TEMPORADA"
        ? U.getSeasonMilestones(s)
        : all.filter((m) => m.period === period),
    resets = {
      DIARIA: U.nextDayReset(now),
      SEMANAL: U.nextWeekReset(now),
      TEMPORADA: U.seasonEndsAt(now),
    }[period];
  return (
    <section>
      <h2>
        {td("Missões")}{" "}
        <small>
          {td("Renovam em")} <Countdown to={resets} />
        </small>
      </h2>
      <ViewTabs
        label={td("Missões")}
        value={period}
        onChange={see}
        items={[
          { id: "DIARIA", label: "Diárias" },
          { id: "SEMANAL", label: "Semanais" },
          { id: "TEMPORADA", label: "Marcos de temporada" },
        ]}
      />
      {list.map((m) => (
        <Bar
          key={m.id}
          label={`${m.label}, +${m.xp} XP`}
          value={m.current}
          max={m.target}
          text={m.done ? "Concluída" : `${m.current}/${m.target}`}
          tone={m.done ? "good" : undefined}
        />
      ))}
      <p>{td("O XP entra sozinho quando a missão fecha.")}</p>
    </section>
  );
}

function FeaturedBattles(props: MatchProps) {
  const { s, run } = props,
    [difficulty, setDifficulty] =
      useState<U.FeaturedDifficulty>("PROFISSIONAL"),
    [map, setMap] = useState<MapId>("de_mirage"),
    info = U.FEATURED_DIFFICULTIES.find((d) => d.id === difficulty)!,
    ranking = U.squadBattlesRanking(s),
    mine = ranking.findIndex((x) => x.isUser),
    // O pódio e quem está por perto.
    rows = ranking.filter((_, i) => i < 3 || Math.abs(i - mine) <= 3);
  return (
    <>
      <LeagueStanding s={s} run={run} />
      <div className="row utv2-toolbar">
        <div className="flex">
          <select
            aria-label={i18nT("ut.dificuldade")}
            value={difficulty}
            onChange={(e) =>
              setDifficulty(e.target.value as U.FeaturedDifficulty)
            }
          >
            {U.FEATURED_DIFFICULTIES.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label} {td("×")}{d.multiplier}
              </option>
            ))}
          </select>
          <select
            aria-label={i18nT("tactics.mapa")}
            value={map}
            onChange={(e) => setMap(e.target.value as MapId)}
          >
            {MAP_IDS.map((id) => (
              <option key={id} value={id}>
                {mapName(id)}
              </option>
            ))}
          </select>
          <small>
            {td("Vitória:")} {num(Math.round(1_500 * info.multiplier))} {td("moedas, cerca de")}{" "}
            {num(U.featuredPoints(true, 13, 7, info.multiplier))} {i18nT("pickem.pontos")}
          </small>
        </div>
        <button onClick={() => run(U.refreshFeaturedSquads(s))}>
          {i18nT("ut.atualizarElencos")}
        </button>
      </div>
      <div className="grid challenges">
        {U.getFeaturedSquads(s).map((a) => {
          const cards = U.featuredCards(a);
          return (
            <section key={a.id}>
              <div className="row">
                <b className="utv2-crest" style={{ borderColor: a.color }}>
                  {a.tag}
                </b>
                <div>
                  <strong>{a.name}</strong>
                  <small>
                    {td("Joga com")} {info.level} {td("OVR,")} {U.squadStyle(cards)}
                  </small>
                </div>
              </div>
              <p>{a.description}</p>
              <SquadStrip cards={cards} />
              {a.played ? (
                <b className={a.played.won ? "good" : "bad"}>
                  {a.played.won ? i18nT("ut.vitoria") : i18nT("ut.derrota")}, +
                  {num(a.played.points)} {i18nT("pickem.pontos")}
                </b>
              ) : (
                <MatchButtons
                  key={a.id + map + difficulty}
                  {...props}
                  map={map}
                  create={() => U.createFeaturedMatch(s, a.id, difficulty, map)}
                  play={(meta) =>
                    U.playSquadBattleMatch(s, a.id, difficulty, meta)
                  }
                />
              )}
            </section>
          );
        })}
      </div>
      <section>
        <h2>{i18nT("ut.rankingSemanal")}</h2>
        {rows.map((x) => (
          <div
            key={x.position}
            className={"row line " + (x.isUser ? "good" : "")}
          >
            <b>
              #{x.position} {x.clubName}
            </b>
            {num(x.points)} {td("pts")}
          </div>
        ))}
      </section>
    </>
  );
}

export default function SeasonBattlesPanel(props: MatchProps) {
  const { s, run } = props,
    [view, see] = useState<"passe" | "battles">("passe"),
    [now] = useState(() => Date.now()),
    p = U.getSeasonPass(s),
    level = U.seasonPassLevel(p),
    waiting = U.claimablePassRewards(s),
    full = level >= U.SEASON_PASS_LEVELS;
  return (
    <>
      <ViewTabs
        label={i18nT("ut.passeEBattles")}
        value={view}
        onChange={see}
        items={[
          { id: "passe", label: "Passe de Temporada", count: waiting },
          { id: "battles", label: "Squad Battles em destaque" },
        ]}
      />
      {view === "battles" ? (
        <FeaturedBattles {...props} />
      ) : (
        <>
          <section className="broadcast season-stage">
            <h2>
              {i18nT("app.temporada")} {p.seasonId}{" "}
              <small>
                {td("Acaba em")} <Countdown to={U.seasonEndsAt(now)} />
              </small>
            </h2>
            <Stats
              items={[
                ["Nível", `${level}/${U.SEASON_PASS_LEVELS}`],
                ["XP total", num(p.xp)],
                ["Prêmios prontos", waiting],
              ]}
            />
            <Bar
              label={full ? "Trilha completa" : `XP para o nível ${level + 1}`}
              value={full ? 1 : p.xp - level * U.XP_PER_LEVEL}
              max={full ? 1 : U.XP_PER_LEVEL}
              text={
                full
                  ? "Nível 20"
                  : `${p.xp - level * U.XP_PER_LEVEL}/${U.XP_PER_LEVEL}`
              }
            />
            <button
              className="action"
              disabled={!waiting}
              onClick={() => run(U.claimAllSeasonPass(s))}
            >
              {waiting ? `Resgatar tudo (${waiting})` : td("Nada para resgatar")}
            </button>
          </section>
          <PassTrack s={s} run={run} />
          <div className="split">
            <Premium s={s} run={run} />
            <MissionList s={s} />
          </div>
        </>
      )}
    </>
  );
}
