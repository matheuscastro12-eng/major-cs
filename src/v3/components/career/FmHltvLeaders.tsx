import { useI18n, formatNumber } from "../../i18n";
import { useMemo } from "react";
import { Logo } from "../PlayerJerseyPortrait";
import type { PortalWorld } from "../portal/worlds";
import { fmHref } from "./fmRoutes";
import { decimal } from "./fmWeek";

/** O mundo do save em duas listas: clubes pelo VRS e jogadores pelo rating. */
export default function FmHltvLeaders({ world }: { world: PortalWorld }) {
  const { t } = useI18n();
  // O portal também pede dez: outro limite mudaria a base entre carreira e temporada.
  const board = useMemo(
      () => world.leaders("RATING"),
      [world.clubs, world.hltv], // eslint-disable-line react-hooks/exhaustive-deps
    ),
    top = world.ranking.slice(0, 5),
    mine = world.ranking.find((r) => r.isUser);
  return (
    <section className="fm-ov-hltv" aria-labelledby="fm-hltv-title">
      <div className="fm-ov-head">
        <h2 id="fm-hltv-title">{t("app.hltvVivo")}</h2>
        <a href="#carreira/draft5/noticias">{t("hltv.noticias")}</a>
        {mine && mine.rank > 5 && (
          <small>
            #{mine.rank} {mine.tag} · {formatNumber(Math.round(mine.points))}
          </small>
        )}
      </div>
      {!top.length ? (
        <p className="fm-ov-empty">
          {t("fm.overview.noRanking")} <a href="#carreira/draft5/ranking">{t("hltv.ranking")}</a>
        </p>
      ) : (
        <div className="fm-ranks">
          <div>
            <h3>
              <a href="#carreira/draft5/ranking">
                {t("fm.overview.world")}
              </a>
            </h3>
            <p className="fm-note">{t("fm.overview.follows")}</p>
            <ol>
              {top.map((r) => (
                <li key={r.clubId} data-mine={r.isUser || undefined}>
                  <span>{r.rank}</span>
                  <Logo id={r.clubId} clubs={world.clubs} />
                  <b><a href={fmHref("hltv", "time", r.clubId)}>{r.tag}</a></b>
                  <small
                    data-trend={r.trend}
                    aria-label={
                      r.trend === "SAME"
                        ? t("hltv.mesmaPosicao")
                        : `${t(r.move > 0 ? "hltv.subiu" : "hltv.caiu")} ${Math.abs(r.move)}`
                    }
                  >
                    {r.trend === "SAME" ? "=" : `${r.move > 0 ? "▲" : "▼"}${Math.abs(r.move)}`}
                  </small>
                  <span className="fm-rank-value">{formatNumber(Math.round(r.points))}</span>
                </li>
              ))}
            </ol>
            <a className="fm-textlink" href="#carreira/draft5/ranking">{t("team.all", { n: world.ranking.length })}</a>
          </div>
          <div>
            <h3>
              <a href="#carreira/draft5/jogadores">{t("fm.overview.players")}</a>{" "}
              <small>
                {t(board.basis === "CARREIRA" ? "fm.overview.careerBasis" : "fm.overview.seasonBasis")}
              </small>
            </h3>
            <ol>
              {board.leaders.slice(0, 5).map((l) => (
                <li key={l.playerId} data-mine={l.isUserClub || undefined}>
                  <span>{l.rank}</span>
                  {l.clubId ? <Logo id={l.clubId} clubs={world.clubs} /> : <span />}
                  <b><a href={fmHref("hltv", "jogador", l.playerId)}>{l.nick}</a></b>
                  <span className="fm-rank-value">{decimal(l.value, 2)}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </section>
  );
}
