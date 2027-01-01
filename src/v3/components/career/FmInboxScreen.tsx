import { useI18n, t, td, tk } from "../../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import * as F from "../../engine/career/fmCareer";
import type { FmStop } from "../../engine/career/fmCareer";
import type { InboxLink, InboxMessage } from "../../engine/career/types";
import { weekArticles } from "../../engine/hltv/hltvEngine";
import { Icon } from "../CsIcons";
import { useArrivals } from "../motion/useArrivals";
import ClubLink from "../ClubLink";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import { headlineOf } from "../portal/tale";
import { newsWhen } from "../portal/text";
import type { PortalWorld } from "../portal/worlds";
import { Effects } from "./Effects";
import { DeskNames } from "./Desk";
import { StopLine } from "./FmDecisionFocus";
import FmSaleDecision, { SaleTerms } from "./FmSaleDecision";
import { BASE, fmHref, PHONE, REST } from "./fmRoutes";
import { choiceLabel, dayShort, deskLine, effectRows, mailSubject, namesOf, nickOf, outcomeText, signed, stopDetail } from "./fmText";
import { mapName, moneyK } from "./fmWeek";
import { isSale, mailPending } from "./overview";
import { orderText } from "./scoutText";
import StoryReader from "./story/StoryReader";
import { choiceText, letterText } from "./story/storyText";
import { useCompact } from "./useCompact";
import type { FmWeek } from "./fmWeek";

const CATEGORY: Record<InboxMessage["from"], { label: string; icon: string }> =
  {
    DIRETORIA: { label: tk("hltv.diretoria"), icon: "Caixa" },
    TECNICO: { label: tk("inbox.tecnico"), icon: "Tática" },
    JOGADOR: { label: tk("career.elenco"), icon: "Equipe" },
    OLHEIRO: { label: tk("career.mercado"), icon: "Olheiro" },
    TORNEIO: { label: tk("inbox.torneio"), icon: "MAJOR" },
    IMPRENSA: { label: tk("inbox.imprensa"), icon: "Rede" },
  };
const LINKS: Record<InboxLink, { href: string; label: string }> = {
  FINANCAS: { href: "#carreira/diretoria", label: tk("inbox.verFinancas") },
  TATICA: { href: "#carreira/tatica", label: tk("inbox.prepararNaTatica") },
  DEMO: { href: "#carreira/sala", label: tk("inbox.abrirSalaDeDemo") },
  CALENDARIO: { href: "#carreira/calendario", label: tk("inbox.verCalendario") },
  ELENCO: { href: "#carreira/elenco", label: tk("inbox.verElenco") },
  AGENDA: { href: fmHref("staff", REST), label: tk("tactics.treinoDaSemana") },
  MERCADO: { href: "#carreira/mercado", label: tk("inbox.verMercado") },
  ACADEMY: { href: "#carreira/academy", label: tk("academy.open") },
  SEDE: { href: BASE, label: tk("inbox.verSede") },
  HLTV: { href: "#carreira/draft5/noticias", label: tk("inbox.abrirHltv") },
};
/** Recados antigos sem destino tipado: o remetente decide. */
const FALLBACK: Partial<Record<InboxMessage["from"], InboxLink>> = {
  OLHEIRO: "MERCADO",
  DIRETORIA: "FINANCAS",
};
const previewOf = (s: F.FmCareerState, m: InboxMessage) => {
  if (m.desk) return namesOf(m.desk).map((id) => nickOf(s, id)).join(", ");
  if (m.story) {
    const { reply, params } = m.story;
    return reply && !reply.silent ? `${t("story.ui.you")}: ${choiceText(m.story, reply.choice, params)}` : letterText(m.story);
  }
  const d = m.decisionId ? F.findDecision(s, m.decisionId) : undefined;
  if (!d || !isSale(d)) return td(m.answerSummary ?? m.body);
  return F.isPending(d) ? t("fm.note.sale", { amount: moneyK(d.ref.priceK), nick: nickOf(s, d.ref.playerId) }) : outcomeText(s, d);
};
type Filter = "ALL" | "UNREAD" | "PENDING";

