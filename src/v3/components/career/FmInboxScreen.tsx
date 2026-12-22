import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import * as F from "../../engine/career/fmCareer";
import type { InboxLink, InboxMessage } from "../../engine/career/types";
import { Icon } from "../CsIcons";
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

/** Largura compacta: a caixa mostra um painel por vez. */
function useCompact() {
  const query = "(max-width: 851px)";
  const [compact, setCompact] = useState(
    () => typeof matchMedia === "function" && matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(query),
      on = () => setCompact(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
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
  const compact = useCompact(),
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
    choose(id);
    keep(id);
    read(true);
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
    <div className="fm-home" data-pane={compact && reading ? "reader" : "list"}>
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
                          ↩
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
          onBack={compact ? () => read(false) : undefined}
        />
      </div>
      <Wire s={s} world={world} onPhone={onPhone} />
    </div>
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
    kpis = [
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
      {
        label: "Diretoria",
        value: w.board.confidence,
        bad: w.board.confidence < 40 || !!w.board.ultimatum,
        note: w.board.riskLabel,
      },
    ],
    result = w.lastThisWeek;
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
            <Portrait key={p.id} nick={p.nick} displayClubId={c.id} size="sm" />
          ))}
        </a>
      </div>
      <div className="fm-matchband">
        <div className="fm-band-fixture">
          <span className="fm-crests">
            <Logo id={c.id} clubs={s.clubs} />
            {o && <Logo id={o.id} clubs={s.clubs} />}
          </span>
          <div>
            {result ? (
              <>
                <b>
                  {result.result === "V" ? "Vitória" : "Derrota"}{" "}
                  {result.scoreUser}–{result.scoreOpponent} vs{" "}
                  {result.opponentName}
                </b>
                <small>
                  {mapName(result.mapId)} · VRS{" "}
                  {result.vrsDelta >= 0 ? "+" : ""}
                  {result.vrsDelta}
                </small>
              </>
            ) : o ? (
              <>
                <b>
                  {c.tag} vs {o.tag}
                </b>
                <small>
                  {w.venue?.arena ?? "Online"} · {s.veto.format} ·{" "}
                  {mapName(w.mapId)} {w.mapConfirmed ? "" : "(prevista)"}
                </small>
              </>
            ) : (
              <>
                <b>Semana de pausa</b>
                <small>Sem confronto oficial</small>
              </>
            )}
          </div>
        </div>
        <div
          className="fm-form"
          aria-label="Forma recente, mais recente à direita"
        >
          <small>Forma</small>
          <span>
            {slots.map((r, i) =>
              r ? (
                <b
                  key={i}
                  className={r === "V" ? "V" : "D"}
                  aria-label={r === "V" ? "Vitória" : "Derrota"}
                >
                  {r === "V" ? "W" : "L"}
                </b>
              ) : (
                <b key={i} className="fm-none" aria-label="Sem dados">
                  –
                </b>
              ),
            )}
          </span>
        </div>
        <dl className="fm-kpis">
          {kpis.map((k) => (
            <div key={k.label} data-bad={k.bad || undefined}>
              <dt>{k.label}</dt>
              <dd>
                {Math.round(k.value)}
                {k.bad && <small>{k.note}</small>}
              </dd>
              <progress
                max={100}
                value={k.value}
                aria-label={`${k.label}: ${Math.round(k.value)} de 100`}
              />
            </div>
          ))}
        </dl>
        <div className="fm-band-action">
          {w.action === "RETOMAR" || w.action === "RESULTADO" ? (
            <button className="fm-outline" onClick={cmd.run}>
              {cmd.subtitle}
            </button>
          ) : w.action === "JOGAR" ? (
            <button className="fm-outline" onClick={cmd.run}>
              <Icon name="Avançar" /> Jogar Partida 3D
            </button>
          ) : result ? (
            <a className="fm-outline" href="#carreira/hltv/entrevistas">
              Ler coletiva
            </a>
          ) : (
            <a className="fm-outline" href="#carreira/tatica">
              Planejar treino
            </a>
          )}
          {w.chance !== null && (
            <small title="Estimativa do assistente">
              Chance {w.chance}%
              {w.crowd ? ` · público ${w.crowd.userPct}%` : ""}
            </small>
          )}
        </div>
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
  const [hover, setHover] = useState<string | null>(null),
    [said, say] = useState("");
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
    open = pending(m),
    preview = open
      ? (m.choices.find((c) => c.id === hover) ?? m.choices[0])
      : null,
    effect = preview && impact(s, m, preview.id);
  return (
    <article
      className="fm-reader"
      id="fm-reader"
      aria-labelledby="fm-subject"
      data-category={m.from}
    >
      {onBack && (
        <button className="fm-back" onClick={onBack}>
          <Icon name="Voltar" /> Voltar à lista
        </button>
      )}
      <div className="fm-letterhead">
        {player ? (
          <Portrait nick={player.nick} displayClubId={club.id} size="sm" />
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
      {effect && preview && (
        <div className="fm-impact" aria-live="polite">
          <small>Se responder “{preview.label}”</small>
          <ul>
            {effect.map(([k, v]) => (
              <li key={k} className={v > 0 ? "good" : v < 0 ? "bad" : ""}>
                {k} {v > 0 ? "+" : ""}
                {v}
              </li>
            ))}
            {!effect.length && <li>Sem efeito nos indicadores</li>}
          </ul>
        </div>
      )}
      <div className="fm-choices">
        {open &&
          m.choices.map((c) => (
            <button
              key={c.id}
              onMouseEnter={() => setHover(c.id)}
              onFocus={() => setHover(c.id)}
              onClick={() => {
                const next = F.answerInboxMessage(s, m.id, c.id);
                if (next === s) return;
                set(next);
                say(`Resposta enviada: ${c.label}. ${c.responseSummary}`);
              }}
            >
              {c.label}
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
        {onNext && <button onClick={onNext}>Próxima mensagem</button>}
      </footer>
    </article>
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
