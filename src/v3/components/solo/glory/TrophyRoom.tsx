// A sala de troféus do atleta: taças, medalhas, plaquetas de fim de ano e as camisas que ele vestiu. O que ainda não veio aparece em silhueta, com o caminho.
import type { ReactNode } from "react";
import * as S from "../../../engine/solo/soloCareer";
import type { SoloAward } from "../../../engine/solo/types";
import { EVP_AT } from "../../../engine/solo/race";
import { REAL_CLUBS } from "../../../data/realTeams";
import { formatDecimal, td, useI18n } from "../../../i18n";
import { SOLO_PORTAL } from "../../clubHref";
import ClubLink from "../../ClubLink";
import { Cup, Medal, Shirt } from "./Shelf";
import "./glory.css";

const isMajor = ({ label }: Pick<SoloAward, "label">) => label.startsWith("Major");
/** O mesmo prêmio ganho mais de uma vez ocupa um lugar só, com os anos embaixo. Do mais recente para o mais antigo. */
function byLabel(awards: SoloAward[]) {
  const groups = new Map<string, SoloAward[]>();
  for (const a of awards) groups.set(`${a.kind} ${a.label}`, [...(groups.get(`${a.kind} ${a.label}`) ?? []), a]);
  return [...groups.values()];
}

function Row({ id, title, note, count, children }: { id: string; title: string; note?: ReactNode; count: number; children: ReactNode }) {
  return (
    <section className="rg-row" aria-labelledby={id} data-empty={!count || undefined}>
      <div className="rg-row-head">
        <h2 id={id}>{title}{count > 0 && <> <span className="rg-count">{count}</span></>}</h2>
        {note && <p>{note}</p>}
      </div>
      {children}
    </section>
  );
}

export default function TrophyRoom({ s }: { s: S.SoloCareerState }) {
  const { t } = useI18n();
  const of = (...kinds: SoloAward["kind"][]) => s.awards.filter((a) => kinds.includes(a.kind)),
    cups = of("TROFEU"),
    medals = of("MVP_MAJOR", "MVP_EVENTO", "EVP_EVENTO"),
    plates = of("HLTV_TOP20"),
    { jerseys } = s.immersion.hall,
    race = S.computeHltvRace(s),
    years = (list: SoloAward[]) => t("rp.glory.seasons", { list: list.map((a) => a.season).reverse().join(", ") }),
    total = cups.length + medals.length + plates.length;
  return (
    <div className="rg">
      <div className="rg-head">
        <h1 data-fm-focus tabIndex={-1}>{t("rp.glory.room")}</h1>
        <p>{total ? t("rp.glory.room.sum", { cups: cups.length, medals: medals.length, plates: plates.length }) : t("rp.glory.room.empty")}</p>
      </div>

      <Row id="rg-cups" title={t("rp.glory.cups")} count={cups.length} note={cups.length ? undefined : t("rp.glory.cups.how")}>
        <ul className="rg-shelf">
          {byLabel(cups).map((list) => (
            <li key={list[0].label}>
              <Cup major={isMajor(list[0])} />
              <div className="rg-plate"><b>{td(list[0].label)}{list.length > 1 && ` ×${list.length}`}</b><span>{years(list)}</span></div>
            </li>
          ))}
          {!cups.length && <li><Cup ghost /><div className="rg-plate"><b>{t("rp.glory.cups.first")}</b></div></li>}
          {!cups.some(isMajor) && <li><Cup major ghost /><div className="rg-plate"><b>{t("rp.glory.cups.major")}</b></div></li>}
        </ul>
      </Row>

      <div className="rg-pair">
        <Row id="rg-medals" title={t("rp.glory.medals")} count={medals.length} note={t("rp.glory.medals.how", { rating: formatDecimal(EVP_AT, 2) })}>
          <ul className="rg-shelf" data-size="small">
            {byLabel(medals).map((list) => {
              const kind = list[0].kind === "EVP_EVENTO" ? "EVP" : "MVP";
              return (
                <li key={list[0].kind + list[0].label}>
                  <Medal kind={kind} />
                  <div className="rg-plate"><b>{kind}{list.length > 1 && ` ×${list.length}`}</b><span>{td(list[0].label)}</span><span>{years(list)}</span></div>
                </li>
              );
            })}
            {!medals.length && (["MVP", "EVP"] as const).map((kind) => <li key={kind}><Medal kind={kind} ghost /><div className="rg-plate"><b>{kind}</b></div></li>)}
          </ul>
        </Row>

        <Row id="rg-top20" title={t("rp.glory.top20")} count={plates.length}
          note={!race.eligible ? t("rp.glory.top20.out") : race.gapToTop20 ? t("rp.glory.top20.gap", { rank: race.user.rank, gap: formatDecimal(race.gapToTop20, 1) }) : t("rp.glory.top20.in", { rank: race.user.rank })}>
          <ul className="rg-shelf" data-size="small">
            {plates.map((a) => (
              <li key={a.season}>
                <span className="rg-brass" data-top={a.rank === 1 || undefined}><b>#{a.rank}</b></span>
                <div className="rg-plate"><b>DRAFT5 Top 20</b><span>{t("app.temporada")} {a.season}</span></div>
              </li>
            ))}
            {!plates.length && <li><span className="rg-brass" data-ghost aria-hidden="true"><b>#</b></span><div className="rg-plate"><b>DRAFT5 Top 20</b></div></li>}
          </ul>
        </Row>
      </div>

      <Row id="rg-shirts" title={t("rp.glory.shirts")} count={jerseys.length} note={jerseys.length ? undefined : t("rp.glory.shirts.how")}>
        <ul className="rg-rail">
          {[...jerseys].reverse().map((j) => (
            <li key={j.clubId}>
              <Shirt jersey={j} nick={s.player.nick} />
              <b><ClubLink id={j.clubId} base={SOLO_PORTAL} clubs={REAL_CLUBS}>{j.clubName}</ClubLink></b>
              <span>{t("rp.glory.shirts.line", { maps: j.maps, wins: j.wins })}</span>
              {j.maps > 0 && <span>{t("solo.rc.rating")} {formatDecimal(j.ratingSum / j.maps, 2)}</span>}
            </li>
          ))}
          {!jerseys.length && <li><Shirt nick={s.player.nick} /><b>{t("rp.glory.shirts.first")}</b></li>}
        </ul>
      </Row>
    </div>
  );
}