export default function FmInboxScreen({
  s,
  set,
  w,
  world,
  focusId,
  stops,
  halted,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  world: PortalWorld;
  focusId: string;
  stops: FmStop[];
  /** O avanço parou nesta fila. */
  halted: boolean;
}) {
  const { t } = useI18n();
  const home = useRef<HTMLDivElement>(null),
    listTop = useRef(0),
    compact = useCompact(home, 820),
    [filter, setFilter] = useState<Filter>("ALL"),
    [category, setCategory] = useState(""),
    [chosen, choose] = useState<string | null>(
      focusId && s.inbox.some((m) => m.id === focusId) ? focusId : null,
    ),
    [reading, read] = useState(!!focusId),
    // Recém-tratado continua visível no filtro até mudar a seleção.
    [sticky, keep] = useState<string | null>(focusId || null),
    [opened, follow] = useState(focusId),
    list = useRef<HTMLDivElement>(null),
    rows = useRef<HTMLUListElement>(null),
    pending = (m: InboxMessage) => mailPending(s, m),
    subjectOf = (m: InboxMessage) => mailSubject(s, m);
  useArrivals(rows);
  // Outra carta pedida pelo endereço: abre sem perder o filtro nem a rolagem da lista.
  if (focusId !== opened) {
    follow(focusId);
    if (s.inbox.some((m) => m.id === focusId)) {
      choose(focusId);
      keep(focusId);
      read(true);
    } else read(false);
  }
  const visible = useMemo(
    () =>
      s.inbox.filter(
        (m) =>
          (m.id === sticky ||
            filter === "ALL" ||
            (filter === "UNREAD" && !m.read) ||
            (filter === "PENDING" && mailPending(s, m))) &&
          (!category || m.from === category || m.id === sticky),
      ),
    [s, filter, category, sticky],
  );
  const selected =
    s.inbox.find((m) => m.id === chosen) ??
    (compact && !reading ? null : (visible[0] ?? null));
  const open = !compact || reading;
  // Ler é efeito, nunca render: abrir a carta marca como lida uma vez.
  useEffect(() => {
    if (selected && open && !selected.read)
      set(F.markInboxRead(s, selected.id));
  }, [selected?.id, open]); // eslint-disable-line react-hooks/exhaustive-deps
  const select = (id: string) => {
    const pane = home.current?.closest(".fm-work");
    if (compact && pane) {
      if (!reading) listTop.current = pane.scrollTop;
      requestAnimationFrame(() => pane.scrollTo(0, 0));
    }
    choose(id);
    keep(id);
    read(true);
  };
  const back = () => {
    read(false);
    requestAnimationFrame(() =>
      home.current?.closest(".fm-work")?.scrollTo(0, listTop.current),
    );
  };
  const counts = {
    ALL: s.inbox.length,
    UNREAD: s.inbox.filter((m) => !m.read).length,
    PENDING: s.inbox.filter(pending).length,
  };
  function onListKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [
        ...(list.current?.querySelectorAll<HTMLButtonElement>(".fm-mail-row") ??
          []),
      ],
      at = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    rows[
      Math.max(
        0,
        Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)),
      )
    ]?.focus();
  }
  const index = selected ? visible.findIndex((m) => m.id === selected.id) : -1,
    after = index >= 0 ? visible[index + 1] : undefined;
  return (
    <>
      <div
        className="fm-home"
        ref={home}
        data-compact={compact || undefined}
        data-pane={compact && reading ? "reader" : "list"}
      >
        <Context w={w} />
        <div className="fm-inbox">
          <div className="fm-mail-list" ref={list} onKeyDown={onListKey}>
            <div
              className="fm-filters"
              role="group"
              aria-label={t("inbox.filtrarMensagens")}
            >
              {(
                [
                  ["ALL", t("hltv.todas")],
                  ["UNREAD", t("inbox.naoLidas")],
                  ["PENDING", t("inbox.pendentes")],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  aria-pressed={filter === k}
                  onClick={() => {
                    setFilter(k);
                    keep(null);
                  }}
                >
                  {td(label)} <span className="fm-num">{counts[k]}</span>
                </button>
              ))}
              <select
                aria-label={t("hltv.categoria")}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">{t("inbox.categorias")}</option>
                {Object.entries(CATEGORY).map(([k, v]) => (
                  <option key={k} value={k}>
                    {td(v.label)}
                  </option>
                ))}
              </select>
            </div>
            {!s.inbox.length ? (
              <p className="fm-empty">{t("inbox.nenhumRecadoNestaSemana")}{" "}<a href="#carreira/calendario">{t("inbox.verCalendario")}</a> ·{" "}
                <a href="#carreira/tatica">{t("inbox.prepararNaTatica")}</a>
              </p>
            ) : !visible.length ? (
              <p className="fm-empty">{t("inbox.nadaNesteFiltro")}{" "}<button onClick={() => (setFilter("ALL"), setCategory(""))}>{t("inbox.verTodas")}</button>
              </p>
            ) : (
              <ul aria-label={t("backstage.mensagens")} ref={rows}>
                {visible.map((m) => (
                  <li key={m.id} data-row={m.id}>
                    <button
                      className="fm-mail-row"
                      data-category={m.from}
                      data-unread={!m.read || undefined}
                      data-pending={pending(m) || undefined}
                      aria-current={
                        selected?.id === m.id && open ? "true" : undefined
                      }
                      aria-controls="fm-reader"
                      aria-label={`${td(CATEGORY[m.from].label)}, ${td(m.senderName)}: ${subjectOf(m)}${!m.read ? t("inbox.naoLida") : ""}${pending(m) ? t("inbox.aguardaDecisao") : ""}`}
                      onClick={() => select(m.id)}
                    >
                      <small>
                        <span className="fm-cat">{td(CATEGORY[m.from].label)}</span>
                        <span>{td(m.senderName)}</span>
                        <span>{t("fm.week.short", { week: m.week })}</span>
                      </small>
                      <b>
                        <span className="fm-dot" aria-hidden="true" />
                        {subjectOf(m)}
                        {pending(m) && (
                          <span className="fm-decide" aria-hidden="true">
                            <Icon name="Voltar" size={14} />
                          </span>
                        )}
                      </b>
                      <span className="fm-preview">
                        {previewOf(s, m)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Reader
            key={open ? selected?.id : "none"}
            s={s}
            // A resposta pode trazer outra carta para o topo: a que está aberta continua aberta, com a reação à vista.
            set={(n) => {
              if (selected) {
                choose(selected.id);
                keep(selected.id);
              }
              set(n);
            }}
            m={open ? selected : null}
            stops={stops}
            halted={halted}
            position={index >= 0 ? t("inbox.nDe", { index: index + 1, total: visible.length }) : ""}
            onNext={after ? () => select(after.id) : undefined}
            onBack={compact ? back : undefined}
          />
        </div>
        <Wire s={s} world={world} />
      </div>
    </>
  );
}

/** Título da caixa e o caminho de volta ao confronto. O comando da semana fica só na barra. */
function Context({ w }: { w: FmWeek }) {
  const { t } = useI18n();
  const { fixture, record } = w.context;
  return (
    <div className="fm-title-row">
      <h1>{t("career.caixaDeEntrada")}</h1>
      {fixture && (
        <a href={fmHref("pre-jogo", fixture.key)}>
          {record
            ? `${w.club.tag} ${record.scoreUser}–${record.scoreOpponent} ${record.opponentName}`
            : `${w.club.tag} × ${w.opponent?.tag ?? "—"} · ${dayShort(F.MATCH_DAY)}`}
        </a>
      )}
    </div>
  );
}

/** Uma carta sozinha, fora da caixa. */
export function Letter({ s, set, id, stops, halted }: { s: F.FmCareerState; set: (n: F.FmCareerState) => void; id: string; stops: FmStop[]; halted: boolean }) {
  const m = s.inbox.find((x) => x.id === id);
  // Ler é efeito, nunca render.
  useEffect(() => {
    if (m && !m.read) set(F.markInboxRead(s, m.id));
  }, [m?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return m && <Reader s={s} set={set} m={m} stops={stops} halted={halted} position="" />;
}

function Reader({
  s,
  set,
  m,
  stops,
  halted,
  position,
  onNext,
  onBack,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  m: InboxMessage | null;
  stops: FmStop[];
  halted: boolean;
  position: string;
  onNext?: () => void;
  onBack?: () => void;
}) {
  const { t } = useI18n();
  const [said, say] = useState("");
  if (!m)
    return (
      <div className="fm-reader fm-reader-empty" id="fm-reader">
        <p>{t("inbox.selecioneUmaMensagem")}</p>
      </div>
    );
  const club = F.getUserClub(s),
    player = m.playerId
      ? club.players.find((p) => p.id === m.playerId)
      : undefined,
    link = m.link ?? FALLBACK[m.from],
    open = mailPending(s, m),
    linked = m.decisionId ? F.findDecision(s, m.decisionId) : undefined,
    sale = linked && isSale(linked) ? linked : undefined,
    press = m.pressId ? F.getDepth(s).press.find((p) => p.id === m.pressId) : undefined,
    recall = press?.recall,
    moved = press && (press.moved ?? press.answers.find((a) => a.tone === press.answeredTone)),
    frozen = press ? F.frozenByPress(s).map((p) => p.nick).join(", ") : "",
    // A carta que segura o dia: pela própria proposta, pelo prazo da resposta ou por quem esperava o mercado.
    stop = stops.find((x) => x.ref && (x.ref.kind === "SALE" ? x.ref.messageId === m.id : (x.ref.kind === "MAIL" || x.ref.kind === "MARKET") && x.ref.sourceId === m.id)),
    top = (
      <>
        {onBack && (
          <button className="fm-back" onClick={onBack}>
            <Icon name="Voltar" />{" "}{t("inbox.voltarALista")}</button>
        )}
        {stop && <StopLine s={s} stops={stops} stop={stop} halted={halted} />}
      </>
    ),
    skip = (stop?.ref?.kind === "MAIL" || stop?.ref?.kind === "MARKET") && F.getDecisionChoices(s, stop.id).includes("SKIP") && (
      <button className="fm-choice" onClick={() => set(F.resolveDecision(s, stop.id, "SKIP").state)}>
        {choiceLabel(s, stop.ref, "SKIP", "")}
      </button>
    ),
    profile = player && (
      <a className="fm-goto" href={"#carreira/elenco/" + encodeURIComponent(player.id)}>{t("inbox.verJogador")}</a>
    ),
    next = onNext && <button className="fm-textlink" onClick={onNext}>{t("inbox.proximaMensagem")}</button>;
  if (m.story)
    return (
      <StoryReader s={s} set={set} m={m} letter={m.story} top={top}
        // Entrevista depois da taça ou da queda não tem saída pela tangente: responder é parte do cargo.
        foot={<div className="fm-choices">{F.voiceOfArc(m.story.kind) === "IMPRENSA" ? stop && <small>{t("story.ui.pressAsks")}</small> : skip}{profile}<span className="st-pos">{next}<small>{position}</small></span></div>} />
    );
  return (
    <article
      className="fm-reader"
      id="fm-reader"
      aria-labelledby="fm-subject"
      data-category={m.from}
    >
      <div className="fm-reader-scroll" tabIndex={0} aria-label={t("inbox.mensagem")}>
        {top}
        <div className="fm-letterhead">
          {player && !sale ? (
            <Portrait
              nick={player.nick}
              playerId={player.id}
              displayClubId={club.id}
              clubs={s.clubs}
              size="sm"
            />
          ) : (
            <span className="fm-crest">
              {sale ? <ClubLink id={sale.ref.buyerId} clubs={s.clubs} crest><Logo id={sale.ref.buyerId} clubs={s.clubs} /></ClubLink> : <Logo id={club.id} clubs={s.clubs} />}
            </span>
          )}
          <div>
            <b>{td(m.senderName)}</b>
            <small>{t("inbox.paraTreinadorDeTS", { name: club.name, season: m.season, week: m.week })}</small>
          </div>
          <span className="fm-cat" data-category={m.from}>
            <Icon name={CATEGORY[m.from].icon} /> {td(CATEGORY[m.from].label)}
          </span>
        </div>
        <small className="fm-status">
          {m.answered ? t("inbox.respondida") : open ? t("inbox.aguardaSuaDecisao") : t("inbox.informe")}
          {m.mapId &&
            m.mapId !== s.selectedMapId &&
            m.kind && (" " + t("inbox.relatorioDaMapaAtual", { mapId: mapName(m.mapId), selectedMapId: mapName(s.selectedMapId) }))}
        </small>
        <h2 id="fm-subject" tabIndex={-1} data-fm-focus>
          {mailSubject(s, m)}
        </h2>
        {m.desk ? (
          <>
            <DeskNames s={s} set={set} letter={m.desk} />
            {F.deskLock(s) && <p className="fm-note">{deskLine(s)}</p>}
          </>
        ) : sale ? <SaleTerms s={s} d={sale} /> : <p className="fm-body">{td(m.body)}</p>}
        {recall && <Recall r={recall} />}
        {sale && sale.status !== "OPEN" && <p className="fm-answer">{outcomeText(s, sale)}</p>}
        {stop?.ref?.kind === "MAIL" && <p>{stopDetail(s, stop)}</p>}
        {m.answerSummary && !sale && <p className="fm-answer">{td(m.answerSummary)}</p>}
        {moved && (
          <Effects rows={([[t("inbox.moralDoElenco"), moved.morale], [t("career.quimica"), moved.chemistry], [t("hltv.diretoria"), moved.board], [t("press.torcida"), moved.fans], [t("press.rivalidade"), moved.rivalry]] as [string, number][]).filter(([, by]) => by)} />
        )}
      </div>
      <div className="fm-reader-actions">
        <div className="fm-choices" data-fm-answers>
          {open &&
            m.choices.map((c) => (
              <button
                key={c.id}
                className="fm-choice"
                disabled={!!c.scout && !!F.orderBlocker(s, c.scout)}
                onClick={() => {
                  const next = F.answerInboxMessage(s, m.id, c.id);
                  if (next === s) return;
                  set(next);
                  say(t("inbox.respostaEnviada", { label: td(c.label), responseSummary: td(next.inbox.find((x) => x.id === m.id)?.answerSummary ?? c.responseSummary) }));
                }}
              >
                <span>{td(c.label)}</span>
                {c.scout ? <small>{orderText(s, c.scout)}</small> : <Effects rows={effectRows(s, F.answerInboxMessage(s, m.id, c.id), m.playerId ?? undefined)} />}
                {frozen && c.id === "COBRAR_DESEMPENHO" && <small>{t("press.freezes", { nicks: frozen, by: signed(F.FROZEN_MORALE) })}</small>}
              </button>
            ))}
          {sale && F.isPending(sale) && <FmSaleDecision s={s} set={set} d={sale} />}
          {skip}
          {link && !sale && (
            <a className="fm-goto" href={LINKS[link].href}>
              {td(LINKS[link].label)}
            </a>
          )}
          {link !== "ELENCO" && profile}
          {m.playerId && !player && !sale && <small>{t("inbox.oJogadorJaDeixouOClube")}</small>}
        </div>
        <p className="fm-sr" aria-live="polite">
          {said}
        </p>
        {position && (
          <footer className="fm-reader-foot">
            <small>{position}</small>
            {next}
          </footer>
        )}
      </div>
    </article>
  );
}

/** A frase que o técnico disse antes do jogo, e o que o placar fez com ela. */
function Recall({ r }: { r: F.PressRecall }) {
  const { t } = useI18n();
  return (
    <blockquote className="fm-recall" data-kept={r.kept || undefined}>
      <small>{t("press.recall", { season: r.season, week: r.week })}</small>
      <p>“{td(r.label)}”</p>
      <b>{t(r.kept ? "press.kept" : "press.lost")}</b>
      <Effects rows={[[t("press.torcida"), r.fans], [t("hltv.diretoria"), r.board]]} />
    </blockquote>
  );
}

function Wire({ s, world }: { s: F.FmCareerState; world: PortalWorld }) {
  const { t } = useI18n();
  return (
    <details className="fm-wire" open>
      <summary>{t("inbox.hltvVivoEBastidor")}{" "}<small>{t("inbox.maisDaSemana")}</small>
      </summary>
      <div className="fm-wire-body">
        <div>
          {[...weekArticles(world.hltv.articles, world.absWeek)].sort((x, y) => y.weight - x.weight).slice(0, 4).map((a) => (
            <article key={a.id}>
              <small>{newsWhen(a, world)}</small>
              <b><a href={fmHref("hltv", "noticia", a.id)}>{headlineOf(a)}</a></b>
            </article>
          ))}
        </div>
        <div>
          {s.news.slice(0, 3).map((n) => (
            <article key={n.id}>
              <small>{td(n.category)}</small>
              <b>{td(n.title)}</b>
              <p>{td(n.body)}</p>
            </article>
          ))}
        </div>
      </div>
      <div className="flex">
        <a href="#carreira/draft5/ranking">{t("hltv.ranking")}</a>
        <a href="#carreira/draft5/pickem">{t("hltv.pickEm2")}</a>
        <a href="#carreira/draft5/hall">{t("app.hallDaFama")}</a>
        {world.life && <a href={PHONE}>{t("inbox.bastidor")}</a>}
      </div>
    </details>
  );
}
