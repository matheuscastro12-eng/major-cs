import { useI18n, t, td, tk } from "../../i18n";
import { Press } from "./Pressure";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import * as F from "../../engine/career/fmCareer";
import type { InboxLink, InboxMessage } from "../../engine/career/types";
import { Icon } from "../CsIcons";
import { FormMark } from "./FormMark";
import Portrait, { Logo } from "../PlayerJerseyPortrait";
import type { PortalWorld } from "../portal/worlds";
import type { WeekCommand } from "../CareerFmShell";
import { mapName } from "./fmWeek";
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
  TATICA: { href: "#carreira/tatica", label: tk("inbox.prepararNaPrancheta") },
  DEMO: { href: "#carreira/sala", label: tk("inbox.abrirSalaDeDemo") },
  CALENDARIO: { href: "#carreira/calendario", label: tk("inbox.verCalendario") },
  ELENCO: { href: "#carreira/elenco", label: tk("inbox.verElenco") },
  MERCADO: { href: "#carreira/mercado", label: tk("inbox.verMercado") },
  HLTV: { href: "#carreira/hltv/noticias", label: tk("inbox.abrirHltv") },
};
/** Recados antigos sem destino tipado: o remetente decide. */
const FALLBACK: Partial<Record<InboxMessage["from"], InboxLink>> = {
  OLHEIRO: "MERCADO",
  DIRETORIA: "FINANCAS",
};
const pending = (m: InboxMessage) => !m.answered && m.choices.length > 0;
type Filter = "ALL" | "UNREAD" | "PENDING";

/** Largura compacta: a caixa mostra um painel por vez. Mede o próprio painel, não a janela. */
function useCompact(ref: RefObject<HTMLElement | null>) {
  const [compact, setCompact] = useState(() => innerWidth < 900);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () => setCompact(el.clientWidth < 820);
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return compact;
}

