// O jogador: rosto, habilidades, como ele está, o contrato e o que passou.
import * as S from "../../engine/solo/soloCareer";
import { formatCurrency, formatDecimal, formatNumber, formatPercent, td, useI18n } from "../../i18n";
import { ROLE } from "../career/roles";
import Portrait from "../PlayerJerseyPortrait";
import { Bar } from "../ui";
import SoloReceipts from "./SoloReceipts";
import SoloSkills from "./SoloSkills";
import { salaryText } from "./soloText";
import "./solo.css";

export default function SoloAthlete({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const p = s.player,
    c = S.getSoloClub(s),
    trust = S.getSoloTrustGoal(s);
  return (
    <>
      <div className="solo-athlete">
        <Portrait size="lg" nick={p.nick} displayClubId={c?.id ?? ""} showOrgBadge={!!c} />
        <SoloSkills s={s} />
        <div>
          <h2>{t("solo.anos", { role: td(ROLE[p.role]), age: p.age })}</h2>
          <Bar label={t("solo.confiancaDoCoach")} value={s.coachTrust} tone={s.coachTrust < 35 ? "bad" : undefined} />
          {trust && <small className="bar-note">{t(trust.maps ? "solo.trust.BASE" : `solo.trust.${trust.kind}`, { pct: formatPercent(trust.pct / 100), ...trust.maps })}</small>}
          <Bar label={t("career.quimica")} value={s.chemistry} />
          <Bar label={t("solo.hype")} value={s.mediaHype} />
          <Bar label={t("career.moral")} value={p.morale} tone={p.morale < 40 ? "bad" : undefined} />
          <Bar label={t("roster.fadiga")} value={p.fatigue} tone={p.fatigue > 65 ? "bad" : undefined} />
          <p>{t("solo.seguidores", { followers: formatNumber(s.followers), wealth: formatCurrency(s.wealth), contract: s.contract && (" " + t("solo.contratoDeKPorMeses", { salaryK: salaryText(s.contract.salaryK), monthsLeft: s.contract.monthsLeft })) })}</p>
        </div>
      </div>
      <div className="split">
        <section>
          <h2>{t("solo.ultimasPartidas")}</h2>
          {!s.history.length && <p>{t("solo.nenhumaAinda")}</p>}
          {s.history.slice(0, 5).map((h) => (
            <div className="row line" key={h.id}>
              <span>
                <span className={h.result}>{td(h.result)}</span>{" "}
                {td(h.fixture.opponentName)}
              </span>
              <b>
                {h.scoreUser} × {h.scoreOpponent} · {formatDecimal(h.rating, 2)}
              </b>
            </div>
          ))}
        </section>
        {/* A partida e o treino da semana têm o próprio lugar, na semana. */}
        <SoloReceipts s={s} list={(s.receipts ?? []).filter((r) => r.kind !== "PARTIDA" && !(r.kind === "ROTINA" && S.soloAbsWeek(r) === S.soloAbsWeek(s)))} empty={t("solo.rc.empty")} />
      </div>
    </>
  );
}
