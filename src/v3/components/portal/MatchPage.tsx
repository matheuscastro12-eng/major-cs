// A partida: o confronto, os mapas com o placar de cada lado, quem jogou melhor e como cada um chegou até ela.
import { useState } from "react";
import type { CSSProperties } from "react";
import { td, useI18n } from "../../i18n";
import type { PortalMatch, PortalSide } from "../../engine/hltv/desk";
import { fiveOf } from "../../engine/hltv/pages";
import type { MatchSheet } from "../../engine/hltv/pages";
import type { HltvReportLine } from "../../engine/hltv/hltvEngine";
import { recordOf } from "../career/bracket";
import { signed } from "../career/fmText";
import { decimal, mapName, moneyK } from "../career/fmWeek";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import BoardPick from "../BoardPick";
import ScoreTable from "../ScoreTable";
import { readTab, saveTab } from "../viewPrefs";
import { Gone, Go, MatchRow, Photo, RivalRow, Score } from "./bits";
import { Block } from "./Front";
import { StoryList } from "./StoryList";
import { clubColor, fieldColor, pageHref, ratingText, stageText, whenText } from "./text";
import type { PortalWorld } from "./worlds";

interface Page { world: PortalWorld; base: string }

/** Os dois clubes frente a frente, cada metade na cor de um. */
function Duel({ m, world, base }: Page & { m: PortalMatch }) {
  const { t } = useI18n(),
    team = (s: PortalSide) => (
      <Go className="hl-duel-team" href={pageHref(base, "time", s.clubId)}>
        <span aria-hidden="true"><Logo id={s.clubId} clubs={world.clubs} /></span>
        <b>{s.name}</b>
        {s.rank && <span>#{s.rank}</span>}
      </Go>
    );
  return (
    <div className="hl-duel" style={{ "--club": clubColor(world, m.sides[0].clubId), "--rival": clubColor(world, m.sides[1].clubId) } as CSSProperties}>
      <p><b>{td(m.event.name)}</b>{m.stage && <span>{stageText(m)}</span>}</p>
      <h1 data-fm-focus tabIndex={-1}>{team(m.sides[0])}<Score m={m} />{team(m.sides[1])}</h1>
      <p>{m.status === "AO_VIVO" ? t("hltv.aoVivo") : whenText(m.absWeek, world.absWeek, m.day)}{m.score && ` · BO${m.bestOf}`}</p>
    </div>
  );
}

/** Um cartão por mapa, com o placar de cada metade e o lado em que o nosso time jogou. */
const Maps = ({ maps }: { maps: MatchSheet["maps"] }) => (
  <ol className="hl-maps">
    {maps.map((x, i) => (
      <li key={i} data-won={String(x.score[0] > x.score[1] ? 0 : 1)}>
        <img src={`/maps/table/${x.mapId}.webp`} alt="" loading="lazy" decoding="async" />
        <span className="hl-map-name">
          <b>{mapName(x.mapId)}</b>
          {x.halves && <span>{x.halves.map((h, n) => <span key={n}><b data-side={h.side}>{h.side}</b> {h.score[0]}–{h.score[1]}</span>)}</span>}
        </span>
        <b className="hl-score"><span data-lost={x.score[0] < x.score[1] || undefined}>{x.score[0]}</span>–<span data-lost={x.score[0] > x.score[1] || undefined}>{x.score[1]}</span></b>
      </li>
    ))}
  </ol>
);

const lineOf = ([id, nick, , kills, assists, deaths, adr, kast, rating, hs]: HltvReportLine) => ({ id, nick, kills, assists, deaths, adr, kast, rating, ...(hs !== undefined && { hs }) });

/** A tabela dos dois times: a série ou um mapa dela, por desempenho ou como no TAB. */
function Boards({ m, maps, lines, world, base }: Page & { m: PortalMatch } & Pick<MatchSheet, "maps" | "lines">) {
  const [tab, setTab] = useState(readTab),
    [at, pick] = useState<number | null>(null),
    each = maps.every((x) => x.lines) ? maps : [],
    shown = (at !== null && each[at]?.lines) || lines;
  return (
    <div className="hl-match-boards">
      <BoardPick tab={tab} show={(on) => { saveTab(on); setTab(on); }} maps={each} at={at} pick={pick} />
      {m.sides.map((s, i) => (
        <ScoreTable key={s.clubId} tab={tab} head={<span className="hl-side"><Logo id={s.clubId} clubs={world.clubs} /><span className="hl-name" title={s.name}>{tab ? s.tag : s.name}</span></span>}
          lines={shown.filter((l) => l[2] === (i ? 0 : 1)).map(lineOf)} name={(l) => <Go href={pageHref(base, "jogador", l.id)}>{l.nick}</Go>} />
      ))}
    </div>
  );
}

/** Sem tabela guardada, os titulares de hoje e o que cada um vem jogando. */
function LineUps({ m, world, base }: Page & { m: PortalMatch }) {
  const { t } = useI18n(),
    fives = m.sides.map(({ clubId }) => fiveOf(world.clubs, clubId, world.hltv)),
    season = fives.flat().every(({ numbers }) => numbers.basis === "TEMPORADA");
  return (
    <Block title={t(m.status === "FIM" ? "hltv.squadsNow" : "hltv.lineups")} note={t(season ? "hltv.seasonRating" : "ut.rating")}>
      <div className="hl-two hl-fives">
        {fives.map((five, i) => (
          <ol className="hl-list hl-lineup" key={m.sides[i].clubId} aria-label={m.sides[i].name}>
            {five.map(({ player: p, numbers: n }) => (
              <li key={p.id}>
                <Go href={pageHref(base, "jogador", p.id)}>
                  <Portrait size="sm" nick={p.nick} displayClubId={m.sides[i].clubId} clubs={world.clubs} />
                  <b>{p.nick}</b>
                  <span>{ratingText(n)}</span>
                </Go>
              </li>
            ))}
          </ol>
        ))}
      </div>
    </Block>
  );
}

/** O que cada um vinha fazendo até este jogo. */
function Path({ m, path, world, base }: Page & Pick<MatchSheet, "path"> & { m: PortalMatch }) {
  const { t } = useI18n(),
    over = m.status === "FIM";
  if (!path.some((p) => p.length)) return null;
  return (
    <Block title={t(over ? "hltv.path" : "fm.overview.lastMatches")}>
      <div className="hl-two hl-paths">
        {path.map((list, i) => list.length > 0 && (
          <div key={m.sides[i].clubId}>
            <h3>{m.sides[i].name}</h3>
            {list.map((x) => <RivalRow key={x.id} m={x} world={world} base={base} note={over ? stageText(x) : undefined} />)}
          </div>
        ))}
      </div>
    </Block>
  );
}

export default function MatchPage({ world, base, id }: Page & { id: string }) {
  const { t } = useI18n(),
    sheet = world.match(id);
  if (!sheet) return <Gone base={base} />;
  const { match: m, maps, lines, mvpId, athlete, path, meetings, others, news, prizeK, vrsDelta } = sheet,
    best = lines.find(([x]) => x === mvpId),
    bestClub = best ? m.sides[best[2] ? 0 : 1].clubId : null,
    over = m.status === "FIM",
    report = m.mine && over ? world.reportHref?.(m.id) : undefined,
    play = m.mine && !over ? world.play : undefined,
    cup = m.event.competitionId ? world.eventHref?.(m.event.competitionId) : undefined,
    before = <Path m={m} path={path} world={world} base={base} />;
  return (
    <div className="hl-article">
      <div className="hl-story">
        <Duel m={m} world={world} base={base} />
        {maps.length > 0 && <Maps maps={maps} />}
        {lines.length > 0 ? <Boards key={m.id} m={m} maps={maps} lines={lines} world={world} base={base} /> : (
          <>
            <LineUps m={m} world={world} base={base} />
            {before}
          </>
        )}
        {(play || report || cup) && (
          <div className="hl-links">
            {play && <a className="action" href={play.href}>{t(play.live ? "hltv.voltarAPartida" : "hltv.irParaOPreJogo")}</a>}
            {report && <a className="action" href={report}>{t("hltv.fullReport")}</a>}
            {cup && <a className="hl-more" href={cup}>{t("fm.overview.seeTournament")}</a>}
          </div>
        )}
      </div>
      <div className="hl-aside">
        {best && (
          <Block title={t("fm.sim.mvp")}>
            <Go className="hl-mvp" href={pageHref(base, "jogador", best[0])}>
              <span className="hl-field" style={fieldColor(world, bestClub)}>
                <span className="hl-one-text">
                  <span className="hl-mvp-name"><b>{best[1]}</b>{best[3]}–{best[5]} · {decimal(best[6], 1)} ADR</span>
                  <b>{decimal(best[8], 2)}</b>
                </span>
                <Photo star={{ nick: best[1], clubId: bestClub }} clubId={bestClub} clubs={world.clubs} drawn eager />
              </span>
            </Go>
          </Block>
        )}
        {athlete && (
          <Block title={athlete.nick} note={athlete.mvp ? t("fm.sim.mvp") : undefined}>
            <dl className="hl-numbers">
              <div><dt>K–D</dt><dd>{athlete.kills}–{athlete.deaths}</dd></div>
              <div><dt>ADR</dt><dd>{decimal(athlete.adr, 1)}</dd></div>
              <div><dt>KAST</dt><dd>{Math.round(athlete.kast)}%</dd></div>
              <div><dt>{t("ut.rating")}</dt><dd>{decimal(athlete.rating, 2)}</dd></div>
            </dl>
          </Block>
        )}
        {over && (!!prizeK || !!vrsDelta) && (
          <Block title={t("hltv.worth")}>
            <dl className="hl-numbers">
              {!!prizeK && <div><dt>{t("fm.record.prize")}</dt><dd>{moneyK(prizeK)}</dd></div>}
              {!!vrsDelta && <div><dt>VRS</dt><dd data-diff={Math.sign(vrsDelta)}>{signed(vrsDelta)}</dd></div>}
            </dl>
          </Block>
        )}
        {lines.length > 0 && before}
        {meetings.length > 0 && (
          <Block title={t("cup.h2h")} note={recordOf({ wins: meetings.filter((x) => x.won === 0).length, losses: meetings.filter((x) => x.won === 1).length })}>
            {meetings.map((x) => <MatchRow key={x.id} m={x} clubs={world.clubs} base={base} label={whenText(x.absWeek, world.absWeek, x.day)} />)}
          </Block>
        )}
        {others.length > 0 && (
          <Block title={t("hltv.sameRound")} href={`${base}partidas/${m.absWeek}`} more={t("hltv.allMatches")}>
            <div className="hl-group">{others.slice(0, 7).map((x) => <MatchRow key={x.id} m={x} clubs={world.clubs} base={base} />)}</div>
          </Block>
        )}
        {news.length > 0 && <Block title={t("hltv.noticias")}><StoryList list={news} world={world} base={base} /></Block>}
      </div>
    </div>
  );
}
