import { useI18n, td, tk, formatDecimal, formatMoneyK, formatNumber } from "../i18n";
import { useState } from "react";
import { pickCover } from "../engine/hltv/hltvEngine";
import type { HltvArticleKind, HltvInterviewOption, HltvMetric } from "../engine/hltv/hltvEngine";
import { PhonePanel } from "./BackstageOverlays";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import HallOfFame from "./portal/HallOfFame";
import PickemPanel from "./portal/PickemPanel";
import type { PortalWorld, PressLine } from "./portal/worlds";
import { Empty, Tabs } from "./ui";
import { fmHref } from "./career/fmRoutes";
import { competitionIdOf } from "../engine/career/fmCareer";
import { getCalendarWeek } from "../data/tournaments";

const KIND: Record<HltvArticleKind, string> = {
  VIRADA: tk("hltv.partidas"),
  COLAPSO: tk("hltv.partidas"),
  ATROPELO: tk("hltv.partidas"),
  RESULTADO: tk("hltv.partidas"),
  ZEBRA: tk("hltv.partidas"),
  CLUTCH: tk("hltv.lances"),
  ACE: tk("hltv.lances"),
  MVP: tk("hltv.lances"),
  TITULO: tk("hltv.circuito"),
  RANKING: tk("hltv.circuito"),
  CIRCUITO: tk("hltv.circuito"),
  META: tk("hltv.circuito"),
  MERCADO: tk("career.mercado"),
  ENTREVISTA: tk("hltv.entrevistas"),
  EDITORIAL: tk("hltv.editorial"),
};
const METRICS: { id: HltvMetric; label: string; hint: string }[] = [
  { id: "RATING", label: tk("hltv.rating21"), hint: tk("hltv.notaGeralPorMapa") },
  { id: "ADR", label: "ADR", hint: tk("hltv.danoMedioPorRound") },
  { id: "KAST", label: "KAST", hint: tk("hltv.roundsEmQueFezDiferenca") },
  { id: "IMPACT", label: tk("hltv.impact"), hint: tk("hltv.multikillsEAberturas") },
  { id: "CLUTCHES", label: tk("hltv.clutches"), hint: tk("hltv.1vxVencidos") },
];
const metricText = (m: HltvMetric, v: number) =>
  m === "RATING" || m === "IMPACT"
    ? formatDecimal(v, 2)
    : m === "KAST"
      ? formatDecimal(v, 1) + "%"
      : m === "ADR"
        ? formatDecimal(v, 1)
        : String(Math.round(v));
/** Página do torneio dentro da carreira. */
const cupHref = (season: number, week: number, id: string) => {
  const event = getCalendarWeek(week).tournaments.find((x) => x.id === id);
  return event ? fmHref("torneio", competitionIdOf(season, event)) : fmHref("calendario");
};
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

