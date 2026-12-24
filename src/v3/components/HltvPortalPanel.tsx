import { useI18n, td } from "../i18n";
import type { HltvInterviewOption } from "../engine/hltv/hltvEngine";
import { PhonePanel } from "./BackstageOverlays";
import ArticlePage, { Archive } from "./portal/ArticlePage";
import EventsPage from "./portal/EventsPage";
import Front from "./portal/Front";
import HallOfFame from "./portal/HallOfFame";
import MatchesPage from "./portal/MatchesPage";
import MatchPage from "./portal/MatchPage";
import PickemPanel from "./portal/PickemPanel";
import PlayerPage from "./portal/PlayerPage";
import PlayersPage from "./portal/PlayersPage";
import RankingPage from "./portal/RankingPage";
import TeamPage from "./portal/TeamPage";
import TransfersPage from "./portal/TransfersPage";
import type { PortalWorld, PressLine } from "./portal/worlds";
import { Tabs } from "./ui";
import "./portal/hltv.css";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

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

/** Fora da carreira o item chega como está no endereço. Texto que não decodifica fica como veio. */
const decoded = (raw: string) => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/** Endereço que mudou de nome. */
const OLD: Record<string, string> = { lideres: "jogadores", torneios: "eventos" };
/** Têm endereço, não aba, e acendem a aba de onde vêm. Entrevista e celular moram na caixa de entrada e no menu. */
const QUIET: Record<string, string> = { arquivo: "noticias", noticia: "noticias", partida: "partidas", time: "ranking", jogador: "jogadores", entrevistas: "", celular: "" };

/** Uma matéria, uma partida, um time ou um jogador, sem o resto do portal em volta: é o que abre por cima de outra tela. */
function PortalItem({ world, base, section, id }: { world: PortalWorld; base: string; section: string; id: string }) {
  switch (section) {
    case "noticia":
      return <ArticlePage world={world} base={base} id={id} />;
    case "partida":
      return <MatchPage world={world} base={base} id={id} />;
    case "time":
      return <TeamPage world={world} base={base} id={id} />;
    case "jogador":
      return <PlayerPage world={world} base={base} id={id} />;
    default:
      return null;
  }
}

/** Portal inteiro. base é o endereço da aba, terminado em barra: "#carreira/hltv/". */
export default function HltvPortalPanel({
  world,
  base,
  section,
  itemId: rawItem = "",
}: {
  world: PortalWorld;
  base: string;
  section: string;
  /** O que a seção abre: a matéria, a entrevista, a mensagem. */
  itemId?: string;
}) {
  const { t } = useI18n(),
    life = world.life,
    itemId = decoded(rawItem),
    items = [
      { id: "noticias", label: t("hltv.noticias") },
      { id: "partidas", label: t("hltv.partidas") },
      { id: "ranking", label: t("hltv.ranking") },
      { id: "jogadores", label: t("hltv.jogadores") },
      { id: "eventos", label: t("hltv.eventos") },
      // Só a carreira de técnico tem mercado para contar.
      ...(world.id === "carreira" ? [{ id: "transferencias", label: t("hltv.transfers") }] : []),
    ],
    extras = [
      { id: "pickem", label: t("hltv.pickEm") },
      { id: "hall", label: t("app.hallDaFama") },
    ],
    asked = OLD[section] ?? section,
    known = [...items, ...extras].some((i) => i.id === asked),
    tab = known || asked in QUIET ? asked : "noticias";
  return (
    <div className="hl">
      <div className="hl-head">
        <h1>{t("hltv.hltv")}</h1>
        <Tabs label={t("hltv.secoesDoPortal")} base={base} value={QUIET[tab] ?? tab} items={items} />
        <div className="hl-extras">
          {extras.map((x) => <a key={x.id} href={base + x.id} aria-current={tab === x.id ? "page" : undefined}>{x.label}</a>)}
        </div>
      </div>
      <div data-screen-in>
      {tab === "noticias" && <Front world={world} base={base} />}
      <PortalItem world={world} base={base} section={tab} id={itemId} />
      {tab === "arquivo" && <Archive world={world} base={base} topic={itemId} />}
      {tab === "partidas" && <MatchesPage world={world} base={base} week={itemId} />}
      {tab === "ranking" && <RankingPage world={world} base={base} />}
      {tab === "jogadores" && <PlayersPage world={world} base={base} />}
      {tab === "eventos" && <EventsPage world={world} />}
      {tab === "transferencias" && <TransfersPage world={world} base={base} />}
      {tab === "entrevistas" && <Interviews world={world} focusId={itemId} />}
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
