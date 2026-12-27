// O que as telas da análise contam: a escada do ranking, a frase do analista, o que cada resposta vale e o nome da ação.
import type { BenchReason } from "../../../data/marketNow";
import { ageText } from "../../../data/realTeams";
import type { RealPlayer } from "../../../data/realTeams";
import { SEASON_WEEKS } from "../../../data/tournaments";
import { t, td } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import * as F from "../../../engine/career/fmCareer";
import { goneText, shelfText } from "../deal/dealText";
import { clubOf, dayFull, monthsText, signed } from "../fmText";
import { decimal, mapName, moneyK, weekOf } from "../fmWeek";
import { ROLE } from "../roles";

export type Call = F.SquadCalls[string];

/** Dinheiro no meio de frase: a linha não quebra entre "US$" e o número. */
export const glued = (money: string) => money.replaceAll(" ", "\u00a0");

// ─── O clube ─────────────────────────────────────────────────────────────────

/** Vizinhos que aparecem de cada lado do clube e da meta. */
const NEAR = 2;
/** As posições do ranking em volta do clube e da meta. Longe um do outro, o meio vira um corte (null). */
export function ladder(rank: number, goal: number, last: number): (number | null)[] {
  const near = Array.from({ length: last }, (_, i) => i + 1).filter((n) => Math.min(Math.abs(n - rank), Math.abs(n - goal)) <= NEAR);
  return near.flatMap((n, i) => (i > 0 && n - near[i - 1] > 1 ? [null, n] : [n]));
}

/** Onde o clube está em relação ao que a diretoria pediu. */
export function placeLine(rank: number, goal: number): string {
  const count = rank - goal;
  return count <= 0 ? t("chegada.dentro", { rank }) : count === 1 ? t("chegada.foraUma", { rank }) : t("chegada.fora", { rank, count });
}

/** O nível dos titulares contra o dos clubes na altura da meta. */
export const levelLine = (goal: number, { ours, asked }: F.SquadReport["level"]): string =>
  t("chegada.media", { ours: decimal(ours, 1), asked: decimal(asked, 1), goal });

/** O jogo que vem: contra quem e quando. null em semana sem jogo, ou depois dele. */
export function nextMatch(s: F.FmCareerState) {
  const odds = F.eventOdds(s),
    rival = odds && !F.hasPlayedThisWeek(s) ? clubOf(s, s.nextOpponentId ?? "") : undefined;
  if (!odds || !rival) return null;
  const { days } = odds;
  return {
    odds, rival,
    line: days ? t(s.matchHistory.length ? "chegada.proximo" : "fm.overview.opener", { day: dayFull(F.MATCH_DAY), tag: rival.tag }) : t("fm.overview.matchToday", { tag: rival.tag }),
    wait: days > 1 ? t("chegada.dias", { days }) : days ? t("chegada.amanha") : "",
  };
}

// ─── O elenco ────────────────────────────────────────────────────────────────

const LEFT = { SAINDO: "chegada.jaSaiu", BANCO: "chegada.foraPlanos", A_VENDA: "chegada.venda" } as const satisfies Record<BenchReason, TranslationKey>;
/** O que o clube já tinha decidido sobre ele antes de a pessoa chegar, em duas palavras. */
export const leftMark = (reason: BenchReason) => t(LEFT[reason]);
/** O mesmo, por extenso: quem, e o que isso muda. Quem já foi embora tem a sua linha; os outros dividem a do mesmo aviso no mesmo dia. */
export function leftRows(s: F.FmCareerState): { players: RealPlayer[]; gone: boolean; title: string; text: string }[] {
  const rows = new Map<string, { players: RealPlayer[]; note: F.ShelfNote }>();
  for (const { player, note } of F.inheritedNotes(s)) {
    const key = F.hasLeft(player) ? player.id : `${note.reason} ${note.since}`;
    rows.set(key, { players: [...(rows.get(key)?.players ?? []), player], note });
  }
  return [...rows.values()].map(({ players, note: { reason, since } }) => {
    const [p] = players, gone = F.hasLeft(p);
    return { players, gone, title: gone ? t("chegada.saiu", { nick: p.nick }) : players.map((x) => x.nick).join(", "), text: gone ? goneText(s, p) : shelfText({ reason, since }) };
  });
}

/** De quem ou do que o analista fala, o número e o motivo. */
export function findingText(s: F.FmCareerState, { code, player, role, mapId, value }: F.Finding): { who: string; figure: string; note: string; tone?: "up" | "down" } {
  const who = player?.nick ?? (mapId ? mapName(mapId) : role ? td(ROLE[role]) : ""),
    job = { role: role ? td(ROLE[role]) : "" };
  switch (code) {
    case "ACIMA":
      return { who, figure: signed(value), tone: "up", note: t("chegada.nota.ACIMA", job) };
    case "ABAIXO":
      return { who, figure: signed(-value), tone: "down", note: t("chegada.nota.ABAIXO", job) };
    case "MAPA_BOM":
    case "MAPA_RUIM":
      return { who, figure: `${Math.round(value)}%`, tone: code === "MAPA_BOM" ? "up" : "down", note: t("chegada.nota.mapa") };
    case "MELHOR":
      return { who, figure: String(value), note: t("chegada.nota.MELHOR") };
    case "SAIDA":
      return { who, figure: t("chegada.ate", { week: weekOf(value) }), tone: "down", note: t("chegada.jaSaiu") };
    case "VAGA":
      return { who, figure: "", note: t("mkt.need.VAGA") };
    case "CONTRATO": {
      const end = player ? F.contractEnd(s, player) : F.termEnd(s, value), season = Math.ceil(end / SEASON_WEEKS);
      if (value > F.SHORT_CONTRACT) return { who, figure: monthsText(value), note: t("chegada.nota.CONTRATO") };
      return { who, figure: monthsText(value), tone: "down", note: t(season > s.season ? "chegada.nota.CURTO_DEPOIS" : "chegada.nota.CURTO", { week: weekOf(end), season }) };
    }
    case "IDADE":
      return { who, figure: t("chegada.idade", { age: player ? ageText(player) : value }), note: t("chegada.nota.IDADE") };
  }
}

