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
    DIRETORIA: { label: "Diretoria", icon: "Caixa" },
    TECNICO: { label: "Técnico", icon: "Tática" },
    JOGADOR: { label: "Elenco", icon: "Equipe" },
    OLHEIRO: { label: "Mercado", icon: "Olheiro" },
    TORNEIO: { label: "Torneio", icon: "MAJOR" },
    IMPRENSA: { label: "Imprensa", icon: "Rede" },
  };
const LINKS: Record<InboxLink, { href: string; label: string }> = {
  FINANCAS: { href: "#carreira/diretoria", label: "Ver finanças" },
  TATICA: { href: "#carreira/tatica", label: "Preparar na prancheta" },
  DEMO: { href: "#carreira/sala", label: "Abrir Sala de Demo" },
  CALENDARIO: { href: "#carreira/calendario", label: "Ver calendário" },
  ELENCO: { href: "#carreira/elenco", label: "Ver elenco" },
  MERCADO: { href: "#carreira/mercado", label: "Ver mercado" },
  HLTV: { href: "#carreira/hltv/noticias", label: "Abrir HLTV" },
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
              aria-label="Filtrar mensagens"
            >
              {(
                [
                  ["ALL", "Todas"],
                  ["UNREAD", "Não lidas"],
                  ["PENDING", "Pendentes"],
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
                  {label} <span className="fm-num">{counts[k]}</span>
                </button>
              ))}
              <select
                aria-label="Categoria"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Categorias</option>
                {Object.entries(CATEGORY).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            {!s.inbox.length ? (
              <p className="fm-empty">
                Nenhum recado nesta semana.{" "}
                <a href="#carreira/calendario">Ver agenda</a> ·{" "}
                <a href="#carreira/tatica">Preparação</a>
              </p>
            ) : !visible.length ? (
              <p className="fm-empty">
                Nada neste filtro.{" "}
                <button onClick={() => (setFilter("ALL"), setCategory(""))}>
                  Ver todas
                </button>
              </p>
            ) : (
              <ul aria-label="Mensagens">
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
                      aria-label={`${CATEGORY[m.from].label}, ${m.senderName}: ${m.subject}${!m.read ? ", não lida" : ""}${pending(m) ? ", aguarda decisão" : ""}`}
                      onClick={() => select(m.id)}
                    >
                      <small>
                        <span className="fm-cat">{CATEGORY[m.from].label}</span>
                        <span>{m.senderName}</span>
                        <span>S{m.week}</span>
                      </small>
                      <b>
                        <span className="fm-dot" aria-hidden="true" />
                        {m.subject}
                        {pending(m) && (
                          <span className="fm-decide" aria-hidden="true">
                            <Icon name="Voltar" size={14} />
                          </span>
                        )}
                      </b>
                      <span className="fm-preview">
                        {m.answerSummary ?? m.body}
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
            position={index >= 0 ? `${index + 1} de ${visible.length}` : ""}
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
  const c = w.club,
    o = w.opponent,
    form = c.form.slice(-5),
    slots = [...Array(5 - form.length).fill(null), ...form] as (
      string | null
    )[],
    meters = [
      {
        label: "Moral",
        value: w.morale,
        bad: w.morale < 45,
        note: "Moral baixa",
      },
      { label: "Química", value: s.chemistry, bad: false, note: "" },
      {
        label: "Fadiga",
        value: w.fatigue,
        bad: w.fatigue > 65,
        note: "Cansaço alto",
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
        <h1>Caixa de Entrada</h1>
        <a
          className="fm-five"
          href="#carreira/elenco"
          aria-label="Ver o quinteto no Elenco"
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
      <section className="fm-matchband" aria-label="Partida da semana">
        <div className="fm-band-event">
          {o && (
            <img
              src={`${import.meta.env.BASE_URL}maps3d/${w.mapId}_radar.png`}
              alt=""
            />
          )}
          <b>{w.tournament?.name ?? "Pausa no circuito"}</b>
          <span>
            {o
              ? `${w.venue?.arena ?? "Online"} · ${s.veto.format}`
              : "Sem confronto oficial"}
          </span>
          {o && (
            <span>
              {mapName(w.mapId)}
              {!w.mapConfirmed && " prevista"}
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
                    aria-label={`${result.result === "V" ? "Vitória" : "Derrota"} por ${result.scoreUser} a ${result.scoreOpponent}`}
                  >
                    {result.scoreUser}–{result.scoreOpponent}
                  </span>
                ) : (
                  <span className="fm-band-vs">vs</span>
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
                    aria-label={`Estimativa do modelo: ${c.tag} ${odds}%, ${o.tag} ${100 - odds}%`}
                  >
                    <span style={{ width: `${odds}%` }} />
                  </span>
                  <b>{100 - odds}%</b>
                  <small>
                    Estimativa do modelo
                    {w.crowd && ` · Público ${w.crowd.userPct}% em ${c.tag}`}
                  </small>
                </div>
              )}
              {result && (
                <small className="fm-band-note">
                  {result.result === "V" ? "Vitória" : "Derrota"} · VRS{" "}
                  {result.vrsDelta >= 0 ? "+" : ""}
                  {result.vrsDelta}
                </small>
              )}
            </>
          ) : (
            <p>
              <b>Semana de pausa</b>
              Use a sessão de treino antes de avançar.
            </p>
          )}
        </div>
        <div className="fm-band-action">
          {playing && missing > 0 ? (
            <>
              <a className="fm-cta" href="#carreira/elenco">
                Escalar titulares <Icon name="Avançar" size={20} />
              </a>
              <small>
                {missing === 1
                  ? "Falta 1 titular para jogar"
                  : `Faltam ${missing} titulares para jogar`}
              </small>
            </>
          ) : (
            <>
              <button className="fm-cta" onClick={cmd.run}>
                {playing || w.action === "RETOMAR" || w.action === "RESULTADO"
                  ? cmd.subtitle
                  : `Avançar: ${cmd.subtitle}`}
                <Icon name="Avançar" size={20} />
              </button>
              {cmd.delegate ? (
                <button className="fm-textlink" onClick={cmd.delegate}>
                  Delegar ao assistente
                </button>
              ) : result ? (
                <a className="fm-textlink" href="#carreira/hltv/entrevistas">
                  Ler coletiva
                </a>
              ) : (
                <a className="fm-textlink" href="#carreira/tatica">
                  {o ? "Preparar veto e prancheta" : "Planejar treino"}
                </a>
              )}
            </>
          )}
        </div>
      </section>
      <div className="fm-strip" role="group" aria-label="Estado do time">
        <div className="fm-strip-item">
          <span>Forma</span>
          <span
            className="fm-formline"
            role="group"
            aria-label="Forma recente, mais recente à direita"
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
            <span>{k.label}</span>
            <b>{Math.round(k.value)}</b>
            <progress
              max={100}
              value={k.value}
              aria-label={`${k.label}: ${Math.round(k.value)} de 100`}
            />
            {k.bad && <small>{k.note}</small>}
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
  const [said, say] = useState("");
  if (!m)
    return (
      <div className="fm-reader fm-reader-empty" id="fm-reader">
        <p>Selecione uma mensagem.</p>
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
      <div className="fm-reader-scroll" tabIndex={0} aria-label="Mensagem">
        {onBack && (
          <button className="fm-back" onClick={onBack}>
            <Icon name="Voltar" /> Voltar à lista
          </button>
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
            <b>{m.senderName}</b>
            <small>
              Para: treinador de {club.name} · T{m.season} S{m.week}
            </small>
          </div>
          <span className="fm-cat" data-category={m.from}>
            <Icon name={CATEGORY[m.from].icon} /> {CATEGORY[m.from].label}
          </span>
        </div>
        <small className="fm-status">
          {m.answered ? "Respondida" : open ? "Aguarda sua decisão" : "Informe"}
          {m.mapId &&
            m.mapId !== s.selectedMapId &&
            m.kind &&
            ` · Relatório da ${mapName(m.mapId)} · mapa atual ${mapName(s.selectedMapId)}`}
        </small>
        <h2 id="fm-subject">{m.subject}</h2>
        <p className="fm-body">{m.body}</p>
        {m.answerSummary && <p className="fm-answer">{m.answerSummary}</p>}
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
                  say(`Resposta enviada: ${c.label}. ${c.responseSummary}`);
                }}
              >
                <span>{c.label}</span>
                <Effects rows={impact(s, m, c.id)} />
              </button>
            ))}
          {link && (
            <a className="fm-goto" href={LINKS[link].href}>
              {LINKS[link].label}
            </a>
          )}
          {player && link !== "ELENCO" && (
            <a
              className="fm-goto"
              href={"#carreira/elenco/" + encodeURIComponent(player.id)}
            >
              Ver jogador
            </a>
          )}
          {m.playerId && !player && <small>O jogador já deixou o clube.</small>}
        </div>
        <p className="fm-sr" aria-live="polite">
          {said}
        </p>
        <footer className="fm-reader-foot">
          <small>{position}</small>
          {onNext && (
            <button className="fm-textlink" onClick={onNext}>
              Próxima mensagem
            </button>
          )}
        </footer>
      </div>
    </article>
  );
}

