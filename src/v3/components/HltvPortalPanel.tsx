import { useState } from "react";
import type { HltvArticleKind, HltvMetric } from "../engine/hltv/hltvEngine";
import { PhonePanel } from "./BackstageOverlays";
import Portrait, { Logo } from "./PlayerJerseyPortrait";
import HallOfFame from "./portal/HallOfFame";
import PickemPanel from "./portal/PickemPanel";
import type { PortalWorld } from "./portal/worlds";
import { Empty, Tabs } from "./ui";

const KIND: Record<HltvArticleKind, string> = {
  VIRADA: "Partidas",
  COLAPSO: "Partidas",
  ATROPELO: "Partidas",
  RESULTADO: "Partidas",
  ZEBRA: "Partidas",
  CLUTCH: "Lances",
  ACE: "Lances",
  MVP: "Lances",
  TITULO: "Circuito",
  RANKING: "Circuito",
  CIRCUITO: "Circuito",
  META: "Circuito",
  MERCADO: "Mercado",
  ENTREVISTA: "Entrevistas",
  EDITORIAL: "Editorial",
};
const METRICS: { id: HltvMetric; label: string; hint: string }[] = [
  { id: "RATING", label: "Rating 2.1", hint: "Nota geral por mapa" },
  { id: "ADR", label: "ADR", hint: "Dano médio por round" },
  { id: "KAST", label: "KAST", hint: "Rounds em que fez diferença" },
  { id: "IMPACT", label: "Impact", hint: "Multikills e aberturas" },
  { id: "CLUTCHES", label: "Clutches", hint: "1vX vencidos" },
];
const metricText = (m: HltvMetric, v: number) =>
  m === "RATING" || m === "IMPACT"
    ? v.toFixed(2)
    : m === "KAST"
      ? v.toFixed(1) + "%"
      : m === "ADR"
        ? v.toFixed(1)
        : String(Math.round(v));
const signed = (n: number) => (n > 0 ? "+" + n : String(n));