export default function FmInboxScreen({
  s,
  set,
  w,
  cmd,
  world,
  focusId,
  onPhone,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  w: FmWeek;
  cmd: WeekCommand;
  world: PortalWorld;
  focusId: string;
  onPhone: () => void;
}) {
  const { t } = useI18n();
  const home = useRef<HTMLDivElement>(null),
    listTop = useRef(0),
    compact = useCompact(home),
    [filter, setFilter] = useState<Filter>("ALL"),
    [category, setCategory] = useState(""),
    [chosen, choose] = useState<string | null>(
      focusId && s.inbox.some((m) => m.id === focusId) ? focusId : null,
    ),
    [reading, read] = useState(!!focusId),
    // Recém-tratado continua visível no filtro até mudar a seleção.
    [sticky, keep] = useState<string | null>(null),
    list = useRef<HTMLDivElement>(null);
  const visible = useMemo(
    () =>
      s.inbox.filter(
        (m) =>
          (m.id === sticky ||
            filter === "ALL" ||
            (filter === "UNREAD" && !m.read) ||
            (filter === "PENDING" && pending(m))) &&
          (!category || m.from === category),
      ),
    [s.inbox, filter, category, sticky],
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
      <Press s={s} set={set} />
      <div
        className="fm-home"
        ref={home}
        data-compact={compact || undefined}
        data-pane={compact && reading ? "reader" : "list"}
      >
        <Context s={s} w={w} cmd={cmd} />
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
              <p className="fm-empty">{t("inbox.nenhumRecadoNestaSemana")}{" "}<a href="#carreira/calendario">{t("career.verAgenda")}</a> ·{" "}
                <a href="#carreira/tatica">{t("inbox.preparacao")}</a>
              </p>
            ) : !visible.length ? (
              <p className="fm-empty">{t("inbox.nadaNesteFiltro")}{" "}<button onClick={() => (setFilter("ALL"), setCategory(""))}>{t("inbox.verTodas")}</button>
              </p>
            ) : (
              <ul aria-label={t("backstage.mensagens")}>
                {visible.map((m) => (
                  <li key={m.id}>
                    <button
                      className="fm-mail-row"
                      data-category={m.from}
                      data-unread={!m.read || undefined}
                      data-pending={pending(m) || undefined}
                      aria-current={
                        selected?.id === m.id && open ? "true" : undefined
                      }
                      aria-controls="fm-reader"
                      aria-label={`${td(CATEGORY[m.from].label)}, ${td(m.senderName)}: ${td(m.subject)}${!m.read ? t("inbox.naoLida") : ""}${pending(m) ? t("inbox.aguardaDecisao") : ""}`}
                      onClick={() => select(m.id)}
                    >
                      <small>
                        <span className="fm-cat">{td(CATEGORY[m.from].label)}</span>
                        <span>{td(m.senderName)}</span>
                        <span>S{m.week}</span>
                      </small>
                      <b>
                        <span className="fm-dot" aria-hidden="true" />
                        {td(m.subject)}
                        {pending(m) && (
                          <span className="fm-decide" aria-hidden="true">
                            <Icon name="Voltar" size={14} />
                          </span>
                        )}
                      </b>
                      <span className="fm-preview">
                        {td(m.answerSummary ?? m.body)}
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
            set={set}
            m={open ? selected : null}
            position={index >= 0 ? t("inbox.nDe", { index: index + 1, total: visible.length }) : ""}
            onNext={after ? () => select(after.id) : undefined}
            onBack={compact ? back : undefined}
          />
        </div>
        <Wire s={s} world={world} onPhone={onPhone} />
      </div>
    </>
  );
}

function Context({
  s,
  w,
  cmd,
}: {
  s: F.FmCareerState;
  w: FmWeek;
  cmd: WeekCommand;
}) {
  const { t } = useI18n();
  const c = w.club,
    o = w.opponent,
    form = c.form.slice(-5),
    slots = [...Array(5 - form.length).fill(null), ...form] as (
      string | null
    )[],
    meters = [
      {
        label: t("career.moral"),
        value: w.morale,
        bad: w.morale < 45,
        note: t("inbox.moralBaixa"),
      },
      { label: t("career.quimica"), value: s.chemistry, bad: false, note: "" },
      {
        label: t("roster.fadiga"),
        value: w.fatigue,
        bad: w.fatigue > 65,
        note: t("inbox.cansacoAlto"),
      },
    ],
    result = w.lastThisWeek,
    missing = 5 - w.starters.length,
    playing = w.action === "JOGAR",
    // O complemento sai do valor já arredondado: a régua sempre fecha em 100.
    odds = playing && w.chance !== null ? w.chance : null;
  return (
    <div className="fm-context">
      <div className="fm-title-row">
        <h1>{t("career.caixaDeEntrada")}</h1>
        <a
          className="fm-five"
          href="#carreira/elenco"
          aria-label={t("inbox.verOQuintetoNoElenco")}
        >
          {w.starters.map((p) => (
            <Portrait
              key={p.id}
              nick={p.nick}
              playerId={p.id}
              displayClubId={c.id}
              clubs={s.clubs}
              size="sm"
            />
          ))}
        </a>
      </div>
      <section className="fm-matchband" aria-label={t("inbox.partidaDaSemana")}>
        <div className="fm-band-event">
          {o && (
            <img
              src={`${import.meta.env.BASE_URL}maps3d/${w.mapId}_radar.png`}
              alt=""
            />
          )}
          <b>{w.tournament?.name ?? t("career.pausaNoCircuito")}</b>
          <span>
            {o ? `${td(w.venue?.arena) ?? t("landing.online")} · ${s.veto.format}` : t("inbox.semConfrontoOficial")}
          </span>
          {o && (
            <span>
              {mapName(w.mapId)}
              {!w.mapConfirmed && ` ${t("inbox.prevista")}`}
            </span>
          )}
        </div>
        <div className="fm-band-teams">
          {o ? (
            <>
              <div className="fm-versus">
                <span className="fm-team">
                  <span className="fm-crest">
                    <Logo id={c.id} clubs={s.clubs} />
                  </span>
                  <b title={c.name}>{c.tag}</b>
                </span>
                {result ? (
                  <span
                    className="fm-band-score"
                    data-result={result.result}
                    aria-label={t("inbox.porA", { value: result.result === "V" ? t("ut.vitoria") : t("ut.derrota"), scoreUser: result.scoreUser, scoreOpponent: result.scoreOpponent })}
                  >
                    {result.scoreUser}–{result.scoreOpponent}
                  </span>
                ) : (
                  <span className="fm-band-vs">{t("inbox.vs")}</span>
                )}
                <span className="fm-team">
                  <b title={o.name}>{o.tag}</b>
                  <span className="fm-crest">
                    <Logo id={o.id} clubs={s.clubs} />
                  </span>
                </span>
              </div>
              {odds !== null && (
                <div className="fm-odds">
                  <b>{odds}%</b>
                  <span
                    className="fm-odds-bar"
                    role="img"
                    aria-label={t("inbox.estimativaDoModelo", { tag: c.tag, odds, tag2: o.tag, value: 100 - odds })}
                  >
                    <span style={{ width: `${odds}%` }} />
                  </span>
                  <b>{100 - odds}%</b>
                  <small>{t("inbox.estimativaDoModelo2", { crowd: w.crowd && (" " + t("inbox.publicoEm", { userPct: w.crowd.userPct, tag: c.tag })) })}</small>
                </div>
              )}
              {result && (
                <small className="fm-band-note">{t("inbox.vrs", { value: result.result === "V" ? t("ut.vitoria") : t("ut.derrota"), value2: result.vrsDelta >= 0 ? "+" : "", vrsDelta: result.vrsDelta })}</small>
              )}
            </>
          ) : (
            <p>
              <b>{t("inbox.semanaDePausa")}</b>{t("inbox.useASessaoDeTreinoAntes")}</p>
          )}
        </div>
        <div className="fm-band-action">
          {playing && missing > 0 ? (
            <>
              <a className="fm-cta" href="#carreira/elenco">{t("inbox.escalarTitulares")}{" "}<Icon name="Avançar" size={20} />
              </a>
              <small>
                {missing === 1 ? t("inbox.falta1TitularParaJogar") : t("inbox.faltamTitularesParaJogar", { missing })}
              </small>
            </>
          ) : (
            <>
              <button className="fm-cta" onClick={cmd.run}>
                {playing || w.action === "RETOMAR" || w.action === "RESULTADO" ? td(cmd.subtitle) : t("inbox.avancar", { subtitle: td(cmd.subtitle) })}
                <Icon name="Avançar" size={20} />
              </button>
              {cmd.delegate ? (
                <button className="fm-textlink" onClick={cmd.delegate}>{t("career.delegarAoAssistente")}</button>
              ) : result ? (
                <a className="fm-textlink" href="#carreira/hltv/entrevistas">{t("inbox.lerColetiva")}</a>
              ) : (
                <a className="fm-textlink" href="#carreira/tatica">
                  {o ? t("career.prepararVetoEPrancheta") : t("inbox.planejarTreino")}
                </a>
              )}
            </>
          )}
        </div>
      </section>
      <div className="fm-strip" role="group" aria-label={t("inbox.estadoDoTime")}>
        <div className="fm-strip-item">
          <span>{t("roster.forma")}</span>
          <span
            className="fm-formline"
            role="group"
            aria-label={t("inbox.formaRecenteMaisRecenteADireita")}
          >
            {slots.map((r, i) => (
              <FormMark key={i} r={r} />
            ))}
          </span>
        </div>
        {meters.map((k) => (
          <div
            className="fm-strip-item"
            key={k.label}
            data-bad={k.bad || undefined}
          >
            <span>{td(k.label)}</span>
            <b>{Math.round(k.value)}</b>
            <progress
              max={100}
              value={k.value}
              aria-label={t("inbox.de100", { label: td(k.label), value: Math.round(k.value) })}
            />
            {k.bad && <small>{td(k.note)}</small>}
          </div>
        ))}
      </div>
    </div>
  );
}

function Reader({
  s,
  set,
  m,
  position,
  onNext,
  onBack,
}: {
  s: F.FmCareerState;
  set: (n: F.FmCareerState) => void;
  m: InboxMessage | null;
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
    open = pending(m);
  return (
    <article
      className="fm-reader"
      id="fm-reader"
      aria-labelledby="fm-subject"
      data-category={m.from}
    >
      <div className="fm-reader-scroll" tabIndex={0} aria-label={t("inbox.mensagem")}>
        {onBack && (
          <button className="fm-back" onClick={onBack}>
            <Icon name="Voltar" />{" "}{t("inbox.voltarALista")}</button>
        )}
        <div className="fm-letterhead">
          {player ? (
            <Portrait
              nick={player.nick}
              playerId={player.id}
              displayClubId={club.id}
              clubs={s.clubs}
              size="sm"
            />
          ) : (
            <span className="fm-crest">
              <Logo id={club.id} clubs={s.clubs} />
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
        <h2 id="fm-subject">{td(m.subject)}</h2>
        <p className="fm-body">{td(m.body)}</p>
        {m.answerSummary && <p className="fm-answer">{td(m.answerSummary)}</p>}
      </div>
      <div className="fm-reader-actions">
        <div className="fm-choices">
          {open &&
            m.choices.map((c) => (
              <button
                key={c.id}
                className="fm-choice"
                onClick={() => {
                  const next = F.answerInboxMessage(s, m.id, c.id);
                  if (next === s) return;
                  set(next);
                  say(t("inbox.respostaEnviada", { label: td(c.label), responseSummary: td(c.responseSummary) }));
                }}
              >
                <span>{td(c.label)}</span>
                <Effects rows={impact(s, m, c.id)} />
              </button>
            ))}
          {link && (
            <a className="fm-goto" href={LINKS[link].href}>
              {td(LINKS[link].label)}
            </a>
          )}
          {player && link !== "ELENCO" && (
            <a
              className="fm-goto"
              href={"#carreira/elenco/" + encodeURIComponent(player.id)}
            >{t("inbox.verJogador")}</a>
          )}
          {m.playerId && !player && <small>{t("inbox.oJogadorJaDeixouOClube")}</small>}
        </div>
        <p className="fm-sr" aria-live="polite">
          {said}
        </p>
        <footer className="fm-reader-foot">
          <small>{position}</small>
          {onNext && (
            <button className="fm-textlink" onClick={onNext}>{t("inbox.proximaMensagem")}</button>
          )}
        </footer>
      </div>
    </article>
  );
}

/** Efeito previsto junto da opção: vale igual para mouse, toque e teclado. */
function Effects({ rows }: { rows: [string, number][] }) {
  const { t } = useI18n();
  return (
    <span className="fm-effects">
      {rows.length ? (
        rows.map(([k, v]) => (
          <span key={k} data-tone={v > 0 ? "up" : "down"}>
            {k} {v > 0 ? "+" : "−"}
            {Math.abs(v)}
          </span>
        ))
      ) : (
        <span>{t("inbox.semEfeitoPrevisto")}</span>
      )}
    </span>
  );
}

/** Projeção pura: responde numa cópia e compara, sem gravar. */
function impact(
  s: F.FmCareerState,
  m: InboxMessage,
  choiceId: string,
): [string, number][] {
  const next = F.answerInboxMessage(s, m.id, choiceId);
  if (next === s) return [];
  const before = F.getUserClub(s).players,
    after = F.getUserClub(next).players,
    moraleOf = (list: typeof before) =>
      m.playerId
        ? (list.find((p) => p.id === m.playerId)?.morale ?? 0)
        : list.reduce((a, p) => a + p.morale, 0) / Math.max(1, list.length),
    rows: [string, number][] = [
      [
        m.playerId ? t("inbox.moralDoJogador") : t("inbox.moralDoElenco"),
        Math.round(moraleOf(after) - moraleOf(before)),
      ],
      [t("career.quimica"), Math.round(next.chemistry - s.chemistry)],
      [t("hltv.diretoria"), Math.round(next.board.confidence - s.board.confidence)],
    ];
  return rows.filter(([, v]) => v !== 0);
}

function Wire({
  s,
  world,
  onPhone,
}: {
  s: F.FmCareerState;
  world: PortalWorld;
  onPhone: () => void;
}) {
  const { t } = useI18n();
  return (
    <details className="fm-wire" open>
      <summary>{t("inbox.hltvVivoEBastidor")}{" "}<small>{t("inbox.maisDaSemana")}</small>
      </summary>
      <div className="fm-wire-body">
        <div>
          {world.hltv.articles.slice(0, 4).map((a) => (
            <article key={a.id}>
              <small>{t("inbox.hltvSemana", { week: a.week })}</small>
              <b>{td(a.headline)}</b>
            </article>
          ))}
        </div>
        <div>
          {s.news.slice(0, 3).map((n) => (
            <article key={n.id}>
              <small>{n.category}</small>
              <b>{td(n.title)}</b>
              <p>{td(n.body)}</p>
            </article>
          ))}
        </div>
      </div>
      <div className="flex">
        <a href="#carreira/hltv/ranking">{t("hltv.ranking")}</a>
        <a href="#carreira/hltv/pickem">{t("hltv.pickEm2")}</a>
        <a href="#carreira/hltv/hall">{t("app.hallDaFama")}</a>
        {world.life && <button onClick={onPhone}>{t("inbox.bastidor")}</button>}
      </div>
    </details>
  );
}
