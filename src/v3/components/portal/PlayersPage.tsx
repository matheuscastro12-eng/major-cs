// Jogadores: os dez melhores de cada número, lado a lado, com a foto de quem lidera.
import { td, useI18n } from "../../i18n";
import type { HltvMetric } from "../../engine/hltv/hltvEngine";
import { Logo } from "../PlayerJerseyPortrait";
import { Go, Photo } from "./bits";
import { fieldColor, METRIC_HINT, METRIC_LABEL, metricText, pageHref } from "./text";
import type { PortalWorld } from "./worlds";

const METRICS: HltvMetric[] = ["RATING", "ADR", "KAST", "IMPACT", "CLUTCHES"];

export default function PlayersPage({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n(),
    boards = METRICS.map((id) => ({ id, ...world.leaders(id) }));
  return (
    <div className="hl-page">
      {boards[0].basis === "CARREIRA" && <p className="hl-basis">{t("hltv.aTemporadaAindaTemPoucosMapas")}</p>}
      <div className="hl-boards">
        {boards.map(({ id, leaders: [top, ...rest] }) => top && (
          <div className="hl-board" key={id}>
            <Go className="hl-one" href={pageHref(base, "jogador", top.playerId)} data-mine={top.isUserClub || undefined}>
              <span className="hl-field" style={fieldColor(world, top.clubId)}>
                <span className="hl-one-text">
                  <span title={METRIC_HINT[id]()}>{METRIC_LABEL[id]()}</span>
                  <b>{metricText(id, top.value)}</b>
                </span>
                <Photo star={{ nick: top.nick, clubId: top.clubId }} clubId={top.clubId} clubs={world.clubs} eager />
              </span>
              <span className="hl-one-name"><b>{top.nick}</b><span>{td(top.clubName)}</span></span>
            </Go>
            <ol className="hl-list">
              {rest.map((l) => (
                <li key={l.playerId} data-mine={l.isUserClub || undefined}>
                  <Go href={pageHref(base, "jogador", l.playerId)}>
                    <span>{l.rank}</span>
                    {l.clubId ? <Logo id={l.clubId} clubs={world.clubs} /> : <span />}
                    <b>{l.nick}</b>
                    <span>{metricText(id, l.value)}</span>
                  </Go>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}
