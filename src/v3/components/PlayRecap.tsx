import { findPlay } from "../data/plays";
import type { Play } from "../data/plays";
import type { FmCareerState } from "../engine/career/types";
import { ownPlays } from "../engine/career/depth/ownPlays";
import { getMapPlaybook } from "../engine/career/depth/playbook";
import { MASTERY_NAME } from "../engine/playRead";
import { useI18n } from "../i18n";
import type { PlayRow } from "../types";
import { fmHref } from "./career/fmRoutes";
import { playTitle } from "./career/plays/playTitle";
import { TallyPips } from "./MatchCauses";
import "./playRecap.css";

/** O que cada jogada fez no jogo, e o que o treino dela tem com isso: rounds, granadas, atrasos e domínio. Na carreira, a que falhou por falta de ensaio leva ao treino. */
export default function PlayRecap({ rows, s, own = s && ownPlays(s) }: { rows?: PlayRow[]; s?: FmCareerState; own?: readonly Play[] }) {
  const { t } = useI18n();
  if (!rows?.length) return null;
  return (
    <section className="play-recap">
      <h3>{t("plays.title")}</h3>
      <ul>
        {rows.map((r) => {
          const mapId = findPlay(r.id, own)?.mapId,
            book = s && mapId && getMapPlaybook(s, mapId).plays,
            facts = [
              r.asked > 0 && t("live.run.nades", { out: r.out, asked: r.asked }),
              r.late > 0 && t("live.run.lateTimes", { n: r.late, total: r.total }),
              r.from !== undefined && r.to !== undefined && r.to !== r.from && t("live.run.level", { from: r.from, to: r.to }).replace(/ /g, "\u00a0"),
            ].filter(Boolean);
          return (
            <li key={r.id}>
              <b>{r.won}<small>/{r.total}</small></b>
              <div>
                <strong>{playTitle(r.id, own)}</strong>
                {r.mastery && <em data-mastery={r.mastery}>{t(MASTERY_NAME[r.mastery])}</em>}
                {facts.length > 0 && <p>{facts.join(" · ")}</p>}
                <TallyPips won={r.won} total={r.total} />
              </div>
              {book && r.mastery !== "SHARP" && (book.TR.includes(r.id) || book.CT.includes(r.id)) && <a href={fmHref("tatica", mapId!, r.id)}>{t("plays.train")}</a>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
