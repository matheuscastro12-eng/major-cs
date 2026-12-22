import { useEffect, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import * as F from "../engine/career/fmCareer";
import type { RealPlayer } from "../data/realTeams";
import { STICKER_SLOTS } from "../engine/immersion/stickers";
import { RoleBadgeIcon } from "./CsIcons";
import { FormMark } from "./career/FormMark";
import { decimal } from "./career/fmWeek";
import Portrait from "./PlayerJerseyPortrait";
const signed = (n: number) => (n > 0 ? "+" : "") + decimal(n, 1);
const ROLE: Record<RealPlayer["role"], string> = {
  IGL: "IGL",
  AWP: "AWP",
  ENTRY: "Entry",
  LURKER: "Lurker",
  ANCHOR: "Support",
};
const ATTRS = [
  "Mira",
  "Reflexo",
  "Posicionamento",
  "Utilitária",
  "Clutch",
  "Comunicação",
  "Liderança",
  "Consistência",
  "Mental",
];
type SortKey =
  | "overall"
  | "rating"
  | "adr"
  | "kast"
  | "morale"
  | "salaryK"
  | "contractMonths";
const SORTS: Record<SortKey, (p: RealPlayer) => number> = {
  overall: (p) => p.overall,
  rating: (p) => p.stats.rating,
  adr: (p) => p.stats.adr,
  kast: (p) => p.stats.kast,
  morale: (p) => p.morale,
  salaryK: (p) => p.salaryK,
  contractMonths: (p) => p.contractMonths,
};
type View = "geral" | "desempenho" | "contratos";
const href = (id = "") =>
  "#carreira/elenco" + (id ? "/" + encodeURIComponent(id) : "");

/** Elenco da carreira de técnico: tabela para comparar, ficha para decidir. */
export default function RosterScreen({
  s,
  set,
  focusId = "",
}: {
  s: F.FmCareerState;
  set: (s: F.FmCareerState) => void;
  focusId?: string;
}) {
  const club = F.getUserClub(s),
    starters = club.players.filter((p) => p.isStarter),
    bench = club.players.filter((p) => !p.isStarter),
    { owned, equipped } = s.immersion.stickers,
    morale =
      starters.reduce((sum, p) => sum + p.morale, 0) /
      Math.max(1, starters.length),
    edge = F.clubMetaEdge(club, s.meta.current),
    rating = F.computeFmTeamRating(s),
    full = club.players.length >= F.MAX_ROSTER,
    [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null),
    [view, setView] = useState<View>("geral"),
    id = decodeURIComponent(focusId),
    focus =
      club.players.find((p) => p.id === id) ??
      s.academy.find((p) => p.id === id) ??
      null,
    lastFocus = useRef<string | null>(null);
  useEffect(() => {
    if (focus) lastFocus.current = focus.id;
  }, [focus]);
  const order = (list: RealPlayer[]) =>
    sort
      ? [...list].sort(
          (a, b) =>
            (SORTS[sort.key](a) - SORTS[sort.key](b)) * sort.dir ||
            a.nick.localeCompare(b.nick),
        )
      : list;
  const head = (key: SortKey, short: string, long: string) => (
    <th
      scope="col"
      // A coluna de contrato ordena por meses, mas some junto com as células "contract".
      data-col={key === "contractMonths" ? "contract" : key}
      aria-sort={
        sort?.key === key
          ? sort.dir === 1
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      <button
        aria-label={`Ordenar por ${long}`}
        onClick={() =>
          setSort(
            sort?.key === key
              ? { key, dir: sort.dir === 1 ? -1 : 1 }
              : { key, dir: -1 },
          )
        }
      >
        <abbr title={long}>{short}</abbr>
      </button>
    </th>
  );
  const row = (p: RealPlayer, group: "titular" | "banco" | "base") => {
    const canSwap = p.isStarter ? bench.length > 0 : starters.length > 0,
      open = () => (location.hash = href(p.id)),
      stop = (e: MouseEvent) => e.stopPropagation();
    return (
      <tr
        key={p.id}
        className="fm-player"
        data-role={p.role}
        aria-selected={focus?.id === p.id}
        onClick={open}
      >
        <td data-col="photo">
          <Portrait
            nick={p.nick}
            playerId={p.id}
            displayClubId={group === "base" ? club.id : p.clubId}
            clubs={s.clubs}
            size="sm"
          />
        </td>
        <td data-col="identity">
          <a
            className="fm-nick"
            href={href(p.id)}
            onClick={stop}
            data-focus={p.id}
          >
            {p.nick}
          </a>
          <small>
            {p.nationality} · {p.age} anos{p.academy && " · Base"}
          </small>
        </td>
        <td data-col="role">
          <span className="fm-role" data-role={p.role}>
            <RoleBadgeIcon role={p.role} /> {ROLE[p.role]}
          </span>
        </td>
        <td data-col="overall" className="fm-ovr">
          {p.overall}
        </td>
        <td data-col="rating">{decimal(p.stats.rating, 2)}</td>
        <td data-col="adr">{decimal(p.stats.adr, 1)}</td>
        <td data-col="kast">{Math.round(p.stats.kast)}%</td>
        <td data-col="morale">
          <span className="fm-morale" data-low={p.morale < 45 || undefined}>
            <progress
              max={100}
              value={p.morale}
              aria-label={`Moral de ${p.nick}`}
            />
            <b>{Math.round(p.morale)}</b>
            {p.morale < 45 && <span className="fm-sr">moral baixa</span>}
          </span>
        </td>
        <td data-col="form">
          <span className="fm-formline">
            {[
              ...Array<null>(Math.max(0, 5 - p.form.length)).fill(null),
              ...p.form.slice(-5),
            ].map((r, i) => (
              <FormMark key={i} r={r} />
            ))}
          </span>
        </td>
        <td
          data-col="contract"
          data-warn={
            (group !== "base" && !p.loan && p.contractMonths <= 6) || undefined
          }
        >
          {group === "base" ? (
            "—"
          ) : (
            <span
              title={`US$ ${p.salaryK} mil por mês, ${p.loan ? `${p.loan.weeksLeft} semanas de empréstimo` : `${p.contractMonths} meses restantes`}`}
            >
              <b>US$ {p.salaryK} mil/mês</b>
              <small>
                {p.loan
                  ? `${p.loan.weeksLeft} semanas`
                  : `${p.contractMonths} meses`}
              </small>
            </span>
          )}
        </td>
        <td data-col="action" onClick={stop}>
          {group === "base" ? (
            <button
              disabled={full}
              aria-label={`Promover ${p.nick} ao elenco`}
              onClick={() => set(F.promoteAcademyProspect(s, p.id))}
              title={
                full
                  ? `${club.players.length}/${F.MAX_ROSTER} · libere uma vaga`
                  : `Contrato de 24 meses, $${p.salaryK}k/mês`
              }
            >
              Promover
            </button>
          ) : (
            <button
              disabled={!canSwap}
              className={p.isStarter ? "fm-textlink" : undefined}
              aria-label={`${p.isStarter ? "Mover ao banco" : "Escalar"} ${p.nick}`}
              onClick={() => set(F.toggleStarterStatus(s, p.id))}
            >
              {p.isStarter ? "Banco" : "Escalar"}
            </button>
          )}
        </td>
      </tr>
    );
  };
  const group = (
    title: string,
    list: RealPlayer[],
    kind: "titular" | "banco" | "base",
    empty: ReactNode,
  ) => (
    <tbody className="fm-group" data-group={kind}>
      <tr>
        <th scope="rowgroup" colSpan={11}>
          {title} <span className="fm-num">{list.length}</span>
        </th>
      </tr>
      {list.length ? (
        order(list).map((p) => row(p, kind))
      ) : (
        <tr>
          <td colSpan={11} className="fm-empty-row">
            {empty}
          </td>
        </tr>
      )}
    </tbody>
  );
  return (
    <div className="fm-roster">
      <div className="fm-page-head">
        <h1>Elenco</h1>
        <div className="fm-ruler">
          <span>
            Força <b>{decimal(rating, 1)}</b>
          </span>
          <span className={morale < 45 ? "bad" : ""}>
            Moral <b>{Math.round(morale)}</b>
          </span>
          <span>
            Química <b>{Math.round(s.chemistry)}</b>
          </span>
          <span className={edge < 0 ? "bad" : edge > 0 ? "good" : ""}>
            Patch {s.meta.current.version} <b>{signed(edge)}</b>
          </span>
          <span>
            {club.players.length}/{F.MAX_ROSTER}
            {full && " · libere uma vaga"}
          </span>
          <a href="#carreira/mercado">Mercado</a>
          <a href="#carreira/tatica">Prancheta</a>
        </div>
      </div>
      <div className="fm-views" role="group" aria-label="Colunas da tabela">
        {(
          [
            ["geral", "Geral"],
            ["desempenho", "Desempenho"],
            ["contratos", "Contratos"],
          ] as const
        ).map(([k, t]) => (
          <button
            key={k}
            className="fm-view"
            aria-pressed={view === k}
            onClick={() => setView(k)}
          >
            {t}
          </button>
        ))}
        {sort && <button onClick={() => setSort(null)}>Restaurar ordem</button>}
      </div>
      <div className="fm-scroll fm-table-wrap">
        <table className="fm-roster-table" data-view={view}>
          <caption className="fm-sr">
            Elenco de {club.name}: titulares, banco e academia
          </caption>
          <thead>
            <tr>
              <th scope="col" data-col="photo">
                <span className="fm-sr">Foto</span>
              </th>
              <th scope="col" data-col="identity">
                Jogador
              </th>
              <th scope="col" data-col="role">
                Papel
              </th>
              {head("overall", "OVR", "Overall")}
              {head("rating", "Rating 2.1", "Rating 2.1 · estimativa do jogo")}
              {head("adr", "ADR", "Dano médio por round")}
              {head("kast", "KAST", "KAST %")}
              {head("morale", "Moral", "Moral")}
              <th scope="col" data-col="form">
                Forma
              </th>
              {head(
                "contractMonths",
                "Contrato",
                "Salário mensal e meses de contrato",
              )}
              <th scope="col" data-col="action">
                <span className="fm-sr">Ação</span>
              </th>
            </tr>
          </thead>
          {group(
            "Titulares",
            starters,
            "titular",
            "Sem titulares.",
          )}
          {group(
            "Banco",
            bench,
            "banco",
            <>
              Banco vazio. <a href="#carreira/mercado">Buscar reforço</a>
            </>,
          )}
          {group(
            "Academia",
            s.academy,
            "base",
            <>
              Academia vazia. <a href="#carreira/mercado">Enviar olheiro</a>
            </>,
          )}
        </table>
      </div>
      <details className="fm-stickers">
        <summary>Stickers equipados</summary>
        <div className="grid">
          {STICKER_SLOTS.map((slot) => (
            <label key={slot}>
              {slot}
              <select
                value={equipped[slot] ?? ""}
                onChange={(e) =>
                  set(F.equipFmSticker(s, slot, e.target.value || null))
                }
              >
                <option value="">Sem sticker</option>
                {owned.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nick} / {o.majorLabel}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </details>
      {focusId && !focus && (
        <p role="status" className="fm-note">
          Jogador não encontrado no elenco. <a href={href()}>Voltar à tabela</a>
        </p>
      )}
      {focus && (
        <PlayerSheet
          key={focus.id}
          p={focus}
          s={s}
          set={set}
          academy={!club.players.some((x) => x.id === focus.id)}
          onClose={() => {
            const back = lastFocus.current;
            location.hash = href();
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLElement>(
                  `[data-focus="${CSS.escape(back ?? "")}"]`,
                )
                ?.focus(),
            );
          }}
        />
      )}
    </div>
  );
}

function PlayerSheet({
  p,
  s,
  set,
  academy,
  onClose,
}: {
  p: RealPlayer;
  s: F.FmCareerState;
  set: (s: F.FmCareerState) => void;
  academy: boolean;
  onClose: () => void;
}) {
  const sheet = useRef<HTMLDialogElement>(null),
    club = F.getUserClub(s),
    [months, term] = useState(24),
    ask = F.renewalAskK(p, months),
    [offer, bid] = useState<number | null>(null),
    delta = F.playerMetaDelta(p, s.meta.current),
    swap = academy ? s : F.toggleStarterStatus(s, p.id),
    swapClub = F.getUserClub(swap),
    partner =
      swap === s
        ? null
        : swapClub.players.find(
            (x) =>
              x.id !== p.id &&
              x.isStarter !==
                club.players.find((y) => y.id === x.id)?.isStarter,
          ),
    last = s.negotiations[0],
    full = club.players.length >= F.MAX_ROSTER;
  useEffect(() => {
    sheet.current?.showModal();
  }, []);
  return (
    <dialog
      ref={sheet}
      className="sheet fm-player-sheet"
      aria-labelledby="fm-sheet-title"
      onClose={onClose}
      onClick={(e) => e.target === sheet.current && sheet.current?.close()}
    >
      <div className="fm-sheet-head">
        <button className="fm-back" onClick={() => sheet.current?.close()}>
          ← Elenco
        </button>
      </div>
      <div className="fm-identity">
        <Portrait
          nick={p.nick}
          playerId={p.id}
          displayClubId={academy ? club.id : p.clubId}
          clubs={s.clubs}
          size="lg"
          showOrgBadge
        />
        <div>
          <h2 id="fm-sheet-title">{p.nick}</h2>
          {p.name && <p>{p.name}</p>}
          <small>
            {p.nationality} · {p.age} anos · {academy ? "Academia" : club.tag}
          </small>
          <span className="fm-role" data-role={p.role}>
            <RoleBadgeIcon role={p.role} /> {ROLE[p.role]}
            {p.role === "ANCHOR" && " · Âncora na defesa"}
          </span>
          <p className="fm-ovr-line">
            <b>{p.overall}</b> OVR · potencial {p.potential}
          </p>
        </div>
      </div>
      <h3>Rendimento</h3>
      <dl className="fm-stat-grid">
        <div>
          <dt>Rating 2.1</dt>
          <dd>{decimal(p.stats.rating, 2)}</dd>
        </div>
        <div>
          <dt>ADR</dt>
          <dd>{decimal(p.stats.adr, 1)}</dd>
        </div>
        <div>
          <dt>KAST</dt>
          <dd>{Math.round(p.stats.kast)}%</dd>
        </div>
        <div>
          <dt>Impact</dt>
          <dd>{decimal(p.stats.impact, 2)}</dd>
        </div>
        <div>
          <dt>Moral</dt>
          <dd className={p.morale < 45 ? "bad" : ""}>{Math.round(p.morale)}</dd>
        </div>
        <div>
          <dt>Fadiga</dt>
          <dd className={p.fatigue > 65 ? "bad" : ""}>
            {Math.round(p.fatigue)}
          </dd>
        </div>
        <div>
          <dt>Patch</dt>
          <dd className={delta > 0 ? "good" : delta < 0 ? "bad" : ""}>
            {signed(delta)}
          </dd>
        </div>
      </dl>
      <small className="fm-note">
        Estatísticas geradas pelo jogo a partir da ficha inicial e das partidas
        3D concluídas; não são números da bo3.gg.
      </small>
      <dl className="fm-attributes">
        {ATTRS.map((a, i) => (
          <div key={a}>
            <dt>{a}</dt>
            <dd>{p.attributes[i]}</dd>
          </div>
        ))}
      </dl>
      {!academy && (
        <>
          <h3>Encaixe</h3>
          <p>
            Química do quinteto {Math.round(s.chemistry)}/100 ·{" "}
            {p.isStarter ? "titular" : "reserva"} como {ROLE[p.role]}.
            {partner
              ? ` ${p.isStarter ? `Sai ${p.nick}, entra ${partner.nick}` : `Entra ${p.nick}, sai ${partner.nick}`}: química ${Math.round(s.chemistry)} → ${Math.round(swap.chemistry)}, moral +4 para quem entra e −5 para quem sai.`
              : " Sem reserva para entrar."}
          </p>
          <h3>Contrato</h3>
          <p>
            ${p.salaryK}k por mês · {p.contractMonths} meses restantes · multa $
            {p.buyoutK}k
            {p.loan &&
              ` · emprestado, ${p.loan.weeksLeft} semanas para devolver`}
          </p>
          {last &&
            (last.kind === "RENOVACAO" || last.kind === "AGENTE_LIVRE") &&
            last.playerNick === p.nick && (
              <p role="status">
                {last.message}
                {last.counterK && ` Pede $${last.counterK}k.`}
              </p>
            )}
        </>
      )}
      <div className="fm-sheet-actions">
        {academy ? (
          <button
            className="action"
            disabled={full}
            onClick={() => {
              set(F.promoteAcademyProspect(s, p.id));
            }}
          >
            {full
              ? `Elenco cheio (${club.players.length}/${F.MAX_ROSTER})`
              : `Promover · $${p.salaryK}k/mês, 24 meses`}
          </button>
        ) : (
          <button disabled={!partner} onClick={() => set(swap)}>
            {p.isStarter
              ? partner
                ? "Mover ao banco"
                : "Sem reserva para entrar"
              : "Escalar"}
          </button>
        )}
        {!academy && !p.loan && (
          <details>
            <summary>Renovar contrato</summary>
            <form
              className="flex"
              onSubmit={(e) => {
                e.preventDefault();
                set(F.negotiateContractRenewal(s, p.id, offer ?? ask, months));
                bid(null);
              }}
            >
              <label>
                Prazo
                <select
                  value={months}
                  onChange={(e) => {
                    term(Number(e.target.value));
                    bid(null);
                  }}
                >
                  {[12, 24, 36].map((m) => (
                    <option key={m} value={m}>
                      {m} meses
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Salário em $ mil
                <input
                  type="number"
                  min="1"
                  required
                  value={offer ?? ask}
                  onChange={(e) => bid(Number(e.target.value))}
                />
              </label>
              <button>Propor</button>
            </form>
            <p>
              A pedida para {months} meses é ${ask}k por mês.
            </p>
          </details>
        )}
        {!academy && (
          <a href="#carreira/mercado">Ver mercado (venda e troca)</a>
        )}
      </div>
    </dialog>
  );
}
