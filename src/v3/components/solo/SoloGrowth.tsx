// Habilidades em árvore, cada caminho na ordem em que abre; as corridas do ano e a estante.
import * as S from "../../engine/solo/soloCareer";
import { formatDecimal, formatNumber, td, useI18n } from "../../i18n";
import Fill from "../motion/Fill";
import Portrait from "../PlayerJerseyPortrait";
import SoloReceipts from "./SoloReceipts";
import { perkEffects } from "./soloText";
import type { SoloPanel } from "./SoloWeek";
import "../career/overview.css";
import "./solo.css";

/** De cada raiz até a ponta: quem pede quem. */
const PATHS: S.SoloPerk[][] = S.SOLO_PERKS.filter((p) => !p.requires).map((root) => {
  const path = [root];
  for (let next = root; ;) {
    const after = S.SOLO_PERKS.find((p) => p.requires === next.id);
    if (!after) return path;
    path.push(after);
    next = after;
  }
});

function Perk({ s, set, perk }: SoloPanel & { perk: S.SoloPerk }) {
  const { t } = useI18n(),
    { perks } = s.player,
    xp = S.getSoloAvailableXp(s),
    owned = perks.includes(perk.id),
    before = perk.requires && !perks.includes(perk.requires) ? S.SOLO_PERKS.find((b) => b.id === perk.requires) : undefined,
    can = S.canUnlockSoloPerk(s, perk.id),
    ovr = owned ? 0 : S.soloPerkOverall(s, perk.id);
  return (
    <button className={`solo-perk${owned ? " on" : ""}`} data-open={(!owned && !before) || undefined} disabled={!can} onClick={(e) => e.detail < 2 && set(S.unlockSoloPerk(s, perk.id))}>
      <strong>{td(perk.name)}</strong>
      <small>{td(perk.description)}</small>
      <span className="fm-effects">
        {perkEffects(perk).map((text) => <span key={text}>{text}</span>)}
        {ovr > 0 && <span data-tone="up">OVR +{ovr}</span>}
      </span>
      {!owned && !before && !can && <Fill value={xp} max={perk.cost} label={t("solo.perk.missing", { cost: formatNumber(perk.cost), missing: formatNumber(perk.cost - xp) })} />}
      <b>
        {owned ? t("solo.ativa") : before ? t("solo.precisaDe", { name: td(before.name) })
          : can ? t("rp.ui.unlock", { cost: formatNumber(perk.cost) }) : t("solo.perk.missing", { cost: formatNumber(perk.cost), missing: formatNumber(perk.cost - xp) })}
      </b>
    </button>
  );
}

function Race({ rows }: { rows: ReturnType<typeof S.computeMajorMvpRace> }) {
  return (
    <ol>
      {rows.map((r) => (
        <li key={r.playerId} className={r.isUser ? "mine" : ""}>
          <b>{r.rank}</b>
          <Portrait size="sm" nick={r.nick} displayClubId={r.clubId ?? ""} />
          <span className="who"><b>{r.nick}</b></span>
          <b>{formatDecimal(r.rating, 2)}</b>
        </li>
      ))}
    </ol>
  );
}

/** A taça e a medalha do mesmo campeonato têm o mesmo nome: a medalha diz qual é. */
const awardText = ({ kind, label }: S.SoloCareerState["awards"][number]) =>
  (kind === "MVP_EVENTO" || kind === "MVP_MAJOR" ? "MVP · " : kind === "EVP_EVENTO" ? "EVP · " : "") + td(label);

export default function SoloGrowth({ s, set }: SoloPanel) {
  const { t } = useI18n(),
    race = S.computeHltvRace(s),
    mvp = S.computeMajorMvpRace(s);
  return (
    <div className="solo-page">
      <div className="fm-ov-title">
        <h1>{t("solo.habilidades")}</h1>
        <div className="fm-day-line"><p>{t("rp.ui.tree")}</p></div>
        <dl className="solo-facts"><div><dt>{t("rp.ui.xp")}</dt><dd>{formatNumber(S.getSoloAvailableXp(s))}</dd></div></dl>
      </div>
      <SoloReceipts s={s} list={(s.receipts ?? []).filter((r) => r.kind === "PERK")} />
      <div className="solo-tree">
        {PATHS.map((path) => (
          <ol key={path[0].id} style={{ gridRow: `span ${path.length}` }}>
            {path.map((perk) => <li key={perk.id} data-linked={(perk.requires && s.player.perks.includes(perk.requires)) || undefined}><Perk s={s} set={set} perk={perk} /></li>)}
          </ol>
        ))}
        <section className="solo-shelf" aria-labelledby="solo-shelf">
          <div className="fm-ov-head"><h2 id="solo-shelf">{t("solo.estante")}</h2><a href="#solo/trofeus">{t("rp.shell.trophies")}</a></div>
          {!s.awards.length && <p>{t("solo.nenhumPremioAinda")}</p>}
          <ul>
            {s.awards.map((a, i) => <li key={i}><b>{awardText(a)}</b> <small>{t("solo.sSemana", { season: a.season, week: a.week }).replace(/^· /, "")}</small></li>)}
          </ul>
        </section>
      </div>
      <div className="solo-races">
        <section className="ranked" aria-labelledby="solo-top20">
          <h2 id="solo-top20">{t("solo.hltvTop20")}</h2>
          <p>
            {t(race.basis === "CARREIRA" ? "hltv.aTemporadaAindaTemPoucosMapas" : "solo.ordemDoTop20")}{" "}
            {!race.eligible ? t("solo.voceEntraNaContaQuandoJogar") : race.gapToTop20 > 0 && t("solo.faltamPontosParaO20Lugar", { gapToTop20: formatDecimal(race.gapToTop20, 1) })}
          </p>
          <Race rows={race.top20} />
        </section>
        <section className="ranked" aria-labelledby="solo-mvp">
          <h2 id="solo-mvp">{t("solo.mvpDoMajor")}</h2>
          {!mvp.length && <p>{t("solo.aguardandoOPrimeiroMajorDaTemporada")}</p>}
          <Race rows={mvp} />
        </section>
      </div>
    </div>
  );
}
