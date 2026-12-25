// Habilidades para ativar com XP, a corrida da HLTV e a estante.
import * as S from "../../engine/solo/soloCareer";
import { formatDecimal, formatNumber, td, useI18n } from "../../i18n";
import Portrait from "../PlayerJerseyPortrait";
import SoloReceipts from "./SoloReceipts";
import { perkEffects } from "./soloText";
import type { SoloPanel } from "./SoloWeek";
import "./solo.css";

export default function SoloGrowth({ s, set }: SoloPanel) {
  const { t } = useI18n();
  const p = s.player,
    race = S.computeHltvRace(s),
    xp = S.getSoloAvailableXp(s);
  return (
    <>
      <SoloReceipts s={s} list={(s.receipts ?? []).filter((r) => r.kind === "PERK")} />
      <h2>{t("solo.habilidades")}{" "}<small>{t("solo.xpParaGastar", { soloAvailableXp: formatNumber(xp) })}</small>
      </h2>
      <div className="grid">
        {S.SOLO_PERKS.map((a) => {
          const owned = p.perks.includes(a.id),
            before =
              a.requires && S.SOLO_PERKS.find((b) => b.id === a.requires);
          return (
            <button
              key={a.id}
              className={"perk " + (owned ? "on" : "")}
              disabled={!S.canUnlockSoloPerk(s, a.id)}
              onClick={() => set(S.unlockSoloPerk(s, a.id))}
            >
              <strong>{td(a.name)}</strong>
              {td(a.description)}
              <span className="fm-effects">
                {perkEffects(a).map((text) => <span key={text}>{text}</span>)}
                {!owned && S.soloPerkOverall(s, a.id) > 0 && <span data-tone="up">OVR +{S.soloPerkOverall(s, a.id)}</span>}
              </span>
              <small>
                {owned ? t("solo.ativa") : before && !p.perks.includes(before.id) ? t("solo.precisaDe", { name: td(before.name) })
                  : xp < a.cost ? t("solo.perk.missing", { cost: formatNumber(a.cost), missing: formatNumber(a.cost - xp) }) : formatNumber(a.cost) + " XP"}
              </small>
            </button>
          );
        })}
      </div>
      <div className="split solo-races">
        {[race.top20, S.computeMajorMvpRace(s)].map((rows, i) => (
          <section key={i} className="ranked">
            <h2>{i ? t("solo.mvpDoMajor") : t("solo.hltvTop20")}</h2>
            {!i && <p>{t(race.basis === "CARREIRA" ? "hltv.aTemporadaAindaTemPoucosMapas" : "solo.ordemDoTop20")}</p>}
            {!i && !race.eligible && (
              <p>{t("solo.voceEntraNaContaQuandoJogar")}</p>
            )}
            {!i && race.eligible && race.gapToTop20 > 0 && (
              <p>{t("solo.faltamPontosParaO20Lugar", { gapToTop20: formatDecimal(race.gapToTop20, 1) })}</p>
            )}
            {!rows.length && <p>{t("solo.aguardandoOPrimeiroMajorDaTemporada")}</p>}
            <ol>
              {rows.map((r) => (
                <li key={r.playerId} className={r.isUser ? "mine" : ""}>
                  <b>#{r.rank}</b>
                  <Portrait
                    size="sm"
                    nick={r.nick}
                    displayClubId={r.clubId ?? ""}
                  />
                  <span className="who">
                    <b>{r.nick}</b>
                  </span>
                  <b>{formatDecimal(r.rating, 2)}</b>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
      <section>
        <h2>{t("solo.estante")}</h2>
        {!s.awards.length && <p>{t("solo.nenhumPremioAinda")}</p>}
        {s.awards.map((a, i) => (
          <p key={i}>
            <b className="orange">{td(a.label)}</b>{" "}{t("solo.sSemana", { season: a.season, week: a.week })}</p>
        ))}
      </section>
    </>
  );
}
