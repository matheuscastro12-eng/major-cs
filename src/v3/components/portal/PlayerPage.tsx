// O jogador: a foto, os números da temporada, os jogos dele que o save guarda, por onde passou e o que saiu sobre ele.
import { ageText } from "../../data/realTeams";
import { td, useI18n } from "../../i18n";
import type { HltvMetric } from "../../engine/hltv/hltvEngine";
import { playerSheet } from "../../engine/hltv/pages";
import { decimal } from "../career/fmWeek";
import { ROLE } from "../career/roles";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { Gone, Go, Photo, RivalRow } from "./bits";
import { Block, DealRow } from "./Front";
import { StoryList } from "./StoryList";
import { fieldColor, METRIC_HINT, METRIC_LABEL, metricText, pageHref, ratingText } from "./text";
import type { PortalWorld } from "./worlds";

export default function PlayerPage({ world, base, id }: { world: PortalWorld; base: string; id: string }) {
  const { t } = useI18n(),
    sheet = playerSheet(world.player(id), { clubs: world.clubs, desk: world.desk(), portal: world.hltv });
  if (!sheet) return <Gone base={base} />;
  const { player: p, club, numbers: n, games, results, mates, deals, news } = sheet,
    act = world.playerHref?.(id),
    values: [HltvMetric, number | null][] = [["RATING", n.rating], ["ADR", n.adr], ["KAST", n.kast], ["IMPACT", n.impact], ["CLUTCHES", n.clutches]],
    // Fora dos dez que a lista de líderes traz, a posição não é conhecida.
    rankIn = (m: HltvMetric) => (n.basis === "TEMPORADA" ? world.leaders(m).leaders.find((l) => l.playerId === id)?.rank : undefined);
  return (
    <div className="hl-page">
      <div className="hl-field hl-player" style={fieldColor(world, club?.id ?? null)}>
        <Photo star={{ nick: p.nick, clubId: club?.id ?? null }} clubId={club?.id ?? null} clubs={world.clubs} drawn eager />
        <div className="hl-player-text">
          <h1 data-fm-focus tabIndex={-1}>{p.nick}</h1>
          <p>{[p.name, t("hltv.years", { age: ageText(p) }), p.nationality, td(ROLE[p.role])].filter(Boolean).join(" · ")}</p>
          <div className="hl-player-club">
            <Go href={club ? pageHref(base, "time", club.id) : undefined}>
              {club && <span aria-hidden="true"><Logo id={club.id} clubs={world.clubs} /></span>}
              <b>{club ? club.name : t("solo.semClube")}</b>
            </Go>
            {act && <a className="action" href={act}>{t(club?.id === world.clubId ? "hltv.openRoster" : "hltv.openMarket")}</a>}
          </div>
        </div>
        <div className="hl-player-numbers">
          <dl className="hl-numbers">
            {values.map(([m, v]) => !!v && (
              <div key={m} title={METRIC_HINT[m]()}>
                <dt>{METRIC_LABEL[m]()}</dt><dd>{metricText(m, v)}</dd>
                {rankIn(m) && <dd>#{rankIn(m)}</dd>}
              </div>
            ))}
          </dl>
          <p>{n.basis === "TEMPORADA" ? t("hltv.seasonMaps", { maps: n.maps }) : t("hltv.careerNumbers")}</p>
        </div>
      </div>
      {mates.length > 0 && (
        <ol className="hl-mates">
          {mates.map(({ player: x, numbers }) => (
            <li key={x.id}>
              <Go href={pageHref(base, "jogador", x.id)}>
                <Portrait size="sm" nick={x.nick} displayClubId={club!.id} clubs={world.clubs} />
                <span className="hl-deal"><b>{x.nick}</b><span>{td(ROLE[x.role])}</span></span>
                <span className="hl-price"><b>{ratingText(numbers)}</b></span>
              </Go>
            </li>
          ))}
        </ol>
      )}
      <div className="hl-three">
        {games.length > 0 && (
          <Block title={t("hltv.partidas")}>
            <table className="hl-games">
              <thead><tr><td /><th scope="col">{games.some((g) => g.assists !== null) ? "K–A–D" : "K–D"}</th><th scope="col">ADR</th><th scope="col">{t("ut.rating")}</th></tr></thead>
              <tbody>
                {games.map(({ match: m, kills, assists, deaths, adr, rating }) => (
                  <tr key={m.id}>
                    <th scope="row"><RivalRow m={m} world={world} base={base} /></th>
                    <td>{[kills, assists, deaths].filter((n) => n !== null).join("–")}</td><td>{decimal(adr, 1)}</td><td>{decimal(rating, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Block>
        )}
        {results.length > 0 && <Block title={club!.name}>{results.map((m) => <RivalRow key={m.id} m={m} world={world} base={base} />)}</Block>}
        {news.length > 0 && <Block title={t("hltv.noticias")}><StoryList list={news} about={[id, ...(club ? [club.id] : [])]} world={world} base={base} /></Block>}
        {deals.length > 0 && <Block title={t("hltv.transfers")}><ol className="hl-deals">{deals.map((d) => <DealRow key={d.id} d={d} world={world} base={base} />)}</ol></Block>}
      </div>
    </div>
  );
}
