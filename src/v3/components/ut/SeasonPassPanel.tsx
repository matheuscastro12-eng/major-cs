import { runAuthoritativeAction } from "./serverAction";
import { syncUtClubPassClaimAll, syncUtClubPassClaimPremiumTier, syncUtClubPassClaimTier, syncUtClubPassUnlockPremium, type ServerClubSnapshot } from "../../engine/ut/clubSync";
import { td, tk, useI18n } from "../../i18n";
import { useState } from "react";
import * as U from "../../engine/ut/utEngine";
import { Bar } from "../ui";
import { num, pct, type Run } from "./adapters";
import { Countdown, Phrase, RewardDetail, Stats, Tag, ViewTabs } from "./UtParts";

type Missions = "DIARIA" | "SEMANAL" | "TEMPORADA";

function PassTrack({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    p = U.getSeasonPass(s),
    level = U.seasonPassLevel(p),
    [open, show] = useState(Math.min(U.SEASON_PASS_LEVELS, level + 1)),
    tier = U.SEASON_PASS_TIERS[open - 1],
    cell = (
      at: U.SeasonPassTier,
      reward: U.UtReward,
      claimed: boolean,
      locked: boolean,
      claim: () => void,
      track: string,
    ) => {
      const reached = level >= at.level;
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
          <p>{td(U.describeReward(reward))}</p>
          <button
            aria-label={t(claimed ? "ut.pass.cellClaimed" : "ut.pass.cellClaim", { track, n: at.level })}
            disabled={claimed || !reached || locked}
            onClick={claim}
          >
            {claimed
              ? t("ut.resgatado2")
              : locked
                ? t("ut.pass.premium")
                : reached
                  ? t("ut.resgatar2")
                  : t("ut.bloqueado")}
          </button>
        </div>
      );
    };
  return (
    <section>
      <h2>
        {t("ut.pass.title", { n: U.SEASON_PASS_LEVELS })}{" "}
        <small>{t("ut.pass.hint")}</small>
      </h2>
      <div className="utv2-pass" tabIndex={0} role="region" aria-label={t("ut.pass.track")}>
        <div className="utv2-pass-head">
          <span>{t("ut.pass.level")}</span>
          <span>{t("ut.pass.free")}</span>
          <span>{t("ut.pass.premium")}</span>
        </div>
        {U.SEASON_PASS_TIERS.map((x) => (
          <div
            key={x.level}
            className="utv2-pass-level"
            data-current={x.level === level}
          >
            <button
              className={x.level === open ? "on" : ""}
              aria-pressed={x.level === open}
              onClick={() => show(x.level)}
            >
              {x.level === level ? t("ut.pass.current", { n: x.level }) : x.level}
            </button>
            {cell(
              x,
              x.reward,
              p.claimed.includes(x.level),
              false,
              () => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimSeasonPassTier(s, x.level), server: () => syncUtClubPassClaimTier(x.level) }),
              t("ut.pass.free"),
            )}
            {cell(
              x,
              x.premiumReward,
              !!p.premiumClaimed?.includes(x.level),
              !p.premiumUnlocked,
              () => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimSeasonPassPremiumTier(s, x.level), server: () => syncUtClubPassClaimPremiumTier(x.level) }),
              t("ut.pass.premium"),
            )}
          </div>
        ))}
      </div>
      <div className="utv2-compare">
        <div>
          <h3>{t("ut.pass.levelFree", { n: open })}</h3>
          <RewardDetail s={s} reward={tier.reward} />
        </div>
        <div className="utv2-compare-next">
          <h3>{t("ut.pass.levelPremium", { n: open })}</h3>
          <RewardDetail s={s} reward={tier.premiumReward} />
        </div>
      </div>
    </section>
  );
}