/** Onde a régua do nível começa: abaixo disto não há titular no circuito. */
const FLOOR = 50;
/** Lugar de um nível na régua, em porcentagem. */
export const onRuler = (level: number) => `${Math.min(100, Math.max(0, ((level - FLOOR) / (100 - FLOOR)) * 100))}%`;

const seen = new WeakMap<F.FmCareerState, F.CallsPreview>();
/** O que a saída de cada um abriria hoje. Varre o mercado inteiro, então a conta é feita uma vez por save. */
export function offersOf(s: F.FmCareerState): F.CallsPreview {
  const known = seen.get(s);
  if (known) return known;
  const offers = F.previewCalls(s, Object.fromEntries(F.getUserClub(s).players.map((p) => [p.id, F.canCallSale(s, p) ? "VENDA" : "OUTRO"])));
  seen.set(s, offers);
  return offers;
}

export interface Answer { call: Call; label: string; /** O que ela vale, ou por que não dá. */ worth: string; off?: boolean }
/** As respostas possíveis para um jogador. Reserva não tem vaga para outro ocupar. */
export function answersFor(s: F.FmCareerState, p: RealPlayer): Answer[] {
  const { sales, hunts } = offersOf(s),
    until = F.stayUntil(s, p.id),
    sale = sales.find((x) => x.player.id === p.id),
    names = hunts.find((x) => x.player.id === p.id)?.names ?? 0,
    gone = F.hasLeft(p);
  return [
    { call: "FICA", label: t("chegada.fica"), worth: gone ? t("chegada.naoRenova") : p.loan ? t("chegada.emprestado") : until === null ? t("mesa.close.morale", { value: signed(F.STAY.morale) }) : t("chegada.ate", { week: weekOf(until) }), off: gone },
    { call: "VENDA", label: t("chegada.venda"), worth: sale ? t("chegada.ateValor", { price: moneyK(sale.highK) }) : p.loan ? t("chegada.emprestado") : t(F.deskLock(s) ? "chegada.fechado" : "chegada.semComprador"), off: !sale },
    ...(p.isStarter ? [{ call: "OUTRO" as const, label: t("chegada.outro"), worth: t("mkt.count", { count: names }) }] : []),
  ];
}

/** Quem pode comprar. */
export const buyersText = (count: number) => (count === 1 ? t("chegada.umClube") : t("chegada.clubes", { count }));
/** O que muda para quem não fica, na faixa por cima da foto. */
export function callNote(s: F.FmCareerState, p: RealPlayer, call: Call): string {
  const { sales, hunts } = offersOf(s);
  if (call === "VENDA") {
    const sale = sales.find((x) => x.player.id === p.id);
    return sale ? [sale.morale && t("mesa.close.morale", { value: signed(sale.morale) }), buyersText(sale.clubs)].filter(Boolean).join(" · ") : "";
  }
  const best = call === "OUTRO" ? hunts.find((x) => x.player.id === p.id)?.best : null;
  return best ? t("chegada.melhor", { nick: best.player.nick }) : "";
}

/** Quem sai do padrão, para o rodapé: "À venda: exit · Procurar outro: insani". */
export const callsLine = (s: F.FmCareerState, calls: F.SquadCalls): string =>
  ([["VENDA", "chegada.venda"], ["OUTRO", "chegada.outro"]] as const).flatMap(([call, label]) => {
    const nicks = F.getUserClub(s).players.filter((p) => calls[p.id] === call).map((p) => p.nick);
    return nicks.length ? [`${t(label)}: ${nicks.join(", ")}`] : [];
  }).join(" · ");

// ─── A decisão ───────────────────────────────────────────────────────────────

export interface Plan { text: string; /** Leva ao mercado, já na função procurada. */ hunting: boolean; /** Nada mudou desde a última análise. */ same: boolean }
/** A ação principal, com o nome do que a pessoa decidiu. */
export function planOf(s: F.FmCareerState, calls: F.SquadCalls, { hunts, close, keep }: F.CallsPreview): Plan {
  const now = F.currentCalls(s),
    roles = [...new Set(hunts.map((h) => h.player.role))],
    last = F.lastOpenDay(s),
    day = last === null ? "" : dayFull(last),
    same = !F.firstDayWaits(s) && !close && !keep.ids.length && Object.keys(now).every((id) => now[id] === calls[id]),
    text = same ? t("chegada.acao.manter")
      : !roles.length ? t("chegada.acao.fechar")
      : roles.length > 1 ? (day ? t("chegada.acao.mercado", { day }) : t("chegada.acao.mercadoJa"))
      : day ? t("chegada.acao.buscar", { role: td(ROLE[roles[0]]), day }) : t("chegada.acao.buscarJa", { role: td(ROLE[roles[0]]) });
  return { text, hunting: !same && roles.length > 0, same };
}