function News({ world, base }: { world: PortalWorld; base: string }) {
  const { t } = useI18n();
  const [filter, pick] = useState(""),
    all = world.hltv.articles,
    kinds = ["", ...new Set(all.map((a) => KIND[a.kind]))],
    // Um filtro que ficou sem matéria não pode deixar a página vazia.
    active = kinds.includes(filter) ? filter : "",
    list = all.filter((a) => !active || KIND[a.kind] === active),
    cover = pickCover(list, world.absWeek);
  if (!cover) return <Empty>{t("hltv.nenhumaMateriaPublicadaAinda")}</Empty>;
  return (
    <>
      <div className="flex filters" role="group" aria-label={t("hltv.categoria")}>
        {kinds.map((k) => (
          <button
            key={k}
            className={k === active ? "on" : ""}
            aria-pressed={k === active}
            onClick={() => pick(k)}
          >
            {k ? td(k) : t("hltv.todas")}
          </button>
        ))}
      </div>
      <div className="newsroom">
        <div>
          <article className="cover">
            <div className="coverPhoto">
              <small>{t("hltv.capaSSemana", { kind: td(KIND[cover.kind]), season: cover.season, week: cover.week })}</small>
              <h2>{td(cover.headline)}</h2>
              <div className="flex">
                {cover.clubIds.slice(0, 4).map((id) => (
                  <Logo key={id} id={id} clubs={world.clubs} />
                ))}
              </div>
            </div>
            <p className="lead">{td(cover.lead)}</p>
            {cover.paragraphs.map((p) => (
              <p key={p}>{td(p)}</p>
            ))}
            <small>{td(cover.byline)}</small>
            <Comments list={cover.comments} />
          </article>
          <div className="bulletins">
            {list
              .filter((a) => a !== cover)
              .map((a) => (
                <article key={a.id}>
                  <small>{t("hltv.semana", { kind: td(KIND[a.kind]), week: a.week })}</small>
                  <strong>{td(a.headline)}</strong>
                  <p>{td(a.lead)}</p>
                  {a.paragraphs.map((p) => (
                    <p key={p}>{td(p)}</p>
                  ))}
                  <div className="flex">
                    {a.clubIds.slice(0, 3).map((id) => (
                      <Logo key={id} id={id} clubs={world.clubs} />
                    ))}
                  </div>
                  <Comments list={a.comments} />
                </article>
              ))}
          </div>
        </div>
        <div className="newsRail">
          <section className="ranked">
            <h2>{t("hltv.top5")}{" "}<a href={base + "ranking"}>{t("hltv.rankingCompleto")}</a>
            </h2>
            <ol>
              {world.ranking.slice(0, 5).map((r) => (
                <li key={r.clubId}>
                  <b>#{r.rank}</b>
                  <Logo id={r.clubId} clubs={world.clubs} />
                  <span className="who">{r.name}</span>
                  <b>{formatNumber(r.points)}</b>
                </li>
              ))}
            </ol>
          </section>
          <section className="ranked">
            <h2>{t("hltv.lideres")}{" "}<a href={base + "lideres"}>{t("hltv.estatisticas")}</a>
            </h2>
            <ol>
              {METRICS.map(({ id, label }) => {
                const top = world.leaders(id).leaders[0];
                return (
                  top && (
                    <li key={id}>
                      <Portrait
                        size="sm"
                        nick={top.nick}
                        displayClubId={top.clubId ?? ""}
                      />
                      <span className="who">
                        <small>{td(label)}</small>
                        <b>{top.nick}</b>
                      </span>
                      <b>{metricText(id, top.value)}</b>
                    </li>
                  )
                );
              })}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}
function Comments({ list }: { list: { user: string; text: string }[] }) {
  const { t } = useI18n();
  if (!list.length) return null;
  return (
    <details>
      <summary>{t("hltv.comentarios", { count: list.length })}</summary>
      {list.map((c) => (
        <p key={c.user + c.text}>
          <b>{c.user}</b> {td(c.text)}
        </p>
      ))}
    </details>
  );
}
function Ranking({ world }: { world: PortalWorld }) {
  const { t } = useI18n();
  return (
    <section className="ranked">
      <h2>{t("hltv.rankingMundial")}{" "}<small>{t("hltv.top40PontosVrs")}</small>
      </h2>
      <ol>
        {world.ranking.map((r) => (
          <li key={r.clubId} className={r.isUser ? "mine" : ""}>
            <b>#{r.rank}</b>
            <span
              className={"move " + r.trend}
              title={r.trend === "SAME" ? t("hltv.mesmaPosicao") : (r.move > 0 ? (t("hltv.subiu") + " ") : (t("hltv.caiu") + " ")) + Math.abs(r.move)}
            >
              {r.trend === "UP" ? "▲ " + r.move : r.trend === "DOWN" ? "▼ " + Math.abs(r.move) : "="}
            </span>
            <Logo id={r.clubId} clubs={world.clubs} />
            <span className="who">
              <b>{r.name}</b>
              <small>
                {r.region}
                {r.isUser && (" " + t("hltv.seuClube"))}
              </small>
            </span>
            <span className="form">
              {r.form.slice(-5).map((f, i) => (
                <span key={i} className={f}>
                  {f}
                </span>
              ))}
            </span>
            <b>{formatNumber(r.points)}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}
function Leaders({ world }: { world: PortalWorld }) {
  const { t } = useI18n();
  const [metric, pick] = useState<HltvMetric>("RATING"),
    board = world.leaders(metric),
    info = METRICS.find((m) => m.id === metric)!,
    top = board.leaders[0];
  return (
    <>
      <div className="flex filters" role="group" aria-label={t("hltv.metrica")}>
        {METRICS.map((m) => (
          <button
            key={m.id}
            className={m.id === metric ? "on" : ""}
            aria-pressed={m.id === metric}
            onClick={() => pick(m.id)}
          >
            {td(m.label)}
          </button>
        ))}
      </div>
      <p>
        {td(info.hint)}.{" "}
        {board.basis === "TEMPORADA" ? t("hltv.numerosDestaTemporada") : t("hltv.aTemporadaAindaTemPoucosMapas")}
      </p>
      {top && (
        <div className="split leaders">
          <section className="podium">
            <Portrait
              size="lg"
              nick={top.nick}
              displayClubId={top.clubId ?? ""}
              showOrgBadge={!!top.clubId}
            />
            <div>
              <small>{t("hltv.liderEm", { label: td(info.label) })}</small>
              <strong>{top.nick}</strong>
              <strong className="orange">
                {metricText(metric, top.value)}
              </strong>
              <p>
                {top.clubName} / {top.nationality}
                {top.maps > 0 && (" " + t("hltv.mapas", { maps: top.maps }))}
              </p>
            </div>
          </section>
          <section className="ranked">
            <ol>
              {board.leaders.slice(1).map((l) => (
                <li key={l.playerId} className={l.isUserClub ? "mine" : ""}>
                  <b>#{l.rank}</b>
                  <Portrait
                    size="sm"
                    nick={l.nick}
                    displayClubId={l.clubId ?? ""}
                  />
                  <span className="who">
                    <b>{l.nick}</b>
                    <small>{l.clubName}</small>
                  </span>
                  <b>{metricText(metric, l.value)}</b>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </>
  );
}
function Interviews({ world, focusId = "" }: { world: PortalWorld; focusId?: string }) {
  const { t } = useI18n();
  const life = world.life;
  if (!life)
    return <NeedsCareer title={t("hltv.entrevistas")} what={t("hltv.responderAImprensa")} />;
  if (world.press) return <PressRoom world={world} lines={world.press} />;
  const coach = world.id === "solo" ? t("hltv.coach") : t("hltv.diretoria"),
    moves = ({ effects: e }: HltvInterviewOption) => t("hltv.moralTorcida", { signed: signed(e.morale), signed2: signed(e.fans), coach, signed3: signed(e.board) });
  return (
    <>
      <p>{t("hltv.apoioDaTorcidaCadaRespostaVira", { fanSupport: Math.round(world.hltv.fanSupport) })}</p>
      {[...world.hltv.interviews].sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId)).map((i) => {
        const answer = i.options.find((o) => o.id === i.answeredId),
          left = i.expiresAbsWeek - world.absWeek;
        return (
          <section key={i.id} data-decide={i.id === focusId || undefined}>
            <small>{t("hltv.semana2", { outlet: td(i.outlet), reporter: i.reporter, week: i.week, status: i.status === "ABERTA" && (left > 0 ? (" " + t("hltv.respondeEmAteSem", { left })) : (" " + t("hltv.ultimaSemana"))) })}</small>
            <h2>{td(i.question)}</h2>
            {i.status === "ABERTA" ? (
              <div className="choices">
                {i.options.map((o) => {
                  const weight = life.answerWeight?.(i.id, o.id);
                  return (
                    <button
                      key={o.id}
                      onClick={() => life.answerInterview(i.id, o.id)}
                    >
                      {td(`“${o.quote}”`)}
                      {weight ? (
                        <span className="fm-effects">
                          {weight.tags.map(({ text, tone }) => <span key={text} data-tone={tone}>{text}</span>)}
                        </span>
                      ) : <small>{moves(o)}</small>}
                      {weight?.atStake && <small>{weight.atStake}</small>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p>
                {answer ? (
                  <>
                    {td(`“${answer.quote}”`)} <b className="orange">{td(answer.headline)}</b>
                    <br />
                    <small>{moves(answer)}</small>
                  </>
                ) : (
                  t("hltv.semRespostaAPautaEsfriou")
                )}
              </p>
            )}
          </section>
        );
      })}
    </>
  );
}
/** O que o técnico disse em coletiva e o que aquilo virou. Responder é na carta. */
function PressRoom({ world, lines }: { world: PortalWorld; lines: PressLine[] }) {
  const { t } = useI18n();
  return (
    <>
      <p>{t("press.room", { fanSupport: Math.round(world.hltv.fanSupport) })}</p>
      {!lines.length && <p>{t("press.none")}</p>}
      <ol className="press-room">
        {lines.map((p) => (
          <li key={p.id}>
            <small>{t("press.when", { season: p.season, week: p.week, name: p.opponentName })}</small>
            <h3>{td(p.question)}</h3>
            {p.said ? (
              <p>
                <q>{td(p.said)}</q> {td(p.outcome ?? "")}
              </p>
            ) : p.href ? (
              <a href={p.href}>{t("fm.overview.press")}</a>
            ) : (
              <p>{t("hltv.semRespostaAPautaEsfriou")}</p>
            )}
            {p.recall && <b data-kept={p.recall.kept || undefined}>{t(p.recall.kept ? "press.kept" : "press.lost")}</b>}
          </li>
        ))}
      </ol>
    </>
  );
}
function Tournaments({ world }: { world: PortalWorld }) {
  const { t } = useI18n();
  const { events, userMatch, results } = world.coverage,
    home =
      world.id === "previa"
        ? null
        : world.id === "solo"
          ? "#solo"
          : "#carreira";
  return (
    <>
      {userMatch && (
        <section>
          <h2>
            {td(userMatch.tournamentName)}{" "}
            <small className={userMatch.status === "AO_VIVO" ? "orange" : ""}>
              {{
                  EM_BREVE: t("hltv.emBreve"),
                  AO_VIVO: t("hltv.aoVivo"),
                  ENCERRADA: t("hltv.encerrada"),
                }[userMatch.status]}
            </small>
          </h2>
          <strong>
            {world.protagonist}{" "}
            {userMatch.status === "EM_BREVE" ? "×" : `${userMatch.scoreUser} × ${userMatch.scoreOpponent}`}{" "}
            {userMatch.opponentName}
          </strong>
          {userMatch.feed.slice(0, 8).map((f, i) => (
            <p key={i}>
              <b>{f.clock}</b> {td(f.text)}
            </p>
          ))}
          {home && userMatch.status !== "ENCERRADA" && (
            <a
              className="action"
              href={
                home + (userMatch.status === "AO_VIVO" ? "/partida" : "/hub")
              }
            >
              {userMatch.status === "AO_VIVO" ? t("hltv.voltarAPartida") : t("hltv.irParaOPreJogo")}
            </a>
          )}
        </section>
      )}
      <div className="grid">
        {events.map((e) => (
          <section key={e.tournamentId} className={e.isUserEvent ? "mine" : ""}>
            <small>{t("hltv.tierK", { tier: e.tier, prizePoolK: formatMoneyK(e.prizePoolK), isUserEvent: e.isUserEvent && (" " + t("hltv.voceJogaAqui")) })}</small>
            <h2>{e.name}</h2>
            {world.id === "carreira" && (
              <a href={cupHref(world.season, world.week, e.tournamentId)}>{t("fm.overview.seeTournament")}</a>
            )}
            <p>
              {td(e.stageLabel)} / {e.venueLabel.split(", ").map((part) => td(part)).join(", ")}
            </p>
            <div className="field">
              {e.field.slice(0, 16).map((c) => (
                <span
                  key={c.clubId}
                  className={c.isUser ? "mine" : ""}
                  title={`${c.name}, #${c.rank}`}
                >
                  <Logo id={c.clubId} clubs={world.clubs} />
                </span>
              ))}
            </div>
          </section>
        ))}
      </div>
      {!events.length && <Empty>{t("hltv.oCircuitoEstaEmPausaNesta")}</Empty>}
      {results.length > 0 && (
        <section>
          <h2>{t("hltv.ultimaRodada")}</h2>
          {results.map((r, i) => (
            <div className="row line" key={i}>
              <span className={r.scoreA > r.scoreB ? "orange" : ""}>
                <Logo id={r.aId} clubs={world.clubs} /> {r.aName}
              </span>
              <b>
                {r.scoreA} × {r.scoreB}
              </b>
              <span className={r.scoreB > r.scoreA ? "orange" : ""}>
                {r.bName} <Logo id={r.bId} clubs={world.clubs} />
              </span>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
function NeedsCareer({ title, what }: { title: string; what: string }) {
  const { t } = useI18n();
  return (
    <div className="banner hallArt">
      <small>{t("hltv.portalDoCircuito")}</small>
      <h1>{td(title)}</h1>
      <p>{t("hltv.comeceUmaCarreiraDeTecnicoOu", { what })}</p>
      <a className="action" href="#hub">{t("hltv.escolherUmModo")}</a>
    </div>
  );
}

/** Portal inteiro. base é o endereço da aba, terminado em barra: "#carreira/hltv/". */
export default function HltvPortalPanel({
  world,
  base,
  section,
  itemId = "",
}: {
  world: PortalWorld;
  base: string;
  section: string;
  /** Entrevista ou mensagem pedida pelo endereço. */
  itemId?: string;
}) {
  const { t } = useI18n();
  const life = world.life,
    open = world.press ? world.press.filter((p) => p.href).length : world.hltv.interviews.filter((i) => i.status === "ABERTA").length,
    unread = life?.immersion.phone.messages.filter((m) => !m.read).length,
    items = [
      { id: "noticias", label: t("hltv.noticias") },
      { id: "ranking", label: t("hltv.ranking") },
      { id: "lideres", label: t("hltv.lideres") },
      { id: "entrevistas", label: t(world.press ? "press.tab" : "hltv.entrevistas"), badge: life ? open : 0 },
      { id: "torneios", label: t("hltv.torneios") },
      { id: "pickem", label: t("hltv.pickEm") },
      { id: "celular", label: t("backstage.celular"), badge: unread },
      { id: "hall", label: t("app.hallDaFama") },
    ],
    tab = items.some((i) => i.id === section) ? section : "noticias";
  return (
    <div className="portal">
      <div className="row portalHead">
        <h2>{t("hltv.hltv")}{" "}<em>{t("hltv.vivo")}</em>
        </h2>
        <small>{t("hltv.sSemana", { label: td(world.label), protagonist: world.protagonist, season: world.season, week: world.week })}</small>
      </div>
      <Tabs label={t("hltv.secoesDoPortal")} base={base} value={tab} items={items} />
      <div data-screen-in>
      {tab === "noticias" && <News world={world} base={base} />}
      {tab === "ranking" && <Ranking world={world} />}
      {tab === "lideres" && <Leaders world={world} />}
      {tab === "entrevistas" && <Interviews world={world} focusId={itemId} />}
      {tab === "torneios" && <Tournaments world={world} />}
      {tab === "pickem" &&
        (life ? (
          <PickemPanel life={life} world={world} />
        ) : (
          <NeedsCareer title={t("hltv.pickEm2")} what={t("hltv.montarOSeuPickEm")} />
        ))}
      {tab === "celular" &&
        (life ? (
          <PhonePanel key={itemId} life={life} focusId={itemId} />
        ) : (
          <NeedsCareer title={t("backstage.celularDeBastidor")} what={t("hltv.receberMensagens")} />
        ))}
      {tab === "hall" &&
        (life ? (
          <HallOfFame life={life} world={world} />
        ) : (
          <NeedsCareer title={t("app.hallDaFama")} what={t("hltv.escreverASuaHistoria")} />
        ))}
      </div>
    </div>
  );
}