function Premium({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    open = U.getSeasonPass(s).premiumUnlocked,
    short = U.PREMIUM_PASS_PRICE - s.utCoins,
    count = (key: "packs" | "capsules") =>
      U.SEASON_PASS_TIERS.reduce(
        (n, x) =>
          n +
          Object.values(x.premiumReward[key] ?? {}).reduce((a, b) => a + b, 0),
        0,
      );
  return (
    <section className="utv2-premium" data-open={!!open}>
      <h2>
        {t("ut.pass.premiumTitle")} {open && <Tag tone="good">{t("ut.pass.open")}</Tag>}
      </h2>
      <ul className="utv2-perks">
        <li>
          <Phrase text={t("ut.pass.perk.packs")} parts={{ packs: <b>{t("ut.pass.nPacks", { n: count("packs") })}</b> }} />
        </li>
        <li>
          <Phrase text={t("ut.pass.perk.icon")} parts={{ icon: <b>{t("ut.reward.icon")}</b> }} />
        </li>
        <li>
          <Phrase text={t("ut.pass.perk.capsules")} parts={{ capsules: <b>{t("ut.pass.nCapsules", { n: count("capsules") })}</b> }} />
        </li>
        <li>
          <Phrase text={t("ut.pass.perk.xp")} parts={{ xp: <b>{t("ut.pass.moreXp", { pct: pct(U.PREMIUM_XP_BONUS - 1) })}</b> }} />
        </li>
      </ul>
      <div className="utv2-cosmetics">
        {U.UT_PREMIUM_COSMETICS.map((c) => (
          <div key={c.id}>
            <CosmeticSwatch item={c} />
            <b>{td(c.name)}</b>
            <small>{t("ut.pass.only")}</small>
          </div>
        ))}
      </div>
      <p>
        <Phrase text={t("ut.pass.worth")} parts={{ n: <b>{num(U.premiumPassStoreValue())}</b> }} />
      </p>
      {!open && (
        <button
          className="action"
          disabled={short > 0}
          onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.unlockPremiumPass(s), server: () => syncUtClubPassUnlockPremium() })}
        >
          {short > 0
            ? t("ut.coinsShort", { n: num(short) })
            : t("ut.pass.unlock", { n: num(U.PREMIUM_PASS_PRICE) })}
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
  const { t } = useI18n(),
    [period, see] = useState<Missions>("DIARIA"),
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
        {t("ut.pass.missions")}{" "}
        <small>
          <Phrase text={t("ut.pass.renew")} parts={{ time: <Countdown to={resets} /> }} />
        </small>
      </h2>
      <ViewTabs
        label={t("ut.pass.missions")}
        value={period}
        onChange={see}
        items={[
          { id: "DIARIA", label: tk("ut.pass.daily") },
          { id: "SEMANAL", label: tk("ut.pass.weekly") },
          { id: "TEMPORADA", label: tk("ut.pass.milestones") },
        ]}
      />
      {list.map((m) => (
        <Bar
          key={m.id}
          label={t("ut.pass.mission", { label: td(m.label), xp: m.xp })}
          value={m.current}
          max={m.target}
          text={m.done ? t("ut.pass.done") : `${m.current}/${m.target}`}
          tone={m.done ? "good" : undefined}
        />
      ))}
      <p>{t("ut.pass.xpNote")}</p>
    </section>
  );
}

export default function SeasonPassPanel({ s, run, onSync }: { s: U.UtState; run: Run; onSync?: (club: ServerClubSnapshot) => void }) {
  const { t } = useI18n(),
    [now] = useState(() => Date.now()),
    p = U.getSeasonPass(s),
    level = U.seasonPassLevel(p),
    waiting = U.claimablePassRewards(s),
    full = level >= U.SEASON_PASS_LEVELS;
  return (
    <>
      <section className="broadcast season-stage">
        <h2>
          {t("app.temporada")} {p.seasonId}{" "}
          <small>
            <Phrase text={t("ut.pass.ends")} parts={{ time: <Countdown to={U.seasonEndsAt(now)} /> }} />
          </small>
        </h2>
        <Stats
          items={[
            [tk("ut.pass.level"), `${level}/${U.SEASON_PASS_LEVELS}`],
            [tk("ut.pass.totalXp"), num(p.xp)],
            [tk("ut.pass.ready"), waiting],
          ]}
        />
        <Bar
          label={full ? t("ut.pass.complete") : t("ut.pass.toLevel", { n: level + 1 })}
          value={full ? 1 : p.xp - level * U.XP_PER_LEVEL}
          max={full ? 1 : U.XP_PER_LEVEL}
          text={full ? t("ut.nivel", { level: 20 }) : `${p.xp - level * U.XP_PER_LEVEL}/${U.XP_PER_LEVEL}`}
        />
        <button className="action" disabled={!waiting} onClick={() => void runAuthoritativeAction(s, run, onSync, { local: () => U.claimAllSeasonPass(s), server: () => syncUtClubPassClaimAll() })}>
          {waiting ? t("ut.pass.claimAll", { n: waiting }) : t("ut.pass.nothing")}
        </button>
      </section>
      <MissionList s={s} />
      <PassTrack s={s} run={run} onSync={onSync} />
      <Premium s={s} run={run} onSync={onSync} />
    </>
  );
}