/** Efeito previsto junto da opção: vale igual para mouse, toque e teclado. */
function Effects({ rows }: { rows: [string, number][] }) {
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
        <span>Sem efeito previsto</span>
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
        m.playerId ? "Moral do jogador" : "Moral do elenco",
        Math.round(moraleOf(after) - moraleOf(before)),
      ],
      ["Química", Math.round(next.chemistry - s.chemistry)],
      ["Diretoria", Math.round(next.board.confidence - s.board.confidence)],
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
  return (
    <details className="fm-wire" open>
      <summary>
        HLTV Vivo e bastidor <small>Mais da semana</small>
      </summary>
      <div className="fm-wire-body">
        <div>
          {world.hltv.articles.slice(0, 4).map((a) => (
            <article key={a.id}>
              <small>HLTV · semana {a.week}</small>
              <b>{a.headline}</b>
            </article>
          ))}
        </div>
        <div>
          {s.news.slice(0, 3).map((n) => (
            <article key={n.id}>
              <small>{n.category}</small>
              <b>{n.title}</b>
              <p>{n.body}</p>
            </article>
          ))}
        </div>
      </div>
      <div className="flex">
        <a href="#carreira/hltv/ranking">Ranking</a>
        <a href="#carreira/hltv/pickem">Pick’Em</a>
        <a href="#carreira/hltv/hall">Hall da Fama</a>
        {world.life && <button onClick={onPhone}>Bastidor</button>}
      </div>
    </details>
  );
}