function News({ world, base }: { world: PortalWorld; base: string }) {
  const [filter, pick] = useState("Todas"),
    all = world.hltv.articles,
    kinds = ["Todas", ...new Set(all.map((a) => KIND[a.kind]))],
    // Um filtro que ficou sem matéria não pode deixar a página vazia.
    active = kinds.includes(filter) ? filter : "Todas",
    list = all.filter((a) => active === "Todas" || KIND[a.kind] === active),
    cover = list.reduce<(typeof list)[number] | null>(
      (best, a) => (!best || a.weight > best.weight ? a : best),
      null,
    );
  if (!cover) return <Empty>Nenhuma matéria publicada ainda.</Empty>;
  return (
    <>
      <div className="flex filters" role="group" aria-label="Categoria">
        {kinds.map((k) => (
          <button
            key={k}
            className={k === active ? "on" : ""}
            aria-pressed={k === active}
            onClick={() => pick(k)}
          >
            {k}
          </button>
        ))}
      </div>
      <div className="newsroom">
        <div>
          <article className="cover">
            <div className="coverPhoto">
              <small>
                Capa / {KIND[cover.kind]} / S{cover.season} semana {cover.week}
              </small>
              <h2>{cover.headline}</h2>
              <div className="flex">
                {cover.clubIds.slice(0, 4).map((id) => (
                  <Logo key={id} id={id} clubs={world.clubs} />
                ))}
              </div>
            </div>
            <p className="lead">{cover.lead}</p>
            {cover.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
            <small>{cover.byline}</small>
            <Comments list={cover.comments} />
          </article>
          <div className="bulletins">
            {list
              .filter((a) => a !== cover)
              .map((a) => (
                <article key={a.id}>
                  <small>
                    {KIND[a.kind]} / semana {a.week}
                  </small>
                  <strong>{a.headline}</strong>
                  <p>{a.lead}</p>
                  {a.paragraphs.map((p) => (
                    <p key={p}>{p}</p>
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
            <h2>
              Top 5 <a href={base + "ranking"}>Ranking completo ↗</a>
            </h2>
            <ol>
              {world.ranking.slice(0, 5).map((r) => (
                <li key={r.clubId}>
                  <b>#{r.rank}</b>
                  <Logo id={r.clubId} clubs={world.clubs} />
                  <span className="who">{r.name}</span>
                  <b>{r.points.toLocaleString("pt-BR")}</b>
                </li>
              ))}
            </ol>
          </section>
          <section className="ranked">
            <h2>
              Líderes <a href={base + "lideres"}>Estatísticas ↗</a>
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
                        <small>{label}</small>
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
  if (!list.length) return null;
  return (
    <details>
      <summary>Comentários ({list.length})</summary>
      {list.map((c) => (
        <p key={c.user + c.text}>
          <b>{c.user}</b> {c.text}
        </p>
      ))}
    </details>
  );
}
function Ranking({ world }: { world: PortalWorld }) {
  return (
    <section className="ranked">
      <h2>
        Ranking mundial <small>Top 40 / pontos VRS</small>
      </h2>
      <ol>
        {world.ranking.map((r) => (
          <li key={r.clubId} className={r.isUser ? "mine" : ""}>
            <b>#{r.rank}</b>
            <span
              className={"move " + r.trend}
              title={
                r.trend === "SAME"
                  ? "Mesma posição"
                  : (r.move > 0 ? "Subiu " : "Caiu ") + Math.abs(r.move)
              }
            >
              {r.trend === "UP"
                ? "▲ " + r.move
                : r.trend === "DOWN"
                  ? "▼ " + Math.abs(r.move)
                  : "="}
            </span>
            <Logo id={r.clubId} clubs={world.clubs} />
            <span className="who">
              <b>{r.name}</b>
              <small>
                {r.region}
                {r.isUser && " / seu clube"}
              </small>
            </span>
            <span className="form">
              {r.form.slice(-5).map((f, i) => (
                <span key={i} className={f}>
                  {f}
                </span>
              ))}
            </span>
            <b>{r.points.toLocaleString("pt-BR")}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}
function Leaders({ world }: { world: PortalWorld }) {
  const [metric, pick] = useState<HltvMetric>("RATING"),
    board = world.leaders(metric),
    info = METRICS.find((m) => m.id === metric)!,
    top = board.leaders[0];
  return (
    <>
      <div className="flex filters" role="group" aria-label="Métrica">
        {METRICS.map((m) => (
          <button
            key={m.id}
            className={m.id === metric ? "on" : ""}
            aria-pressed={m.id === metric}
            onClick={() => pick(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p>
        {info.hint}.{" "}
        {board.basis === "TEMPORADA"
          ? "Números desta temporada."
          : "A temporada ainda tem poucos mapas: valem os números de carreira."}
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
              <small>Líder em {info.label}</small>
              <strong>{top.nick}</strong>
              <strong className="orange">
                {metricText(metric, top.value)}
              </strong>
              <p>
                {top.clubName} / {top.nationality}
                {top.maps > 0 && ` / ${top.maps} mapas`}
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
function Interviews({ world }: { world: PortalWorld }) {
  const life = world.life;
  if (!life)
    return <NeedsCareer title="Entrevistas" what="responder à imprensa" />;
  const coach = world.id === "solo" ? "Coach" : "Diretoria";
  return (
    <>
      <p>
        Apoio da torcida: {Math.round(world.hltv.fanSupport)}%. Cada resposta
        vira manchete e mexe no vestiário.
      </p>
      {world.hltv.interviews.map((i) => {
        const answer = i.options.find((o) => o.id === i.answeredId),
          left = i.expiresAbsWeek - world.absWeek;
        return (
          <section key={i.id}>
            <small>
              {i.outlet} / {i.reporter} / semana {i.week}
              {i.status === "ABERTA" &&
                (left > 0
                  ? ` / responde em até ${left} sem.`
                  : " / última semana")}
            </small>
            <h2>{i.question}</h2>
            {i.status === "ABERTA" ? (
              <div className="choices">
                {i.options.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => life.answerInterview(i.id, o.id)}
                  >
                    “{o.quote}”
                    <small>
                      Moral {signed(o.effects.morale)} / Torcida{" "}
                      {signed(o.effects.fans)} / {coach}{" "}
                      {signed(o.effects.board)}
                    </small>
                  </button>
                ))}
              </div>
            ) : (
              <p>
                {answer ? (
                  <>
                    “{answer.quote}” <b className="orange">{answer.headline}</b>
                  </>
                ) : (
                  "Sem resposta. A pauta esfriou."
                )}
              </p>
            )}
          </section>
        );
      })}
    </>
  );
}
function Tournaments({ world }: { world: PortalWorld }) {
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
            {userMatch.tournamentName}{" "}
            <small className={userMatch.status === "AO_VIVO" ? "orange" : ""}>
              {
                {
                  EM_BREVE: "Em breve",
                  AO_VIVO: "Ao vivo",
                  ENCERRADA: "Encerrada",
                }[userMatch.status]
              }
            </small>
          </h2>
          <strong>
            {world.protagonist}{" "}
            {userMatch.status === "EM_BREVE"
              ? "×"
              : `${userMatch.scoreUser} × ${userMatch.scoreOpponent}`}{" "}
            {userMatch.opponentName}
          </strong>
          {userMatch.feed.slice(0, 8).map((f, i) => (
            <p key={i}>
              <b>{f.clock}</b> {f.text}
            </p>
          ))}
          {home && userMatch.status !== "ENCERRADA" && (
            <a
              className="action"
              href={
                home + (userMatch.status === "AO_VIVO" ? "/partida" : "/hub")
              }
            >
              {userMatch.status === "AO_VIVO"
                ? "Voltar à partida"
                : "Ir para o pré-jogo"}
            </a>
          )}
        </section>
      )}
      <div className="grid">
        {events.map((e) => (
          <section key={e.tournamentId} className={e.isUserEvent ? "mine" : ""}>
            <small>
              Tier {e.tier} / ${e.prizePoolK.toLocaleString("pt-BR")}k
              {e.isUserEvent && " / você joga aqui"}
            </small>
            <h2>{e.name}</h2>
            <p>
              {e.stageLabel} / {e.venueLabel}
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
      {!events.length && <Empty>O circuito está em pausa nesta semana.</Empty>}
      {results.length > 0 && (
        <section>
          <h2>Última rodada</h2>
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
  return (
    <div className="banner hallArt">
      <small>Portal do circuito</small>
      <h1>{title}</h1>
      <p>Comece uma carreira de técnico ou de jogador para {what}.</p>
      <a className="action" href="#hub">
        Escolher um modo
      </a>
    </div>
  );
}

/** Portal inteiro. base é o endereço da aba, terminado em barra: "#carreira/hltv/". */
export default function HltvPortalPanel({
  world,
  base,
  section,
}: {
  world: PortalWorld;
  base: string;
  section: string;
}) {
  const life = world.life,
    open = world.hltv.interviews.filter((i) => i.status === "ABERTA").length,
    unread = life?.immersion.phone.messages.filter((m) => !m.read).length,
    items = [
      { id: "noticias", label: "Notícias" },
      { id: "ranking", label: "Ranking" },
      { id: "lideres", label: "Líderes" },
      { id: "entrevistas", label: "Entrevistas", badge: life ? open : 0 },
      { id: "torneios", label: "Torneios" },
      { id: "pickem", label: "Pick'Em" },
      { id: "celular", label: "Celular", badge: unread },
      { id: "hall", label: "Hall da Fama" },
    ],
    tab = items.some((i) => i.id === section) ? section : "noticias";
  return (
    <div className="portal">
      <div className="row portalHead">
        <h2>
          HLTV <em>Vivo</em>
        </h2>
        <small>
          {world.label} / {world.protagonist} / S{world.season} semana{" "}
          {world.week}
        </small>
      </div>
      <Tabs label="Seções do portal" base={base} value={tab} items={items} />
      {tab === "noticias" && <News world={world} base={base} />}
      {tab === "ranking" && <Ranking world={world} />}
      {tab === "lideres" && <Leaders world={world} />}
      {tab === "entrevistas" && <Interviews world={world} />}
      {tab === "torneios" && <Tournaments world={world} />}
      {tab === "pickem" &&
        (life ? (
          <PickemPanel life={life} world={world} />
        ) : (
          <NeedsCareer title="Pick’Em" what="montar o seu Pick'Em" />
        ))}
      {tab === "celular" &&
        (life ? (
          <PhonePanel life={life} />
        ) : (
          <NeedsCareer title="Celular de bastidor" what="receber mensagens" />
        ))}
      {tab === "hall" &&
        (life ? (
          <HallOfFame life={life} world={world} />
        ) : (
          <NeedsCareer title="Hall da Fama" what="escrever a sua história" />
        ))}
    </div>
  );
}
